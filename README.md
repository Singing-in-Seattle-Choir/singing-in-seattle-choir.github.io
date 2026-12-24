# Singing in Seattle Choir — website

Home page for Singing in Seattle Choir, a nonprofit community choir in Bellevue and the Eastside.

Built with [Jekyll](https://jekyllrb.com/) and published to GitHub Pages by
`.github/workflows/pages.yml` on every push to `main`.

Events become "past" the day after their date. The workflow also runs every
night and redeploys the site only when the list of upcoming events has changed.

## Events

Each event is one file in `_events/`, named `YYYY-MM-DD-short-name.md`; the
date comes from the file name. It gets its own page at
`/events/YYYY-MM-DD-short-name/`, and the Events page and the home page list
events from these files. The address never changes, even after the event is
over.

```yaml
---
title: “Magic in the air” winter concert
time: 5:00 – 10:00 PM
venue: Highland Community Center, 14224 NE Bel-Red Rd, Bellevue
poster: assets/events/magic-poster.webp
summary: One or two sentences for the event cards and the home page.
summary_ru: "Одно-два предложения по-русски."   # Russian version of summary
tickets: https://www.zeffy.com/...        # shown only while upcoming
tickets_label: Get garden tickets         # optional, default "Get tickets"
tickets_label_ru: Билеты в сад            # optional, default "Купить билеты"
facebook: https://www.facebook.com/events/...   # optional
# Optional:
# poster_position: center 30%   # crop of the poster on event cards
# poster_alt: ...               # default "Poster for <title>"
# map: https://maps.app.goo.gl/...   # default: Google Maps search for venue
# photo: assets/events/...webp  # thumbnail in "Past events"; default: poster
# karaoke: true                # "Karaoke sign-up" button while upcoming
# playlists: [PLAYLIST_ID, ...] # YouTube playlists: embedded + a button
# youtube: [VIDEO_ID, ...]      # single YouTube videos, embedded
# photos: [assets/events/....webp, ...]   # gallery on the event page
# albums:                       # links to shared photo albums
#   - url: https://photos.app.goo.gl/...
#     title: Photo album        # optional, default "Photo album"
---
Optional longer text for the event page (Markdown). Without it, the page
shows the summary.
```

The songs listed next to a playlist's player come from `_data/playlists.json`.
After changing a playlist on YouTube, or adding one to an event, run
`bin/update-playlists` (needs `yt-dlp`) and commit the result. A playlist
missing from that file is shown as just a player.

## Testimonials

`testimonials.html` shows what people say about the choir, and
`share-testimonial.html` is the form for sending a testimonial (both with
Russian twins). The texts of both pages are in `_data/testimonials.yml`; the
testimonials themselves are in the same Firebase project as karaoke.

A new testimonial is not public. To review, open `/testimonials.html?host` and
sign in with Google as one of the karaoke hosts (the `hosts` collection, see
below). There a host can publish a testimonial, make one the main one (shown
in large type, up to 200 characters), take it off the site, or delete it.

New testimonials are emailed to all the hosts within about 10 minutes by
`apps-script/new-testimonials.gs`, which checks the database on a timer. It
takes the addresses from the `hosts` collection, so a new host gets them too. Set it up once, as the choir's Google account:

1. At https://script.google.com create a project and paste the file into it.
2. Project Settings → tick "Show "appsscript.json" manifest file in editor", and
   paste `apps-script/new-testimonials.json` into that file.
3. In the editor pick the function `install`, press Run and allow the
   permissions. It emails what is already waiting and starts the timer.

If a check fails, Google emails the script's owner about it.

The author's e-mail address (if given), whether the testimonial may be used
on social media and posters, and the name of a private event ("Another
performance" in the form) are kept apart, in `testimonialsPrivate`,
which only hosts can read. One browser can send one testimonial a minute.
`firebase/firestore.rules` enforces all this. The form and the list start
working when those rules are released, that is once the change is on `main`;
a pull request preview of a rules change still talks to the old rules.

## Karaoke sign-up

`karaoke.html` (and `ru/karaoke.html`) lets guests pick a song and join a
queue. A guest must enter a name; one phone can sign up for one song every 5
minutes; a song that has been sung stays off the list until the host starts a
new evening. The page is not in the menu: share the link or a QR code at the
event, and set `karaoke: true` on the event so its page links here.

What guests see depends on the concerts with `karaoke: true` (their dates,
in the site's timezone) and on whether the host has opened sign-up:

- **Before the concert** (any time while it is upcoming): an invitation to
  add karaoke songs from YouTube, the form for that, and the list of songs
  we already have (search, but no "Sing").
- **On the concert day**: the same list, but no new songs, so that the host
  can download them all.
- **While sign-up is open**: the queue and sign-up. New songs only if
  the host ticks "Guests can add new songs while karaoke sign-up is open".
- **For 12 hours after sign-up closes**: a thank-you.
- **Otherwise** (no karaoke concert ahead): a notice.

The host opens the page with `?host` at the end of the address, signs in
with Google, and can open sign-up until a given time (3 hours ahead
unless changed; on a day without a karaoke concert, only on a second
press), change that time or close sign-up, mark songs as sung, reorder or
remove entries, add singers by hand and clear everything for a new evening.

Songs are read from column C of the "Choir Karaoke" Google Sheet
(`karaoke.songs_csv` in `_config.yml`; the sheet must be viewable by anyone
with the link). The queue lives in Firebase project
`singing-in-seattle-karaoke` (owned by the choir's Google account), and the
limits above are enforced by `firebase/firestore.rules`. It was set up like
this:

1. Create a project at https://console.firebase.google.com (Analytics not needed).
2. Build → Authentication → Get started; enable **Anonymous** and **Google**.
   Settings → Authorized domains: add `singinginseattle.org`.
3. Build → Firestore Database → Create database (production mode, a US
   region). Publish the rules from `firebase/firestore.rules` with
   `npx firebase-tools login` (as the choir's account), then
   `npx firebase-tools deploy --only firestore:rules` (`firebase.json` and
   `.firebaserc` point it at the file and the project).
   Since then the rules are released by `.github/workflows/rules.yml` when
   they change on `main`, after `firebase/rules.py` checks them on the real
   Rules engine (pull requests that change them get the check only). By hand:
   `python3 firebase/rules.py test` or `deploy` (uses your `firebase login`).
   Hosts: in the Data tab, start a collection `hosts` and add one document
   per host, its id the host's Google e-mail address (no fields needed).
4. Project settings → Your apps → Web app (`</>`); copy the config values
   (`apiKey`, `authDomain`, `projectId`, `appId`) into `karaoke.firebase` in
   `_config.yml`. These values are public by design; the rules protect the data.
5. App Check, so that only this site's pages (not scripts) can use the
   database. In Google Cloud console (project `singing-in-seattle-karaoke`)
   → Security → Fraud Defense (reCAPTCHA): create a key, type Website,
   domains `singinginseattle.org` and `localhost`, no checkbox challenge.
   In Firebase, Build → App Check → Apps → the web app → Fraud Defense, paste
   its site key; put the same key into `karaoke.recaptcha_key`. Publish the
   site, check the page works, then App Check → APIs → Cloud Firestore →
   Enforce. (reCAPTCHA Classic keys can no longer be registered there.)
6. In Google Cloud console → APIs & Services → Credentials, restrict the
   "Browser key" to HTTP referrers `singinginseattle.org/*` and
   `singing-in-seattle-karaoke.firebaseapp.com/*`.

The queue shows roughly how long it takes: the songs' lengths, from the
YouTube Data API v3 with the Firebase browser key, plus a minute per singer.
For that, in Google Cloud console enable "YouTube Data API v3" for the
project and add it to that key's API restrictions; without it the queue just
shows no time.

Guests can also add a song that is missing: its title and a YouTube link
go to the sheet's "Новые песни" tab (`karaoke.new_songs_csv`) and join the
list right away. The page posts them to a small Apps Script web app,
`apps-script/add-song.gs`, owned by the choir's Google account (its
`/exec` URL is `karaoke.add_song_api`). One phone can add up to 10 songs a
day, and everyone together up to 20 an hour; while sign-up is open, the page
allows one new song per phone every 5 minutes. The page shows the form
only as described above; to stop new songs altogether, set
`karaoke.add_song_open: false`. Either way this only hides the form: the web app
still answers anyone who calls it directly; to close it for real, archive
its deployment (Deploy → Manage deployments).

To play songs from the host's Linux laptop without relying on the venue's
Wi-Fi (needs `mpv` and `yt-dlp`):

1. On the concert day (the page no longer takes new songs then), run
   `bin/karaoke-download`: it
   saves every song in the sheet to `~/Videos/karaoke` (`--dir` to change).
   Run it again after new songs are added; it fetches only what is new.
2. Once, run `bin/karaoke-play --install`: it makes the browser hand
   `karaoke:` links to mpv.
3. On the host page tick "Play songs in mpv on this computer". Now ▶ next to
   a song plays it full screen from the downloaded file (or from YouTube if
   it is missing), in the same mpv window as the previous song.

## Russian version

Every page has a Russian twin under `/ru/` (`/ru/about.html`,
`/ru/events/<name>/`, ...), and the header links each page to its twin.
English pages send visitors whose browser prefers Russian to the Russian
page, unless they picked English with the switcher.

- Page text lives in `ru/*.html`, next to the English pages in the root.
- Header, footer and event-list text for both languages is in
  `_data/i18n.yml`.
- Event pages in Russian are generated from the same `_events/` files
  (`_plugins/events.rb`). Any field can have a Russian variant with an
  `_ru` suffix (`summary_ru`, `tickets_label_ru`, `poster_alt_ru`,
  `time_ru`, ...); without one, the English value is used. Event titles
  stay in English. Times are shown in 24-hour format on Russian pages
  automatically.

## Building locally

With Ruby and Bundler installed:

    bundle install
    bundle exec jekyll serve

Or without installing Ruby, using a container:

    podman run --rm -it -p 4000:4000 -v "$PWD":/site:Z -w /site \
      -e BUNDLE_PATH=/site/vendor/bundle docker.io/library/ruby:3.4 \
      sh -c 'bundle install && bundle exec jekyll serve --host 0.0.0.0'

Then open http://localhost:4000/.

## Pull request previews

Each pull request from this repository is built and deployed to a preview
channel of the Firebase Hosting site `singing-in-seattle` (in the
`singing-in-seattle-karaoke` project; `.github/workflows/preview.yml`); a bot comment on the PR links to it, and
every push to the PR updates it. A preview lives 30 days. The real site is
still served by GitHub Pages.

One-time setup, as the choir's account:

1. Create the site (done):
   `npx firebase-tools hosting:sites:create singing-in-seattle`.
2. Google Cloud console → IAM & Admin → Service accounts → Create: name
   `github-preview`, roles **Firebase Hosting Admin**, **API Keys Viewer**
   and **Cloud Run Viewer**, and **Firebase Rules Admin** for releasing the
   Firestore rules (`rules.yml`). Then the account → Keys → Add key → JSON.
3. Put the whole JSON file into the repository secret
   `FIREBASE_SERVICE_ACCOUNT`
   (`gh secret set FIREBASE_SERVICE_ACCOUNT < key.json`), and delete the file.

Karaoke sign-up on a preview talks to the real queue, but only if the
preview's domain (`singing-in-seattle--pr…web.app`) is allowed by
Authentication's authorized domains, the browser key's referrers and the
App Check reCAPTCHA key; otherwise that part of the page doesn't work there.
