/**
 * "Suggest a song" for the karaoke page: appends a row to the tab
 * "Новые песни" of the Choir Karaoke sheet.
 *
 * Standalone Apps Script owned by the choir's Google account, deployed as
 * a web app (Execute as: Me, Who has access: Anyone). Its /exec URL is
 * karaoke.add_song_api in _config.yml. After changing the code: Deploy →
 * Manage deployments → Edit → Version: New version, so the URL stays the same.
 */

var SHEET_ID = '16mpkUfu9xeHUYgWYOsXFWMwhjnhvx9TGWlUgR00k6b8';
var TAB = 'Новые песни';          // columns: Название песни | Исполнитель | Ссылка на Караоке песни
var MAIN_TAB_GID = 1348366276;    // the main song list (karaoke.songs_csv), titles in column C
var MAIN_TITLE_COL = 3;
var MAIN_LINK_COL = 5;            // karaoke.link_column (E)
var NEW_LINK_COL = 3;             // karaoke.new_link_column (C)
// Apps Script doesn't see the caller's IP, so the per-phone limit counts the
// device id the page sends; a script can make up a new one each time, so it
// only keeps honest guests in check. ALL_PER_HOUR is the real limit on junk a
// spammer can add (cleanup: delete the rows by hand). While sign-up is open the
// page itself also allows only one new song per phone every 5 minutes.
var PER_PHONE_PER_DAY = 10;
var ALL_PER_HOUR = 20;
var TZ = 'America/Los_Angeles';

function doPost(e) {
  var req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return out_({ error: 'bad_request' }); }
  var title = clean_(req.title, 120);
  var name = clean_(req.name, 40);
  var device = clean_(req.device, 64);
  var link = normalizeYouTube_(String(req.link || ''));
  if (!title) return out_({ error: 'no_title' });
  if (!link) return out_({ error: 'bad_link' });
  if (!device) return out_({ error: 'bad_request' });

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return out_({ error: 'busy' });
  try {
    var cache = CacheService.getScriptCache();
    // One counter per clock hour: a key with a fixed lifetime, not renewed by each song.
    var hour = 'all:' + Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd-HH');
    var all = Number(cache.get(hour) || 0);
    if (all >= ALL_PER_HOUR) return out_({ error: 'too_many' });
    // Per phone per day: script properties, since the cache keeps values 6 hours at most.
    var props = PropertiesService.getScriptProperties();
    var day = 'd:' + Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd') + ':';
    var mine = Number(props.getProperty(day + device) || 0);
    if (mine >= PER_PHONE_PER_DAY) return out_({ error: 'too_many_day', limit: PER_PHONE_PER_DAY });

    var book = SpreadsheetApp.openById(SHEET_ID);
    var sheet = book.getSheetByName(TAB);
    if (!sheet) return out_({ error: 'no_tab' });
    var key = key_(title);
    var main = book.getSheets().filter(function (s) { return s.getSheetId() === MAIN_TAB_GID; })[0];
    // The same video under another title: checked here, under the lock, since
    // two guests' pages may not have seen each other's songs yet.
    var dup = findVideo_(sheet, 1, NEW_LINK_COL, link);
    if (dup === null && main) dup = findVideo_(main, MAIN_TITLE_COL, MAIN_LINK_COL, link);
    if (dup !== null) return out_({ error: 'exists_link', title: dup });
    if (hasTitle_(sheet, 1, key)) return out_({ error: 'exists' });
    if (main && hasTitle_(main, MAIN_TITLE_COL, key)) return out_({ error: 'exists' });
    // A leading apostrophe keeps Sheets from reading the text as a formula or number.
    sheet.appendRow(["'" + title, name ? "'" + name : '', link]);
    cache.put(hour, String(all + 1), 3600);
    props.setProperty(day + device, String(mine + 1));
    // Forget earlier days' counts.
    props.getKeys().forEach(function (k) { if (k.indexOf('d:') === 0 && k.indexOf(day) !== 0) props.deleteProperty(k); });
    return out_({ ok: true, title: title, link: link });
  } finally {
    lock.releaseLock();
  }
}

function hasTitle_(sheet, col, key) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return false;
  var titles = sheet.getRange(2, col, lastRow - 1, 1).getDisplayValues();
  for (var i = 0; i < titles.length; i++) if (key_(titles[i][0]) === key) return true;
  return false;
}

// The title of the row whose link is the same YouTube video, or null.
function findVideo_(sheet, titleCol, linkCol, link) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return null;
  var first = Math.min(titleCol, linkCol), width = Math.abs(titleCol - linkCol) + 1;
  var rows = sheet.getRange(2, first, lastRow - 1, width).getDisplayValues();
  for (var i = 0; i < rows.length; i++) {
    if (normalizeYouTube_(String(rows[i][linkCol - first])) === link) return String(rows[i][titleCol - first]).trim();
  }
  return null;
}

function clean_(v, max) {
  return String(v || '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

// Song titles compared without a leading "123 - " number, case and spacing.
function key_(t) {
  return String(t).replace(/^\s*\d+\s*-\s*/, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

// Accepts youtube.com/watch?v=…, youtu.be/…, /shorts/…, m.youtube.com; returns a clean watch URL.
function normalizeYouTube_(s) {
  var m = s.trim().match(/^(?:https?:\/\/)?(?:www\.|m\.|music\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|live\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  return m ? 'https://www.youtube.com/watch?v=' + m[1] : '';
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
