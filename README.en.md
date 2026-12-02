# KaleiDosu

[简体中文](README.md) | English

> Kaleidoscope (kaleido) + osu. The repo and domain names are always lowercase: `kaleidosu`.

KaleiDosu is a browser tool that plays osu! beatmaps as **automatic demos**. Nothing to install — open the page, load a beatmap, and watch it play. Beatmaps are parsed entirely on your own device.

**Use it online: <https://kaleidosu.yhs233.top>**
**Android app: grab the APK from [GitHub Releases](https://github.com/YHSabc233/KaleiDosu/releases), or <https://kaleidosu.yhs233.top/apk/kaleidosu-latest.apk>**

> **Unofficial project.** KaleiDosu is not affiliated with, and has not been endorsed by, [ppy Pty Ltd](https://ppy.sh). The "osu!" name and logo are trademarks of ppy Pty Ltd. All beatmaps played through KaleiDosu belong to their respective creators and rights holders.

## Quick start (three steps)

1. **Open the site** (or install the Android app).
2. **Load a beatmap**, any of these ways:
   - Drag an `.osz` file into the page. `.osz` is the osu! beatmap package format — one song, one file. Download them from the [official osu! beatmap listing](https://osu.ppy.sh/beatmapsets) (login required) or mirror sites such as Sayobot;
   - Paste an osu! beatmap link (`osu.ppy.sh/beatmapsets/...`);
   - Type a beatmap set ID or beatmap ID;
   - Search by song title (only available on the production domain — locally opened pages have no search service).
3. **Pick a difficulty** and press play. From there it's an automatic demo — no interaction needed.

## Features

- **Beatmap playback**: import a local `.osz`, or load online via beatmap set ID / beatmap ID / osu! links / title search
- **All four modes, auto-demonstrated**: osu!standard circles and sliders, osu!taiko drums, osu!catch fruit catching, osu!mania falling keys — all played on the beatmap timeline, with hit sounds and combo counters; standard adds a KIAI time banner
- **Star ratings** ported from the official ppy/osu implementation
- **Beatmap cache**: loaded beatmaps are stored in IndexedDB and reopen instantly, no re-download
- **Share links**: one-tap `?s=` (beatmap set) or `?b=` (single difficulty) links that auto-load for whoever opens them
- **Android client**: the same page wrapped in a WebView, reads `.osz` files straight from device storage, with in-app update checks
- **Audio-video sync**: a single Web Audio clock drives everything; output latency is compensated per device with measured values

> KaleiDosu only *performs* beatmaps — like Auto mode inside osu!. It does not provide player hit judgement; to actually play, use osu! itself.

## Glossary (for non-players)

| Term | Meaning |
|---|---|
| Beatmap set | One song plus a set of difficulties, distributed as an `.osz` file |
| Difficulty | One chart within a song; a set usually has several (Easy, Normal, Hard, Insane, Extra…) |
| Star rating | A numeric difficulty measure, roughly 0.1–10+; higher is harder |
| Modes | osu!'s four play styles: standard (tap circles), taiko (drumming), catch (fruit catching), mania (falling keys) — KaleiDosu demos all of them |
| KIAI | A "climax section" marked in the beatmap; a light banner appears during it in standard demos |

## FAQ

**How do I install the Android APK?**
Download it from the link above and tap to install; allow the "unknown sources / unknown apps" prompt when it appears. Package name `top.yhs233.kaleidosu` — a standalone app that does not interfere with the official osu! client.

**No sound?**
Check the device's *media* volume (on phones it is separate from the ringtone volume), and make sure the browser tab is not muted.

**Search is disabled?**
The search API only runs on the production domain `kaleidosu.yhs233.top`. Locally opened files, `localhost` previews and Cloudflare preview deployments have no search service — entering a beatmap set ID or pasting an osu! link still works fine.

**Download fails?**
Online downloads go directly from your browser to third-party mirrors, which occasionally go down. Retry later, or download the `.osz` manually and drag it into the page.

**How do I clear the cache?**
Use "Storage" in the in-page settings to wipe the beatmap cache. Preferences live in `localStorage`, beatmaps in `IndexedDB` — all on your device only.

## Run locally

No build step, no dependencies to install — serve the `web/` directory with any static server:

```bash
git clone https://github.com/YHSabc233/KaleiDosu.git
cd kaleidosu
python3 tools/preview.py          # → http://127.0.0.1:8088
```

`tools/preview.py` is the bundled preview server with live reload. Anything else works too:

```bash
cd web && python3 -m http.server 8088
```

Double-clicking `web/index.html` under `file://` also works: local `.osz` playback is fine, online downloads automatically fall back to the production API, but search is unavailable (it requires the production domain).

## Deploy your own

The site is a purely static page plus two server functions, and can be deployed as-is to Cloudflare Pages.

**1. Get osu! API credentials** — create an OAuth application at <https://osu.ppy.sh/home/account/edit#oauth> to obtain a Client ID and Client Secret. These power title search and beatmap-ID → set-ID resolution.

**2. Deploy**

```bash
npx wrangler pages deploy web --project-name <your-project>
```

**3. Set environment variables** in the Cloudflare Pages project settings:

| Variable | Purpose |
|---|---|
| `OSU_CLIENT_ID` | osu! OAuth application ID |
| `OSU_CLIENT_SECRET` | osu! OAuth application secret |

**4. Adjust hard-coded domains** in `web/js/data.js`:

- `DL_API_BASE` / `DL_SEARCH_API` (the Android client uses absolute URLs)
- `SEARCH_HOSTS` (the allow-list of domains with search enabled)

## Project layout

```
web/               the directory that gets deployed
  index.html         page structure (no inline styles or scripts)
  css/               theme.css variables & components · layout.css skeleton · panels.css overlays
  js/                core infrastructure · audio-bank skin hit sounds · beatmap shared parsing · data download/cache · render · app interaction · ui-chrome page chrome
  js/modes/          registry dispatcher + osu / taiko / catch / mania implementations (*-sr.js are their star-rating algorithms)
  audio/             bundled skin hit sounds (common / argon / argonpro)
  img/               image assets (mode icons etc.)
  apk/               hosted APK and in-app update check (latest.json)
  legal.html         terms of use and privacy policy (Chinese)
  THIRD_PARTY_NOTICES.md  third-party license notices
  changelog.json     in-app changelog
  maimai_hit.wav     maimai hit sound
functions/         Cloudflare Pages Functions
  api/search.js      title-search proxy (calls the official osu! API)
  api/beatmap.js     beatmap ID ↔ beatmap set ID resolution
android/           Android project (WebView shell + local .osz picker)
  java/              MainActivity / LocalFileProvider / PickerAdapter
  vendor/            offline fallback copies of PixiJS and JSZip for the APK
  assets/            build output, not tracked by version control (generated by release.sh)
tools/             preview.py preview server · pack_zip.py packaging
release.sh         one command builds the web zip and the APK
dev/               development notes, UI prototypes, test scripts (never released)
```

## Technical notes

**No framework, no build step.** Vanilla JS + vanilla CSS; edit and refresh.

**Rendering uses PixiJS 7.4.3** (WebGL), loaded from cdnjs with SRI integrity checks. Beatmap objects are baked into textures; sliders are baked as a whole to avoid per-frame redraws.

**All audio goes through Web Audio**: music is decoded into an `AudioBuffer` and played via `AudioBufferSourceNode`, with hit sounds synthesized or sampled on the same audio timeline. Beatmap time is derived directly from the audio playback position rather than extrapolated from frame time, avoiding jitter.

**Constraints to keep in mind** (read before changing code):

- Multiple classic `<script>` tags in `js/` share one top-level scope — **load order matters**: core → audio-bank → modes/registry → beatmap → data → render → modes/osu → modes/taiko-sr → modes/taiko → modes/catch-sr → modes/catch → modes/mania-sr → modes/mania → app → ui-chrome
- `modes/registry.js` defines the parsing, config/reset, scene creation, per-frame update, drawing, layout, combo/colour and statistics interfaces; mode implementations register through plain `<script>` tags, no module system
- **No ES modules** — the web zip is meant to open via `file://` after unzipping, and modules get blocked by CORS there
- `android/assets/` is build output and untracked; `release.sh` regenerates it from `web/` and `android/vendor/`

## Packaging & releases

```bash
./release.sh 0.10.1              # web zip + Android APK
./release.sh 0.10.1 --zip-only   # web zip only
./release.sh 0.10.1 --dry        # check only, write nothing
```

Artifacts land in `dist/`. The web zip is stored uncompressed in FAT style, so it can be unzipped and opened by double-clicking `index.html`.

Building the APK requires the Android SDK toolchain (aapt2 / zipalign / apksigner / d8); point `ANDSDK` at its location, default `/root/android-sdk`.

## Acknowledgements

- [ppy/osu](https://github.com/ppy/osu) — difficulty/star-rating algorithms adapted from it (MIT; license text in [`web/THIRD_PARTY_NOTICES.md`](web/THIRD_PARTY_NOTICES.md))
- [PixiJS](https://pixijs.com) — rendering
- [JSZip](https://stuk.github.io/jszip/) — `.osz` extraction
- Beatmap mirrors: Sayobot, Nerinyan, Catboy, osu.direct
- Every mapper who made the beatmaps

## Legal

This site's server does not host or distribute beatmap files; online downloads are made by your browser directly to third-party mirrors. The client may temporarily store beatmaps you import or download in local IndexedDB for replay convenience. Beatmap copyrights belong to their respective rights holders; users must follow those holders' and the mirrors' rules.

The names osu!, osu!standard, osu!taiko, osu!catch and osu!mania are property of ppy Pty Ltd. This project is not affiliated with, and has not been endorsed by, ppy Pty Ltd.

`maimai_hit.wav` is taken from the arcade game maimai; copyright belongs to SEGA, used as a non-commercial cameo.
