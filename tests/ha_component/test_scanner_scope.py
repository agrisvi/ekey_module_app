"""Events and service targets stay with the scanner they belong to.

With two scanners configured (the add-on and an ESP32, say), every config entry
registers the same enrollment listeners on one event bus. The SSE listener used to
fire enrollment events without saying which scanner they came from, so each
entry's handler took the other scanner's enrollment for its own: it logged it as
unknown and sent the confirmation to the wrong scanner. The listener now tags them
the way it already tagged match events, and the handlers drop anything not theirs.

``_resolve_entry_id`` reads which config entry a ``scanner`` device belongs to.
Newer Home Assistant has ``DeviceEntry.config_entry_id`` and deprecates the
``config_entries`` set (removed in 2027.10); older releases only have the set.
"""
from types import SimpleNamespace

import pytest
from homeassistant.exceptions import HomeAssistantError

from custom_components.ekey_ha_app import services
from custom_components.ekey_ha_app.connection import EkeyConnection
from custom_components.ekey_ha_app.const import (
    DOMAIN,
    ENROLL_STATE_FINISHED_SUCCESS,
    ENROLL_STATE_WAIT_FOR_CONFIRMATION,
    EVENT_ENROLLMENT_STATE,
    EVENT_SESSION_RESET,
)
from custom_components.ekey_ha_app.sse_listener import EkeySSEListener

APID = "c" * 32


class FakeBus:
    def __init__(self):
        self.fired = []

    def async_fire(self, event_type, data=None):
        self.fired.append((event_type, dict(data or {})))


def _listener():
    hass = SimpleNamespace(bus=FakeBus())
    conn = EkeyConnection(host="127.0.0.1", port=8080)
    return EkeySSEListener(hass, None, conn, entry_id="e1"), hass.bus


@pytest.mark.parametrize(
    "enstat, completes",
    [
        (ENROLL_STATE_WAIT_FOR_CONFIRMATION, False),
        (ENROLL_STATE_FINISHED_SUCCESS, True),
        (60, True),  # timeout, a failure state
    ],
)
async def test_enrollment_events_name_their_scanner(enstat, completes):
    listener, bus = _listener()
    await listener._handle_event(
        {"cmd": "NOTIFY_AP_ENROLL_STATE", "apid": APID, "enstat": enstat}
    )

    types = [t for t, _ in bus.fired]
    assert types[0] == EVENT_ENROLLMENT_STATE
    assert ("ekey_enrollment_complete" in types) == completes
    for _event_type, data in bus.fired:
        assert data["entry_id"] == "e1"
        assert data["scanner_id"] == "127.0.0.1:8080"
        assert data["apid"] == APID
    # The raw SSE fields are still there for the progress notification.
    assert bus.fired[0][1]["enstat"] == enstat


async def test_session_reset_names_its_scanner():
    listener, bus = _listener()
    await listener._handle_event({"cmd": "NOTIFY_SESSION_RESET"})
    assert bus.fired == [
        (EVENT_SESSION_RESET, {"entry_id": "e1", "scanner_id": "127.0.0.1:8080"})
    ]


class NewDevice:
    """A device on Home Assistant that has config_entry_id."""

    config_entry_id = "e2"

    @property
    def config_entries(self):
        raise AssertionError("deprecated DeviceEntry.config_entries was read")


class OldDevice:
    """A device on Home Assistant before config_entry_id."""

    config_entries = {"other_integration", "e2"}


def test_device_entry_ids_prefers_config_entry_id():
    assert services._device_config_entry_ids(NewDevice()) == ("e2",)


def test_device_entry_ids_falls_back_to_the_old_set():
    assert set(services._device_config_entry_ids(OldDevice())) == {"other_integration", "e2"}


def test_device_entry_ids_of_no_device():
    assert services._device_config_entry_ids(None) == ()


@pytest.mark.parametrize("device", [NewDevice(), OldDevice()])
def test_resolve_entry_id_by_scanner_device(monkeypatch, device):
    registry = SimpleNamespace(async_get=lambda dev_id: device if dev_id == "dev" else None)
    monkeypatch.setattr(services.dr, "async_get", lambda hass: registry)
    hass = SimpleNamespace(data={DOMAIN: {"e1": {}, "e2": {}}})

    assert services._resolve_entry_id(hass, SimpleNamespace(data={"scanner": "dev"})) == "e2"
    with pytest.raises(HomeAssistantError):
        services._resolve_entry_id(hass, SimpleNamespace(data={"scanner": "unknown"}))


# --------------------------------------------- "Last access" shows only its own scanner

from custom_components.ekey_ha_app.sensor import EkeyLastAccessSensor  # noqa: E402


def _sensor(entry_id):
    entry = SimpleNamespace(entry_id=entry_id, data={})
    return EkeyLastAccessSensor(entry)


@pytest.mark.parametrize(
    "origin, mine",
    [("e1", True), ("e2", False), (None, True)],
)
def test_last_access_ignores_another_scanners_events(origin, mine):
    sensor = _sensor("e1")
    data = {} if origin is None else {"entry_id": origin}
    assert sensor._is_mine(SimpleNamespace(data=data)) is mine


async def test_finger_touch_names_its_scanner():
    listener, bus = _listener()
    await listener._handle_event({"cmd": "NOTIFY_FINGER_TOUCH"})
    (event_type, data), = bus.fired
    assert data["entry_id"] == "e1"
