/**
 * "Suggest a song" for the karaoke page: appends a row to the tab
 * "Новые песни" of the Choir Karaoke sheet.
 *
 * Standalone Apps Script owned by singinginseattlechoir@gmail.com, deployed as
 * a web app (Execute as: Me, Who has access: Anyone). Its /exec URL is
 * karaoke.add_song_api in _config.yml. After changing the code: Deploy →
 * Manage deployments → Edit → Version: New version, so the URL stays the same.
 */

var SHEET_ID = '16mpkUfu9xeHUYgWYOsXFWMwhjnhvx9TGWlUgR00k6b8';
var TAB = 'Новые песни';          // columns: Название песни | Исполнитель | Ссылка на Караоке песни
var PER_PHONE_PER_HOUR = 5;
var ALL_PER_HOUR = 60;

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
    var mine = Number(cache.get('d:' + device) || 0), all = Number(cache.get('all') || 0);
    if (mine >= PER_PHONE_PER_HOUR || all >= ALL_PER_HOUR) return out_({ error: 'too_many' });

    var sheet = SpreadsheetApp.openById(SHEET_ID).getSheetByName(TAB);
    if (!sheet) return out_({ error: 'no_tab' });
    var key = key_(title);
    var lastRow = sheet.getLastRow();
    if (lastRow > 1) {
      var titles = sheet.getRange(2, 1, lastRow - 1, 1).getDisplayValues();
      for (var i = 0; i < titles.length; i++) if (key_(titles[i][0]) === key) return out_({ error: 'exists' });
    }
    // A leading apostrophe keeps Sheets from reading the text as a formula or number.
    sheet.appendRow(["'" + title, name ? "'" + name : '', link]);
    cache.put('d:' + device, String(mine + 1), 3600);
    cache.put('all', String(all + 1), 3600);
    return out_({ ok: true, title: title, link: link });
  } finally {
    lock.releaseLock();
  }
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
