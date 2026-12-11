// Pure pieces of the notification history, kept here so node can test them.

export const LIMIT = 200;

// How long an entry holds the island in ms, 0 until dismissed: its app's rule, then its expireTimeout, where -1 asks for the default, 5 s or until dismissed for a critical.
export const holdMs = (entry, rule) => (rule?.stays >= 0 ? rule.stays : entry.timeout >= 0 ? entry.timeout : entry.critical ? 0 : 5000);

// The undismissed criticals waiting to take the island back, newest first: the one leaving joins them when it stays until dismissed, and the one arriving leaves them.
export function setAside(waiting, leaving, arriving, rules = {}) {
  const kept = waiting.filter((e) => e.key !== arriving);
  if (leaving && leaving.key !== arriving && leaving.critical && holdMs(leaving, ruleOf(rules, leaving.app)) === 0) kept.push(leaving);
  return kept.sort((a, b) => b.time - a.time);
}

// A hold paused under the pointer or Mod+I gets back what it had left, but never less than 1.5 s to read it once let go; one paused as its Tick was due has 0 or less left. 0 is until dismissed.
export const resumeMs = (entry, left, rule) => (holdMs(entry, rule) > 0 ? Math.max(left, 1500) : 0);

// Whether an entry takes the island, given its app's rule: a muted app's do not, but a critical still does; under Do Not Disturb only criticals and unmuted apps let through do.
export const shows = (entry, rule, dnd) => entry.critical || (!rule?.muted && (!dnd || rule?.dnd === true));

// Rules key on the exact app name, which a sender may make __proto__ or constructor, so a name is only ever an own key.
export const ruleOf = (rules, app) => (Object.prototype.hasOwnProperty.call(rules, app) ? rules[app] : undefined);

const put = (o, key, value) => Object.defineProperty(o, key, { value, enumerable: true, writable: true, configurable: true });

// A rule left with nothing on is dropped.
function withRule(rules, app, rule) {
  const kept = {};
  for (const a of Object.keys(rules)) if (a !== app) put(kept, a, rules[a]);
  if (Object.keys(rule).length > 0) put(kept, app, rule);
  return kept;
}

export function toggle(rules, app, field) {
  const rule = Object.assign({}, ruleOf(rules, app));
  if (rule[field]) delete rule[field];
  else rule[field] = true;
  return withRule(rules, app, rule);
}

// How long an app stays, in the order s cycles it; 0 is until dismissed, and past the last the app's own time comes back.
const STAYS = [3000, 10000, 0];

export function cycleStay(rules, app) {
  const rule = Object.assign({}, ruleOf(rules, app));
  const next = STAYS[STAYS.indexOf(rule.stays) + 1];
  if (next === undefined) delete rule.stays;
  else rule.stays = next;
  return withRule(rules, app, rule);
}

// The Stays on screen pills in the order the rules tile draws them; -1 is Default, the app's own time.
const STAY_PILLS = [-1, 3000, 10000, 0];

export function setStays(rules, app, ms) {
  const rule = Object.assign({}, ruleOf(rules, app));
  if (ms >= 0) rule.stays = ms;
  else delete rule.stays;
  return withRule(rules, app, rule);
}

// h and l step along the pills, stopping at either end.
export function stepStays(rules, app, dir) {
  const stays = ruleOf(rules, app)?.stays;
  const at = STAY_PILLS.indexOf(stays >= 0 ? stays : -1);
  return setStays(rules, app, STAY_PILLS[Math.max(0, Math.min(STAY_PILLS.length - 1, at + dir))]);
}

const stayText = (ms) => (ms === 0 ? 'until dismissed' : ms / 1000 + ' s');

export const ruleText = (rule) => (rule?.muted ? ' · muted' : '') + (rule?.dnd ? ' · through DND' : '') + (rule?.stays >= 0 ? ' · stays ' + stayText(rule.stays) : '');

// The actions drawn as chips under a notification, keyed 1 to 3: default is Enter and a click on the card, and Chromium's per-site settings action is dropped.
export const chipsOf = (actions) =>
  (actions || [])
    .filter((a) => a.identifier !== 'default' && a.identifier !== 'settings')
    .slice(0, 3)
    .map((a, i) => ({ key: String(i + 1), identifier: a.identifier, text: a.text }));

// The window an action raises: the app's most recently focused one, whose app id is the desktop entry or the app name, or ends in the name's words as a reverse-domain id does (Telegram Desktop runs as org.telegram.desktop), ignoring case; null when it has none.
export function raiseTarget(windows, entry) {
  const names = [entry.desktopEntry, entry.app].filter((n) => n).map((n) => n.toLowerCase().replace(/\.desktop$/, ''));
  const at = (w) => (w.focus_timestamp ? w.focus_timestamp.secs * 1e9 + w.focus_timestamp.nanos : -1);
  const ours = (id) => names.some((n) => id === n || id.endsWith('.' + n.split(/\s+/).join('.')));
  const mine = windows.filter((w) => ours((w.app_id || '').toLowerCase()));
  return mine.length ? mine.reduce((a, b) => (at(b) > at(a) ? b : a)).id : null;
}

// The older entry a notification replaces: one from its app, by the exact name, in the same stack; or, with no stack, a word-for-word copy from 2 s or less before, as a web app open in two tabs sends one reminder per tab. Files and a Mail thread count, since every screenshot toast says the same words about a different file, and a click opens the thread.
const same = (a, b) => JSON.stringify(a ?? []) === JSON.stringify(b ?? []);
const copyOf = (h, e) => h.app === e.app && h.summary === e.summary && h.body === e.body && (h.mailThread ?? '') === (e.mailThread ?? '') && same(h.files, e.files) && same(h.actions, e.actions) && Math.abs(e.time - h.time) <= 2000;
export const stacked = (history, entry) => history.find((h) => (entry.stack ? h.app === entry.app && h.stack === entry.stack : copyOf(h, entry)))?.key ?? null;

export const addEntry =(history, entry) => [entry].concat(history).slice(0, LIMIT);

const isEntry = (e) =>
  e !== null && typeof e === 'object' && typeof e.key === 'string' && typeof e.app === 'string' && typeof e.summary === 'string' && typeof e.body === 'string' && typeof e.time === 'number';

// The store is written by the shell alone, but a hand edit or a cut-off write must not stop it loading.
export function parseStore(text) {
  let data = null;
  try {
    data = JSON.parse(text);
  } catch (e) {
    data = null;
  }
  if (data === null || typeof data !== 'object' || !Array.isArray(data.history)) return { dnd: false, rules: {}, history: [] };
  const seen = {};
  const unique = data.history
    .filter(isEntry)
    .filter((e) => {
      if (seen[e.key]) return false;
      seen[e.key] = true;
      return true;
    })
    .map((e) => {
      if (!('files' in e) || validFiles(e.files)) return e;
      const kept = Object.assign({}, e);
      delete kept.files;
      return kept;
    });
  return { dnd: data.dnd === true, rules: validRules(data.rules), history: unique.slice(0, LIMIT) };
}

// A store from before per-app rules has none; a rule keeps only what m, i and s can set.
function validRules(rules) {
  let kept = {};
  if (rules === null || typeof rules !== 'object' || Array.isArray(rules)) return kept;
  for (const app of Object.keys(rules)) {
    const r = rules[app] !== null && typeof rules[app] === 'object' ? rules[app] : {};
    const rule = {};
    if (r.muted === true) rule.muted = true;
    if (r.dnd === true) rule.dnd = true;
    if (STAYS.includes(r.stays)) rule.stays = r.stays;
    kept = withRule(kept, app, rule);
  }
  return kept;
}

// A one-time code counts only near a word saying it is one, since by shape alone it is also an order number, a port or a year; after omarchy's Detect.codes.
const CODE_WORDS = /\b(code|otp|one[\s-]?time|verification|verify|passcode|pin|2fa|two[\s-]factor|security key|confirm(?:ation)?)\b/gi;
const CODE_SHAPE = /(?:^|[^\w-])((?:[A-Za-z]-)?\d{2,4}[\s-]\d{2,5}|(?:[A-Za-z]-)?\d{4,8})(?![\w-])/g;
const CODE_ALNUM = /(?:^|[^\w-])([A-Z0-9]{5,8})(?![\w-])/g;
// "Claude Code", "VS Code": a capitalised word before a capitalised Code names a product, not a code.
function product(text, at, word) {
  if (word !== 'Code') return false;
  const before = text.slice(Math.max(0, at - 20), at).match(/([A-Za-z][\w.]*)\s+$/);
  return !!before && /^([A-Z][a-z]+|[A-Z]{2,})$/.test(before[1]) && !new RegExp(CODE_WORDS.source, 'i').test(before[1]);
}

// Quickshell's JavaScript has no String.prototype.matchAll.
function matches(text, re) {
  const out = [];
  const g = new RegExp(re.source, re.flags);
  let m;
  while ((m = g.exec(text)) !== null) {
    out.push(m);
    if (g.lastIndex === m.index) g.lastIndex++;
  }
  return out;
}

export function hasCode(text) {
  const spans = matches(text, CODE_WORDS).filter((m) => !product(text, m.index, m[0])).map((m) => [Math.max(0, m.index - 24), m.index + m[0].length + 72]);
  if (spans.length === 0) return false;
  const near = (m) => {
    const at = m.index + m[0].length - m[1].length;
    return spans.some(([a, b]) => at >= a && at < b);
  };
  const digits = (raw) => {
    const v = raw.replace(/^[A-Za-z]-/, '').replace(/[\s-]/g, '');
    return v.length >= 4 && v.length <= 8 && !/^(19|20)\d\d$/.test(v);
  };
  return matches(text, CODE_SHAPE).some((m) => near(m) && digits(m[1])) || matches(text, CODE_ALNUM).some((m) => near(m) && /\d/.test(m[1]) && /[A-Z]/.test(m[1]));
}

// One carrying a one-time code is written only as a placeholder, so notifications.json never holds a live code; the shell shows it whole until it restarts.
const sealed = (e) => (hasCode((e.summary + ' ' + e.body).replace(/<[^>]+>/g, ' ')) ? Object.assign({}, e, { summary: 'Verification code', body: '[redacted]', actions: [] }) : e);

export const storeText = (store) => JSON.stringify({ dnd: store.dnd, rules: store.rules, history: store.history.map(sealed) });

// The entries a search shows: its text in the app, summary or body, ignoring case.
export function visible(history, query) {
  const q = query.toLowerCase();
  return history.filter((e) => (e.app + '\n' + e.summary + '\n' + e.body).toLowerCase().includes(q));
}

// One group per app, the app with the newest entry first, each group newest first.
export function group(entries) {
  const groups = [];
  const byApp = new Map();
  for (const e of entries.slice().sort((a, b) => b.time - a.time)) {
    if (!byApp.has(e.app)) {
      byApp.set(e.app, { app: e.app, entries: [] });
      groups.push(byApp.get(e.app));
    }
    byApp.get(e.app).entries.push(e);
  }
  return groups;
}

export const clampSelected = (selected, length) => Math.max(0, Math.min(length - 1, selected));

// A notification is about files when our own senders list them, or niri's screenshot names one in image-path.
const isPath = (p) => typeof p === 'string' && p.startsWith('/');
const validFiles = (f) => Array.isArray(f) && f.every(isPath);

// An image in an icon theme's folder is an app's icon: never a picture, nor the file a notification is about.
const inIconDir = (path, home) => ['/usr/share/icons/', '/usr/share/pixmaps/', home + '/.local/share/icons/', home + '/.icons/'].some((d) => path.startsWith(d));

// Temp files and icons are never the file a notification is about; ".." could walk out of a folder checked by prefix.
function userFile(path, home) {
  if (!isPath(path) || path.split('/').includes('..') || path.startsWith('/tmp/')) return false;
  return !inIconDir(path, home);
}

function hintPath(value) {
  if (typeof value !== 'string') return '';
  if (!value.startsWith('file://')) return value;
  try {
    return decodeURIComponent(value.slice(7));
  } catch (e) {
    return '';
  }
}

export function filesOf(hints, home) {
  const listed = typeof hints['x-dots-files'] === 'string' ? hints['x-dots-files'].split('\n').filter((l) => userFile(l, home)) : [];
  if (listed.length > 0) return listed;
  const image = hintPath(hints['image-path'] || hints['image_path']);
  return userFile(image, home) ? [image] : [];
}

export const fileUri = (path) => 'file://' + path.split('/').map(encodeURIComponent).join('/');

// notify-send -i and -h string:image-path both send image-path alone, so there an icon's name or an icon theme's file is the icon, and any other file is the notification's picture.
export function iconName(appIcon, imagePath, home) {
  const path = hintPath(imagePath);
  return appIcon || (isPath(path) && !inIconDir(path, home) ? '' : imagePath);
}

// Quickshell's image is image://icon/ before an icon's name or a file's path, and image://qsimage/ for image data; a picture of the app icon's own file, or of an icon theme's, is an icon.
export function pictureOf(image, appIcon, home) {
  if (typeof image !== 'string') return '';
  if (image.startsWith('image://qsimage/')) return image;
  const file = hintPath(image.replace(/^image:\/\/icon\//, ''));
  return isPath(file) && !inIconDir(file, home) && file !== hintPath(appIcon) ? fileUri(file) : '';
}

// The icon of an app that sends none: the desktop entry its hint names, else one whose id, startup class or name is the app's, ignoring case; "" leaves the letter.
export function entryIcon(entries, desktopEntry, app) {
  const lower = (s) => (s || '').toLowerCase();
  const hinted = lower(desktopEntry).replace(/\.desktop$/, '');
  const name = lower(app);
  const hit = (match) => entries.find((e) => e.icon && match(e));
  const e = (hinted && hit((e) => lower(e.id) === hinted)) || (name && hit((e) => [e.id, e.startupClass, e.name].some((n) => lower(n) === name)));
  return e ? e.icon : '';
}

export const progressOf = (hints) => (typeof hints.value === 'number' ? Math.round(Math.max(0, Math.min(100, hints.value))) : null);

// The stack a notification replaces its app's older one in: dunst's tag, else notify-osd's.
export function stackOf(hints) {
  const tag = hints['x-dunst-stack-tag'] ?? hints['x-canonical-private-synchronous'];
  return typeof tag === 'string' ? tag : '';
}

// RFC 2483: each URI ends with CRLF.
export const uriList = (files) => files.map((f) => fileUri(f) + '\r\n').join('');

export function chipLabel(files) {
  if (files.length !== 1) return files.length + ' FILES';
  const name = files[0].slice(files[0].lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return dot > 0 && dot < name.length - 1 ? name.slice(dot + 1).toUpperCase() : 'FILE';
}

export const dragPayload = (entry) =>
  entry.files && entry.files.length > 0 ? { mime: 'text/uri-list', data: uriList(entry.files) } : { mime: 'text/plain', data: entry.body };

// The notmuch thread a Mail notification names in its x-dots-mail-thread hint; anything but notmuch's 16 hex digits reads as none, since the id goes on to mail-open.
export function mailThread(hints) {
  const id = String(hints?.['x-dots-mail-thread'] ?? '');
  return /^[0-9a-f]{16}$/.test(id) ? id : '';
}
