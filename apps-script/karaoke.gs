/**
 * Karaoke sign-up backend for singinginseattle.org/karaoke.html
 *
 * Lives in the "Choir Karaoke" Google Sheet (Extensions → Apps Script) and is
 * deployed as a web app (Deploy → New deployment → Web app, execute as: Me,
 * who has access: Anyone). The page talks to it by its /exec URL, which goes
 * into `karaoke_api` in _config.yml.
 *
 * Songs come from one tab of the sheet (CONFIG below). Sign-ups go to the tab
 * "Karaoke queue", which the script creates. The host's password is the
 * script property ADMIN_PASSWORD (Project Settings → Script properties).
 */

var CONFIG = {
  SONGS_SHEET_GID: 1348366276, // the tab with the songs (gid=... in its URL)
  SONG_COLUMN: 3,              // C — song title
  LINK_COLUMN: 5,              // E — karaoke video link (0 = none)
  FIRST_ROW: 2,                // row 1 holds the headings
  QUEUE_SHEET: 'Karaoke queue',
  COOLDOWN_MINUTES: 5,         // one sign-up per phone per this many minutes
  MAX_NAME: 40
};

var HEAD = ['ID', 'Order', 'Time', 'Song', 'Name', 'Device', 'Status'];
var COL = { id: 0, order: 1, time: 2, song: 3, name: 4, device: 5, status: 6 };
// Status: queued → done (sung) | removed (back to the list); archived = past evening.

function doGet(e) {
  return json_(cachedState_());
}

function doPost(e) {
  var req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return json_({ error: 'bad_request' }); }
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return json_({ error: 'busy' });
  try {
    var res = handle_(req);
    CacheService.getScriptCache().remove('state');
    res.state = state_();
    return json_(res);
  } finally {
    lock.releaseLock();
  }
}

function handle_(req) {
  var action = String(req.action || '');
  if (action === 'signup') return signup_(req.song, req.name, req.device, false);
  if (!isAdmin_(req.password)) return { error: 'wrong_password' };
  switch (action) {
    case 'login': return { ok: true };
    case 'add': return signup_(req.song, req.name, '', true);
    case 'done': return setStatus_(req.id, 'queued', 'done');
    case 'remove': return setStatus_(req.id, 'queued', 'removed');
    case 'restore': return setStatus_(req.id, 'done', 'removed');
    case 'up': return move_(req.id, -1);
    case 'down': return move_(req.id, 1);
    case 'reset': return reset_();
  }
  return { error: 'bad_request' };
}

function signup_(song, name, device, byHost) {
  song = String(song || '').trim();
  name = String(name || '').trim().slice(0, CONFIG.MAX_NAME);
  device = String(device || '').trim().slice(0, 64);
  if (!name) return { error: 'no_name' };
  if (!byHost && !device) return { error: 'bad_request' };
  var songs = songs_();
  var link = null, known = false;
  for (var i = 0; i < songs.length; i++) if (songs[i].title === song) { known = true; link = songs[i].link; }
  if (!known) return { error: 'unknown_song' };

  var rows = queueRows_();
  var now = Date.now(), cooldown = CONFIG.COOLDOWN_MINUTES * 60000, maxOrder = 0;
  for (var r = 0; r < rows.length; r++) {
    var row = rows[r];
    if (row.status === 'queued') maxOrder = Math.max(maxOrder, row.order);
    if ((row.status === 'queued' || row.status === 'done') && row.song === song) return { error: 'taken' };
    if (!byHost && row.device === device && now - row.time < cooldown) {
      return { error: 'cooldown', wait: Math.ceil((row.time + cooldown - now) / 1000) };
    }
  }
  var id = Utilities.getUuid().slice(0, 8);
  // Leading apostrophe keeps Sheets from turning names into formulas or numbers.
  queueSheet_().appendRow([id, maxOrder + 1, new Date(now), "'" + song, "'" + name, device || 'host', 'queued']);
  return { ok: true, id: id };
}

function setStatus_(id, from, to) {
  var rows = queueRows_();
  for (var i = 0; i < rows.length; i++) {
    if (rows[i].id === String(id) && rows[i].status === from) {
      queueSheet_().getRange(rows[i].row, COL.status + 1).setValue(to);
      return { ok: true };
    }
  }
  return { error: 'not_found' };
}

function move_(id, dir) {
  var q = queueRows_().filter(function (r) { return r.status === 'queued'; })
    .sort(function (a, b) { return a.order - b.order; });
  for (var i = 0; i < q.length; i++) {
    if (q[i].id !== String(id)) continue;
    var j = i + dir;
    if (j < 0 || j >= q.length) return { ok: true };
    var sheet = queueSheet_();
    sheet.getRange(q[i].row, COL.order + 1).setValue(q[j].order);
    sheet.getRange(q[j].row, COL.order + 1).setValue(q[i].order);
    return { ok: true };
  }
  return { error: 'not_found' };
}

function reset_() {
  var rows = queueRows_(), sheet = queueSheet_();
  rows.forEach(function (r) {
    if (r.status !== 'archived') sheet.getRange(r.row, COL.status + 1).setValue('archived');
  });
  return { ok: true };
}

// ---- reading ----

function cachedState_() {
  var cache = CacheService.getScriptCache();
  var hit = cache.get('state');
  if (hit) return JSON.parse(hit);
  var s = state_();
  try { cache.put('state', JSON.stringify(s), 15); } catch (e) {}
  return s;
}

function state_() {
  var songs = songs_(), rows = queueRows_();
  var taken = {}, links = {};
  songs.forEach(function (s) { links[s.title] = s.link; });
  var queue = [], done = [];
  rows.forEach(function (r) {
    if (r.status !== 'queued' && r.status !== 'done') return;
    taken[r.song] = true;
    var item = { id: r.id, song: r.song, name: r.name, link: links[r.song] || null, time: r.time };
    (r.status === 'queued' ? queue : done).push(item);
    if (r.status === 'queued') item.order = r.order;
  });
  queue.sort(function (a, b) { return a.order - b.order || a.time - b.time; });
  done.sort(function (a, b) { return b.time - a.time; });
  return {
    songs: songs.filter(function (s) { return !taken[s.title]; }).map(function (s) { return s.title; }),
    queue: queue,
    done: done,
    cooldown: CONFIG.COOLDOWN_MINUTES * 60
  };
}

function songs_() {
  var ss = SpreadsheetApp.getActive();
  var sheet = ss.getSheets().filter(function (s) { return s.getSheetId() === CONFIG.SONGS_SHEET_GID; })[0];
  if (!sheet) throw new Error('No tab with gid ' + CONFIG.SONGS_SHEET_GID);
  var n = sheet.getLastRow() - CONFIG.FIRST_ROW + 1;
  if (n < 1) return [];
  var titles = sheet.getRange(CONFIG.FIRST_ROW, CONFIG.SONG_COLUMN, n, 1).getDisplayValues();
  var links = CONFIG.LINK_COLUMN ? sheet.getRange(CONFIG.FIRST_ROW, CONFIG.LINK_COLUMN, n, 1).getDisplayValues() : [];
  var out = [], seen = {};
  for (var i = 0; i < n; i++) {
    var title = String(titles[i][0]).trim();
    if (!title || seen[title]) continue;
    seen[title] = true;
    var link = links[i] ? String(links[i][0]).trim() : '';
    out.push({ title: title, link: /^https?:\/\//.test(link) ? link : null });
  }
  return out;
}

function queueSheet_() {
  var ss = SpreadsheetApp.getActive();
  var sheet = ss.getSheetByName(CONFIG.QUEUE_SHEET);
  if (!sheet) {
    sheet = ss.insertSheet(CONFIG.QUEUE_SHEET);
    sheet.appendRow(HEAD);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function queueRows_() {
  var sheet = queueSheet_();
  var n = sheet.getLastRow() - 1;
  if (n < 1) return [];
  var v = sheet.getRange(2, 1, n, HEAD.length).getValues();
  var out = [];
  for (var i = 0; i < n; i++) {
    var t = v[i][COL.time];
    out.push({
      row: i + 2,
      id: String(v[i][COL.id]),
      order: Number(v[i][COL.order]) || 0,
      time: t instanceof Date ? t.getTime() : Number(t) || 0,
      song: String(v[i][COL.song]),
      name: String(v[i][COL.name]),
      device: String(v[i][COL.device]),
      status: String(v[i][COL.status])
    });
  }
  return out;
}

function isAdmin_(password) {
  var real = PropertiesService.getScriptProperties().getProperty('ADMIN_PASSWORD');
  return !!real && String(password || '') === real;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
