"""A backend that was off when Home Assistant started is asked again, not remembered as gone.

``async_detect`` answers "unavailable" when the backend does not respond at that moment.
The app coordinator used to keep that answer, so the panel said "User management is not
available for this scanner" until Home Assistant restarted, although the scanner had been
back for hours. A real answer (capabilities, probe, absent) is still cached as before.
"""
from types import SimpleNamespace
from unittest.mock import patch

from custom_components.ekey_ha_app import app_coordinator
from custom_components.ekey_ha_app.app_coordinator import EkeyAppCoordinator
from custom_components.ekey_ha_app.capabilities import (
    SOURCE_ENDPOINT,
    SOURCE_UNAVAILABLE,
    Capabilities,
)


class FakeClient:
    async def async_get_users(self):
        return []

    async def async_list_fingerprints(self):
        return []


def _coordinator(initial):
    return SimpleNamespace(capabilities=initial, client=FakeClient())


async def test_unavailable_is_detected_again_on_the_next_cycle():
    me = _coordinator(Capabilities(source=SOURCE_UNAVAILABLE))
    good = Capabilities(source=SOURCE_ENDPOINT, features={"users": True})
    calls = []

    async def detect(client):
        calls.append(client)
        return good

    with patch.object(app_coordinator, "async_detect", detect):
        data = await EkeyAppCoordinator._async_update_data(me)

    assert len(calls) == 1
    assert me.capabilities is good
    assert data["app_api"] is True


async def test_a_real_answer_is_not_asked_again():
    good = Capabilities(source=SOURCE_ENDPOINT, features={"users": True})
    me = _coordinator(good)
    calls = []

    async def detect(client):
        calls.append(client)
        return good

    with patch.object(app_coordinator, "async_detect", detect):
        await EkeyAppCoordinator._async_update_data(me)

    assert calls == []


# ------------------------------------- people of a replaced scanner are not "missing"


class TwoScannersClient:
    """The backend holds people of a replaced scanner and of the one connected now."""

    async def async_get_users(self):
        return [
            {"id": "u1", "username": "Now", "fingers": [
                {"apid": "here-ok", "finger": 1, "scanner": "NEW"},
                {"apid": "here-gone", "finger": 2, "scanner": "NEW"},
                {"apid": "untagged-gone", "finger": 3},
            ]},
            {"id": "u2", "username": "Before", "fingers": [
                {"apid": "old-1", "finger": 1, "scanner": "OLD"},
            ]},
        ]

    async def async_list_fingerprints(self):
        return ["here-ok", "stray"]


async def test_the_replaced_scanners_fingers_are_not_reported_missing():
    caps = Capabilities(source=SOURCE_ENDPOINT, features={"users": True}, scanner_serial="NEW")
    me = SimpleNamespace(capabilities=caps, client=TwoScannersClient())

    data = await EkeyAppCoordinator._async_update_data(me)

    assert data["scanner_serial"] == "NEW"
    # old-1 belongs to a scanner that is not connected: history, not a fault.
    assert data["missing"] == ["here-gone", "untagged-gone"]
    # A template on the sensor that no user owns is still unassigned.
    assert data["unassigned"] == ["stray"]


async def test_without_a_serial_every_finger_counts_as_before():
    caps = Capabilities(source=SOURCE_ENDPOINT, features={"users": True})
    me = SimpleNamespace(capabilities=caps, client=TwoScannersClient())

    data = await EkeyAppCoordinator._async_update_data(me)

    assert data["scanner_serial"] is None
    assert data["missing"] == ["here-gone", "old-1", "untagged-gone"]
