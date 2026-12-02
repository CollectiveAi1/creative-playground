# Creative Playground — Kids Activity App (ages 6–10)

**Fully offline.** No CDN, no network calls, no server, no build step. Every asset ships in
this folder: React and ReactDOM are vendored locally, the app is plain JavaScript (no JSX, no
runtime compiler), Tailwind is a static stylesheet of only the classes used, and the font is
bundled. Total size: ~575 KB, of which ~178 KB is the icon set and ~140 KB is React.

## Files
```
creative-playground/
├── index.html          app shell, service worker registration, update prompt
├── app.js              the whole app (all screens and games), readable source
├── styles.css          static Tailwind + custom CSS + accessibility options + @font-face
├── sw.js               service worker — precaches everything
├── manifest.json       PWA manifest (installable to home screen)
├── vercel.json         host config — stops the CDN caching sw.js (see below)
├── tools/check-classes.js   dev check: every Tailwind class used exists in styles.css
├── tools/build-icons.py     regenerates the icon set from art/icon-source.png
├── art/icon-source.png      the icon artwork the four PNGs below are cut from
├── icon-192.png / icon-512.png / icon-maskable-512.png
├── apple-touch-icon.png    180px icon iOS uses for the home screen
├── vendor/react.js, vendor/react-dom.js
└── fonts/fredoka.woff2
```

`app.js` is the source, not a build artifact — the file the browser loads is the file you
edit. It uses `React.createElement` (aliased to `h`) rather than JSX so that no compiler is
needed at author time or at run time.

## Getting it on a student's device
1. Host the folder on any static host (Netlify, GitHub Pages, a school server) over **https**.
2. Open the URL once on the device **while connected**.
3. Install it (see below).
4. From then on it opens and runs with no connection at all — plane, bus, dead zone.

Step 2 is the only moment internet is needed. The service worker precaches the whole app on
that first visit; a small "Ready to play offline" note confirms it. After that, reloads,
cold starts, and every activity work from the device cache.

Opening `index.html` straight from a file path also works (all assets are relative) — you
just don't get home-screen installation, since service workers require http/https.

### Installing as a real app (not a bookmark)
Installed, it gets its own icon, launches in its own window with no browser address bar, and
appears in the app switcher like any native app.

- **Android / Chrome / Edge** — the browser offers "Install app" once the page is served over
  https. There is also an **Install app** button in the parent dashboard under Settings, which
  fires the browser's own install prompt.
- **iPhone / iPad** — Safari has no install API, so it is done by hand: Share → **Add to Home
  Screen** → Add. The parent dashboard shows these steps on iOS instead of a button that would
  do nothing.

What makes it install as an app rather than a shortcut:

| Requirement | Where |
|---|---|
| Web app manifest with `name`, `short_name`, `start_url`, `scope` | `manifest.json` |
| `display: standalone` — own window, no browser UI | `manifest.json` |
| 192px and 512px `purpose: any` icons (Chrome's install bar) | `manifest.json` |
| 512px `purpose: maskable` icon (Android adaptive shapes) | `manifest.json` |
| Stable `id` so updates replace the app instead of adding a second one | `manifest.json` |
| Service worker with a `fetch` handler | `sw.js` |
| `apple-mobile-web-app-capable` — iOS opens standalone | `index.html` |
| `apple-touch-icon` — iOS ignores the manifest icons for the home screen | `index.html` |
| Served over https | your host |

The status bar is deliberately `default` rather than `black-translucent`: translucent pulls the
page up underneath the clock and the notch, which clipped the top of every screen.

Pinch zoom is deliberately left enabled — the old viewport pinned `user-scalable=no`, which
blocks a low-vision child or parent from zooming at all (WCAG 1.4.4). Double-tap zoom on
controls is suppressed the right way instead, with `touch-action` in `styles.css`.

If you replace the icons, keep the maskable one's artwork inside the middle 80% — Android crops
maskable icons to a circle, squircle or rounded square depending on the launcher. The current
maskable icon insets its tile to 75% rather than 80%, because the wordmark sits low in the
artwork where the safe circle has already narrowed, and 80% clipped it.

All four icons are full-bleed opaque squares with no transparency. That is deliberate: every
platform applies its own mask, and iOS renders transparency as **black**, so a transparent
corner becomes a black corner on the home screen.

**Changing the icon does not update an app someone has already installed.** iOS and Android
copy the icon onto the home screen at install time and never re-read it. Existing installs keep
the old picture until they are removed and re-added; new installs get the new one.

### Updating the app later
1. Edit files.
2. Bump `CACHE_VERSION` in `sw.js` (e.g. `cp-v5` → `cp-v6`). Any precached file
   counts — the icons and the manifest, not just `app.js`.
3. If you added a file, add it to `CORE_ASSETS` or `OPTIONAL_ASSETS` in `sw.js`, or it will
   not be there offline.

A device that already has the app shows a **"New version ready — Reload"** prompt the next
time it opens with a connection; tapping Reload activates the new version and deletes the old
cache. Saved drawings, stories and settings survive the update (they live in localStorage, not
the cache). Without that prompt an updated app sat unused until the next cold start.

`CORE_ASSETS` and `OPTIONAL_ASSETS` are split on purpose: if one of the six core files fails to
fetch, the install fails and the browser keeps the previous working version rather than
activating a half-cached app. Icons and the font are optional — a missing icon is cosmetic.

**`sw.js` must not be cached by your CDN.** The browser re-fetches it to discover updates, so a
CDN serving a cached copy means no device ever sees a new version — you bump `CACHE_VERSION`
and nothing happens anywhere. `vercel.json` sets `Cache-Control: no-store` on `sw.js` for that
reason. On any other host, do the equivalent before you rely on updates reaching devices.

### Dev checks
No build step means no compiler to catch mistakes, so three cheap checks stand in:

```bash
node --check app.js && node --check sw.js
```

```bash
node tools/check-classes.js
```

The class checker is the important one. `styles.css` is a hand-maintained static subset of
Tailwind, so a class that was never added to it does nothing at all — silently, with no error
anywhere. The checker extracts every string literal from `app.js`, keeps the tokens that look
like Tailwind classes, and fails if any of them has no selector in `styles.css`. It currently
covers 270 classes. It caught a `to-pink-400` gradient that was fading to transparent.

To regenerate the icons after editing `art/icon-source.png`:

```bash
python3 tools/build-icons.py
```

It needs Pillow (`pip3 install Pillow`) and is an authoring tool, not a build step — the
committed PNGs are what ship, and nothing at run time needs Python. Re-running it on unchanged
art reproduces the committed files byte for byte.

## What works with no connection
Everything. Drawing, all 10 games, all 4 illustrated stories, story writing, stickers, the
parent dashboard, time limits, and saved work. Text-to-speech uses the device's built-in
voice engine, which is also offline on iOS and most Android devices.

One exception: **dictating** a story (speech-to-text) uses the browser's recognition service,
which on most Android/Chrome builds needs a connection. Typing a story always works offline,
so nothing is blocked — just that one input method degrades, and the app says so in plain
language instead of failing.

## Activities
| Game | Skill |
|---|---|
| 🃏 Memory Match | visual memory — Easy (4 pairs), Medium (6), Hard (8); always winnable |
| 🎵 Color Simon | sequence memory + audio tones |
| 📝 Word Builder | spelling — 26 words in 3 length tiers, keyboard or tap, hints, "sound it out" |
| 🔢 Math Maze | 5 levels × 10 questions, addition → 3-number sums → multiplication → mixed |
| 🥁 Rhythm Tapper | listen to a beat, tap it back; long/short gap matching, live tap count |
| 📚 Story Order | sequence 4-step stories — 9 sequences (life cycles, processes) |
| 🔍 Odd One Out | categorization and reasoning, 16 puzzles, 2-strike hints |
| 🧩 Pattern Party | pattern completion — ABAB, AAB, ABB, ABC (early algebra) |
| ⏰ Clock Stop | reading an analog clock; o'clock → quarters → five-minute steps |
| 🎤 Rhyme Time | rhyming pairs, audio-first (phonological awareness) |

Plus the **Drawing Studio** (8 colors, a 2–20px size slider, eraser, **undo**, drawing
prompts, save), **Story Time** (4 illustrated classics with read-aloud and a Quiet button, plus a story
creator), and a 12-sticker collection tied to real milestones.

Games are registered in one `GAMES` array in `app.js`; the menu and the router both read from
it, so adding a game means adding one entry.

Drawings are stored as **vector strokes in normalised coordinates**, not bitmaps. That is what
makes undo possible at all (40 steps), keeps a saved drawing a few kilobytes instead of
megabytes, and lets it redraw crisply when the canvas is a different size — a drawing made on a
phone replays sharp on a tablet.

Word Builder's hints come from a tiered pool: 3-letter words until the child has 4 right, then
4-letter, then the full list. A parent can add their own words (spelling list, family names) in
the dashboard; they are mixed into the pool under the shortest tier they fit.

## Safety design
- No private chat, no diary. Everything the child makes appears in the parent dashboard.
- The voice is framed as a helper tool, never a friend or companion.
- Rotating affirmations; wrong answers get encouragement, never negative feedback.
- Parent area is PIN-gated (PIN set on first open, stored on device). After 5 wrong attempts
  the keypad locks for 30 seconds with a visible countdown, so a child cannot sit and guess.
- All data is localStorage on the device. No server, no account, no analytics, no third parties.
  Offline architecture makes this structurally true, not just a promise.
- Stored data is capped and pruned: 30 most recent drawings, 100 stories, 300 log entries,
  60 days of usage history.

## Parent dashboard
- **Minutes today and this week**, with a 7-day bar chart.
- **Practice by game** — rounds played per activity, so a parent can see what is being avoided.
- **Drawings and stories**, each openable, each individually deletable. A drawing can be saved
  to the device as a PNG.
- **Activity log** — the most recent 300 events.
- **Export everything** — one JSON file with drawings, stories, stickers, usage, log and
  settings. It is the backup and the way to move a child to a new device; nothing is locked in.
- **Delete all data.**
- Settings, screen time, the custom word list, and the Install app button.

## Screen time
Set a daily limit in the parent dashboard (off, 15, 30, 45 or 60 minutes).

- Time is counted only while the app is actually in the foreground, so a tab left open on a
  desk does not burn through the allowance or inflate the parent's numbers. Part-minutes are
  banked when the app is hidden, so short sessions still count.
- In the last 5 minutes a calm banner appears: "4 more minutes of play time today."
- At the limit, play stops on a quiet end-of-day screen that shows what the child made and
  reassures them it is saved. It is never a hard lockout: "Ask a grown-up" plus the PIN adds
  15 more minutes for that day.

## Accessibility
In the parent dashboard, under Settings:

- **Spoken voice** — turn the read-aloud voice off entirely.
- **Game sounds** — turn tap/match/rhythm tones off.
- **Reduce motion** — disables the bounce, pulse and hover-scale animations. The OS-level
  `prefers-reduced-motion` setting is honoured automatically as well.
- **Dyslexia-friendly text** — switches to high-legibility system fonts with wider letter and
  word spacing, looser lines, and no italics.
- **Larger text** — scales the whole interface up.

Every screen is reachable by tapping; the voice input is an extra, never a requirement. Word
Builder accepts a physical keyboard as well as taps, which matters on a Chromebook or a tablet
with a keyboard case. Dialogs close on Escape, lock background scroll, move focus into
themselves on open and return it on close.

## Notes for anyone editing `app.js`
Two patterns in here exist for a specific reason, and removing them reintroduces real bugs:

- **Ref-mirrored state in game handlers.** Children tap fast — two taps inside one frame are
  routine. A handler that reads React state sees the value from *before* the pending render, so
  the second tap scored twice, or was judged against a pattern that had not been shown yet.
  Score and pattern state is mirrored into refs and handlers read the refs. `useLatch` is the
  shared helper for "this round can only be won once".
- **`speak` is a stable callback.** It reads `voiceRef.current`, not the `voiceEnabled` prop. If
  its identity changed when a setting flipped, every game's mount effect re-ran and the game in
  progress reset itself.

`useTimers` collects `setTimeout` handles and clears them on unmount, so leaving a game
mid-animation cannot fire a callback into an unmounted component.

## Before publishing
COPPA applies to under-13 users: verifiable parental consent, posted privacy policy, retention
limits, deletion rights. If you later add a server, cloud AI, or analytics, the local-only claim
stops being true and the in-app privacy copy must be rewritten. Get legal review before release.

## Ideas for later
Per-child profiles for households with more than one kid, importing a previously exported JSON
file, and more stories and sequences.
