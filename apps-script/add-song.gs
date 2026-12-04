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
  if (isRude(title)) return out_({ error: 'rude' });
  if (isRude(name)) name = '';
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

// Is there a swear word (Russian mat or English) in a name or a song title?
// The same check as isRude() in _includes/karaoke.html: keep the two in step.
// Catches the usual disguises: Latin look-alike letters inside Russian words
// (xуй), digits for letters (3a, 0), dots/spaces/asterisks between letters
// (х.у.й, f u c k, f*ck), and repeated letters (хууууй, fuuuck). Roots that
// are also parts of ordinary words are matched only at a word's start or as a
// whole word (ребята, Сукачёв, мандарин, Moby Dick, Joe Cocker stay fine).
const RU = [
  /х[уy][йеёяию]/,                       // хуй, хуёвый, хуя, нахуй
  /пи[зс]д/,                             // пизда, спиздить
  /(^|[^а-я])(за|на|по|от|у|вы|до|раз|рас|при|про|подъ?|съ|въ?|объ?|из|недо|пере|долбо|ё)?[её]б(?!ург)(а|у|и|ну|л|ан|ен|ёт|ет|ыв|ищ|о|ырь|ли|ля|$|[^а-я])/,
  /(^|[^а-я])(вы)?бля(д|т|х|$|[^а-я])/, // бля, блядь, выблядок (not корабля, сабля)
  /(^|[^а-я])му[дт]а(к|ч|л)/,            // мудак (not мудрый)
  /(^|[^а-я])мудил/,
  /(^|[^а-я])залуп/,
  /(^|[^а-я])(пид[оа]?р|пед[оа]р|педрил|педераст)/,                        // пидор, пидар, пидр
  /(^|[^а-я])педик/,
  /(^|[^а-я])шлюх/,
  /(^|[^а-я])гандон/,
  /(^|[^а-я])дроч/,
  /(^|[^а-я])(на|по)?хер(н[яюеиё]|а|$|[^а-я])/,  // хер, нахер, херня (not херувим, Хернандес)
  /(^|[^а-я])жоп/,
  /(^|[^а-я])су(ка|ки|ку|кой)($|[^а-я])/, /(^|[^а-я])су(чк|чар|чий|чья)/, // сука (not Сукачёв)
  /(^|[^а-я])манд(а|у|ой|ы)($|[^а-я])/,  // not мандарин
  /(^|[^а-я])говн/,
  /(^|[^а-я])срак/,
  /(^|[^а-я])(вы|за|об|на)?сер(ун|ыш)/
];
const EN = [
  /f+[u*]+ck/, /\bf+[u*]+k+(ed|er|ing|s)?\b/, /\bf\*+k/, /phuck/, /\bfck/, /\bwtf\b/,
  /\bshit(?!a?ake)/, /(bull|horse|dip)shit/, /bitch/, /\bcunt/, /whore/, /\bslut/, /\bdickhead/, /(?<!moby )\bdicks?\b(?! *(cheney|van|tracy|clark))/,
  /\bcocks?(sucker)?\b/, /\bpussy(?!cat)/, /asshole/, /\bass(es)?\b/, /\barse\b/, /\bbastard/,
  /motherf/, /\bnigg/, /\bfag(got)?s?\b/, /\bcum\b/, /\btits?\b/, /\bboob/, /\bpenis(es)?\b/, /\bvagina/, /\bdildo/, /\bwank/, /\bjizz/
];
const LAT2CYR = { a: "а", b: "в", c: "с", e: "е", h: "н", k: "к", m: "м", o: "о", p: "р", t: "т", x: "х", y: "у" };
const DIG = { 0: "о", 1: "и", 3: "з", 6: "б", "@": "а", 4: "ч" };

function variants(text) {
  let s = String(text).toLowerCase().replace(/ё/g, "е");
  // "х.у.й", "f u c k!", "f*u*c*k": glue runs of single letters split by dots, spaces,
  // dashes or asterisks (one hidden letter, as in х*й, is checked below).
  s = s.replace(/(?<![\p{L}\p{N}])\p{L}(?:[\s.\-_,*]+\p{L}){2,}(?![\p{L}\p{N}])/gu, (m) => m.replace(/[\s.\-_,*]+/g, ""));
  s = s.replace(/(\p{L})[.\-_]+(?=\p{L})/gu, "$1");            // х.уй, f-ck
  s = s.replace(/(\p{L})\1{2,}/gu, "$1");     // хууууй → хуй, fuuuck → fuck
  // Words with any Cyrillic letter: Latin look-alikes and digits become Cyrillic.
  const ru = s.replace(/[\p{L}\d@*]+/gu, (w) => (/[а-я]/.test(w) || /^[xхyуeе*]+$/.test(w) ? [...w].map((ch) => LAT2CYR[ch] || DIG[ch] || ch).join("") : w));
  return { ru, en: s.replace(/0/g, "o").replace(/1/g, "i").replace(/3/g, "e").replace(/@/g, "a").replace(/\$/g, "s") };
}
function isRude(text) {
  // Gluing "х.уй" also glues "сука-блядь" into one word, so check the text with
  // dots and dashes as spaces too; and each with doubled letters single (хууй → хуй).
  const t = String(text);
  return [t, t.replace(/[.\-_]+/g, " ")].some((s) => check(s) || check(s.replace(/(\p{L})\1/gu, "$1")));
}
function check(text) {
  const { ru, en } = variants(text);
  const ruStar = ru.replace(/\*/g, "у");   // х*й, п*зда → treat * as a hidden letter
  return RU.some((re) => re.test(ru) || re.test(ruStar) || re.test(ru.replace(/\*/g, "и"))) || EN.some((re) => re.test(en));
}
