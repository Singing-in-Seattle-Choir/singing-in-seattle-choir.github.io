/**
 * Emails the hosts about new testimonials (share-testimonial.html).
 *
 * Standalone Apps Script owned by the choir's Google account, which also owns
 * the Firebase project, so it may read Firestore past the rules. It looks for
 * new testimonials every 10 minutes. It is not a web app: nobody outside can
 * call it, and the site doesn't know about it. To set it up, see "Testimonials"
 * in README.md; the permissions it needs are in new-testimonials.json.
 */

var PROJECT = 'singing-in-seattle-karaoke';
var REVIEW_URL = 'https://singinginseattle.org/testimonials.html?host';
var EVERY_MINUTES = 10;
var MAX_PER_EMAIL = 50;   // the rest go into the next email
var ROLES = { visitor: 'Audience member', member: 'Choir member', partner: 'Partner' };

// Run this once by hand: it asks for the permissions and starts the timer.
function install() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'checkTestimonials') ScriptApp.deleteTrigger(t);
  });
  checkTestimonials();
  ScriptApp.newTrigger('checkTestimonials').timeBased().everyMinutes(EVERY_MINUTES).create();
}

function checkTestimonials() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;   // the previous check is still running
  try {
    var props = PropertiesService.getScriptProperties();
    var found = testimonialsAfter_(props.getProperty('last') || '1970-01-01T00:00:00Z');
    if (!found.length) return;
    // A host may have published some already.
    var fresh = found.filter(function (f) { return text_(f, 'status') === 'pending'; });
    if (fresh.length) {
      MailApp.sendEmail({
        to: hosts_().join(','),
        name: 'Singing in Seattle website',
        subject: fresh.length === 1 ? 'New testimonial to review' : fresh.length + ' new testimonials to review',
        body: fresh.map(describe_).join('\n\n----\n\n') + '\n\n----\n\nPublish or delete: ' + REVIEW_URL + '\n'
      });
    }
    // Only now: if the email fails, the next check tries again.
    props.setProperty('last', found[found.length - 1].createdAt.timestampValue);
  } finally {
    lock.releaseLock();
  }
}

// The fields of the testimonials sent after the given time, oldest first.
function testimonialsAfter_(time) {
  return firestore_(':runQuery', {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({ structuredQuery: {
      from: [{ collectionId: 'testimonials' }],
      where: { fieldFilter: { field: { fieldPath: 'createdAt' }, op: 'GREATER_THAN', value: { timestampValue: time } } },
      orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'ASCENDING' }],
      limit: MAX_PER_EMAIL
    } })
  })
    .filter(function (x) { return x.document; })
    .map(function (x) { return x.document.fields; });
}

// The addresses of the people who can review: the ids of the documents in `hosts`.
function hosts_() {
  var emails = (firestore_('/hosts?pageSize=100').documents || [])
    .map(function (d) { return d.name.split('/').pop(); })
    .filter(function (id) { return id.indexOf('@') > 0; });
  if (!emails.length) throw new Error('There are no hosts to email');
  return emails;
}

function firestore_(path, options) {
  options = options || {};
  options.headers = { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'x-goog-user-project': PROJECT };
  var url = 'https://firestore.googleapis.com/v1/projects/' + PROJECT + '/databases/(default)/documents' + path;
  return JSON.parse(UrlFetchApp.fetch(url, options).getContentText());
}

function describe_(f) {
  var detail = text_(f, 'detail');
  return text_(f, 'text') + '\n\n' + text_(f, 'name') + ', ' + (ROLES[text_(f, 'role')] || '') + (detail ? ' (' + detail + ')' : '');
}

function text_(fields, name) {
  return (fields[name] && fields[name].stringValue) || '';
}
