/*
 * ekey-panel — the ekey sidebar panel.
 *
 * Deliberately plain: a vanilla custom element with shadow DOM, no build step and
 * no import of Home Assistant's bundled `lit`. The frontend's internal module
 * paths are not a stable public interface, and a panel that breaks on a frontend
 * update is worse than a plainer one that keeps working. Everything it needs from
 * Home Assistant arrives through two documented surfaces: the `hass` property HA
 * sets on every custom panel, and `hass.callWS` / `hass.connection.subscribeMessage`.
 *
 * It holds no backend token and talks to no backend directly — every call goes to
 * the integration's websocket commands, which hold the token server-side. See
 * ws_api.py for why.
 *
 * The screens mirror the device's own admin page on purpose. Someone who enrols a
 * finger here and someone who does it on the device must get the same result and
 * recognise the same wording, so the awkward states (an occupied slot, a template
 * the sensor holds that no user claims, a delete the sensor would not confirm) are
 * surfaced the same way rather than hidden.
 */

const FINGER_COUNT = 10;

/* The virtual "Fingerprint storage" entry in the scanner dropdown. It is NOT an
   entry_id and never leaves the browser: `_mode` records which view is showing and
   `_entryId` always names a real scanner. Sending this to the backend would make
   `ws_subscribe` drop every event (its filter compares against real entry ids) and
   `users/get` answer "that scanner is not set up" — both silently. */
const STORAGE_ID = "__storage__";

/* Where the panel is, as a path under its own URL (/ekey):

     /users, or nothing        the Users tab — the database's users and their fingers
     /maintenance              the Maintenance tab — scanners, backup, restore, sync, clean
     /scanner/<id>             subpage: that scanner's own page, framed
     /scanner/<id>/users       subpage: Home Assistant's side of that scanner

   The URL replaced a "Scanner or storage" dropdown and a remembered choice in
   localStorage. A URL can be bookmarked, the browser's Back button works, and two
   tabs can show two different places — none of which the remembered choice could do. */
function parseRoute(path) {
  const parts = String(path || "").split("/").filter(Boolean);
  if (parts[0] === "scanner" && parts[1]) {
    let entryId = parts[1];
    try {
      entryId = decodeURIComponent(entryId);
    } catch (err) {
      /* A malformed escape is just an id that matches no scanner. */
    }
    return { view: parts[2] === "users" ? "scannerUsers" : "scannerPage", entryId };
  }
  if (parts[0] === "maintenance") return { view: "maintenance" };
  return { view: "users" };
}

/* Material Design Icons paths (Apache-2.0, the set Home Assistant itself uses), inlined:
   <ha-icon> and <ha-svg-icon> are frontend internals, and an icon that disappears on a
   frontend update is not worth the saved bytes. */
const ICONS = {
  menu: "M3,6H21V8H3V6M3,11H21V13H3V11M3,16H21V18H3V16Z",
  back: "M20,11V13H8L13.5,18.5L12.08,19.92L4.16,12L12.08,4.08L13.5,5.5L8,11H20Z",
  refresh: "M17.65,6.35C16.2,4.9 14.21,4 12,4A8,8 0 0,0 4,12A8,8 0 0,0 12,20C15.73,20 " +
    "18.84,17.45 19.73,14H17.65C16.83,16.33 14.61,18 12,18A6,6 0 0,1 6,12A6,6 0 0,1 " +
    "12,6C13.66,6 15.14,6.69 16.22,7.78L13,11H20V4L17.65,6.35Z",
  plus: "M19,13H13V19H11V13H5V11H11V5H13V11H19V13Z",
  openNew: "M14,3V5H17.59L7.76,14.83L9.17,16.24L19,6.41V10H21V3M19,19H5V5H12V3H5C3.89,3 " +
    "3,3.9 3,5V19A2,2 0 0,0 5,21H19A2,2 0 0,0 21,19V12H19V19Z",
  delete: "M6,19A2,2 0 0,0 8,21H16A2,2 0 0,0 18,19V7H6V19M8,9H16V19H8V9M15.5,4L14.5,3H9.5L8.5," +
    "4H5V6H19V4H15.5Z",
  unfoldMore: "M12,18.17L8.83,15L7.42,16.41L12,21L16.59,16.41L15.17,15M12,5.83L15.17,9L16.58," +
    "7.59L12,3L7.41,7.59L8.83,9L12,5.83Z",
  unfoldLess: "M16.59,5.41L15.17,4L12,7.17L8.83,4L7.41,5.41L12,10M7.41,18.59L8.83,20L12,16.83L15.17," +
    "20L16.58,18.59L12,14L7.41,18.59Z",
  chevron: "M8.59,16.58L13.17,12L8.59,7.41L10,6L16,12L10,18L8.59,16.58Z",
};

function icon(name) {
  return `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;
}

/* The alert icons as CSS masks, so a message keeps being one element with one class —
   every dialog and every test reads `.msg` — and still looks like Home Assistant's
   ha-alert. */
function maskUrl(path) {
  return `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path d='${path}'/></svg>`)}")`;
}
const ALERT_WARN = maskUrl("M12,2L1,21H23M12,6L19.53,19H4.47M11,10V14H13V10M11,16V18H13V16");
const ALERT_ERR = maskUrl("M11,15H13V17H11V15M11,7H13V13H11V7M12,2C6.47,2 2,6.5 2,12A10,10 0 0,0 " +
  "12,22A10,10 0 0,0 22,12A10,10 0 0,0 12,2M12,20A8,8 0 0,1 4,12A8,8 0 0,1 12,4A8,8 0 0,1 20,12A8," +
  "8 0 0,1 12,20Z");
const ALERT_OK = maskUrl("M12 2C6.5 2 2 6.5 2 12S6.5 22 12 22 22 17.5 22 12 17.5 2 12 2M12 20C7.59 " +
  "20 4 16.41 4 12S7.59 4 12 4 20 7.59 20 12 16.41 20 12 20M16.59 7.58L10 14.17L7.41 11.59L6 13L10 " +
  "17L18 9L16.59 7.58Z");

/* Below this many scanners, never collapse the healthy chips: with three columns
   the whole row fits and collapsing hides information for no gain. At four and up,
   the healthy ones fold into one chip so that deviations stand out. */
const MATRIX_COLLAPSE_FROM = 4;

/* Untrusted lists — a restored backup's user list, a job's item log — are clipped
   before rendering. A file can claim anything. */
const MAX_PREVIEW_ROWS = 50;
const MAX_TEXT = 120;

/* Raw bytes per chunk, matching the backend's VAULT_CHUNK_BYTES. */
const CHUNK_BYTES = 256 * 1024;
const MAX_RESTORE_BYTES = 32 * 1024 * 1024;

const STYLE = `
  /* A column the height of the window, so the scanner page's frame can take whatever is
     left under the top bar instead of guessing a pixel height for it. */
  :host { display: flex; flex-direction: column; min-height: 100vh;
          background: var(--primary-background-color, #fafafa); color: var(--primary-text-color);
          font-family: var(--ha-font-family-body, var(--paper-font-body1_-_font-family, Roboto, sans-serif)); }
  .shell { display: block; }

  /* ---- top bar: the same surface, height and tab treatment as a dashboard's header ---- */
  .toolbar { position: sticky; top: 0; z-index: 4;
             background: var(--app-header-background-color, var(--primary-background-color, #fafafa));
             color: var(--app-header-text-color, var(--primary-text-color));
             border-bottom: var(--app-header-border-bottom, 1px solid var(--divider-color, #e0e0e0)); }
  .tb-row { display: flex; align-items: center; gap: 4px; height: var(--header-height, 56px);
            padding: 0 8px 0 16px; box-sizing: border-box; }
  .tb-row.lead { padding-left: 4px; }
  .tb-title { font-size: var(--ha-font-size-xl, 20px); font-weight: 400; white-space: nowrap;
              overflow: hidden; text-overflow: ellipsis; margin: 0 12px 0 0; min-width: 0; }
  .tb-row.lead .tb-title { margin-left: 4px; }
  .tabs { display: flex; align-self: stretch; overflow-x: auto; scrollbar-width: none; }
  .tabs::-webkit-scrollbar { display: none; }
  .tab { display: flex; align-items: center; padding: 0 16px; position: relative; white-space: nowrap;
         color: inherit; opacity: .75; text-decoration: none; font-size: 14px; font-weight: 500;
         letter-spacing: .1px; }
  .tab:hover { opacity: 1; background: rgba(127,127,127,.08); }
  .tab.active { opacity: 1; color: var(--app-header-selection-bar-color, var(--primary-color, #03a9f4)); }
  .tab.active::after { content: ""; position: absolute; left: 8px; right: 8px; bottom: 0; height: 2px;
                       border-radius: 2px 2px 0 0;
                       background: var(--app-header-selection-bar-color, var(--primary-color, #03a9f4)); }
  .tb-spacer { flex: 1 1 auto; }
  /* Tabs drop to a row of their own when the title and the tabs no longer fit together,
     rather than squeezing either of them. */
  .tabs-row { display: none; height: 48px; padding: 0 8px; }
  @media (max-width: 600px) {
    .tb-row .tabs { display: none; }
    .tabs-row { display: flex; }
  }
  button.icon, a.icon { display: inline-flex; align-items: center; justify-content: center;
                        width: 40px; height: 40px; padding: 0; border-radius: 50%; border: none;
                        background: transparent; color: inherit; flex: 0 0 auto; }
  button.icon:hover:not([disabled]), a.icon:hover { background: rgba(127,127,127,.12); }
  .ic { width: 24px; height: 24px; fill: currentColor; display: block; }

  /* ---- page body ---- */
  .content { max-width: 1040px; margin: 0 auto; padding: 16px 16px 96px; box-sizing: border-box; width: 100%; }
  .content.page { padding: 0 16px; }
  .content.page > .card, .content.page > .msg.show { margin-top: 16px; }
  @media (max-width: 600px) { .content { padding: 8px 8px 96px; } }
  .card {
    background: var(--ha-card-background, var(--card-background-color, #fff));
    border-radius: var(--ha-card-border-radius, 12px);
    border: var(--ha-card-border-width, 1px) solid var(--ha-card-border-color, var(--divider-color, #e0e0e0));
    box-shadow: var(--ha-card-box-shadow, none);
    padding: 16px; margin: 0 0 16px; color: var(--primary-text-color);
  }
  .card-head { display: flex; align-items: center; gap: 4px; margin: -4px -8px 8px 0; }
  .card-head h2 { flex: 1 1 auto; margin: 0; }
  h2 { font-size: var(--ha-font-size-l, 1.15rem); margin: 0 0 12px; font-weight: 400; line-height: 1.4; }
  label { display: block; font-size: 0.8rem; color: var(--secondary-text-color); margin: 12px 0 4px; }
  input[type=text], select {
    width: 100%; box-sizing: border-box; padding: 8px 10px; font-size: 0.95rem;
    color: var(--primary-text-color); background: var(--secondary-background-color, #f5f5f5);
    border: 1px solid var(--divider-color, #e0e0e0); border-radius: 6px;
  }
  .row { display: flex; gap: 12px; flex-wrap: wrap; }
  .row > * { flex: 1 1 200px; }
  .bar { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 12px; align-items: center; }

  /* ---- buttons: one filled main action, everything else a plain text button ---- */
  button {
    font: inherit; font-size: 14px; font-weight: 500; letter-spacing: .1px; line-height: 20px;
    padding: 8px 16px; min-height: 36px; border-radius: var(--ha-button-border-radius, 18px);
    cursor: pointer; border: none;
    background: var(--primary-color, #03a9f4); color: var(--text-primary-color, #fff);
  }
  button:hover:not([disabled]) { filter: brightness(1.06); }
  button.ghost { background: transparent; color: var(--primary-color, #03a9f4); }
  button.ghost:hover:not([disabled]) { background: rgba(var(--rgb-primary-color, 3,169,244), .08); filter: none; }
  /* Red and filled only where the destructive step is confirmed — inside a dialog. On the
     page a destructive entry point is a red text button: findable, not shouting. */
  button.danger { background: var(--error-color, #db4437); color: #fff; }
  button.ghost.danger { background: transparent; color: var(--error-color, #db4437); }
  button.ghost.danger:hover:not([disabled]) { background: rgba(var(--rgb-error-color, 219,68,55), .08); }
  button.sm { padding: 4px 12px; min-height: 30px; font-size: 13px; }
  button[disabled] { opacity: 0.45; cursor: not-allowed; filter: none; }
  button.icon.danger { background: transparent; color: var(--secondary-text-color); }
  button.icon.danger:hover:not([disabled]) { color: var(--error-color, #db4437); }
  .ic-sm .ic { width: 20px; height: 20px; }

  /* The one main action of the Users tab, where Home Assistant's own list pages put it. */
  .fab { position: fixed; right: 24px; bottom: calc(24px + env(safe-area-inset-bottom, 0px)); z-index: 5;
         display: inline-flex; align-items: center; gap: 8px; height: 56px; padding: 0 20px 0 16px;
         border-radius: 16px; box-shadow: 0 3px 8px rgba(0,0,0,.25); }
  .fab .ic { width: 24px; height: 24px; }
  @media (max-width: 600px) { .fab { right: 16px; bottom: calc(16px + env(safe-area-inset-bottom, 0px)); } }

  /* Rows of the Maintenance tab: a label and its status on the left, actions on the right. */
  .line { display: flex; align-items: center; gap: 12px; padding: 10px 0; flex-wrap: wrap;
          border-top: 1px solid var(--divider-color, #e0e0e0); }
  .line:first-of-type { border-top: none; }
  .line > .grow { flex: 1 1 240px; min-width: 0; }
  .line .title { font-weight: 500; overflow-wrap: anywhere; }
  .stat { font-size: 0.85rem; color: var(--secondary-text-color); }
  a.textlink { color: var(--primary-color, #03a9f4); text-decoration: none; font-size: 14px; font-weight: 500; }
  a.textlink:hover { text-decoration: underline; }
  .foot { text-align: center; color: var(--secondary-text-color); font-size: 0.8rem; margin: 8px 0 0; }

  .item { border: 1px solid var(--divider-color, #e0e0e0); border-radius: 8px; padding: 8px 8px 8px 12px; margin-bottom: 8px; }
  /* The name side shrinks and wraps its badges; the row's own buttons stay on the right
     instead of dropping onto a line of their own on a phone. */
  .item .top { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
  .item .top > .who { flex: 1 1 auto; }
  .name { font-weight: 500; }
  .who { display: flex; align-items: flex-start; gap: 8px; min-width: 0; }
  .count { color: var(--secondary-text-color); font-size: 0.8rem; margin-left: 8px; white-space: nowrap; }
  button.fold { background: transparent; color: var(--primary-text-color); padding: 4px; line-height: 0; }
  button.fold:hover { background: var(--secondary-background-color, rgba(0,0,0,.06)); }
  button.fold svg { width: 16px; height: 16px; transition: transform .15s; }
  button.fold[aria-expanded="true"] svg { transform: rotate(90deg); }
  .fingers[hidden] { display: none; }
  .person { color: var(--secondary-text-color); font-size: 0.8rem; }
  .finger { display: flex; justify-content: space-between; align-items: center; gap: 8px;
            padding: 6px 0; border-top: 1px solid var(--divider-color, #e0e0e0); margin-top: 8px; flex-wrap: wrap; }
  .apid { color: var(--secondary-text-color); font-size: 0.72rem; font-family: monospace; word-break: break-all; }
  .badge { font-size: 0.7rem; padding: 2px 8px; border-radius: 999px; margin-left: 8px; white-space: nowrap; }
  .badge.ok { background: rgba(76,175,80,.16); color: var(--success-color, #4caf50); }
  .badge.warn { background: rgba(255,152,0,.16); color: var(--warning-color, #ff9800); }
  .hint { color: var(--secondary-text-color); font-size: 0.8rem; margin: 8px 0 0; line-height: 1.45; }
  /* Shaped like Home Assistant's ha-alert: a tinted box, a coloured icon, text in the
     normal text colour — coloured text on a tint of the same colour is hard to read. */
  .msg { margin-top: 12px; font-size: 0.88rem; line-height: 1.45; padding: 10px 12px 10px 44px;
         border-radius: var(--ha-border-radius-md, 8px); display: none; position: relative;
         color: var(--primary-text-color); --tint: 3,169,244; --tone: var(--info-color, #039be5);
         background: rgba(var(--tint), .12); }
  .msg::before { content: ""; position: absolute; left: 12px; top: 10px; width: 20px; height: 20px;
                 background: var(--tone); -webkit-mask: ${ALERT_WARN} center / contain no-repeat;
                 mask: ${ALERT_WARN} center / contain no-repeat; }
  .msg.show { display: block; }
  .msg.err { --tint: var(--rgb-error-color, 219,68,55); --tone: var(--error-color, #db4437); }
  .msg.err::before { -webkit-mask-image: ${ALERT_ERR}; mask-image: ${ALERT_ERR}; }
  .msg.ok { --tint: var(--rgb-success-color, 67,160,71); --tone: var(--success-color, #43a047); }
  .msg.ok::before { -webkit-mask-image: ${ALERT_OK}; mask-image: ${ALERT_OK}; }
  .msg.warn { --tint: var(--rgb-warning-color, 255,166,0); --tone: var(--warning-color, #ffa600); }
  .msg .bar { margin-top: 8px; }
  .content > .msg.show { margin-top: 0; margin-bottom: 16px; }
  .progress { font-size: 0.95rem; margin: 8px 0; }
  .muted { color: var(--secondary-text-color); }
  .empty { color: var(--secondary-text-color); font-size: 0.88rem; }

  /* Modal, matching the device's own admin page. Fixed rather than inline because the
     choice being made is about the scanner, not about the list behind it: an inline
     block pushes the page around and reads as one more section to scroll past.
     position:fixed inside a shadow root still resolves against the viewport — nothing
     up the tree sets transform/filter/perspective, which are what would turn an
     ancestor into the containing block instead. */
  .modal { position: fixed; inset: 0; background: rgba(0,0,0,.5); z-index: 10;
           display: flex; align-items: center; justify-content: center; padding: 16px; }
  .modal-box {
    background: var(--card-background-color, #fff);
    border-radius: var(--ha-card-border-radius, 12px);
    box-shadow: 0 18px 48px rgba(0,0,0,.45);
    padding: 20px; width: 100%; max-width: 420px; max-height: 90vh; overflow: auto;
    color: var(--primary-text-color);
  }
  .modal-box h2 { margin-top: 0; }
  /* The card the modal grew out of keeps its own margins; inside the box the first
     label would otherwise push the title away from it. */
  .modal-box label:first-of-type { margin-top: 0; }
  /* A per-item job report does not fit in a 420px box. */
  .modal-box.wide { max-width: 640px; }

  /* Inputs the panel never had before the storage view: a passphrase, a typed
     confirmation, a file to restore. */
  input[type=password] {
    width: 100%; box-sizing: border-box; padding: 8px 10px; font-size: 0.95rem;
    color: var(--primary-text-color); background: var(--secondary-background-color, #f5f5f5);
    border: 1px solid var(--divider-color, #e0e0e0); border-radius: 6px;
  }
  input[type=file] { width: 100%; box-sizing: border-box; font: inherit; font-size: 0.9rem; }
  .check { display: flex; gap: 8px; align-items: center; font-size: 0.85rem; margin: 12px 0 0; }

  /* The presence matrix. One chip per configured scanner: the row is the finger,
     the chips are the sensors. Colour is never the only signal — every chip carries
     a word — and the two states that must not be mistaken for each other (unknown,
     blocked) also differ in border. */
  .fname { flex: 1 1 200px; min-width: 0; }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; justify-content: flex-end; }
  .chip { display: inline-flex; align-items: center; gap: 6px; max-width: 100%;
          font-size: 0.7rem; padding: 2px 8px; border-radius: 999px; white-space: nowrap;
          border: 1px solid transparent; }
  .chip-n { overflow: hidden; text-overflow: ellipsis; max-width: 18ch; }
  .chip-s { font-weight: 600; }
  .chip.ok      { background: rgba(76,175,80,.16); color: var(--success-color, #4caf50); }
  .chip.missing { background: rgba(255,152,0,.16); color: var(--warning-color, #ff9800); }
  .chip.extra   { background: rgba(3,169,244,.16); color: var(--info-color, #03a9f4); }
  .chip.unknown { background: var(--secondary-background-color, #f5f5f5);
                  color: var(--secondary-text-color); border-color: var(--divider-color, #e0e0e0); }
  .chip.blocked { background: rgba(219,68,55,.10); color: var(--error-color, #db4437);
                  border-color: rgba(219,68,55,.35); border-style: dashed; }
  .legend .chip { margin: 0 2px; }
  @media (max-width: 600px) { .chips { justify-content: flex-start; } }

  /* Storage mode used to be tinted (a stripe on every card, a banner card, a tag) so the
     DATABASE could not be mistaken for a scanner. The tabs and the URL now say where you
     are: the database is the Users and Maintenance tabs, a scanner is a subpage with a
     back arrow and that scanner's name in the top bar. */
  .legend { font-size: 0.75rem; }

  .joblist { max-height: 40vh; overflow: auto; margin-top: 8px; }
  .track { height: 6px; border-radius: 999px; background: var(--divider-color, #e0e0e0);
           overflow: hidden; margin: 8px 0; }
  .track-fill { height: 100%; background: var(--primary-color, #03a9f4); transition: width .2s; }

  /* A live region has to persist to be announced, and _render() replaces the whole
     body every time — so this one lives OUTSIDE it, as a sibling. */
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden;
             clip: rect(0 0 0 0); white-space: nowrap; }

  /* The selected scanner's own page. Full width, unlike the cards: the backend's page
     has its own layout and margins. It takes whatever height the top bar leaves. */
  .frame { flex: 1 1 auto; display: flex; padding: 16px; min-height: 420px; box-sizing: border-box; }
  .frame iframe { display: block; flex: 1 1 auto; width: 100%; min-height: 400px;
                  border: 0; border-radius: var(--ha-card-border-radius, 12px);
                  background: var(--card-background-color, #fff); }
  @media (max-width: 600px) { .frame { padding: 8px; } }
  a.btnlink { display: inline-block; padding: 8px 16px; border-radius: var(--ha-button-border-radius, 18px);
              text-decoration: none; font-size: 14px; font-weight: 500; }
  a.btnlink.ghost { color: var(--primary-color, #03a9f4); }
`;

function esc(value) {
  return String(value == null ? "" : value).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

/* An APID is a UUID nobody reads in full. Show enough to match against the
   device's own page, which prints it the same way. */
function shortApid(apid) {
  const text = String(apid || "");
  return text.length > 16 ? `${text.slice(0, 8)}…${text.slice(-4)}` : text;
}

/* The arrow that folds a user's finger rows away (both user lists). `key` is the entry in
   _openUsers; the rows themselves sit in the item's .fingers block. */
const FOLD_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3l5 5-5 5" fill="none" ' +
  'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function foldButton(key, open) {
  return `<button class="fold" type="button" data-fold="${esc(key)}" aria-expanded="${open}"
      title="${open ? "Hide" : "Show"} fingers">${FOLD_SVG}</button>`;
}

function fingerCount(n) {
  return `<span class="count">${n} finger${n === 1 ? "" : "s"}</span>`;
}

/* The backend tags each finger with the serial of the scanner it was enrolled on. One tagged
   with another serial is history: an APID only means something on the scanner that issued
   it, so such a finger is shown apart and never counted as missing, as a taken slot, or as
   something to delete from this scanner. Untagged fingers and an unknown serial count as
   active — nothing is hidden on a guess. */
function isOtherScanner(finger, serial) {
  return Boolean(serial && finger && finger.scanner && finger.scanner !== serial);
}

/* "…0002": enough to tell two scanners apart without printing the whole serial. */
function scannerTail(serial) {
  const text = String(serial || "");
  return text.length > 6 ? `…${text.slice(-6)}` : text;
}

/* Clip BEFORE escaping, never after. Cutting an escaped string can slice
   "&quot;" into "&quot" — which a browser still resolves to a quote inside an
   attribute value, which is an injection. A restored backup file is untrusted
   input and its usernames land in title= and aria-label=, so this matters. */
function clip(value, max = MAX_TEXT) {
  const text = String(value == null ? "" : value);
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function safe(value, max = MAX_TEXT) {
  return esc(clip(value, max));
}

/* Base64 in chunks: btoa(String.fromCharCode(...bytes)) blows the argument limit
   somewhere around 100k, and a template blob alone is 14 kB. */
function bytesToB64(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    out += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(out);
}

function b64ToBytes(text) {
  const raw = atob(text);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

function humanBytes(count) {
  const n = Number(count) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} kB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/* How old the scanner comparison is. The matrix is only ever as good as its last
   read, and the backing poll is five minutes apart — so showing that picture with
   no age on it is how a fingerprint deleted from a door keeps looking present. */
function ago(epochSeconds) {
  if (!epochSeconds) return "not yet";
  const delta = Math.max(0, Math.round(Date.now() / 1000 - Number(epochSeconds)));
  if (delta < 10) return "just now";
  if (delta < 90) return `${delta} seconds ago`;
  const minutes = Math.round(delta / 60);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.round(minutes / 60);
  return `${hours} hour${hours === 1 ? "" : "s"} ago`;
}

class EkeyPanel extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._hass = null;
    this._entryId = null;
    this._scanners = [];
    this._persons = [];
    this._data = null;         // users/get result for the selected scanner
    this._enroll = null;       // live enrollment status
    this._enrollOpen = false;  // the picker dialog is showing
    this._enrollUser = null;   // user_id chosen in the picker
    this._enrollStarting = false;  // the start request is in flight
    this._editing = null;      // user_id being edited
    /* Users whose finger rows are unfolded, as "<list>:<user>" — folded is the default, so a
       site with many users lists one line each. Survives _render(), not a reload. */
    this._openUsers = new Set();
    this._message = null;      // { text, kind }
    this._loading = false;
    this._unsub = null;
    this._generation = 0;      // bumped by _teardown; see _subscribe
    this._refreshing = false;  // a "go and ask the scanners" read is in flight
    this._booted = false;

    /* Which view is showing. `_entryId` keeps naming a real scanner in both modes —
       see STORAGE_ID for why the sentinel must not go anywhere near the backend. */
    this._mode = "scanner";       // "scanner" | "storage"
    /* storage/get's reply. Kept OUT of `_data`: every existing render function and
       every existing test reads `_data` with the users/get shape, and putting a
       different shape there would silently reinterpret `missing` and `unassigned`. */
    this._storage = null;
    this._dialog = null;          // { kind, …, busy } — at most one open
    this._job = null;             // live or last-finished job status
    this._stale = false;          // a change arrived while a dialog was open
    this._formCache = {};         // id -> { value, start, end }
    this._lastDialogKey = null;   // so focus is taken once, not every render
    this._live = null;            // the persistent aria-live node

    /* In scanner mode the panel shows the scanner's OWN page — the add-on through
       ingress, a device or remote daemon by its URL — in place of a sidebar entry per
       backend. "users" is Home Assistant's side of the same scanner: linking users to
       persons, which no backend page can do. */
    this._scannerView = "page";   // "page" | "users"
    this._page = null;            // { entryId, url, external, loading, error }
    this._frameSrc = "";          // what the iframe was last pointed at
    this._ingressTimer = null;    // keeps the ingress session cookie valid
    this._ingressSession = null;

    /* Which tab the database side shows. Both read the same storage/get reply, so
       switching between them is a re-render, not a reload. */
    this._tab = "users";          // "users" | "maintenance"
    this._route = null;           // Home Assistant's { prefix, path } for this panel
    this._routePath = "";         // the path part, as last applied
    this._ready = false;          // the scanner list has been read; routes can resolve
    this._narrow = false;         // Home Assistant hides the sidebar: show ☰
  }

  /* Home Assistant sets `route` on a panel whenever its URL changes — including the
     changes this panel makes itself through _navigate. Only a different path counts:
     the same object is re-assigned on unrelated renders. */
  set route(route) {
    this._route = route || null;
    const path = (route && route.path) || "";
    if (path === this._routePath) return;
    this._routePath = path;
    if (this._ready) this._applyRoute();
  }

  get route() {
    return this._route;
  }

  set narrow(value) {
    const next = !!value;
    if (next === this._narrow) return;
    this._narrow = next;
    if (this._body) this._render();
  }

  get narrow() {
    return this._narrow;
  }

  /* HA assigns this on every render of the panel, so it must stay cheap: only
     the first assignment bootstraps. */
  set hass(hass) {
    const docked = this._hass && this._hass.dockedSidebar;
    this._hass = hass;
    if (!this._booted && hass) {
      this._booted = true;
      this._boot();
      return;
    }
    /* The ☰ button follows the sidebar setting ("always hidden"), which arrives here. */
    if (hass && hass.dockedSidebar !== docked && this._body) this._render();
  }

  get hass() {
    return this._hass;
  }

  connectedCallback() {
    this._renderShell();
    /* On document, not on the panel: a modal that has taken over the screen should
       answer Escape wherever the focus happens to be, and a shadow root only receives
       the key event when something inside it is focused. Registered once here and
       removed on disconnect, so navigating away from the panel does not leave a
       listener behind that still holds this element alive. */
    document.addEventListener("keydown", this._onKeyDown);
  }

  disconnectedCallback() {
    document.removeEventListener("keydown", this._onKeyDown);
    this._teardown();
    this._stopIngress();
  }

  /* Escape closes the picker, and deliberately does NOT abandon a live enrolment: the
     scanner is mid-session and waiting for a finger, so leaving it needs the button that
     says so. Bound in the constructor because add/removeEventListener must be handed the
     same function object. */
  _onKeyDown = (ev) => {
    if (ev.key !== "Escape") return;
    /* One document-level listener for the whole panel — adding a second for the
       storage dialogs is how a panel ends up outliving its page. */
    if (this._dialog || this._job) {
      this._closeDialog();
      return;
    }
    this._closeEnroll();
  };

  /* Ignored while a start request is in flight or an enrolment is live: the scanner is
     mid-session and waiting for a finger, so leaving it needs the button that says so. */
  _closeEnroll() {
    if (!this._enrollOpen || this._enrollStarting) return;
    if (this._enroll && !this._enroll.done) return;
    this._enrollOpen = false;
    this._render();
  }

  _teardown() {
    /* Bumped on every teardown so a subscribe still in flight can tell that the view
       it belongs to is gone — see _subscribe. */
    this._generation += 1;
    if (this._unsub) {
      const unsub = this._unsub;
      this._unsub = null;
      Promise.resolve(unsub).then((fn) => { if (typeof fn === "function") fn(); }).catch(() => {});
    }
  }

  // ------------------------------------------------------------------ plumbing

  async _ws(message) {
    return this._hass.callWS(message);
  }

  // ---------------------------------------------------------- the scanner page

  /* Resolve where the selected scanner's own page is and point the frame at it.
     Guarded by entry id throughout: switching scanners while the Supervisor is still
     answering must not land the previous scanner's page under the new title. */
  async _openPage() {
    this._stopIngress();
    const scanner = this._scanners.find((s) => s.entry_id === this._entryId);
    if (!scanner) {
      this._page = null;
      return;
    }
    const id = scanner.entry_id;
    const fresh = () => this._page && this._page.entryId === id;
    this._page = { entryId: id, url: "", external: "", loading: true, error: "" };
    this._render();

    /* The token rides in the URL FRAGMENT: a fragment is never sent to the server, so
       it stays out of request lines and access logs. The page moves it into its own
       sessionStorage and strips it from the address bar (log.html). */
    const direct = scanner.page_url
      ? scanner.page_url + (scanner.page_token
        ? `#token=${encodeURIComponent(scanner.page_token)}` : "")
      : "";
    try {
      let url;
      if (scanner.page_addon) {
        url = await this._ingressUrl();
      } else if (!direct) {
        throw new Error("This scanner has no address to open.");
      } else if (window.location.protocol === "https:" && direct.startsWith("http:")) {
        throw new Error("Home Assistant is served over HTTPS and this scanner over plain " +
          "HTTP, so the browser refuses to show it inside this page.");
      } else {
        url = direct;
      }
      if (!fresh()) return;
      this._page = { entryId: id, url, external: direct, loading: false, error: "" };
    } catch (err) {
      if (!fresh()) return;
      this._page = {
        entryId: id, url: "", external: direct, loading: false,
        error: (err && err.message) || String(err),
      };
    }
    this._render();
  }

  /* The add-on is framed through Supervisor ingress — the same mechanism as its
     sidebar entry, which this replaces. Ingress needs an `ingress_session` cookie on
     /api/hassio_ingress/, minted by the Supervisor and kept alive by validating it
     regularly; that is exactly what Home Assistant's own ingress view does. */
  async _ingressUrl() {
    const sup = (endpoint, method, data) =>
      this._ws(Object.assign({ type: "supervisor/api", endpoint, method }, data ? { data } : {}));
    let list;
    try {
      list = await sup("/addons", "get");
    } catch (err) {
      throw new Error("This scanner is a daemon at 127.0.0.1, and there is no Supervisor " +
        "to show an add-on through. 127.0.0.1 in a browser means the browser's own " +
        "computer, so the page cannot be opened from here. Start the daemon with " +
        "-b 0.0.0.0 and set this entry's host to the machine's network address.");
    }
    /* More than one can be installed: the store's and a local build of the same add-on
       (a developer's test instance). Only one runs, since both need port 8080 and the
       scanner, so frame the running one; the first match only decides which stopped one
       the error below names. */
    const candidates = ((list && list.addons) || []).filter((a) =>
      a.slug === "ekey_ha_daemon" || String(a.slug || "").endsWith("_ekey_ha_daemon"));
    const addon = candidates.find((a) => a.state === "started") || candidates[0];
    if (!addon) {
      throw new Error("This scanner is a daemon at 127.0.0.1, but the ekey module Daemon " +
        "add-on is not installed, so it is a daemon running on this machine directly. " +
        "127.0.0.1 in a browser means the browser's own computer, so its page cannot be " +
        "opened from here. Start the daemon with -b 0.0.0.0 and set this entry's host to " +
        "the machine's network address.");
    }
    const info = await sup(`/addons/${addon.slug}/info`, "get");
    if (!info || !info.ingress_url) {
      throw new Error("The ekey module Daemon add-on does not offer a web page (ingress).");
    }
    if (info.state !== "started") {
      throw new Error("The ekey module Daemon add-on is not running. Start it under " +
        "Settings → Add-ons.");
    }
    const created = await sup("/ingress/session", "post");
    this._setIngressSession(created && created.session);
    this._ingressTimer = setInterval(async () => {
      try {
        await sup("/ingress/validate_session", "post", { session: this._ingressSession });
      } catch (err) {
        try {
          const again = await sup("/ingress/session", "post");
          this._setIngressSession(again && again.session);
        } catch (err2) {
          /* The frame shows the Supervisor's own error on its next request; nothing
             useful to add over it. */
        }
      }
    }, 60000);
    return info.ingress_url;
  }

  _setIngressSession(session) {
    if (!session) throw new Error("The Supervisor did not open an ingress session.");
    this._ingressSession = session;
    document.cookie = `ingress_session=${session};path=/api/hassio_ingress/;SameSite=Strict` +
      (window.location.protocol === "https:" ? ";Secure" : "");
  }

  _stopIngress() {
    if (this._ingressTimer) {
      clearInterval(this._ingressTimer);
      this._ingressTimer = null;
    }
  }

  _pageShown() {
    return this._mode === "scanner" && this._scannerView === "page" &&
      !!this._scanners.length;
  }

  /* The frame is a sibling of the re-rendered body, never inside it: _render()
     replaces body.innerHTML on every event, and an iframe inside it would reload
     the scanner page — logging it out and losing whatever was typed — each time. */
  _syncFrame() {
    if (!this._frameBox) return;
    const page = this._page;
    const url = this._pageShown() && page && page.entryId === this._entryId ? page.url : "";
    this._frameBox.style.display = url ? "" : "none";
    if (url !== this._frameSrc) {
      this._frameSrc = url;
      this._frame.src = url || "about:blank";
    }
  }

  _renderPageStatus() {
    const page = this._page;
    if (!page || page.loading) {
      return '<div class="card"><p class="empty">Opening the scanner page…</p></div>';
    }
    const link = page.external
      ? `<div class="bar"><a class="ghost btnlink" href="${esc(page.external)}" target="_blank"
           rel="noopener noreferrer">Open in a new tab</a></div>`
      : "";
    if (page.error) {
      return `<div class="card"><h2>The scanner page cannot be shown here</h2>
          <p class="hint">${esc(page.error)}</p>${link}</div>`;
    }
    /* Over a working frame the new-tab link is an icon in the top bar (_renderToolbar),
       so the frame starts right under it. */
    return "";
  }

  _say(text, kind) {
    this._message = text ? { text, kind: kind || "ok" } : null;
    this._render();
  }

  // ---------------------------------------------------------------- navigation

  /* The panel's own base path, as Home Assistant reports it. "/ekey" is the
     registered url path (PANEL_URL_PATH) and only a fallback. */
  _prefix() {
    return (this._route && this._route.prefix) || "/ekey";
  }

  /* Exactly what Home Assistant's own navigate() does: change the address, then tell
     the frontend's router, which hands the panel its new `route`. The view is applied
     here as well rather than waiting for that round trip, so the panel does not depend
     on the router's timing — the route setter then sees an unchanged path and stops. */
  _navigate(path, { replace = false } = {}) {
    const url = `${this._prefix()}${path}`;
    try {
      if (replace) window.history.replaceState(null, "", url);
      else window.history.pushState(null, "", url);
      window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace } }));
    } catch (err) {
      /* No history (a test, an embedded view): the view still changes below. */
    }
    this._routePath = path;
    if (this._ready) this._applyRoute();
  }

  /* Somewhere else in Home Assistant — the integration's settings page, say. */
  _navigateAway(url) {
    try {
      window.history.pushState(null, "", url);
      window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
    } catch (err) {
      window.location.href = url;
    }
  }

  /* The URL decides the view. Checked against the live scanner list, never trusted:
     a bookmarked scanner that has since been removed lands on Maintenance, where the
     scanners that DO exist are listed, rather than on a page about something gone. */
  _applyRoute() {
    const route = parseRoute(this._routePath);
    if (!this._scanners.length) {
      /* Nothing to show but the "no scanner" card, whatever the URL says. */
      this._render();
      return;
    }
    if (route.view === "users" || route.view === "maintenance") {
      this._tab = route.view;
      if (this._mode !== "storage") {
        this._selectMode(STORAGE_ID);
      } else {
        this._render();
      }
      return;
    }
    if (!this._scanners.some((s) => s.entry_id === route.entryId)) {
      this._navigate("/maintenance", { replace: true });
      return;
    }
    const view = route.view === "scannerUsers" ? "users" : "page";
    if (this._mode === "scanner" && this._entryId === route.entryId) {
      /* Same scanner, other face: the users list and the page are already loaded. */
      this._scannerView = view;
      this._render();
      return;
    }
    this._scannerView = view;
    this._selectMode(route.entryId);
  }

  /* The one way into either side. The dropdown and the "Open fingerprint storage"
     button used to do this separately and cleared different things — the button left
     an open dialog, a half-finished edit and the picker's own state on screen under
     the other view's title. Now only _applyRoute calls it, for the same reason. */
  async _selectMode(value) {
    this._mode = value === STORAGE_ID ? "storage" : "scanner";
    /* Only a real scanner is ever stored: the sentinel must not reach the backend —
       see STORAGE_ID. Keeping the last scanner selected also means switching back
       needs no extra round trip. */
    if (this._mode === "scanner" && value) this._entryId = value;
    this._editing = null;
    this._enrollOpen = false;
    this._enroll = null;
    this._dialog = null;
    this._message = null;
    this._formCache = {};
    /* Dropped rather than left standing. Both are about to be re-read, and showing
       the previous scanner's users — or the previous database snapshot — under the
       new title for the length of a round trip does not read as stale, it reads as
       that scanner's data. The empty card says "reading" and means it. */
    this._data = null;
    this._storage = null;
    if (this._mode === "scanner") this._openPage();
    else this._stopIngress();
    await this._subscribe();
    /* Opening a view is a question about the scanners, so ask them. Especially the
       storage view, whose entire content is a comparison between them. */
    await this._load({ refresh: true });
  }

  /* Refresh means "go and ask the scanners", not "re-render what we already had".
     It used to re-read Home Assistant's cached snapshot, which the five-minute poll
     fills — so pressing it produced an identical page and looked like a dead
     button, and the matrix kept showing a fingerprint on a door it had been
     deleted from. */
  async _refresh() {
    if (this._refreshing) return;
    this._refreshing = true;
    this._message = null;
    this._render();
    try {
      await this._load({ refresh: true });
    } finally {
      this._refreshing = false;
      this._render();
    }
  }

  async _boot() {
    this._renderShell();
    try {
      const [scanners, persons] = await Promise.all([
        this._ws({ type: "ekey_ha_app/scanners" }),
        this._ws({ type: "ekey_ha_app/persons" }),
      ]);
      this._scanners = (scanners && scanners.scanners) || [];
      this._persons = (persons && persons.persons) || [];
      const loaded = this._scanners.find((s) => s.loaded);
      this._entryId = (loaded || this._scanners[0] || {}).entry_id || null;
    } catch (err) {
      this._say(`Could not read the scanner list: ${err.message || err}`, "err");
      return;
    }
    this._ready = true;
    /* The URL picks the first view. Without scanners there is only the "no scanner"
       card, and scanner mode is what renders it. */
    const route = parseRoute(this._routePath);
    if (this._scanners.length) {
      const known = route.entryId && this._scanners.some((s) => s.entry_id === route.entryId);
      if (known) {
        this._mode = "scanner";
        this._entryId = route.entryId;
        this._scannerView = route.view === "scannerUsers" ? "users" : "page";
        this._openPage();
      } else {
        this._mode = "storage";
        this._tab = route.view === "maintenance" ? "maintenance" : "users";
        if (route.entryId) this._navigate("/maintenance", { replace: true });
      }
    }
    await this._subscribe();
    await this._load({ refresh: true });
  }

  async _subscribe() {
    this._teardown();
    if (this._mode !== "storage" && !this._entryId) return;
    /* Storage mode subscribes with NO entry_id: any scanner's user list is a
       column of the matrix, so a change on any of them is a change to this view.
       Scanner mode stays scoped, as before. Job events carry entry_id: null,
       which the server-side filter lets through either way. */
    const message = { type: "ekey_ha_app/subscribe" };
    if (this._mode !== "storage") message.entry_id = this._entryId;
    const generation = this._generation;
    let unsub;
    try {
      /* Awaited, not just assigned. subscribeMessage returns a PROMISE: assigning it
         put a rejection nobody was holding into the console as an unhandled rejection
         and left the message below unreachable, so a refused subscription looked like
         a browser fault instead of the plain warning it is. */
      unsub = await this._hass.connection.subscribeMessage(
        (msg) => this._onEvent(msg),
        message,
      );
    } catch (err) {
      // Live updates are a convenience; the panel still works by reloading.
      this._say(
        "Live updates are unavailable — the list will refresh when you act on it.",
        "warn",
      );
      return;
    }
    if (generation !== this._generation) {
      /* Switched scanner, or left the page, while this was in flight: this subscription
         belongs to a view that is gone. Dropping the handle would leak it for the life
         of the connection. */
      if (typeof unsub === "function") unsub();
      return;
    }
    this._unsub = unsub;
  }

  _onEvent(msg) {
    const type = msg && msg.event_type;
    const data = (msg && msg.data) || {};
    if (type === "ekey_enroll_progress") {
      this._enroll = data;
      if (data.done) {
        this._say(data.message, data.ok ? "ok" : "err");
        this._load();
        return;
      }
      this._render();
      return;
    }
    if (type === "ekey_storage_job") {
      this._job = data;
      if (data.done) {
        this._say(data.message, data.ok ? "ok" : "warn");
        this._announce(data.message);
        /* The database changed, so the matrix has to be re-read — and re-read from
           the scanners, because a job that just wrote to them is the moment the
           matrix most has to be true. The job dialog stays open on its report;
           closing it is the operator's move. */
        this._load({ refresh: true });
        return;
      }
      this._announce(data.message);
      this._render();
      return;
    }
    if (type === "ekey_users_changed" || type === "ekey_storage_changed") {
      /* Deferred, not dropped. A reload re-renders, and a re-render replaces the
         whole body — which would wipe a passphrase somebody is halfway through
         typing because another tab (or the five-minute poll) fired an event. */
      if (this._dialog || (this._job && !this._job.done)) {
        this._stale = true;
        return;
      }
      this._load();
      return;
    }
    if (type === "ekey_connection_lost") {
      this._say("The scanner connection was lost. Retrying…", "warn");
    }
  }

  /* Announced to a screen reader without touching the page. The node lives outside
     `_body` because a live region has to persist to be read out at all. */
  _announce(text) {
    if (this._live && text) this._live.textContent = String(text);
  }

  /* A two-line dispatcher, so every existing caller — _onEvent, the Refresh
     button, every action — keeps working unchanged and picks up the right source. */
  /* `options.refresh` asks the scanners themselves instead of re-reading Home
     Assistant's snapshot of them. Set when the view is opened, when Refresh is
     pressed, and after a job — never on the reloads an event triggers, or a burst
     of events would become a burst of RS-485 round trips. */
  async _load(options) {
    return this._mode === "storage"
      ? this._loadStorage(options)
      : this._loadScanner(options);
  }

  async _loadScanner(options) {
    if (!this._entryId) {
      this._data = null;
      this._render();
      return;
    }
    this._loading = true;
    this._render();
    try {
      this._data = await this._ws({
        type: "ekey_ha_app/users/get",
        entry_id: this._entryId,
        refresh: !!(options && options.refresh),
      });
      this._enroll = this._data.enroll || null;
    } catch (err) {
      this._data = null;
      this._say(`Could not read users: ${err.message || err}`, "err");
    }
    this._loading = false;
    this._render();
  }

  async _loadStorage(options) {
    this._loading = true;
    this._render();
    try {
      this._storage = await this._ws({
        type: "ekey_ha_app/storage/get",
        refresh: !!(options && options.refresh),
      });
      /* A job that is STILL RUNNING is adopted, rather than leaving a minutes-long
         operation invisible to a page that just loaded. A finished one is not:
         `storage/get` also returns the last completed job, and taking that opened
         its report as a modal on every reload — on each press of Refresh, and again
         on the reload that follows closing it. It is shown as a line in the tools
         card instead, where it can be read and ignored. */
      if (this._storage.job && !this._storage.job.done && !this._job) {
        this._job = this._storage.job;
      }
    } catch (err) {
      this._storage = null;
      this._say(`Could not read the fingerprint database: ${err.message || err}`, "err");
    }
    this._loading = false;
    this._render();
  }

  // -------------------------------------------------------------------- render

  _renderShell() {
    if (this.shadowRoot.childElementCount) return;
    const style = document.createElement("style");
    style.textContent = STYLE;
    const body = document.createElement("div");
    body.className = "shell";
    /* A sibling of `body`, not a child: _render() replaces body.innerHTML wholesale
       and a live region that gets replaced is never announced. */
    const live = document.createElement("div");
    live.className = "sr-only";
    if (live.setAttribute) {
      live.setAttribute("role", "status");
      live.setAttribute("aria-live", "polite");
    }
    const frameBox = document.createElement("div");
    frameBox.className = "frame";
    frameBox.style.display = "none";
    const frame = document.createElement("iframe");
    if (frame.setAttribute) frame.setAttribute("title", "Scanner page");
    frameBox.append(frame);
    this.shadowRoot.append(style, body, frameBox, live);
    this._body = body;
    this._frameBox = frameBox;
    this._frame = frame;
    this._live = live;
    this._render();
  }

  _render() {
    if (!this._body) return;
    const parts = [];

    const scanner = this._scanners.find((s) => s.entry_id === this._entryId);
    let modal = "";
    let fab = "";
    if (!this._scanners.length) {
      parts.push(`<div class="card"><p class="empty">${this._ready
        ? `No ekey scanner is configured yet. Add one under
           <a class="textlink" href="/config/integrations/dashboard"
              data-nav-away="/config/integrations/dashboard">Settings → Devices &amp; services</a>.`
        : "Loading…"}</p></div>`);
    } else if (this._mode === "storage") {
      /* Before the not-loaded and no-app-layer branches on purpose: those describe
         the last-selected SCANNER, and letting either of them win would replace the
         database view with a card about something else entirely. */
      if (this._storage) {
        if (this._tab === "maintenance") {
          parts.push(this._renderScannersCard());
          parts.push(this._renderStorageTools());
          parts.push(this._renderStorageExtras());
          parts.push(this._renderCleanCard());
          parts.push(this._renderFooter());
        } else {
          parts.push(this._renderStorageUsers());
        }
      } else if (this._loading) {
        parts.push('<div class="card"><p class="empty">Reading the database…</p></div>');
      }
      /* The Users tab's one main action, where Home Assistant's own list pages keep
         theirs. Shown while the database is still being read, too: enrolling does not
         need the list on screen. */
      if (this._tab === "users") fab = this._renderFab();
      modal = this._renderStorageModal();
    } else if (this._pageShown()) {
      /* Before the not-loaded branch: a backend Home Assistant failed to load is often
         still serving its page, and that page is where its problem is explained. */
      parts.push(this._renderPageStatus());
    } else if (scanner && !scanner.loaded) {
      /* The serial port is named here on purpose: a wrong port is one of the two reasons
         a backend is unreachable (the other is the host/token), and this card is where
         someone lands when it is. It says where the setting lives, since it is no longer
         on this page. */
      parts.push(`<div class="card"><p class="empty">This scanner is not loaded — it may be
        starting up or unreachable. Check its address, token and serial port under
        Settings → Devices &amp; services → ekey module → <b>Configure</b>.</p></div>`);
    } else if (this._data && this._data.app_api === false) {
      parts.push(this._renderNoAppApi(scanner));
    } else if (this._data) {
      parts.push(this._renderAddUser());
      parts.push(this._renderUsers());
      parts.push(this._renderUnassigned());
      modal = this._renderEnroll() || this._renderScannerModal();
    } else if (this._loading) {
      parts.push('<div class="card"><p class="empty">Loading…</p></div>');
    }

    /* A running job belongs to the integration, not to one view: it stays on screen
       when the dropdown changes, because losing sight of a minutes-long transfer is
       how someone starts a second one. */
    if (!modal) modal = this._renderJob();

    /* The modal carries its own copy of the message, so showing it here as well would
       print the same sentence twice, one of them behind the overlay. On the page it goes
       FIRST, under the top bar, where it is seen — not after a long list of users. */
    const message = modal ? "" : this._renderMessage();
    const page = this._pageShown();
    this._body.className = "shell";   // the same everywhere — see the note in STYLE
    this._snapshotForm();
    /* The overlay last, so it paints over the page rather than relying on z-index alone
       to beat a card that comes after it. */
    this._body.innerHTML = this._renderToolbar() +
      `<div class="content${page ? " page" : ""}">${message}${parts.join("")}</div>` +
      fab + modal;
    this._wire();
    this._restoreForm();
    this._focusDialog();
    this._syncFrame();
  }

  /* Text the operator is typing survives a re-render. Deliberately a short, named
     list rather than "every input": every SELECT is re-rendered with the right
     option already chosen, and restoring those would fight the render instead of
     helping it. */
  _snapshotForm() {
    const root = this.shadowRoot;
    this._formCache = {};
    for (const id of ["bk-pass", "bk-pass2", "rs-pass", "cl-word"]) {
      const node = root.getElementById && root.getElementById(id);
      if (node && node.value) {
        this._formCache[id] = {
          value: node.value,
          start: node.selectionStart,
          end: node.selectionEnd,
        };
      }
    }
  }

  _restoreForm() {
    const root = this.shadowRoot;
    for (const [id, saved] of Object.entries(this._formCache || {})) {
      const node = root.getElementById && root.getElementById(id);
      if (!node) continue;
      node.value = saved.value;
      /* Put the caret back too, or a re-render mid-word jumps it to the end. */
      if (saved.start != null && node.setSelectionRange) {
        try {
          node.setSelectionRange(saved.start, saved.end);
        } catch (err) {
          /* Some input types refuse selection ranges; not worth failing over. */
        }
      }
    }
  }

  /* Focus is taken when a dialog APPEARS, not on every render — a streaming job
     re-renders every few seconds, and re-focusing each time would take the caret
     away from anyone using a keyboard. */
  _focusDialog() {
    const key = `${(this._dialog || {}).kind || ""}|${(this._job || {}).job_id || ""}|${
      (this._job || {}).done ? "1" : "0"}`;
    if (key === this._lastDialogKey) return;
    this._lastDialogKey = key;
    if (!this._dialog && !this._job) return;
    const root = this.shadowRoot;
    const box = root.getElementById && (root.getElementById("dlg") || root.getElementById("job-modal"));
    if (box && box.querySelector) {
      const first = box.querySelector("input, select, button");
      if (first && first.focus) first.focus();
    }
  }

  /* A link that navigates inside the panel. A real href, so middle-click and "open in a
     new tab" work as on any Home Assistant page; a plain click is caught in _wire. */
  _navLink(path, cls, inner, extra = "") {
    return `<a class="${cls}" href="${esc(this._prefix() + path)}" data-nav="${esc(path)}"${extra}>${inner}</a>`;
  }

  _renderTabs(tabs) {
    return `<nav class="tabs" role="tablist">${tabs.map((t) => this._navLink(
      t.path, `tab${t.active ? " active" : ""}`, esc(t.label),
      ` role="tab" aria-selected="${t.active}"${t.active ? ' aria-current="page"' : ""}`)).join("")}</nav>`;
  }

  /* The top bar, shaped like a dashboard's: ☰ (only when the sidebar is hidden), the
     title, the tabs, and icon actions on the right. A scanner is a subpage: a back arrow
     instead of ☰, and that scanner's name as the title — which is what now says which
     side you are looking at, where a heading, a banner and a tint used to. */
  _renderToolbar() {
    const hass = this._hass || {};
    const menu = this._narrow || hass.dockedSidebar === "always_hidden"
      ? `<button class="icon" id="tb-menu" title="Menu" aria-label="Menu">${icon("menu")}</button>`
      : "";

    if (this._scanners.length && this._mode === "scanner") {
      const scanner = this._scanners.find((s) => s.entry_id === this._entryId) || {};
      const base = `/scanner/${encodeURIComponent(scanner.entry_id || "")}`;
      const tabs = this._renderTabs([
        { path: base, label: "Scanner page", active: this._scannerView === "page" },
        { path: `${base}/users`, label: "Users & persons", active: this._scannerView === "users" },
      ]);
      const page = this._page && this._page.entryId === this._entryId ? this._page : null;
      /* Kept even over a working frame: a certificate the browser does not trust fails
         INSIDE the frame, where this panel cannot see it — a tab of its own is where the
         browser lets you inspect and accept it. */
      const external = this._scannerView === "page" && page && page.external
        ? `<a class="icon" id="tb-external" href="${esc(page.external)}" target="_blank"
             rel="noopener noreferrer" title="Open in a new tab" aria-label="Open in a new tab"
             >${icon("openNew")}</a>`
        : "";
      return `<header class="toolbar">
          <div class="tb-row lead">
            ${this._navLink("/maintenance", "icon", icon("back"),
              ' id="tb-back" title="Back to Maintenance" aria-label="Back to Maintenance"')}
            <div class="tb-title" title="${safe(scanner.title || "")}">${
              safe(scanner.title || "ekey scanner")}</div>
            ${tabs}
            <div class="tb-spacer"></div>
            ${external}
          </div>
          <div class="tabs-row">${tabs}</div>
        </header>`;
    }

    const title = (this.panel && this.panel.title) || "ekey";
    const tabs = this._scanners.length
      ? this._renderTabs([
          { path: "/users", label: "Users", active: this._tab !== "maintenance" },
          { path: "/maintenance", label: "Maintenance", active: this._tab === "maintenance" },
        ])
      : "";
    /* Refresh means "go and ask the scanners" — see _refresh. Disabled, not hidden,
       while it runs, so the bar does not jump. */
    const busy = this._jobRunning() || this._refreshing;
    const refresh = this._scanners.length && this._mode === "storage"
      ? `<button class="icon" id="storage-refresh"${busy ? " disabled" : ""}
           title="${this._refreshing ? "Asking the scanners…" : "Refresh — ask the scanners"}"
           aria-label="${this._refreshing ? "Asking the scanners…" : "Refresh"}">${icon("refresh")}</button>`
      : "";
    return `<header class="toolbar">
        <div class="tb-row${menu ? " lead" : ""}">
          ${menu}
          <div class="tb-title">${safe(title)}</div>
          ${tabs}
          <div class="tb-spacer"></div>
          ${refresh}
        </div>
        ${tabs ? `<div class="tabs-row">${tabs}</div>` : ""}
      </header>`;
  }

  _renderFab() {
    const busy = this._jobRunning();
    return `<button class="fab" id="storage-enroll"${busy ? " disabled" : ""}
        title="Enroll a fingerprint on one scanner and copy it to the others"
        >${icon("plus")}<span>Enroll fingerprint</span></button>`;
  }

  /* Which build is actually loaded. The integration is installed by copying files onto
     a Home Assistant host, so a stale copy behaves exactly like a fix that was never
     made — this makes the difference visible without opening devtools. */
  _renderFooter() {
    const version = (this.panel && this.panel.config && this.panel.config.version) || "";
    return version ? `<p class="foot">ekey module integration ${esc(version)}</p>` : "";
  }

  _jobRunning() {
    return !!(this._job && !this._job.done);
  }

  _renderNoAppApi(scanner) {
    const caps = (this._data && this._data.capabilities) || {};
    const why = caps.source === "unavailable"
      ? "The scanner could not be reached just now, so its capabilities are unknown."
      : "This backend does not serve the app layer (<code>/app/v1</code>).";
    return `<div class="card">
        <h2>User management is not available for this scanner</h2>
        <p class="hint">${why}</p>
        <p class="hint">User records, actions and automations live on the backend. An ekey ESP32
          device provides them; the Linux daemon provides them once it has been updated to a
          version with the app layer. Until then the scanner half of this integration works
          normally — entities, events and the enrolment service are unaffected.</p>
        <div class="bar"><button class="ghost" id="reload">Check again</button></div>
      </div>`;
  }

  _renderAddUser() {
    if (this._enroll && !this._enroll.done) return "";
    return `<div class="card">
        <h2>Add user</h2>
        <div class="row">
          <div>
            <label for="new-name">Name</label>
            <input type="text" id="new-name" placeholder="e.g. Jane" autocomplete="off">
          </div>
          <div>
            <label for="new-person">Link to a Home Assistant person (optional)</label>
            ${this._personSelect("new-person", null)}
          </div>
        </div>
        <p class="hint">Linking a person is what lets automations and the logbook say who opened
          the door. One person can be linked to one user per scanner.</p>
        <div class="bar"><button id="add-user">Add user</button></div>
      </div>`;
  }

  _personSelect(id, selected) {
    const options = [`<option value="">— not linked —</option>`].concat(
      this._persons.map((p) => `<option value="${esc(p.entity_id)}"${
        p.entity_id === selected ? " selected" : ""}>${esc(p.name)}</option>`),
    );
    return `<select id="${id}">${options.join("")}</select>`;
  }

  _renderUsers() {
    const users = (this._data.users || []).slice();
    users.sort((a, b) => String(a.username || "").localeCompare(String(b.username || "")));
    const missing = new Set(this._data.missing || []);
    const busy = this._enroll && !this._enroll.done;
    const serial = this._data.scanner_serial || null;

    const rows = users.map((user) => {
      if (this._editing === user.id) return this._renderUserEditor(user);
      const fingers = (user.fingers || []).slice().sort((a, b) => (a.finger || 0) - (b.finger || 0));
      const active = fingers.filter((f) => !isOtherScanner(f, serial));
      const dormant = fingers.length - active.length;
      const person = user.ha_person
        ? `<div class="person">${esc(this._personName(user.ha_person))}</div>`
        : `<div class="person muted">not linked to a person</div>`;
      const fingerHtml = fingers.length
        ? fingers.map((f) => {
            const badge = isOtherScanner(f, serial)
              ? `<span class="badge" title="${esc(f.scanner)}">scanner ${esc(scannerTail(f.scanner))}</span>`
              : !this._data.scanner_list_known
                ? ""
                : missing.has(f.apid)
                  ? '<span class="badge warn">missing on scanner</span>'
                  : '<span class="badge ok">on scanner</span>';
            return `<div class="finger">
                <div>Finger ${esc(f.finger)}${badge}
                  <div class="apid">${esc(shortApid(f.apid))}</div>
                </div>
              </div>`;
          }).join("")
        : '<p class="hint">No fingerprints yet.</p>';
      const key = `s:${this._entryId}:${user.id}`;
      const open = this._openUsers.has(key);
      /* The missing count stays on the name line — a problem must not hide behind the arrow. */
      const gone = this._data.scanner_list_known ? active.filter((f) => missing.has(f.apid)).length : 0;
      /* Somebody with nothing on this scanner is history, not a user of it: dimmed. */
      const dim = fingers.length && !active.length ? ' style="opacity:.6"' : "";
      return `<div class="item"${dim}>
          <div class="top">
            <div class="who">
              ${fingers.length ? foldButton(key, open) : ""}
              <div><span class="name">${esc(user.username)}</span>${
                active.length ? fingerCount(active.length) : ""}${
                gone ? `<span class="badge warn">${gone} missing on scanner</span>` : ""}${
                dormant ? `<span class="badge">${dormant} on another scanner</span>` : ""}${person}</div>
            </div>
            <div><button class="sm ghost" data-edit="${esc(user.id)}"${busy ? " disabled" : ""}>Edit</button></div>
          </div>
          ${fingers.length ? `<div class="fingers"${open ? "" : " hidden"}>${fingerHtml}</div>` : fingerHtml}
        </div>`;
    });

    return `<div class="card">
        <h2>Users &amp; fingerprints</h2>
        <div class="bar">
          <button id="start-enroll"${busy || !users.length ? " disabled" : ""}>Enroll fingerprint…</button>
          <button class="ghost" id="reload"${this._refreshing ? " disabled" : ""}>${
            this._refreshing ? "Asking the scanner…" : "Refresh"}</button>
          <button class="ghost" id="sync-to-storage"${
            busy || !this._data.scanner_list_known ? " disabled" : ""}
            title="${this._data.scanner_list_known
              ? "Copy this scanner's fingerprints into Home Assistant's database"
              : "This scanner's fingerprint list could not be read just now, so there is nothing to copy."}"
            >Sync to storage…</button>
          ${users.length ? `<span class="tb-spacer"></span>${this._foldAllButtons()}` : ""}
        </div>
        ${users.length ? "" : '<p class="hint">No users yet — add one above, then enroll a finger.</p>'}
        <p class="hint">The database keeps a copy of each template, so this scanner can be
          repaired or replaced without asking anyone to enroll again.</p>
        ${rows.join("")}
        ${this._data.scanner_list_known ? "" : `<p class="hint">The scanner's stored list could not
          be read just now, so the on-scanner badges are hidden rather than guessed.</p>`}
      </div>`;
  }

  _renderUserEditor(user) {
    /* Only this scanner's fingers: Delete removes the template from the scanner, and a finger
       of another scanner is not there to remove. */
    const serial = this._data.scanner_serial || null;
    const fingers = (user.fingers || [])
      .filter((f) => !isOtherScanner(f, serial))
      .sort((a, b) => (a.finger || 0) - (b.finger || 0));
    const fingerHtml = fingers.map((f) => `
      <div class="finger">
        <div>Finger ${esc(f.finger)}<div class="apid">${esc(shortApid(f.apid))}</div></div>
        <div><button class="sm danger" data-delfp="${esc(f.apid)}">Delete fingerprint</button></div>
      </div>`).join("") || '<p class="hint">No fingerprints to remove.</p>';

    return `<div class="item">
        <div class="row">
          <div>
            <label for="edit-name">Name</label>
            <input type="text" id="edit-name" value="${esc(user.username)}" autocomplete="off">
          </div>
          <div>
            <label for="edit-person">Linked person</label>
            ${this._personSelect("edit-person", user.ha_person || null)}
          </div>
        </div>
        ${fingerHtml}
        <p class="hint">Deleting acts immediately and is confirmed by the scanner: if the sensor
          still holds the fingerprint it is kept in this list, because it still opens the door.</p>
        <div class="bar">
          <button data-save="${esc(user.id)}">Save</button>
          <button class="ghost" id="cancel-edit">Cancel</button>
          <button class="danger" data-deluser="${esc(user.id)}">Delete user</button>
          <button class="danger" data-purge-user-entry="${esc(user.id)}"
                  data-purge-user-label="${safe(user.username)}"
                  title="Delete this user and their fingerprints on every scanner and in the database"
                  >Delete on every scanner…</button>
        </div>
      </div>`;
  }

  _renderUnassigned() {
    const orphans = this._data.unassigned || [];
    if (!orphans.length) return "";
    const users = this._data.users || [];
    const rows = orphans.map((apid) => `
      <div class="finger">
        <div class="apid">${esc(apid)}</div>
        <div class="bar" style="margin:0">
          <select data-assign-user="${esc(apid)}">
            <option value="" selected disabled>Choose user…</option>
            ${users.map((u) => `<option value="${esc(u.id)}">${esc(u.username)}</option>`).join("")}
          </select>
          <select data-assign-finger="${esc(apid)}">
            <option value="" selected disabled>Choose finger…</option>
            ${Array.from({ length: FINGER_COUNT }, (_, i) =>
              `<option value="${i + 1}">Finger ${i + 1}</option>`).join("")}
          </select>
          <button class="sm" data-assign="${esc(apid)}" disabled>Assign</button>
          <button class="sm danger" data-delfp="${esc(apid)}">Delete</button>
        </div>
      </div>`).join("");

    return `<div class="card">
        <div class="bar" style="margin:0;justify-content:space-between">
          <h2 style="margin:0">Unassigned fingerprints</h2>
          <button class="sm danger" data-delall-unassigned
                  title="Delete every fingerprint on this list from the scanner"
                  >Delete all (${orphans.length})…</button>
        </div>
        <p class="hint">The scanner holds ${orphans.length} fingerprint(s) that belong to no user —
          usually an enrolment that finished after a page gave up, or a delete that failed. They
          already work; all that is missing is who they belong to. <b>Assign</b> them rather than
          re-enrolling: nothing is sent to the sensor and nobody has to present a finger again.</p>
        ${rows}
      </div>`;
  }

  /* No "Scanner connection" card here any more: which serial port the scanner is wired
     to is a connection setting and lives in the config entry's Configure dialog, beside
     the host and token that reach the same backend — Settings → Devices & services →
     ekey module → Configure. This page is about users and their fingers. */

  // ------------------------------------------------------------ storage view

  _renderStorageTools() {
    const s = this._storage;
    const busy = this._jobRunning();
    const changed = s.changed
      ? new Date(s.changed * 1000).toLocaleString()
      : "never";
    /* The oldest read across the loaded scanners, because the matrix is a
       comparison and it is only as current as its stalest column. */
    const stamps = (s.scanners || [])
      .filter((row) => row.loaded && row.as_of)
      .map((row) => row.as_of);
    const checked = stamps.length ? ago(Math.min(...stamps)) : "not yet";
    /* The outcome of the last job, where it can be read and ignored. It used to be
       re-opened as a modal on every reload — see _loadStorage. */
    const last = s.job && s.job.done && s.job.message && !this._job ? s.job : null;
    /* Maintenance: everything that acts on the database as a whole. Backup is the one
       filled button — it is the thing to do before any of the others. */
    return `<div class="card">
        <h2>Fingerprint database</h2>
        <p class="hint" style="margin-top:0">Home Assistant's own copy of every fingerprint
          template, so any scanner can be repaired or replaced without enrolling again.</p>
        <p class="hint">${s.record_count} fingerprint(s) for ${s.user_count}
          user(s), ${humanBytes(s.bytes)}. Last change ${esc(changed)}.
          Scanners checked ${esc(checked)}.</p>
        ${last ? `<p class="hint">Last job: ${safe(last.message)}</p>` : ""}
        <div class="bar">
          <button id="storage-backup"${busy ? " disabled" : ""}>Create backup…</button>
          <button class="ghost" id="storage-restore"${busy ? " disabled" : ""}>Restore backup…</button>
          <button class="ghost" id="storage-sync"${busy ? " disabled" : ""}
            title="Copy every fingerprint a scanner holds into the database"
            >Sync from a scanner…</button>
        </div>
      </div>`;
  }

  /* Every configured scanner, with what it holds and the two ways into it: its own page
     and Home Assistant's side of it. This is what the "Scanner or storage" dropdown
     used to list, with the status the dropdown had no room for. */
  _renderScannersCard() {
    const rows = this._scanners.map((scanner) => {
      const read = ((this._storage && this._storage.scanners) || [])
        .find((s) => s.entry_id === scanner.entry_id) || {};
      const state = !scanner.loaded
        ? this._chip("unknown", "", "not loaded")
        : read.list_known
          ? this._chip("ok", "", `${read.on_scanner_count} fingerprint(s) on the scanner`)
          : this._chip("unknown", "", "its fingerprint list could not be read");
      const status = !scanner.loaded
        ? "Not loaded — starting up or unreachable"
        : read.list_known
          ? `${read.on_scanner_count} fingerprint(s) on the scanner`
          : "Fingerprint list could not be read";
      const base = `/scanner/${encodeURIComponent(scanner.entry_id)}`;
      return `<div class="line">
          <div class="grow">
            <div class="title">${safe(scanner.title)}</div>
            <div class="stat">${esc(status)}</div>
          </div>
          <div class="chips">${state}</div>
          <div class="bar" style="margin:0">
            ${this._navLink(`${base}/users`, "btnlink ghost", "Users &amp; persons")}
            ${this._navLink(base, "btnlink ghost", `Open scanner page`)}
          </div>
        </div>`;
    }).join("");
    return `<div class="card">
        <div class="card-head"><h2>Scanners</h2>
          <a class="textlink" href="/config/integrations/integration/ekey_ha_app"
             data-nav-away="/config/integrations/integration/ekey_ha_app"
             style="margin-right:8px">Settings</a></div>
        ${rows}
      </div>`;
  }

  /* Destructive, so on its own and last — but as a text button: the red, filled one is
     inside the dialog, at the moment the word DELETE has been typed. */
  _renderCleanCard() {
    const s = this._storage;
    const busy = this._jobRunning();
    return `<div class="card">
        <h2>Clean storage</h2>
        <p class="hint" style="margin-top:0">Deletes Home Assistant's copy of every fingerprint.
          The scanners are not touched, but without this copy a scanner can no longer be repaired
          or replaced. Create a backup first.</p>
        <div class="bar">
          <button class="ghost danger" id="storage-clean"${busy || !s.record_count ? " disabled" : ""}
            >Clean storage…</button>
        </div>
      </div>`;
  }

  /* Unfold / fold every user in the card — icon buttons in the card's header. */
  _foldAllButtons() {
    return `<button class="icon" data-fold-all="open" title="Show all fingers"
        aria-label="Show all fingers">${icon("unfoldMore")}</button>
      <button class="icon" data-fold-all="close" title="Hide all fingers"
        aria-label="Hide all fingers">${icon("unfoldLess")}</button>`;
  }

  /* Where a fingerprint stands on one scanner. Five states, and the order of these
     checks is the whole "never guess" rule in one place:

       unknown  the scanner is not loaded, or its list could not be read. NOT missing.
       ok       the sensor holds it.
       blocked  it can never be copied there — a different device variant, or a
                backend with no template routes. Permanent, so never retried.
       missing  the database has it and that sensor does not. Fixable, by a push. */
  _cellState(record, scanner) {
    if (!scanner.loaded || !scanner.list_known) return "unknown";
    if ((scanner.on_scanner || []).indexOf(record.apid) >= 0) return "ok";
    if (scanner.template_api === false) return "blocked";
    if (record.dev_variant != null && scanner.dev_variant != null
        && record.dev_variant !== scanner.dev_variant) return "blocked";
    return "missing";
  }

  _chip(state, name, title) {
    const words = { ok: "ok", missing: "missing", extra: "extra", unknown: "?", blocked: "n/a" };
    /* Entry titles all read "ekey Scanner (<address>)", so a chip clipped to a few
       characters said "ekey Scann…" on every column. The address is the part that tells
       them apart; the full title stays in the tooltip and the aria-label. */
    const short = /^ekey Scanner \((.+)\)$/.exec(String(name || ""));
    const label = short ? short[1] : name;
    return `<span class="chip ${state}" title="${safe(title)}" aria-label="${safe(title)}">
        ${name ? `<span class="chip-n">${safe(label, 40)}</span>` : ""}
        <span class="chip-s">${words[state]}</span>
      </span>`;
  }

  /* Deviations first, then the healthy ones — and past MATRIX_COLLAPSE_FROM the
     healthy ones fold into a single chip. That is what keeps an eight-scanner row
     readable: the eye lands on the problem instead of on a wall of green, and the
     collapsed names survive in the tooltip. */
  _matrixChips(record) {
    const scanners = this._storage.scanners || [];
    const groups = { missing: [], blocked: [], unknown: [], ok: [] };
    for (const scanner of scanners) {
      groups[this._cellState(record, scanner)].push(scanner);
    }

    const reason = {
      missing: (n) => `${n} — the database has this fingerprint, that scanner does not`,
      blocked: (n) => `${n} — a different device variant, or no template support: this ` +
        `fingerprint can never be copied there`,
      unknown: (n) => `${n} — that scanner's list could not be read. Nothing is assumed.`,
      ok: (n) => `${n} — stored on that scanner`,
    };

    const out = [];
    for (const state of ["missing", "blocked", "unknown"]) {
      for (const scanner of groups[state]) {
        out.push(this._chip(state, scanner.title, reason[state](scanner.title)));
      }
    }
    const okNames = groups.ok.map((s) => s.title);
    if (okNames.length >= 2 && scanners.length >= MATRIX_COLLAPSE_FROM) {
      const all = okNames.length === scanners.length;
      out.push(`<span class="chip ok" title="${safe(okNames.join(", "), 400)}"
          aria-label="${all ? `stored on all ${okNames.length} scanners`
            : `ok on ${okNames.length} scanners`}">
          <span class="chip-s">${all ? `on all ${okNames.length} scanners` : `ok on ${okNames.length}`}</span>
        </span>`);
    } else {
      for (const scanner of groups.ok) {
        out.push(this._chip("ok", scanner.title, reason.ok(scanner.title)));
      }
    }
    return { html: out.join(""), missing: groups.missing.length };
  }

  _renderLegend() {
    return `<p class="hint legend">
        ${this._chip("ok", "", "on that scanner")} on that scanner ·
        ${this._chip("missing", "", "in the database, not on that scanner")} in the database,
        not on that scanner ·
        ${this._chip("extra", "", "on that scanner, not in the database")} on that scanner,
        not in the database ·
        ${this._chip("unknown", "", "that scanner's list could not be read")} that scanner's
        list could not be read — <b>not</b> the same as missing ·
        ${this._chip("blocked", "", "a different device variant")} a different device variant —
        a template can never be copied there
      </p>`;
  }

  _renderStorageUsers() {
    const s = this._storage;
    const busy = this._jobRunning();
    if (!s.users.length) {
      return `<div class="card">
          <h2>Users &amp; fingerprints</h2>
          <p class="empty">The database is empty. <b>Sync from a scanner…</b> copies the
            fingerprints your scanners already hold into Home Assistant — nothing is written to
            any scanner and nobody has to present a finger.</p>
          <div class="bar">
            <button id="storage-sync"${busy ? " disabled" : ""}>Sync from a scanner…</button>
          </div>
        </div>`;
    }

    let drift = 0;
    const rows = s.users.map((user) => {
      let behind = 0;   // this user's fingers not on every scanner
      const fingers = user.fingers.map((finger) => {
        const chips = this._matrixChips(finger);
        drift += chips.missing;
        if (chips.missing) behind++;
        const badge = finger.has_template === false
          ? '<span class="badge warn">no template stored</span>'
          : '<span class="badge ok">on database</span>';
        const superseded = finger.superseded_by
          ? `<div class="person muted">Replaced by a newer enrolment — this template still
             works wherever it is stored.</div>`
          : "";
        return `<div class="finger">
            <div class="fname">Finger ${esc(finger.finger)}${badge}
              <div class="apid">${esc(shortApid(finger.apid))}</div>
              ${superseded}
            </div>
            <div class="chips" role="group"
                 aria-label="${safe(user.username)} finger ${esc(finger.finger)} — presence on each scanner">
              ${chips.html}
            </div>
            <div class="bar" style="margin:0">
              ${chips.missing && finger.has_template !== false
                ? `<button class="sm ghost" data-push="${esc(finger.apid)}"${busy ? " disabled" : ""}
                     >Push to ${chips.missing} scanner${chips.missing === 1 ? "" : "s"}…</button>`
                : ""}
              <button class="icon danger ic-sm" data-purge="${esc(finger.apid)}"
                      data-purge-label="${safe(user.username)} · finger ${esc(finger.finger)}"
                      title="Delete this fingerprint everywhere…"
                      aria-label="Delete ${safe(user.username)} finger ${esc(finger.finger)} everywhere…"
                      ${busy ? " disabled" : ""}>${icon("delete")}</button>
            </div>
          </div>`;
      }).join("");

      const key = `db:${user.key}`;
      const open = this._openUsers.has(key);
      return `<div class="item">
          <div class="top">
            <div class="who">
              ${user.fingers.length ? foldButton(key, open) : ""}
              <div>
                <div><span class="name">${safe(user.username)}</span>${fingerCount(user.fingers.length)}${
                  behind ? `<span class="badge warn">${behind} not on every scanner</span>` : ""}</div>
                ${user.ha_person
                  ? `<div class="person">${safe(user.ha_person)}</div>`
                  : '<div class="person muted">not linked to a Home Assistant person</div>'}
              </div>
            </div>
            <div><button class="icon danger ic-sm" data-purge-user="${esc(user.key)}"
                    data-purge-user-label="${safe(user.username)}"${busy ? " disabled" : ""}
                    title="Delete user everywhere…"
                    aria-label="Delete ${safe(user.username)} everywhere…">${icon("delete")}</button></div>
          </div>
          <div class="fingers"${open ? "" : " hidden"}>${fingers}</div>
        </div>`;
    }).join("");

    /* One alert above the list, and only the one that matters most. Unreadable scanners
       come first: while a column is "?", the drift count beside it is not a fact. */
    const unknown = (s.scanners || []).filter((x) => x.loaded && !x.list_known);
    const extras = (s.extras || []).length;
    let summary;
    if (unknown.length) {
      summary = `<div class="msg show warn">${unknown.map((x) => `“${safe(x.title)}”`).join(", ")}
        could not be read, so ${unknown.length === 1 ? "its column shows" : "their columns show"}
        “?”. Nothing is assumed about ${unknown.length === 1 ? "it" : "them"}: a fingerprint may
        or may not be there.</div>`;
    } else if (drift || extras) {
      const said = [
        drift ? `${drift} fingerprint(s) are in the database but not on every scanner` : "",
        extras ? `${extras} fingerprint(s) are on a scanner but not in the database` : "",
      ].filter(Boolean).join(", and ");
      summary = `<div class="msg show warn">${said}. Nothing is copied automatically.
        <div class="bar">
          ${drift ? `<button class="sm" id="storage-push"${busy ? " disabled" : ""}
            >Push ${drift} missing fingerprint(s)…</button>` : ""}
          ${extras ? this._navLink("/maintenance", "btnlink ghost", "Review in Maintenance") : ""}
        </div>
      </div>`;
    } else {
      summary = `<div class="msg show ok">Every fingerprint in the database is on all
        ${(s.scanners || []).length} scanner(s).</div>`;
    }

    return `${summary}
      <div class="card">
        <div class="card-head"><h2>Users &amp; fingerprints</h2>${this._foldAllButtons()}</div>
        ${rows}
        ${this._renderLegend()}
      </div>`;
  }

  _renderStorageExtras() {
    const extras = (this._storage.extras || []).slice(0, MAX_PREVIEW_ROWS);
    if (!extras.length) return "";
    const busy = this._jobRunning();
    const rows = extras.map((extra) => `
        <div class="finger">
          <div class="fname">
            <div class="apid">${esc(shortApid(extra.apid))}</div>
            <div class="person muted">${safe(extra.scanners.join(", "), 80)}${
              extra.user_hint ? ` · “${safe(extra.user_hint)}”` : ""}${
              extra.finger_hint ? ` · finger ${esc(extra.finger_hint)}` : ""}</div>
          </div>
          <div class="chips">${this._chip("extra", extra.scanners[0],
            `${extra.scanners[0]} — on that scanner, not in the database`)}</div>
          <div class="bar" style="margin:0">
            <button class="sm" data-adopt="${esc(extra.apid)}"
              data-adopt-entry="${esc(extra.entry_ids[0])}"${busy ? " disabled" : ""}
              >Adopt into database</button>
          </div>
        </div>`).join("");

    return `<div class="card">
        <h2>On a scanner, not in the database</h2>
        <p class="hint">These fingerprints work today. What is missing is Home Assistant's copy —
          without it they cannot be restored, moved to a new scanner, or repaired.
          <b>Adopt</b> reads the template off the scanner and stores it; nothing is written to the
          scanner and nobody presents a finger.</p>
        ${rows}
      </div>`;
  }

  // ---------------------------------------------------------------- dialogs

  /* One overlay renderer, so the backdrop, the dialog role and the in-box message
     are written once and cannot drift apart between six dialogs. The message has to
     be INSIDE the box: _render() suppresses the page-level message whenever a modal
     is showing, so a dialog that forgot it would print its errors behind its own
     overlay. */
  _renderDialog(body, { title, wide = false } = {}) {
    return `<div class="modal" id="dlg">
        <div class="modal-box${wide ? " wide" : ""}" role="dialog" aria-modal="true"
             aria-labelledby="dlg-title" tabindex="-1">
          <h2 id="dlg-title">${title}</h2>
          ${body}
          ${this._renderMessage()}
        </div>
      </div>`;
  }

  /* True while closing would strand something: a transfer mid-flight, or a job that
     is the only report of a minutes-long operation. */
  _dialogLocked() {
    if (this._job && !this._job.done) return true;
    if (this._dialog && this._dialog.busy) return true;
    return false;
  }

  _closeDialog() {
    if (this._dialogLocked()) return;
    const dialog = this._dialog;
    if (dialog && dialog.uploadId) {
      this._ws({ type: "ekey_ha_app/storage/restore/abort", upload_id: dialog.uploadId })
        .catch(() => {});
    }
    if (dialog && dialog.downloadId) {
      this._ws({ type: "ekey_ha_app/storage/backup/end", download_id: dialog.downloadId })
        .catch(() => {});
    }
    this._dialog = null;
    this._job = null;              // only reachable once done
    this._formCache = {};
    this._message = null;
    /* A change that arrived while this dialog was open was deferred, not dropped. */
    if (this._stale) {
      this._stale = false;
      this._load();
      return;
    }
    this._render();
  }

  _renderStorageModal() {
    if (this._job) return this._renderJob();
    const dialog = this._dialog;
    if (!dialog) return "";
    switch (dialog.kind) {
      case "syncFrom": return this._renderSyncFrom();
      case "enroll": return this._renderStorageEnroll();
      case "purge": return this._renderPurge();
      case "purgeUser": return this._renderPurgeUser();
      case "backup": return this._renderBackup();
      case "restore": return this._renderRestore();
      case "clean": return this._renderClean();
      default: return "";
    }
  }

  _renderScannerModal() {
    if (this._job) return this._renderJob();
    const dialog = this._dialog;
    if (dialog && dialog.kind === "purgeUser") return this._renderPurgeUser();
    if (!dialog || dialog.kind !== "syncTo") return "";
    return this._renderSyncTo();
  }

  _renderSyncFrom() {
    const dialog = this._dialog;
    const busy = dialog.busy;
    const chosen = (this._storage.scanners || []).find((s) => s.entry_id === dialog.entryId)
      || {};
    const options = (this._storage.scanners || []).map((s) => {
      const label = !s.loaded
        ? `${s.title} — not loaded`
        : s.list_known
          ? `${s.title} — ${s.on_scanner_count} fingerprint(s)`
          : `${s.title} — list unavailable`;
      return `<option value="${esc(s.entry_id)}"${s.entry_id === dialog.entryId ? " selected" : ""}${
        s.loaded ? "" : " disabled"}>${safe(label, 80)}</option>`;
    }).join("");

    /* Never a fabricated count: a scanner whose list could not be read gets
       "all", because the number genuinely is not known yet. */
    const count = chosen.list_known ? chosen.on_scanner_count : null;
    const seconds = count ? Math.max(1, Math.round(count * 4 / 60)) : null;
    return this._renderDialog(`
      <p class="hint" style="margin-top:0">Every fingerprint that scanner holds is read and stored
        in Home Assistant. Nothing is written to the scanner and nobody presents a finger. A
        fingerprint the database already holds with the same user, finger and APID is skipped,
        not copied again.</p>
      <label for="sf-scanner">Scanner</label>
      <select id="sf-scanner"${busy ? " disabled" : ""}>${options}</select>
      <p class="hint">${count === null
        ? "That scanner's list could not be read, so the number is not known yet."
        : `Reading one fingerprint takes a few seconds, so ${count} will take at most
           ${seconds} minute(s). You can stop part-way; whatever has been copied is kept.`}</p>
      <div class="bar">
        <button id="sf-go"${busy ? " disabled" : ""}>${busy ? "Starting…"
          : count === null ? "Copy all fingerprints" : `Copy up to ${count} fingerprint(s)`}</button>
        <button class="ghost" id="sf-cancel"${busy ? " disabled" : ""}>Cancel</button>
      </div>`, { title: "Copy fingerprints from a scanner into the database" });
  }

  /* Enrol from the database side: one presentation of a finger, then the template
     goes to every other scanner with the SAME identity. Doing it per-scanner instead
     means the same physical finger arrives at each door as a different fingerprint,
     which is exactly what the database exists to stop. */
  _renderStorageEnroll() {
    const dialog = this._dialog;
    const busy = dialog.busy;
    const loaded = (this._storage.scanners || []).filter((s) => s.loaded);
    const others = Math.max(0, loaded.length - 1);

    const scanners = loaded.map((s) => `
      <option value="${esc(s.entry_id)}"${s.entry_id === dialog.entryId ? " selected" : ""}
        >${safe(s.title, 80)}</option>`).join("");

    /* Users come from the storage view, which lists whoever the database knows.
       An enrolment needs a user that exists ON the chosen scanner, so this is
       deliberately the same picker the scanner page uses, fed from that scanner. */
    const users = (dialog.users || []).map((u) => `
      <option value="${esc(u.id)}"${u.id === dialog.userId ? " selected" : ""}
        >${safe(u.username, 60)}</option>`).join("");

    const fingers = [];
    for (let n = 1; n <= FINGER_COUNT; n++) {
      const taken = (dialog.taken || []).indexOf(n) >= 0;
      fingers.push(`<option value="${n}"${n === dialog.finger ? " selected" : ""}
        >Finger ${n}${taken ? " — occupied" : ""}</option>`);
    }

    if (!dialog.users) {
      return this._renderDialog(`
        <p class="hint" style="margin-top:0">Reading that scanner's users…</p>
        <label for="en2-scanner">Enrol on</label>
        <select id="en2-scanner"${busy ? " disabled" : ""}>${scanners}</select>
        <div class="bar"><button class="ghost" id="en2-cancel">Cancel</button></div>`,
        { title: "Enrol a fingerprint" });
    }

    return this._renderDialog(`
      <p class="hint" style="margin-top:0">The finger is presented once, on the scanner you
        choose. The template is then stored in the database and copied to
        ${others === 0 ? "no other scanner — this is the only one loaded"
          : `${others} other scanner${others === 1 ? "" : "s"}`}, so the same finger
        opens every door under one identity.</p>
      <label for="en2-scanner">Enrol on</label>
      <select id="en2-scanner"${busy ? " disabled" : ""}>${scanners}</select>
      <label for="en2-user">User</label>
      <select id="en2-user"${busy || !users ? " disabled" : ""}>${
        users || '<option value="">no users on that scanner</option>'}</select>
      <label for="en2-finger">Finger</label>
      <select id="en2-finger"${busy ? " disabled" : ""}>${fingers.join("")}</select>
      ${users ? "" : `<p class="hint warn">That scanner has no users yet. Add one on its own
        page first — a fingerprint has to belong to somebody.</p>`}
      <div class="bar">
        <button id="en2-go"${busy || !users ? " disabled" : ""}>${
          busy ? "Starting…" : "Enrol"}</button>
        <button class="ghost" id="en2-cancel"${busy ? " disabled" : ""}>Cancel</button>
      </div>`, { title: "Enrol a fingerprint" });
  }

  /* Deleting a fingerprint is the one action that touches every scanner AND the
     database, so the wording always names both, and the button says how many doors
     it is about to change. */
  _renderPurge() {
    const dialog = this._dialog;
    const busy = dialog.busy;
    const holders = (dialog.holders || []);
    const unknown = (dialog.unknown || []);

    return this._renderDialog(`
      <p class="hint" style="margin-top:0"><b>${safe(dialog.label)}</b> is removed from every
        scanner first, each one is re-read to confirm it is really gone, and only then is
        Home Assistant's copy deleted. If any scanner still has it — or cannot be asked —
        the database record is kept and the chips will show you which.</p>
      ${holders.length
        ? `<p class="hint">On ${holders.length} scanner(s): ${safe(holders.join(", "), 200)}.</p>`
        : '<p class="hint">No scanner currently lists this fingerprint.</p>'}
      ${unknown.length
        ? `<p class="hint warn">${unknown.length} scanner(s) could not be asked what they hold
           (${safe(unknown.join(", "), 200)}). The delete cannot be confirmed there, so the
           database record will be kept.</p>`
        : ""}
      <p class="hint">This cannot be undone from here: a template that is deleted everywhere
        can only come back from a backup, or by enrolling the finger again.</p>
      <div class="bar">
        <button class="danger" id="pg-go"${busy ? " disabled" : ""}>${busy ? "Starting…"
          : `Delete from ${holders.length} scanner(s) and the database`}</button>
        <button class="ghost" id="pg-cancel"${busy ? " disabled" : ""}>Cancel</button>
      </div>`, { title: "Delete this fingerprint everywhere" });
  }

  _renderPurgeUser() {
    const dialog = this._dialog;
    const busy = dialog.busy;
    const scanners = (this._scanners || []).length;
    return this._renderDialog(`
      <p class="hint" style="margin-top:0"><b>${safe(dialog.label)}</b> is deleted from every
        scanner: each of their fingerprints is removed from the sensor, the sensor is re-read
        to confirm it is really gone, and only then is the user taken out of that scanner's
        list. Home Assistant's copies of their fingerprints are deleted last — and only if
        every scanner confirmed.</p>
      ${dialog.fingers != null
        ? `<p class="hint">${dialog.fingers} fingerprint(s) of theirs are in the database.</p>` : ""}
      <p class="hint">Scanners: ${scanners}. A scanner that cannot be asked what it holds keeps
        whatever it has, and so does the database — running this again later is safe.</p>
      <p class="hint">This cannot be undone from here: the person has to enroll again, or the
        fingerprints have to come back from a backup.</p>
      <div class="bar">
        <button class="danger" id="pu-go"${busy ? " disabled" : ""}>${busy ? "Starting…"
          : `Delete ${safe(dialog.label, 40)} everywhere`}</button>
        <button class="ghost" id="pu-cancel"${busy ? " disabled" : ""}>Cancel</button>
      </div>`, { title: "Delete this user on every scanner" });
  }

  _renderSyncTo() {
    const dialog = this._dialog;
    const preview = dialog.preview;
    const scanner = this._scanners.find((s) => s.entry_id === dialog.entryId) || {};
    const title = `Copy “${safe(scanner.title)}” into the database`;

    if (!preview) {
      return this._renderDialog(`
        <p class="progress">Reading this scanner's fingerprint list…</p>
        <div class="bar"><button class="ghost" id="st-cancel">Cancel</button></div>`, { title });
    }
    if (!preview.list_known) {
      /* No Continue button at all. Offering one over a list we could not read would
         start a minutes-long job against a guess. */
      return this._renderDialog(`
        <p class="hint" style="margin-top:0">This scanner's fingerprint list could not be read
          just now, so there is nothing to preview and nothing has been copied. Try Refresh in a
          moment.</p>
        <div class="bar"><button class="ghost" id="st-cancel">Close</button></div>`, { title });
    }
    if (!preview.items.length) {
      return this._renderDialog(`
        <p class="hint" style="margin-top:0">This scanner holds no fingerprints, so there is
          nothing to copy.</p>
        <div class="bar"><button class="ghost" id="st-cancel">Close</button></div>`, { title });
    }

    const rows = preview.items.slice(0, MAX_PREVIEW_ROWS).map((item) => `
        <div class="finger">
          <div class="fname">${item.user_hint
            ? `${safe(item.user_hint)} · finger ${esc(item.finger_hint)}`
            : "unassigned on this scanner"}
            <div class="apid">${esc(shortApid(item.apid))}</div>
          </div>
          <div class="chips">${item.unchanged
            ? this._chip("ok", "", "already in the database with the same user and finger — skipped")
            : item.in_database
              ? this._chip("extra", "", "in the database under another user or finger — will be updated")
              : this._chip("extra", "", "not in the database yet")}</div>
        </div>`).join("");

    const unchanged = preview.unchanged_count || 0;
    const toCopy = preview.items.length - unchanged;
    return this._renderDialog(`
      <p class="hint" style="margin-top:0">These are the fingerprints this scanner holds. Continue
        copies each one the database does not already have into Home Assistant's database. The
        scanner is not changed.</p>
      ${rows}
      <p class="hint">${preview.items.length} fingerprint(s): ${preview.new_count} new,
        ${preview.known_count} stored under another user or finger (will be updated),
        ${unchanged} already stored unchanged (skipped).</p>
      <div class="bar">
        <button id="st-go"${dialog.busy || !toCopy ? " disabled" : ""}>${dialog.busy ? "Starting…"
          : toCopy ? `Copy ${toCopy}` : "Nothing to copy"}</button>
        <button class="ghost" id="st-cancel"${dialog.busy ? " disabled" : ""}>Cancel</button>
      </div>`, { title });
  }

  _renderBackup() {
    const dialog = this._dialog;
    const s = this._storage || {};
    const encrypt = dialog.encrypt !== false;
    return this._renderDialog(`
      <p class="hint" style="margin-top:0">Writes every database record — including the
        fingerprint templates themselves — to a file on this computer. ${s.record_count || 0}
        record(s), about ${humanBytes(s.bytes || 0)}.</p>
      ${encrypt ? `
        <label for="bk-pass">Passphrase</label>
        <input type="password" id="bk-pass" autocomplete="new-password" spellcheck="false">
        <label for="bk-pass2">Repeat the passphrase</label>
        <input type="password" id="bk-pass2" autocomplete="new-password" spellcheck="false">
        <p class="hint">At least 8 characters. The file is encrypted on the Home Assistant side
          before it reaches this browser. There is no way to recover the passphrase — a lost
          passphrase is a lost backup.</p>` : ""}
      <label class="check"><input type="checkbox" id="bk-plain"${encrypt ? "" : " checked"}>
        Save without encryption</label>
      ${encrypt ? "" : `
        <p class="msg show warn">An unencrypted backup contains working fingerprint templates in
          plain text. Anyone who copies the file can write those fingerprints into another
          scanner. Keep it off shared drives and delete it when you are done.</p>`}
      <div class="bar">
        <button id="bk-go"${dialog.busy ? " disabled" : ""}>${
          dialog.busy ? "Preparing…" : "Create backup"}</button>
        <button class="ghost" id="bk-cancel"${dialog.busy ? " disabled" : ""}>Cancel</button>
      </div>`, { title: "Create a backup" });
  }

  _renderRestore() {
    const dialog = this._dialog;
    const title = "Restore a backup";

    /* 1 — nothing chosen. */
    if (!dialog.file) {
      return this._renderDialog(`
        <p class="hint" style="margin-top:0">Choose a backup file. Nothing changes until you have
          seen what it contains and pressed Restore.</p>
        <label for="rs-file">Backup file</label>
        <input type="file" id="rs-file" accept=".ekeybak,.json,application/json,application/octet-stream">
        <div class="bar"><button class="ghost" id="rs-cancel">Cancel</button></div>`, { title });
    }

    const name = `<p class="progress">${safe(dialog.file.name, 60)} — ${humanBytes(dialog.file.size)}</p>`;

    /* 2 — uploading. The file input is GONE from here on: its value cannot be set
       programmatically, so it must never be the only copy across a re-render. */
    if (dialog.uploading) {
      const done = dialog.sent || 0;
      const total = dialog.chunks || 1;
      return this._renderDialog(`
        ${name}
        <div class="track" role="progressbar" aria-valuemin="0" aria-valuemax="${total}"
             aria-valuenow="${done}" aria-label="Uploading part ${done} of ${total}">
          <div class="track-fill" style="width:${Math.round((done / total) * 100)}%"></div>
        </div>
        <p class="hint">Sending the file to Home Assistant…</p>
        <div class="bar"><button class="ghost" id="rs-cancel">Cancel</button></div>`, { title });
    }

    const refile = `<button class="ghost" id="rs-refile">Choose a different file…</button>`;
    const header = dialog.header || {};
    const described = `${header.encryption ? "Encrypted" : "Unencrypted"} backup, created
      ${safe(header.created || "at an unknown time")} by ${safe(header.created_by || "an unknown build")}.`;

    /* 3 — encrypted, still locked. The header is plaintext by design so this can be
       shown before anyone types a secret; the wording stays conditional because an
       unverified header is a claim, not a fact. */
    if (dialog.needsPassphrase) {
      return this._renderDialog(`
        ${name}
        <p class="hint">${described} It says it holds ${esc(header.record_count)} fingerprint(s)
          for ${esc(header.user_count)} user(s). The passphrase is needed before the contents can
          be listed.</p>
        ${dialog.foreign ? `<p class="msg show warn">This backup was made on a different Home
          Assistant. That is fine, but check the device variants match your scanners.</p>` : ""}
        <label for="rs-pass">Passphrase</label>
        <input type="password" id="rs-pass" autocomplete="off" spellcheck="false">
        <div class="bar">
          <button id="rs-unlock"${dialog.busy ? " disabled" : ""}>${
            dialog.busy ? "Opening…" : "Unlock and preview"}</button>
          ${refile}
          <button class="ghost" id="rs-cancel">Cancel</button>
        </div>`, { title });
    }

    /* 4 — previewed. */
    const preview = dialog.preview || {};
    const users = (preview.users || []).slice(0, MAX_PREVIEW_ROWS).map((user) => `
        <div class="finger">
          <div class="fname">${safe(user.username)} — ${esc(user.total)} finger(s)</div>
          <div class="chips">
            ${user.new ? this._chip("extra", "", `${user.new} new`) : ""}
            ${user.known ? this._chip("ok", "", `${user.known} already stored`) : ""}
          </div>
        </div>`).join("");
    const more = (preview.users || []).length > MAX_PREVIEW_ROWS
      ? `<p class="hint">…and ${(preview.users || []).length - MAX_PREVIEW_ROWS} more user(s).</p>`
      : "";
    const replacing = dialog.mode === "replace" && preview.db_only_count > 0;

    return this._renderDialog(`
      ${name}
      <p class="hint">${described} ${esc(preview.record_count)} fingerprint(s) for
        ${(preview.users || []).length} user(s).</p>
      ${dialog.foreign ? `<p class="msg show warn">This backup was made on a different Home
        Assistant.</p>` : ""}
      ${(dialog.problems || []).length ? `<p class="msg show warn">${dialog.problems.length}
        record(s) in this file are damaged and will be skipped: ${
          safe(dialog.problems.slice(0, 3).join("; "), 300)}</p>` : ""}
      <div class="item">${users}</div>
      ${more}
      <p class="hint">Your database holds ${(this._storage || {}).record_count || 0}
        fingerprint(s) today. Restoring adds ${esc(preview.new_count)} and refreshes
        ${esc(preview.refresh_count)}. ${preview.db_only_count} record(s) exist only in your
        database.</p>
      <label for="rs-mode">Records that are only in your database</label>
      <select id="rs-mode">
        <option value="merge"${dialog.mode === "replace" ? "" : " selected"}>Keep them (merge)</option>
        <option value="replace"${dialog.mode === "replace" ? " selected" : ""}
          >Delete them — make the database match the file exactly</option>
      </select>
      ${replacing ? `<label class="check"><input type="checkbox" id="rs-ack">
        I understand ${esc(preview.db_only_count)} record(s) will be deleted from the
        database</label>` : ""}
      <p class="hint">Nothing is written to any scanner by a restore. Afterwards the matrix shows
        which scanners are missing the restored fingerprints, and you choose what to push.</p>
      <div class="bar">
        <button id="rs-go" class="${replacing ? "danger" : ""}"${dialog.busy ? " disabled" : ""}
          >Restore ${esc(preview.record_count)} record(s)</button>
        ${refile}
        <button class="ghost" id="rs-cancel"${dialog.busy ? " disabled" : ""}>Cancel</button>
      </div>`, { title });
  }

  _renderClean() {
    const count = (this._storage || {}).record_count || 0;
    return this._renderDialog(`
      <p class="msg show err">This permanently deletes all ${count} fingerprint record(s) and
        their templates from Home Assistant. It cannot be undone.</p>
      <p class="hint">Your scanners are not touched: every fingerprint that opens a door today
        keeps working. What you lose is Home Assistant's copy — and with it the ability to repair
        a scanner, add a new one, or recover after a factory reset. Create a backup first if you
        have not.</p>
      <label for="cl-word">Type <b>DELETE</b> to confirm</label>
      <input type="text" id="cl-word" autocomplete="off" spellcheck="false">
      <p class="hint">Nothing happens until the word matches exactly.</p>
      <div class="bar">
        <button class="danger" id="cl-go" disabled>Delete all ${count} record(s)</button>
        <button class="ghost" id="cl-cancel">Cancel</button>
      </div>`, { title: "Delete everything in the database" });
  }

  // ------------------------------------------------------------- job report

  _renderJob() {
    const job = this._job;
    if (!job) return "";
    const running = !job.done;
    const total = job.total || 0;
    const counts = job.counts || { ok: 0, skipped: 0, failed: 0 };

    /* Newest first while running: a full re-render resets scrollTop, so appending at
       the bottom of a scrolling list would push each new result out of sight. Once
       done, grouped by outcome — failures first, because that is the order you act
       on them in. */
    const items = (job.items || []).slice();
    const ordered = running
      ? items.reverse()
      : items.sort((a, b) => {
          const rank = { failed: 0, skipped: 1, ok: 2 };
          return (rank[a.state] ?? 3) - (rank[b.state] ?? 3);
        });

    const rows = ordered.slice(0, MAX_PREVIEW_ROWS).map((item) => `
        <div class="finger">
          <div class="fname">${safe(item.label)}
            <div class="apid">${esc(shortApid(item.apid))}${
              item.scanner ? ` → ${safe(item.scanner, 40)}` : ""}</div>
            ${item.detail ? `<div class="person muted">${safe(item.detail, 200)}</div>` : ""}
          </div>
          <div class="chips">${this._chip(
            /* A skip borrows the "blocked" look because that is what it means here:
               permanent, and not something a retry can help. */
            item.state === "ok" ? "ok" : item.state === "skipped" ? "blocked" : "missing",
            item.state, item.reason || item.state)}</div>
        </div>`).join("");

    const bar = total
      ? `<div class="track" role="progressbar" aria-valuemin="0" aria-valuemax="${total}"
             aria-valuenow="${job.index || 0}" aria-label="${job.index || 0} of ${total} done">
           <div class="track-fill" style="width:${Math.round(((job.index || 0) / total) * 100)}%"></div>
         </div>`
      : "";

    if (running) {
      return `<div class="modal" id="job-modal">
          <div class="modal-box wide" role="dialog" aria-modal="true" aria-labelledby="job-title"
               tabindex="-1">
            <h2 id="job-title">${safe(job.title)}</h2>
            <p class="progress" role="status">${safe(job.message, 200)}</p>
            ${bar}
            <p class="hint">${counts.ok} done · ${counts.skipped} skipped · ${counts.failed} failed
              · ${Math.max(0, total - (job.index || 0))} to go. A few seconds each — leaving this
              page does not stop it.</p>
            <div class="joblist" id="job-list" aria-label="Result for each fingerprint">${rows}</div>
            <div class="bar">
              <button class="danger" id="job-stop"${job.cancelling ? " disabled" : ""}>${
                job.cancelling ? "Stopping…" : "Stop"}</button>
              <span class="hint" style="margin:0">${job.cancelling
                ? "Stopping after the current fingerprint — the scanner is mid-transfer."
                : "Fingerprints already copied are kept."}</span>
            </div>
            ${this._renderMessage()}
          </div>
        </div>`;
    }

    const heading = job.cancelled
      ? `Stopped — ${counts.ok} of ${total} done`
      : job.ok ? `Done — ${counts.ok} fingerprint(s)` : `${counts.ok} of ${total} done`;
    const verdict = job.cancelled
      ? `<p class="msg show warn">Stopped at your request. The ${counts.ok} already done are kept;
         the rest were not touched.</p>`
      : job.ok
        ? `<p class="msg show ok">All ${counts.ok} completed and verified on the scanner.</p>`
        : `<p class="msg show warn">${counts.ok} done, ${counts.skipped} skipped,
           ${counts.failed} failed. The ones that did not go through changed nothing — none of
           them was half-written.</p>`;

    return `<div class="modal" id="job-modal">
        <div class="modal-box wide" role="dialog" aria-modal="true" aria-labelledby="job-title"
             tabindex="-1">
          <h2 id="job-title">${esc(heading)}</h2>
          ${verdict}
          <div class="joblist">${rows}</div>
          <div class="bar">
            ${counts.failed ? `<button id="job-retry">Retry the ${counts.failed} that failed</button>` : ""}
            <button class="ghost" id="job-close">Close</button>
          </div>
          ${this._renderMessage()}
        </div>
      </div>`;
  }

  /* The picker and the live progress are ONE dialog, in that order, exactly as on the
     device's page. Keeping progress in the modal matters: the person is looking at this
     dialog and at the scanner, and moving the status back behind an overlay mid-enrolment
     would be the moment they most need to see it. */
  _renderEnroll() {
    const e = this._enroll;
    const busy = e && !e.done;
    if (!busy && !this._enrollOpen) return "";

    const body = busy ? this._renderEnrollProgress(e) : this._renderEnrollPicker();
    /* The message goes INSIDE the box. A failure to start belongs where the person is
       looking, not at the bottom of a page an overlay is covering. */
    return `<div class="modal" id="enroll-modal">
        <div class="modal-box" role="dialog" aria-modal="true" aria-label="Enroll fingerprint">
          ${body}
          ${this._renderMessage()}
        </div>
      </div>`;
  }

  _renderEnrollPicker() {
    const starting = this._enrollStarting;
    const users = this._data.users || [];
    const selected = users.find((u) => u.id === this._enrollUser) || users[0];
    const serial = this._data.scanner_serial || null;
    const used = new Set(((selected && selected.fingers) || [])
      .filter((f) => !isOtherScanner(f, serial)).map((f) => f.finger));
    return `<h2>Enroll fingerprint</h2>
        <p class="hint" style="margin-top:0">Pick who this finger belongs to, then press Enroll
          and follow the scanner.</p>
        <label for="en-user">User</label>
        <select id="en-user"${starting ? " disabled" : ""}>${users.map((u) => `<option value="${esc(u.id)}"${
          selected && u.id === selected.id ? " selected" : ""}>${esc(u.username)}</option>`).join("")}</select>
        <label for="en-finger">Finger</label>
        <select id="en-finger"${starting ? " disabled" : ""}>${Array.from({ length: FINGER_COUNT }, (_, i) => {
          const n = i + 1;
          return `<option value="${n}">Finger ${n}${used.has(n) ? " — occupied" : ""}</option>`;
        }).join("")}</select>
        <p class="hint">Choosing an occupied slot does not delete anything: the old fingerprint
          stays on the scanner and becomes unassigned.</p>
        <div class="bar">
          <button id="do-enroll"${starting ? " disabled" : ""}>${starting ? "Starting…" : "Enroll"}</button>
          <button class="ghost" id="close-enroll"${starting ? " disabled" : ""}>Cancel</button>
        </div>`;
  }

  _renderEnrollProgress(e) {
    return `<h2>Enrolling ${esc(e.username)} — finger ${esc(e.finger)}</h2>
        <p class="progress">${esc(e.message || "Working…")}</p>
        <p class="hint">Templates collected: ${esc(e.templates || 0)} · tries: ${esc(e.tries || 0)}</p>
        <div class="bar">
          <button class="danger" data-cancel-enroll="${esc(e.apid)}">Cancel enrollment</button>
        </div>`;
  }

  _renderMessage() {
    if (!this._message) return '<div class="msg"></div>';
    return `<div class="msg show ${esc(this._message.kind)}">${esc(this._message.text)}</div>`;
  }

  _personName(entityId) {
    const found = this._persons.find((p) => p.entity_id === entityId);
    return found ? found.name : entityId;
  }

  // --------------------------------------------------------------------- wiring

  _wire() {
    const root = this.shadowRoot;
    const on = (selector, event, handler) => {
      const node = root.getElementById(selector);
      if (node) node.addEventListener(event, handler);
    };

    // ---- top bar and navigation ---------------------------------------------
    /* What Home Assistant's own ☰ button sends: the sidebar listens for it on the way up. */
    on("tb-menu", "click", () => this.dispatchEvent(
      new Event("hass-toggle-menu", { bubbles: true, composed: true })));
    /* Links keep their href for middle-click and "open in new tab"; a plain left click
       navigates in place, as every link inside Home Assistant does. */
    const plain = (ev) => !(ev.button || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey);
    root.querySelectorAll("[data-nav]").forEach((el) =>
      el.addEventListener("click", (ev) => {
        if (!plain(ev)) return;
        ev.preventDefault();
        this._navigate(el.getAttribute("data-nav"));
      }));
    root.querySelectorAll("[data-nav-away]").forEach((el) =>
      el.addEventListener("click", (ev) => {
        if (!plain(ev)) return;
        ev.preventDefault();
        this._navigateAway(el.getAttribute("data-nav-away"));
      }));

    // ---- storage view -------------------------------------------------------
    on("sync-to-storage", "click", () => this._openSyncTo());
    on("storage-sync", "click", () => this._openSyncFrom());
    on("storage-backup", "click", () => this._openDialog({ kind: "backup", encrypt: true }));
    on("storage-restore", "click", () => this._openDialog({ kind: "restore" }));
    on("storage-clean", "click", () => this._openDialog({ kind: "clean" }));
    on("storage-push", "click", () => this._startPush({}));

    on("dlg", "click", (ev) => {
      /* Backdrop only — a click that began inside the box and drifted out while
         selecting text must not count as "dismiss". */
      if (ev.target === ev.currentTarget) this._closeDialog();
    });

    on("sf-scanner", "change", (ev) => {
      this._dialog.entryId = ev.target.value;
      this._render();
    });
    on("sf-go", "click", () => this._startSyncFrom());
    on("sf-cancel", "click", () => this._closeDialog());

    on("storage-enroll", "click", () => this._openStorageEnroll());
    on("en2-scanner", "change", (ev) => this._storageEnrollScanner(ev.target.value));
    on("en2-user", "change", (ev) => { this._dialog.userId = ev.target.value; this._render(); });
    on("en2-finger", "change", (ev) => {
      this._dialog.finger = Number(ev.target.value);
      this._render();
    });
    on("en2-go", "click", () => this._startStorageEnroll());
    on("en2-cancel", "click", () => this._closeDialog());
    on("pg-go", "click", () => this._startPurge());
    on("pg-cancel", "click", () => this._closeDialog());
    on("pu-go", "click", () => this._startPurgeUser());
    on("pu-cancel", "click", () => this._closeDialog());

    on("st-go", "click", () => this._startSyncTo());
    on("st-cancel", "click", () => this._closeDialog());

    on("bk-plain", "change", (ev) => {
      this._dialog.encrypt = !ev.target.checked;
      this._render();
    });
    on("bk-go", "click", () => this._createBackup());
    on("bk-cancel", "click", () => this._closeDialog());

    on("rs-file", "change", (ev) => this._pickRestoreFile(ev.target.files && ev.target.files[0]));
    on("rs-refile", "click", () => {
      this._dialog = { kind: "restore" };
      this._render();
    });
    on("rs-unlock", "click", () => this._inspectRestore());
    on("rs-mode", "change", (ev) => {
      this._dialog.mode = ev.target.value;
      this._render();
    });
    on("rs-go", "click", () => this._commitRestore());
    on("rs-cancel", "click", () => this._closeDialog());

    /* Enabled straight on the node, without a re-render: re-rendering on every
       keystroke would fight the caret. The word is checked again on click, and
       again on the server — a check that only happens in the page proves nothing. */
    on("cl-word", "input", (ev) => {
      const button = root.getElementById("cl-go");
      if (button) button.disabled = ev.target.value !== "DELETE";
    });
    on("cl-go", "click", () => this._cleanStorage());
    on("cl-cancel", "click", () => this._closeDialog());

    on("job-stop", "click", () => this._stopJob());
    on("job-close", "click", () => this._closeDialog());
    on("job-retry", "click", () => this._retryFailed());
    on("job-modal", "click", (ev) => {
      if (ev.target === ev.currentTarget) this._closeDialog();
    });

    on("reload", "click", () => this._refresh());
    on("storage-refresh", "click", () => this._refresh());
    on("add-user", "click", () => this._addUser());
    on("start-enroll", "click", () => {
      this._enrollOpen = true;
      this._enrollUser = null;
      this._render();
    });
    on("close-enroll", "click", () => this._closeEnroll());
    on("do-enroll", "click", () => this._doEnroll());
    on("en-user", "change", (ev) => { this._enrollUser = ev.target.value; this._render(); });

    /* A click on the backdrop closes it, but only on the backdrop itself — a click that
       started inside the box and drifted out while selecting text must not count. */
    on("enroll-modal", "click", (ev) => {
      if (ev.target === ev.currentTarget) this._closeEnroll();
    });
    on("cancel-edit", "click", () => { this._editing = null; this._render(); });

    root.querySelectorAll("[data-edit]").forEach((el) =>
      el.addEventListener("click", () => {
        this._editing = el.getAttribute("data-edit");
        this._message = null;
        this._render();
      }));
    root.querySelectorAll("[data-save]").forEach((el) =>
      el.addEventListener("click", () => this._saveUser(el.getAttribute("data-save"))));
    root.querySelectorAll("[data-deluser]").forEach((el) =>
      el.addEventListener("click", () => this._deleteUser(el.getAttribute("data-deluser"))));
    root.querySelectorAll("[data-delfp]").forEach((el) =>
      el.addEventListener("click", () => this._deleteFingerprint(el.getAttribute("data-delfp"))));
    root.querySelectorAll("[data-assign]").forEach((el) =>
      el.addEventListener("click", () => this._assign(el.getAttribute("data-assign"))));
    root.querySelectorAll("[data-delall-unassigned]").forEach((el) =>
      el.addEventListener("click", () => this._deleteAllUnassigned()));
    /* Nothing is preselected on an unassigned fingerprint: with 30 of them in a column, a
       default "first user, finger 1" is one careless click from putting a stranger's finger
       in someone's slot. Assign stays inert until both the user and the finger are chosen. */
    root.querySelectorAll("[data-assign-user]").forEach((userSel) => {
      const apid = userSel.getAttribute("data-assign-user");
      const fingerSel = root.querySelector(`[data-assign-finger="${apid}"]`);
      const button = root.querySelector(`[data-assign="${apid}"]`);
      const sync = () => { if (button) button.disabled = !(userSel.value && fingerSel && fingerSel.value); };
      userSel.addEventListener("change", sync);
      if (fingerSel) fingerSel.addEventListener("change", sync);
    });
    root.querySelectorAll("[data-cancel-enroll]").forEach((el) =>
      el.addEventListener("click", () => this._cancelEnroll(el.getAttribute("data-cancel-enroll"))));
    root.querySelectorAll("[data-push]").forEach((el) =>
      el.addEventListener("click", () => this._startPush({ apids: [el.getAttribute("data-push")] })));
    root.querySelectorAll("[data-purge]").forEach((el) =>
      el.addEventListener("click", () => this._openPurge(
        el.getAttribute("data-purge"), el.getAttribute("data-purge-label"))));
    root.querySelectorAll("[data-adopt]").forEach((el) =>
      el.addEventListener("click", () => this._adopt(
        el.getAttribute("data-adopt"), el.getAttribute("data-adopt-entry"))));

    root.querySelectorAll("[data-purge-user]").forEach((el) =>
      el.addEventListener("click", () => this._openPurgeUser({
        key: el.getAttribute("data-purge-user"),
        label: el.getAttribute("data-purge-user-label"),
      })));
    root.querySelectorAll("[data-purge-user-entry]").forEach((el) =>
      el.addEventListener("click", () => this._openPurgeUser({
        entryId: this._entryId,
        userId: el.getAttribute("data-purge-user-entry"),
        label: el.getAttribute("data-purge-user-label"),
      })));

    /* One user: toggled in place, no re-render, so focus stays on the arrow. */
    root.querySelectorAll("[data-fold]").forEach((el) =>
      el.addEventListener("click", () => {
        const key = el.getAttribute("data-fold");
        const open = !this._openUsers.has(key);
        if (open) this._openUsers.add(key); else this._openUsers.delete(key);
        el.setAttribute("aria-expanded", String(open));
        el.title = `${open ? "Hide" : "Show"} fingers`;
        const list = el.closest(".item")?.querySelector(".fingers");
        if (list) list.hidden = !open;
      }));
    /* Show / Hide all: every user in the same card. */
    root.querySelectorAll("[data-fold-all]").forEach((el) =>
      el.addEventListener("click", () => {
        const open = el.getAttribute("data-fold-all") === "open";
        el.closest(".card")?.querySelectorAll("[data-fold]").forEach((b) => {
          const key = b.getAttribute("data-fold");
          if (open) this._openUsers.add(key); else this._openUsers.delete(key);
        });
        this._render();
      }));
  }

  // --------------------------------------------------------------------- actions

  async _call(message, okText) {
    try {
      const result = await this._ws(message);
      if (okText) this._say(okText, "ok");
      return result;
    } catch (err) {
      this._say(err.message || String(err), "err");
      return null;
    }
  }

  // ------------------------------------------------------- storage actions

  _openDialog(dialog) {
    this._dialog = dialog;
    this._message = null;
    this._render();
  }

  _openSyncFrom() {
    const first = (this._storage.scanners || []).find((s) => s.loaded) || {};
    this._openDialog({ kind: "syncFrom", entryId: first.entry_id });
  }

  async _startSyncFrom() {
    const dialog = this._dialog;
    if (!dialog.entryId) return;
    dialog.busy = true;
    this._render();
    const result = await this._call({
      type: "ekey_ha_app/storage/sync_from_scanner",
      entry_id: dialog.entryId,
    });
    if (result) {
      this._dialog = null;
      this._job = result;
    } else {
      dialog.busy = false;
    }
    this._render();
  }

  /* Enrolling from the database side. The user list has to come from the scanner
     that will do the enrolling — the database knows people, but a fingerprint is
     assigned to a user id that only exists on that backend. */
  async _openStorageEnroll() {
    const loaded = (this._storage.scanners || []).filter((s) => s.loaded);
    if (!loaded.length) {
      this._say("No scanner is loaded, so there is nothing to enrol on.", "warn");
      return;
    }
    this._openDialog({ kind: "enroll", entryId: loaded[0].entry_id, finger: 1 });
    await this._storageEnrollScanner(loaded[0].entry_id);
  }

  async _storageEnrollScanner(entryId) {
    const dialog = this._dialog;
    if (!dialog) return;
    dialog.entryId = entryId;
    dialog.users = null;              // re-read: a different scanner, different users
    dialog.userId = null;
    dialog.taken = [];
    this._render();

    const data = await this._call({ type: "ekey_ha_app/users/get", entry_id: entryId });
    /* The dialog may have been closed, or another scanner picked, while this was in
       flight — the answer then belongs to a dialog that is gone. */
    if (!this._dialog || this._dialog !== dialog || dialog.entryId !== entryId) return;
    const users = (data && data.users) || [];
    dialog.users = users;
    dialog.userId = users.length ? users[0].id : null;
    dialog.taken = this._takenFingers(users, dialog.userId);
    this._render();
  }

  _takenFingers(users, userId) {
    const user = (users || []).find((u) => u.id === userId);
    const serial = (this._data && this._data.scanner_serial) || null;
    return ((user && user.fingers) || [])
      .filter((f) => !isOtherScanner(f, serial)).map((f) => f.finger);
  }

  async _startStorageEnroll() {
    const dialog = this._dialog;
    if (!dialog.entryId || !dialog.userId) return;
    dialog.busy = true;
    this._render();
    const result = await this._call({
      type: "ekey_ha_app/storage/enroll",
      entry_id: dialog.entryId,
      user_id: dialog.userId,
      finger: dialog.finger || 1,
    });
    if (result) {
      this._dialog = null;
      this._job = result;
    } else {
      dialog.busy = false;
    }
    this._render();
  }

  /* Deleting everywhere. The holders are read off the same chips the row is already
     showing, so the confirmation names the doors the operator can see. */
  _openPurge(apid, label) {
    const record = this._recordFor(apid);
    const holders = [];
    const unknown = [];
    for (const scanner of (this._storage.scanners || [])) {
      const state = record ? this._cellState(record, scanner) : "unknown";
      if (state === "ok") holders.push(scanner.title);
      else if (state === "unknown") unknown.push(scanner.title);
    }
    this._openDialog({ kind: "purge", apid, label: label || apid, holders, unknown });
  }

  /* `key` from the storage list, or `entryId` + `userId` from a scanner's user editor —
     the server resolves the latter to the same database person. */
  _openPurgeUser({ key = null, entryId = null, userId = null, label = "" }) {
    const stored = key ? (this._storage?.users || []).find((u) => u.key === key) : null;
    this._openDialog({
      kind: "purgeUser", key, entryId, userId, label: label || key || userId,
      fingers: stored ? stored.fingers.length : null,
    });
  }

  async _startPurgeUser() {
    const dialog = this._dialog;
    dialog.busy = true;
    this._render();
    const message = dialog.key
      ? { type: "ekey_ha_app/storage/purge_user", key: dialog.key, confirm: dialog.key }
      : { type: "ekey_ha_app/storage/purge_user", entry_id: dialog.entryId,
          user_id: dialog.userId, confirm: dialog.userId };
    const result = await this._call(message);
    if (result) {
      this._dialog = null;
      this._editing = null;
      this._job = result;
    } else {
      dialog.busy = false;
    }
    this._render();
  }

  _recordFor(apid) {
    for (const user of (this._storage.users || [])) {
      for (const finger of (user.fingers || [])) {
        if (finger.apid === apid) return finger;
      }
    }
    return null;
  }

  async _startPurge() {
    const dialog = this._dialog;
    dialog.busy = true;
    this._render();
    const result = await this._call({
      type: "ekey_ha_app/storage/purge_fingerprint",
      apid: dialog.apid,
      /* Echoed back deliberately: the server re-checks that the confirmation names
         the fingerprint being deleted, so a mis-wired button cannot delete a
         different one. */
      confirm: dialog.apid,
    });
    if (result) {
      this._dialog = null;
      this._job = result;
    } else {
      dialog.busy = false;
    }
    this._render();
  }

  /* From a real scanner's card: the same job, previewed first so nobody approves a
     minutes-long operation over a list they cannot see. */
  async _openSyncTo() {
    this._openDialog({ kind: "syncTo", entryId: this._entryId, preview: null });
    const preview = await this._call({
      type: "ekey_ha_app/storage/scanner_preview",
      entry_id: this._entryId,
    });
    if (!this._dialog || this._dialog.kind !== "syncTo") return;   // closed meanwhile
    this._dialog.preview = preview || { list_known: false, items: [] };
    this._render();
  }

  async _startSyncTo() {
    const dialog = this._dialog;
    dialog.busy = true;
    this._render();
    /* The APIDs that were shown, not "whatever is there now" — what runs is what
       was approved. */
    const apids = (dialog.preview.items || []).map((item) => item.apid);
    const result = await this._call({
      type: "ekey_ha_app/storage/sync_from_scanner",
      entry_id: dialog.entryId,
      apids,
    });
    if (result) {
      this._dialog = null;
      this._job = result;
    } else {
      dialog.busy = false;
    }
    this._render();
  }

  async _adopt(apid, entryId) {
    const result = await this._call({
      type: "ekey_ha_app/storage/sync_from_scanner",
      entry_id: entryId,
      apids: [apid],
    });
    if (result) this._job = result;
    this._render();
  }

  async _startPush(options) {
    const message = { type: "ekey_ha_app/storage/push" };
    if (options.apids) message.apids = options.apids;
    if (options.entry_ids) message.entry_ids = options.entry_ids;
    const result = await this._call(message);
    if (result) {
      this._dialog = null;
      this._job = result;
    }
    this._render();
  }

  async _stopJob() {
    if (!this._job) return;
    this._job.cancelling = true;
    this._render();
    await this._call({
      type: "ekey_ha_app/storage/job/cancel",
      job_id: this._job.job_id,
    });
  }

  /* Only the failures. A skip is permanent — a device variant cannot be changed
     from here — and offering to retry one teaches people to click it forever. */
  async _retryFailed() {
    const failed = (this._job.items || []).filter((item) => item.state === "failed");
    if (!failed.length) return;
    /* A failed delete is retried as the delete. Falling through to the push below would
       copy the fingerprint BACK onto the scanners that were supposed to lose it. */
    const { kind, target } = this._job;
    if (kind === "purge_user" || kind === "purge_fingerprint") {
      if (!target) return;
      this._job = null;
      const result = await this._call(kind === "purge_user"
        ? { type: "ekey_ha_app/storage/purge_user", key: target, confirm: target }
        : { type: "ekey_ha_app/storage/purge_fingerprint", apid: target, confirm: target });
      if (result) this._job = result;
      this._render();
      return;
    }
    const apids = [...new Set(failed.map((item) => item.apid))];
    const entryIds = [...new Set(failed.map((item) => item.entry_id).filter(Boolean))];
    this._job = null;
    await this._startPush({ apids, entry_ids: entryIds });
  }

  async _createBackup() {
    const root = this.shadowRoot;
    const dialog = this._dialog;
    const encrypt = dialog.encrypt !== false;
    let passphrase = null;

    if (encrypt) {
      const first = (root.getElementById("bk-pass") || {}).value || "";
      const second = (root.getElementById("bk-pass2") || {}).value || "";
      if (!first) {
        this._say('Enter a passphrase, or choose “Save without encryption”.', "warn");
        return;
      }
      if (first !== second) {
        this._say("The two passphrases do not match.", "warn");
        return;
      }
      if (first.length < 8) {
        this._say("Use at least 8 characters.", "warn");
        return;
      }
      passphrase = first;
    }

    dialog.busy = true;
    this._render();

    const handle = await this._call({
      type: "ekey_ha_app/storage/backup/begin",
      encrypt,
      ...(passphrase ? { passphrase } : {}),
    });
    if (!handle) {
      dialog.busy = false;
      this._render();
      return;
    }

    dialog.downloadId = handle.download_id;
    this._job = {
      job_id: `backup-${handle.download_id}`,
      title: "Preparing the backup file",
      total: handle.chunks,
      index: 0,
      counts: { ok: 0, skipped: 0, failed: 0 },
      message: `Downloading part 1 of ${handle.chunks}…`,
      items: [],
      done: false,
      local: true,
    };
    this._render();

    const parts = [];
    try {
      for (let index = 0; index < handle.chunks; index++) {
        if (this._job && this._job.cancelling) break;
        const chunk = await this._ws({
          type: "ekey_ha_app/storage/backup/chunk",
          download_id: handle.download_id,
          index,
        });
        parts.push(b64ToBytes(chunk.data));
        this._job.index = index + 1;
        this._job.message = `Downloading part ${index + 1} of ${handle.chunks}…`;
        this._render();
      }
    } catch (err) {
      this._job = null;
      this._dialog = null;
      this._say(`The backup could not be downloaded: ${err.message || err}`, "err");
      this._render();
      return;
    }

    await this._ws({
      type: "ekey_ha_app/storage/backup/end",
      download_id: handle.download_id,
    }).catch(() => {});

    const total = parts.reduce((sum, part) => sum + part.length, 0);
    if (total !== handle.size) {
      /* A length check only: a SHA-256 here would need window.crypto.subtle, which
         does not exist over plain HTTP. The file carries its own digest, which the
         server checks on restore. */
      this._job = null;
      this._dialog = null;
      this._say(`The backup came back incomplete (${humanBytes(total)} of `
        + `${humanBytes(handle.size)}). Nothing was saved — try again.`, "err");
      this._render();
      return;
    }

    this._download(parts, handle.filename);
    this._job = null;
    this._dialog = null;
    this._say(`Backup saved as ${handle.filename} (${(this._storage || {}).record_count || 0} `
      + `records, ${humanBytes(handle.size)}). Check your browser's downloads.`, "ok");
    this._render();
  }

  /* This panel is a real Home Assistant page, not a sandboxed frame, so a Blob and
     a temporary <a download> is all a save needs — and it keeps the integration free
     of an HTTP view, which would be a second authenticated surface to look after. */
  _download(parts, filename) {
    const blob = new Blob(parts, { type: "application/octet-stream" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    this.shadowRoot.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  async _pickRestoreFile(file) {
    if (!file) return;
    if (file.size > MAX_RESTORE_BYTES) {
      this._say(`That file is ${humanBytes(file.size)} — too large to be an ekey backup. `
        + "Nothing has been read.", "err");
      return;
    }
    /* Stashed BEFORE any re-render: input[type=file].value cannot be set
       programmatically, so the File object must never be the only copy of itself. */
    this._dialog.file = { name: file.name, size: file.size, handle: file };
    this._dialog.uploading = true;
    this._dialog.chunks = Math.max(1, Math.ceil(file.size / CHUNK_BYTES));
    this._dialog.sent = 0;
    this._render();

    try {
      const begun = await this._ws({
        type: "ekey_ha_app/storage/restore/begin",
        filename: file.name,
        size: file.size,
        chunks: this._dialog.chunks,
      });
      this._dialog.uploadId = begun.upload_id;

      for (let index = 0; index < this._dialog.chunks; index++) {
        const slice = file.slice(index * CHUNK_BYTES, (index + 1) * CHUNK_BYTES);
        const bytes = new Uint8Array(await slice.arrayBuffer());
        await this._ws({
          type: "ekey_ha_app/storage/restore/chunk",
          upload_id: begun.upload_id,
          index,
          data: bytesToB64(bytes),
        });
        this._dialog.sent = index + 1;
        this._render();
      }
    } catch (err) {
      this._dialog = { kind: "restore" };
      this._say(`That file could not be sent: ${err.message || err}`, "err");
      this._render();
      return;
    }

    this._dialog.uploading = false;
    await this._inspectRestore();
  }

  async _inspectRestore() {
    const dialog = this._dialog;
    const root = this.shadowRoot;
    const passphrase = (root.getElementById("rs-pass") || {}).value || "";
    dialog.busy = true;
    this._render();

    const result = await this._call({
      type: "ekey_ha_app/storage/restore/inspect",
      upload_id: dialog.uploadId,
      ...(passphrase ? { passphrase } : {}),
    });
    dialog.busy = false;
    if (!result) {
      this._render();
      return;
    }
    dialog.header = result.header;
    dialog.needsPassphrase = result.needs_passphrase;
    dialog.preview = result.preview;
    dialog.problems = result.problems;
    dialog.foreign = result.foreign;
    dialog.passphrase = passphrase;
    dialog.mode = dialog.mode || "merge";
    this._render();
  }

  async _commitRestore() {
    const dialog = this._dialog;
    const root = this.shadowRoot;
    const mode = dialog.mode || "merge";
    const deletes = (dialog.preview || {}).db_only_count || 0;

    if (mode === "replace" && deletes > 0) {
      const ack = root.getElementById("rs-ack");
      if (!ack || !ack.checked) {
        this._say(`Tick the box to confirm that ${deletes} record(s) will be deleted.`, "warn");
        return;
      }
    }

    dialog.busy = true;
    this._render();
    const result = await this._call({
      type: "ekey_ha_app/storage/restore/commit",
      upload_id: dialog.uploadId,
      ...(dialog.passphrase ? { passphrase: dialog.passphrase } : {}),
      mode,
      confirm_delete: mode === "replace" ? deletes : 0,
    });
    if (!result) {
      dialog.busy = false;
      this._render();
      return;
    }
    this._dialog = null;
    this._stale = false;
    this._say(`Restored ${result.restored} record(s): ${result.added} added, `
      + `${result.refreshed} refreshed, ${result.deleted} deleted.`
      + ((result.problems || []).length
        ? ` ${result.problems.length} damaged record(s) were skipped.` : ""), "ok");
    await this._loadStorage();
  }

  async _cleanStorage() {
    const root = this.shadowRoot;
    const word = (root.getElementById("cl-word") || {}).value || "";
    if (word !== "DELETE") {
      this._say("Type DELETE to confirm.", "warn");
      return;
    }
    const result = await this._call(
      { type: "ekey_ha_app/storage/clean", confirm: "DELETE" },
      null,
    );
    if (result) {
      this._dialog = null;
      this._say(`Deleted ${result.removed} record(s) from the database. Your scanners are `
        + "unchanged and every fingerprint on them still works.", "ok");
      await this._loadStorage();
    } else {
      this._render();
    }
  }

  async _addUser() {
    const root = this.shadowRoot;
    const name = (root.getElementById("new-name").value || "").trim();
    if (!name) { this._say("Enter a name first.", "warn"); return; }
    const person = root.getElementById("new-person").value || null;
    const result = await this._call(
      { type: "ekey_ha_app/users/add", entry_id: this._entryId, username: name, ha_person: person },
      `Added "${name}".`,
    );
    if (result) await this._load();
  }

  async _saveUser(userId) {
    const root = this.shadowRoot;
    const name = (root.getElementById("edit-name").value || "").trim();
    const person = root.getElementById("edit-person").value || null;
    if (!name) { this._say("The name cannot be blank.", "warn"); return; }
    const result = await this._call({
      type: "ekey_ha_app/users/update",
      entry_id: this._entryId,
      user_id: userId,
      username: name,
      ha_person: person,
    }, "Saved.");
    if (result) { this._editing = null; await this._load(); }
  }

  async _deleteUser(userId) {
    const user = (this._data.users || []).find((u) => u.id === userId);
    const serial = (this._data && this._data.scanner_serial) || null;
    const count = ((user && user.fingers) || []).filter((f) => !isOtherScanner(f, serial)).length;
    const question = count
      ? `Delete "${user.username}" and its ${count} fingerprint(s) from the scanner?`
      : `Delete "${user ? user.username : userId}"?`;
    if (!confirm(question)) return;
    const result = await this._call(
      { type: "ekey_ha_app/users/delete", entry_id: this._entryId, user_id: userId },
      "User deleted.",
    );
    if (result) { this._editing = null; await this._load(); } else { await this._load(); }
  }

  async _deleteFingerprint(apid) {
    if (!confirm("Delete this fingerprint from the scanner?")) return;
    const result = await this._call(
      { type: "ekey_ha_app/fingerprints/delete", entry_id: this._entryId, apid },
      "Fingerprint deleted.",
    );
    // Reload either way: on failure the sensor may still hold it, and the list
    // must reflect what the sensor actually has rather than what we hoped.
    await this._load();
    return result;
  }

  /* Every fingerprint on the scanner that no user owns, one after another (the scanner
     answers one request at a time). Each delete is verified on the sensor by the backend
     (`fingerprints/delete`), so a failure stops the run and says how far it got. */
  async _deleteAllUnassigned() {
    const orphans = [...((this._data && this._data.unassigned) || [])];
    if (!orphans.length) return;
    if (!confirm(
      `Delete all ${orphans.length} unassigned fingerprint(s) from the scanner?\n\n` +
      "None of them belongs to a user. This cannot be undone.")) return;
    let done = 0;
    for (const apid of orphans) {
      this._say(`Deleting unassigned fingerprints… ${done + 1} of ${orphans.length}`, "ok");
      const result = await this._call(
        { type: "ekey_ha_app/fingerprints/delete", entry_id: this._entryId, apid });
      if (!result) {
        this._say(`Stopped after ${done} of ${orphans.length}: the scanner did not confirm a delete. Try again.`, "err");
        await this._load();
        return;
      }
      done += 1;
    }
    await this._load();
    this._say(`${done} unassigned fingerprint(s) deleted.`, "ok");
  }

  async _assign(apid) {
    const root = this.shadowRoot;
    const userSel = root.querySelector(`[data-assign-user="${apid}"]`);
    const fingerSel = root.querySelector(`[data-assign-finger="${apid}"]`);
    if (!userSel || !fingerSel || !userSel.value || !fingerSel.value) return;
    const result = await this._call({
      type: "ekey_ha_app/fingerprints/assign",
      entry_id: this._entryId,
      apid,
      user_id: userSel.value,
      finger: parseInt(fingerSel.value, 10),
    });
    if (result) {
      const evicted = (result.evicted || []).filter(Boolean);
      this._say(
        evicted.length
          ? "Assigned. The fingerprint that held that slot is now unassigned (still on the scanner)."
          : "Assigned.",
        "ok",
      );
      await this._load();
    }
  }

  async _doEnroll() {
    const root = this.shadowRoot;
    const userId = root.getElementById("en-user").value;
    const finger = parseInt(root.getElementById("en-finger").value, 10);
    this._message = null;

    /* The dialog stays open across the round trip, and only hands over to the progress
       view once the scanner has actually accepted the request. It used to close first,
       which was survivable while this was an inline block: as a modal, a failure would
       take the dialog away and leave its reason behind an overlay that no longer exists. */
    this._enrollStarting = true;
    this._render();

    const result = await this._call({
      type: "ekey_ha_app/enroll/start",
      entry_id: this._entryId,
      user_id: userId,
      finger,
    });

    this._enrollStarting = false;
    if (result) {
      this._enrollOpen = false;
      this._enroll = result.status || { apid: result.apid, done: false, message: "Starting…" };
    }
    this._render();
  }

  async _cancelEnroll(apid) {
    await this._call(
      { type: "ekey_ha_app/enroll/cancel", entry_id: this._entryId, apid },
      "Enrollment cancelled.",
    );
    this._enroll = null;
    await this._load();
  }
}

/* The pure helpers, hung off the class so the render test can reach them. This
   module has no exports by design — it is loaded for its side effect of defining
   the element — and these four are worth covering directly: a base64 bug would not
   show up as an error, it would show up as a backup file that cannot be restored
   six months from now. parseRoute is here because a URL that maps to the wrong view
   renders perfectly well — just somewhere else. */
EkeyPanel.helpers = { bytesToB64, b64ToBytes, clip, humanBytes, parseRoute };

if (!customElements.get("ekey-panel")) {
  customElements.define("ekey-panel", EkeyPanel);
}
