# Changelog

## 1.3.9

- **Documentation: the README says what the integration is for and how to install it.** A
  "What it does" section (the core function, the additional ones, and what it is not), and the
  install steps now name the **Marketplace** that Home Assistant 2026.11 and newer have built in
  (HACS on 2026.10 and older); the access events' fields, including `scanner_name` and
  `scanner_serial`, are listed.

- **New: "Delete all" on the Unassigned fingerprints card.** The card lists templates the scanner holds for nobody, which after a new system or a replaced scanner can be dozens, and each one had its own **Delete**. **Delete all (N)…** asks once and then deletes them one after another through the same verified `fingerprints/delete` as the single button; if the scanner does not confirm one, the run stops and says how far it got (`www/ekey-panel.js` `_deleteAllUnassigned()`; tests in `tests/panel_render_test.mjs`).
- **Fixed: every row of "Unassigned fingerprints" came with a user and a finger already chosen.** The first user and "Finger 1" were preselected in all of them, so one careless click on **Assign** put a stranger's fingerprint into someone's first slot (and, with 30 rows in a column, it was easy). The two lists now start on "Choose user…" and "Choose finger…", and **Assign** stays inert until both are picked (`www/ekey-panel.js` `_renderUnassigned()`, `_wire()`, `_assign()`; test in `tests/panel_render_test.mjs`).
- **New: people of a replaced scanner are history, and every access event names its scanner.** The backend tags users' fingers with the serial of the scanner they were enrolled on. The integration reads `scanner_serial` from the capabilities and uses it to resolve a recognised APID only against the fingers of the scanner in use (the same APID can exist on two scanners for different people), and to leave the other scanners' fingers out of "missing on scanner", slot checks, enrolment eviction and "delete user" (there is nothing to remove from this sensor). The panel shows them with a "scanner …serial" badge, dimmed when a user has nothing on this scanner. Access events carry `scanner_name` and `scanner_serial`, the Last access sensor has them as attributes, and the logbook line ends with "on <scanner>" once more than one scanner is configured (`person_map.py`, `app_coordinator.py`, `capabilities.py`, `ws_api.py`, `enroll.py`, `sensor.py`, `logbook.py`, `__init__.py`, `www/ekey-panel.js`).
- **Fixed: with two scanners, "Last access" and Activity showed one scanner's activity on both.**
  A finger touch appeared as two identical "Notify fingerprint touch" events, and the same
  recognition read "Granted: Master" on one scanner and "Granted: Unknown" on the other. Every
  scanner's sensor listened to every scanner's events; it now takes only its own (the finger
  touch event was the one that did not say which scanner it came from).
- **Fixed: a known user could read "Unknown" in Activity.** The name came only from the Home
  Assistant person linked to the user, so a user without that link — or linked to a person that
  does not exist in this Home Assistant (users copied from another system) — was "Unknown" even
  though the scanner knows who it is. It now falls back to the user's own name; "Unknown" is left
  for a fingerprint that belongs to nobody.

## 1.3.8

- **Changed: the integration is now called "ekey module"** (it was "ekey module App"), because
  Home Assistant now calls add-ons "Apps" and the old name read like one. Only the display name
  changes (Devices & services, HACS, the pages); nothing is lost or re-created. Entries you
  already set up may keep showing the old name until you rename them.
- **New panel layout.** Two tabs, **Users** and **Maintenance**, replace the "Scanner or
  storage" dropdown, and every scanner has its own subpage. Each view has its own URL, so the
  browser's Back button and bookmarks work. Dialogs and actions are unchanged.
- **Fixed: an open panel missed fingerprint changes made outside it** (the
  `delete_fingerprint` and `enroll_fingerprint` services, an enrollment on the add-on's own
  page) until you pressed Refresh. It now updates at once, and so do the scanner sensors.
- **Fixed: "User management is not available for this scanner" stayed on the panel until Home
  Assistant restarted** when the scanner was off while Home Assistant started. The integration
  now asks the scanner again on every refresh, so **Check again** works.
- **Fixed: with two scanners, each one handled the other's enrollments.** Enrollment events
  now say which scanner sent them.
- **Fixed: an enrollment on the add-on's own page could end with "Fingerprint Enrollment
  Failed"** although the finger was saved. The integration now confirms only the enrollments
  it started itself.
- **Ready for Home Assistant 2027.10:** the services no longer use `DeviceEntry.config_entries`,
  which Home Assistant removes in that release.

## 1.3.5

- **Fixed: the panel said "The ekey module Daemon add-on is not running" while it was.**
  With two copies of the add-on installed, the store's and a local build (a test
  instance), the panel took the first one in the Supervisor's list. That was the store's,
  which was stopped, so the running local build was never framed. It now picks the
  running one, and only names a stopped one when none runs. (`www/ekey-panel.js`
  `_ingressUrl()`, test in `tests/panel_render_test.mjs`)
- **Fixed: a changed panel could keep running the old one from the browser cache.** The
  panel's script URL only carried the integration version (`?v=1.3.4`), so a fixed
  `ekey-panel.js` copied onto a host without a version bump kept the same URL, and the
  browser went on using the cached old module. The URL now also carries a short hash
  of the file's content (`?v=1.3.4-<hash>`), so it changes whenever the file does. The
  version shown in the panel is unchanged. (`panel.py`, test in
  `tests/ha_component/test_panel.py`)

## 1.3.4

- **Fixed: a panel enrollment the scanner had abandoned kept saying "Reading the finger…"
  for two minutes.** When the backend loses a frame, it re-establishes the scanner session,
  and that ends the enrollment on the scanner with no closing state. Backends now send
  `NOTIFY_SESSION_RESET`. The SSE listener fires it on the bus as `ekey_session_reset` (with
  `entry_id`), and `EnrollManager` ends that scanner's running enrollment at once. If it had
  been confirmed, it checks the scanner's list first. (`const.py`, `sse_listener.py`,
  `enroll.py`, test in `test_capabilities_and_enroll.py`)

- **The copy dialog's title counts what it will copy.** It said "Copying 30 fingerprint(s)"
  when 20 of the 30 in the database were already on the scanner and the job wrote 10, so the
  title and the "Writing 8 of 10" line underneath disagreed. The title now says 10. When the
  job also assigns fingerprints that are already on the scanner, it says how many. (`jobs.py`)

- **Fixed: a copied fingerprint whose check failed was reported as "skipped" and never
  offered a retry.** After writing a template the backend reads the scanner's list back and
  answers `verified`. When that read-back itself failed (a finger on the sensor at that moment
  is enough) the reply had no `verified` at all. That "unknown" was treated like "the scanner
  refused it" — a permanent skip. A missing `verified` is now a retryable failure
  (`not_verified`), so **Retry the N that failed** picks it up. `verified: false` with the
  device's own verdict is still a skip. (`jobs.py`)
- **Fixed: a template on the scanner with nobody named for it was never assigned.** When the
  check after a write failed, the template was on the sensor but not in its user list. A push
  or a retry then left it out, because it was "already on the scanner". Deleting that user on
  the device later deleted only the fingerprints the list named, and this one stayed behind
  under "Unassigned fingerprints", still opening the door. A push now assigns such a
  fingerprint to its owner from the database in the same single user-list write, and does not
  write the template again. (`jobs.py`)

## 1.3.3

- **Copying fingerprints to a scanner is faster.** A push used to update the scanner's
  user list after every single template — read it, write it back, then re-read the list
  and the scanner's fingerprint list for Home Assistant's snapshot (the last one a full
  RS-485 round trip). Now every template for a scanner goes first, each still verified on
  its own, and that scanner's user list is read and written once, with one refresh: for
  N fingerprints N+4 requests instead of 5·N. If that one user-list write fails, every
  fingerprint of the batch is reported as "template only" (on the sensor, nobody named),
  as a single one was before; a cancelled push still assigns the templates it wrote.
  (`jobs.py`)
- **The ekey panel opens on "Fingerprint storage".** Whatever view was left last time, the
  tab now starts on the storage overview; the last scanner stays remembered for the
  scanner page. (`www/ekey-panel.js`)
- **Delete a user on every scanner.** The storage view's user rows have **"Delete on every
  scanner…"**: on each scanner every fingerprint of that person is deleted and the list
  re-read, and the user entry goes only once nothing of theirs is left there; the
  database records are removed last, and only when every scanner confirmed. A scanner
  whose list cannot be read is reported, never assumed empty. (`jobs.py`
  `async_purge_user`, websocket `ekey_ha_app/storage/purge_user`)
- **The storage view reads like the scanner page.** Users fold their finger rows (arrow
  per user, **Show all / Hide all**), the users card has the same button bar — Enroll
  fingerprint…, Refresh, Sync from a scanner…, Push missing — and **"Back to the scanner
  page"** returns to the last scanner. (`www/ekey-panel.js`)

## 1.3.2

- **One version number with the backends.** The integration now carries the same number
  as the ekey ESP32 device, the Linux daemon and the Home Assistant add-on (it was 1.2.6),
  so "1.3.2" means one release everywhere. It is an alignment, not a skipped range of
  integration releases.
- **The add-on is set up without copying its token.** The ekey module Daemon add-on (1.3.2
  or later) announces itself and its API token through the Supervisor. With no entry for
  it yet, Settings → Devices & services shows **"ekey add-on found"** — press Submit, there
  is no token field. An existing entry for it — `127.0.0.1` or `localhost` — takes the
  token over and reloads, also whenever the token is regenerated on the add-on's System
  tab. ESP32 entries are never touched.
- **The ekey panel shows the selected scanner's own page.** Choosing a scanner in
  "Scanner or storage" now opens that scanner's pages — access log, users, actions,
  settings — inside the panel:
  - the **add-on** through ingress, signed in by Home Assistant; this replaces the add-on's
    separate "ekey daemon" sidebar entry;
  - an **ESP32 device** or a **daemon on another machine** by its own address, signed in
    with the token stored in the entry (it travels in the URL fragment, which never
    reaches a server log). Needs firmware/daemon 1.3.2 for the automatic sign-in; older
    ones show their login form.

  **"Users & persons in Home Assistant"** next to the picker switches to the previous
  view, where users are linked to Home Assistant persons. When a page cannot be shown —
  the add-on is stopped, there is no Supervisor, Home Assistant is on HTTPS and the
  scanner on plain HTTP, or a daemon at 127.0.0.1 that is not the add-on — a card says why
  and how to fix it. "Open in a new tab" stays available for a device whose certificate
  the browser has not accepted yet.
- **Fixed: a second scanner could fail to set up at Home Assistant start** with
  `ValueError: Overwriting panel ekey owned by custom`. Both entries are set up at the
  same time and both registered the shared panel; the registration is now claimed before
  the first await. The same race could register the logbook listeners twice.
- **Fingerprint reads always ask the scanner.** ekey 1.3.2 devices and daemons keep the
  fingerprint list in memory briefly to speed up their own pages; the integration sends
  `Cache-Control: no-cache` so the storage matrix, "missing on scanner" and the check
  after a transfer always see what the scanner holds.
- **Blueprints for Homematic.** *ekey - Homematic on access* forwards granted (or denied)
  access to a Homematic CCU — press a virtual key, set a system variable or set a device
  value — in two variants: the core Homematic integration and Homematic(IP) Local (HACS).
  See `blueprints/README.md`.

Tests: 340 Python, 248 panel.
