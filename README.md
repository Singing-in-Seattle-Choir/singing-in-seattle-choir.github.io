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

## Karaoke sign-up

`karaoke.html` (and `ru/karaoke.html`) lets guests pick a song from a list and
join a queue; one sign-up per phone every 5 minutes. It is not in the menu:
share the link or a QR code at the event. The host opens the page with
`?host` (e.g. `/ru/karaoke.html?host`), logs in with the host password, and
can mark songs as sung, reorder or remove entries, add singers by hand and
clear the queue for a new evening.

The data lives in the "Choir Karaoke" Google Sheet: songs come from column C
of one tab, and sign-ups are written to the tab "Karaoke queue". The sheet is
served by the Apps Script in `apps-script/karaoke.gs`. To set it up:

1. In the sheet: Extensions → Apps Script, replace the code with
   `apps-script/karaoke.gs`, and save. To take songs from another tab, change
   `SONGS_SHEET_GID` (the `gid=` number in that tab's URL).
2. Project Settings → Script properties → add `ADMIN_PASSWORD`.
3. Deploy → New deployment → Web app; Execute as: Me; Who has access:
   Anyone. Allow the permissions it asks for.
4. Put the `/exec` URL it shows into `karaoke_api` in `_config.yml`.

After changing the script, use Deploy → Manage deployments → edit → New
version, so the URL stays the same.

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
