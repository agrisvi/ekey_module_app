"""Sensor platform for ekey Home Assistant App."""
import logging
from typing import Any

from homeassistant.components.sensor import SensorEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from . import person_map
from .const import (
    CONF_DAEMON_HOST,
    CONF_DAEMON_PORT,
    DOMAIN,
    EVENT_FINGER_TOUCH,
    EVENT_FINGERPRINT_MATCHED,
    EVENT_FINGERPRINT_NOT_MATCHED,
)
from .coordinator import EkeyDataUpdateCoordinator

_LOGGER = logging.getLogger(__name__)

# Zero, meaning "no limit", because nothing here is polled per entity: two sensors
# read a shared DataUpdateCoordinator and the third is pushed from the event bus.
# The limit exists to stop a platform hammering a device with parallel refreshes,
# and there are no per-entity requests to serialise. (The buttons are the opposite
# case — see button.py.)
PARALLEL_UPDATES = 0


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    """Set up ekey sensor platform."""
    coordinator: EkeyDataUpdateCoordinator = hass.data[DOMAIN][entry.entry_id]["coordinator"]

    sensors = [
        EkeyDeviceInfoSensor(coordinator, entry),
        EkeyFingerprintCountSensor(coordinator, entry),
        EkeyLastAccessSensor(entry),
    ]

    async_add_entities(sensors)


class EkeyDeviceInfoSensor(CoordinatorEntity, SensorEntity):
    """Sensor showing ekey scanner device information."""

    # Home Assistant composes the friendly name as "{device} {entity}", so the name
    # below must be the entity's part ALONE. The old names carried their own "ekey "
    # prefix and read "ekey Scanner (host:port) ekey Scanner Info" on the device
    # page. Existing installations keep their entity_ids — the registry keys those
    # on unique_id, not on the name — so this changes what is displayed, not what
    # automations refer to.
    _attr_has_entity_name = True

    def __init__(self, coordinator: EkeyDataUpdateCoordinator, entry: ConfigEntry) -> None:
        """Initialize the sensor."""
        super().__init__(coordinator)
        self._attr_name = "Device info"
        self._attr_unique_id = f"{entry.entry_id}_device_info"
        self._attr_device_class = None
        self._entry = entry

        host = entry.data.get(CONF_DAEMON_HOST, "localhost")
        port = entry.data.get(CONF_DAEMON_PORT, 8080)
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, f"{host}:{port}")},
            name=f"ekey Scanner ({host}:{port})",
        )

    @property
    def native_value(self) -> str | None:
        """Return the state of the sensor."""
        if not self.coordinator.data or "device" not in self.coordinator.data:
            return None

        device = self.coordinator.data["device"]
        sw_version = device.get("sw_version", "unknown")
        return f"v{sw_version}"

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        """Return device attributes."""
        if not self.coordinator.data or "device" not in self.coordinator.data:
            return {}

        device = self.coordinator.data["device"]
        return {
            "fw_api_version": device.get("fw_api_version"),
            "sw_version": device.get("sw_version"),
            "prod_sn": device.get("prod_sn"),
            "prod_sn_pcb": device.get("prod_sn_pcb"),
            "hw_version": device.get("hw_version"),
            "dev_typ": device.get("dev_typ"),
            "dev_sub_typ": device.get("dev_sub_typ"),
            "dev_line": device.get("dev_line"),
            "dev_variant": device.get("dev_variant"),
            "dev_sub_variant": device.get("dev_sub_variant"),
        }


class EkeyFingerprintCountSensor(CoordinatorEntity, SensorEntity):
    """Sensor showing number of enrolled fingerprints."""

    _attr_has_entity_name = True

    def __init__(self, coordinator: EkeyDataUpdateCoordinator, entry: ConfigEntry) -> None:
        """Initialize the sensor."""
        super().__init__(coordinator)
        self._attr_name = "Enrolled fingerprints"
        self._attr_unique_id = f"{entry.entry_id}_fingerprint_count"
        self._attr_native_unit_of_measurement = "fingerprints"
        self._entry = entry

        host = entry.data.get(CONF_DAEMON_HOST, "localhost")
        port = entry.data.get(CONF_DAEMON_PORT, 8080)
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, f"{host}:{port}")},
            name=f"ekey Scanner ({host}:{port})",
        )

    @property
    def native_value(self) -> int | None:
        """Return the number of enrolled fingerprints."""
        if not self.coordinator.data or "fingerprints" not in self.coordinator.data:
            return None

        fingerprints = self.coordinator.data["fingerprints"]
        return fingerprints.get("num_aps", 0)

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        """Return fingerprint list."""
        if not self.coordinator.data or "fingerprints" not in self.coordinator.data:
            return {}

        fingerprints = self.coordinator.data["fingerprints"]
        return {
            "fingerprints": fingerprints.get("aps", []),
        }


class EkeyLastAccessSensor(SensorEntity):
    """Sensor that records the most recent fingerprint access result.

    Its state changes on every fingerprint event (granted or denied).
    HA's recorder always stores entity state changes, so every access
    attempt automatically appears in the device Activity tab and the
    global Logbook — no logbook platform discovery required.
    """

    _attr_should_poll = False
    _attr_has_entity_name = True

    def __init__(self, entry: ConfigEntry) -> None:
        """Initialize the sensor."""
        self._attr_name = "Last access"
        self._attr_unique_id = f"{entry.entry_id}_last_access"
        self._attr_native_value = None
        self._entry = entry

        host = entry.data.get(CONF_DAEMON_HOST, "localhost")
        port = entry.data.get(CONF_DAEMON_PORT, 8080)
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, f"{host}:{port}")},
        )

    async def async_added_to_hass(self) -> None:
        """Register event listeners when entity joins HA."""
        self.async_on_remove(
            self.hass.bus.async_listen(EVENT_FINGER_TOUCH, self._on_finger_touch)
        )
        self.async_on_remove(
            self.hass.bus.async_listen(EVENT_FINGERPRINT_MATCHED, self._on_matched)
        )
        self.async_on_remove(
            self.hass.bus.async_listen(EVENT_FINGERPRINT_NOT_MATCHED, self._on_not_matched)
        )

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        """Which scanner this is, so two scanners' activity is never confused.

        An APID is only meaningful on the scanner that issued it; the name is the config
        entry's title and the serial is what the backend reports for the connected scanner.
        """
        attrs: dict[str, Any] = {}
        if self._entry.title:
            attrs["scanner_name"] = self._entry.title
        serial = person_map._cached_serial(self.hass, self._entry.entry_id) if self.hass else None
        if serial:
            attrs["scanner_serial"] = serial
        return attrs

    def _is_mine(self, event) -> bool:
        """Whether the event came from this entry's scanner.

        Every config entry's sensor listens on the one event bus, so with two scanners
        each would otherwise show the other's activity — a touch on one scanner appeared
        on both, and a match resolved against the wrong scanner's users read "Unknown".
        An event that names no scanner is taken as ours.
        """
        origin = event.data.get("entry_id")
        return origin is None or origin == self._entry.entry_id

    @callback
    def _on_finger_touch(self, event) -> None:
        """Record finger touch — shown in activity log before the match result arrives."""
        if not self._is_mine(event):
            return
        self._attr_native_value = "Notify fingerprint touch"
        self.async_write_ha_state()

    @callback
    def _on_matched(self, event) -> None:
        """Schedule async person-name resolution and state update."""
        if not self._is_mine(event):
            return
        self.hass.async_create_task(
            self._resolve_and_set_granted(event.data.get("apid", ""))
        )

    async def _resolve_and_set_granted(self, apid: str) -> None:
        """Look up person name in storage, then update sensor state."""
        person_name = "Unknown"
        finger = None

        if apid:
            try:
                # The backend's user document is authoritative; the name is the linked
                # HA person's, else the user's own. person_map falls back to the
                # preserved legacy map when the backend is unreachable.
                name, finger = await person_map.async_resolve_apid(
                    self.hass, self._entry.entry_id, apid
                )
                person_name = name or person_name
            except Exception as err:
                _LOGGER.warning("Could not resolve person for APID %s: %s", apid[:8], err)

        value = f"Granted: {person_name}"
        if finger is not None:
            value += f" (finger {finger})"

        _LOGGER.info("ekey last access → %s", value)
        self._attr_native_value = value
        self.async_write_ha_state()

    @callback
    def _on_not_matched(self, event) -> None:
        """Update sensor state immediately on denial (no async lookup needed)."""
        if not self._is_mine(event):
            return
        reason = event.data.get("apfar_desc", "unknown reason")
        value = f"Denied: {reason}"
        _LOGGER.info("ekey last access → %s", value)
        self._attr_native_value = None
        self.async_write_ha_state()
        self._attr_native_value = value
        self.async_write_ha_state()
