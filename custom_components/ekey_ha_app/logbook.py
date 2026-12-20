"""Logbook support for ekey Home Assistant App."""
from homeassistant.core import HomeAssistant, callback

from .const import DOMAIN, EVENT_ACCESS_DENIED, EVENT_ACCESS_GRANTED


@callback
def async_describe_events(
    hass: HomeAssistant,
    async_describe_event,
) -> None:
    """Describe logbook events for ekey access activity."""

    def on_scanner(event) -> str:
        """`` on <scanner>`` once more than one scanner is configured, else nothing.

        With one scanner the name is noise; with two, the same person or the same APID
        can appear on both and the line has to say which door it was.
        """
        name = event.data.get("scanner_name")
        if not name or len(hass.config_entries.async_entries(DOMAIN)) < 2:
            return ""
        return f" on {name}"

    @callback
    def describe_access_granted(event) -> dict:
        person_name = event.data.get("person_name", "Unknown")
        finger = event.data.get("finger")
        entity_id = event.data.get("entity_id")
        msg = f"access granted: {person_name}"
        if finger:
            msg += f" (finger {finger})"
        msg += on_scanner(event)
        result = {"name": "ekey", "message": msg}
        if entity_id:
            result["entity_id"] = entity_id
        return result

    @callback
    def describe_access_denied(event) -> dict:
        reason = event.data.get("apfar_desc", "unknown reason")
        entity_id = event.data.get("entity_id")
        result = {"name": "ekey", "message": f"access denied: {reason}{on_scanner(event)}"}
        if entity_id:
            result["entity_id"] = entity_id
        return result

    # (domain, event_name, describe_callback) — three arguments. Called with two, the
    # whole logbook platform fails to load with a TypeError at startup, and every ekey
    # access event then appears in the logbook as a raw event with no description.
    async_describe_event(DOMAIN, EVENT_ACCESS_GRANTED, describe_access_granted)
    async_describe_event(DOMAIN, EVENT_ACCESS_DENIED, describe_access_denied)
