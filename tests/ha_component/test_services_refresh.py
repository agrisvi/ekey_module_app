"""After a fingerprint changes outside the panel, open panels reload with fresh data.

The panel reloads its user list on ``ekey_users_changed`` and reads it from the app
coordinator's cached snapshot. So whoever changes the list must refresh that
snapshot *first*, with the immediate refresh (``async_request_refresh`` is debounced
and can be put off by up to ten seconds), and then fire the event — the order
``ws_api._put_users`` uses. Before these fixes the ``delete_fingerprint`` and
``enroll_fingerprint`` services fired only ``ekey_ha_storage_updated``, which the
panel does not listen to, and an enrollment run from the add-on's own page told
nobody at all; the panel caught up on the five-minute poll.
"""
from types import SimpleNamespace

from custom_components.ekey_ha_app import services
from custom_components.ekey_ha_app.api import EkeyApiError
from custom_components.ekey_ha_app.app_coordinator import EkeyAppCoordinator
from custom_components.ekey_ha_app.const import DOMAIN, EVENT_USERS_CHANGED

APID = "a" * 32
OTHER = "b" * 32


class FakeClient:
    def __init__(self, users, log, fail_put=False):
        self._users = users
        self.log = log
        self.fail_put = fail_put
        self.put = None

    async def async_get_users(self):
        return self._users

    async def async_put_users(self, users):
        if self.fail_put:
            raise EkeyApiError("backend down")
        self.log.append("put")
        self.put = users


class FakeAppCoordinator:
    def __init__(self, log, app_api=True):
        self.data = {"app_api": app_api}
        self.log = log

    async def async_refresh_now(self):
        self.log.append("refresh")

    async def async_request_refresh(self):
        raise AssertionError("debounced refresh used before an announcement")


class FakeBus:
    def __init__(self, log):
        self.log = log
        self.fired = []

    def async_fire(self, event_type, data=None):
        self.log.append(event_type)
        self.fired.append((event_type, data))


def _hass(client, coordinator, log=None):
    return SimpleNamespace(
        data={DOMAIN: {"e1": {"app_client": client, "app_coordinator": coordinator}}},
        bus=FakeBus(log if log is not None else []),
    )


async def test_strip_removes_the_apid_from_every_user():
    log = []
    users = [
        {"id": "u1", "fingers": [{"apid": APID, "finger": 2}, {"apid": OTHER, "finger": 3}]},
        {"id": "u2", "fingers": [{"apid": OTHER, "finger": 1}]},
    ]
    client = FakeClient(users, log)
    await services._strip_apid_from_backend(_hass(client, FakeAppCoordinator(log)), "e1", APID)

    # Only the write; refreshing and announcing is the caller's next step.
    assert log == ["put"]
    assert [f["apid"] for f in client.put[0]["fingers"]] == [OTHER]
    assert [f["apid"] for f in client.put[1]["fingers"]] == [OTHER]


async def test_strip_without_a_match_writes_nothing():
    log = []
    users = [{"id": "u1", "fingers": [{"apid": OTHER, "finger": 3}]}]
    await services._strip_apid_from_backend(
        _hass(FakeClient(users, log), FakeAppCoordinator(log)), "e1", APID
    )
    assert log == []


async def test_strip_backend_failure_is_best_effort():
    log = []
    users = [{"id": "u1", "fingers": [{"apid": APID, "finger": 2}]}]
    client = FakeClient(users, log, fail_put=True)
    # Must not raise: the scanner delete already succeeded.
    await services._strip_apid_from_backend(_hass(client, FakeAppCoordinator(log)), "e1", APID)
    assert log == []


async def test_delete_path_writes_refreshes_then_announces():
    log = []
    users = [{"id": "u1", "fingers": [{"apid": APID, "finger": 2}]}]
    hass = _hass(FakeClient(users, log), FakeAppCoordinator(log), log)

    await services._strip_apid_from_backend(hass, "e1", APID)
    await services._refresh_and_announce_users(hass, "e1", "fingerprint_deleted")

    assert log == ["put", "refresh", EVENT_USERS_CHANGED]
    assert hass.bus.fired == [
        (EVENT_USERS_CHANGED, {"entry_id": "e1", "reason": "fingerprint_deleted"})
    ]


async def test_announce_even_when_the_document_was_not_written():
    # The scanner's own list changed, which the panel shows as well.
    log = []
    hass = _hass(FakeClient([], log), FakeAppCoordinator(log), log)
    await services._refresh_and_announce_users(hass, "e1", "fingerprint_deleted")
    assert log == ["refresh", EVENT_USERS_CHANGED]


async def test_no_app_layer_no_announcement():
    log = []
    hass = _hass(FakeClient([], log), FakeAppCoordinator(log, app_api=False), log)
    await services._refresh_and_announce_users(hass, "e1", "fingerprint_deleted")
    assert log == []


class _ExternalEnrollSelf:
    """Stands in for the coordinator: the method only uses client and the refresh."""

    def __init__(self, responses, log):
        self.client = self
        self._responses = list(responses)
        self.log = log

    async def async_get_users(self):
        self.log.append("read")
        response = self._responses.pop(0)
        if isinstance(response, Exception):
            raise response
        return response

    async def async_refresh_now(self):
        self.log.append("refresh")


_UNASSIGNED = [{"id": "u1", "fingers": [{"apid": OTHER, "finger": 1}]}]
_ASSIGNED = [{"id": "u1", "fingers": [{"apid": OTHER, "finger": 1}, {"apid": APID, "finger": 7}]}]


async def test_external_enroll_waits_for_the_assignment_then_refreshes_once():
    log = []
    fake = _ExternalEnrollSelf([_UNASSIGNED, _ASSIGNED, _ASSIGNED], log)
    seen = await EkeyAppCoordinator.async_refresh_after_external_enroll(
        fake, APID, delays=(0, 0, 0)
    )
    assert seen is True
    assert log == ["read", "read", "refresh"]


async def test_external_enroll_never_assigned_still_refreshes():
    log = []
    fake = _ExternalEnrollSelf([_UNASSIGNED, EkeyApiError("busy"), _UNASSIGNED], log)
    seen = await EkeyAppCoordinator.async_refresh_after_external_enroll(
        fake, APID, delays=(0, 0, 0)
    )
    assert seen is False
    assert log == ["read", "read", "read", "refresh"]
