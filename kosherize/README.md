# Kosherize

Share a cooking video from TikTok, Instagram, YouTube Shorts, Facebook or a recipe site and get a clean recipe (ingredients + steps) made kasher for Edot HaMizrach: Maran's rulings by default, with switches for your family's minhag. No account needed; an optional free account saves recipes and settings. Supported by ads.

```
kosherize/
├── server/        Node.js API + mobile web app (works on any phone browser)
│   ├── src/                 API: link fetching, Claude extraction, accounts (SQLite)
│   ├── public/              Web app (no build step)
│   │   └── shared/kosher.js Kosher rules engine (used by server and browser)
│   └── test/                node --test suites
└── ios/           SwiftUI iPhone app + Share Extension (generate with XcodeGen)
```

## How it works

1. **Read the video.** For TikTok, Instagram, YouTube, Facebook, X and Pinterest links the server downloads the video itself (`server/src/extract/video.js`):
   - `yt-dlp` downloads it at 480p, with its caption and description.
   - **What is said:** the platform's captions when there are any, otherwise the audio transcribed by Whisper (`faster-whisper`, run locally; no extra API key).
   - **What is shown:** 4 to 16 evenly spaced frames, so ingredients going into the pan, packages and on-screen text overlays are seen too.
   - Recipe sites give schema.org Recipe data instead. If nothing can be read, the user is asked to paste the caption.
2. **Write the recipe.** Claude (structured output; set `CLAUDE_MODEL` to change the model) reads the frames, transcript and caption together and turns them into ingredients with amounts and step-by-step instructions, marking amounts it had to estimate. Results are cached per link.
3. **Make it kasher.** A deterministic rules engine (`server/public/shared/kosher.js`) applies the user's options instantly, with no extra AI cost:
   - Replaces treif (pork, shellfish, non-kosher fish, gelatin, carmine…) with substitutes that fit the dish.
   - Never mixes meat and dairy. **Make it**: Auto / Basari / Chalavi / Parve picks what gets swapped.
   - Fish flavourings (Worcestershire, fish sauce, anchovy) in meat dishes; fish-with-meat warning.
   - Options on screen: **Beit Yosef** (on by default: Chalak Beit Yosef meat, Beit Yosef shechita poultry, fish and dairy per Maran), **Glatt**, **Kemach Yashan**, **Pat Yisrael**, **Chalav Yisrael**, **Bishul Yisrael** (on by default, per Maran), **Checked produce**, **Mevushal wine**, **Kasher l’Pesach** (kitniyot stay; gebrokts is fine) and **No rice on Pesach** for the Moroccan minhag.
   - Labels each ingredient with what to buy (e.g. "Chalak Beit Yosef", "Chalav Yisrael", "Yashan", "Check for insects") and rewrites the steps to match.

It is a cooking guide, not a psak: the app says so on every recipe and recommends asking a rav.

## Design

The web app looks like a cookbook lying open on a marble counter (`public/tokens.css`, `public/base.css`, stamp at the top of `public/styles.css`): cream pages with a soft gutter, Gilda Display headings over Figtree, brown-black ink, one pomegranate accent and gold hairlines, on a marble background generated as `public/img/marble.jpg`. The opening spread has the paste bar on the left page (pasting a link starts the recipe at once) and, on the right page, a sample recipe made kasher live by the real rules engine. Recipes open as a page of the book, with the changes on a pinned note card. The two section photographs are Wikimedia Commons stand-ins, credited in the footer; replace them with your own photos of Mizrachi dishes (the `data-slot` frames keep their crop).

## Run the server

```bash
cd server
npm install
cp .env.example .env    # set ANTHROPIC_API_KEY and AUTH_SECRET
node --env-file=.env --disable-warning=ExperimentalWarning src/server.js
npm test
```

Open http://localhost:3000. Deploy anywhere that runs Node 22+ or Docker (`server/Dockerfile`, mount `/data` for the SQLite file). To publish it with Cloudflare Pages (the website) and a Cloudflare Tunnel (the API), see [DEPLOY.md](DEPLOY.md).

API: `POST /api/extract {url | text}`, `POST /api/kosherize {recipe, settings}`, `GET /api/config`, `POST /api/auth/signup|login`, `GET|PUT /api/me/settings`, `GET|POST|DELETE /api/me/recipes`, `DELETE /api/me`.

## iPhone app

Sharing *from* TikTok/Instagram on iPhone needs a native app with a Share Extension (iOS does not let websites appear in the share sheet). The `ios/` folder has it:

- **Share Extension** — tap Share → Kosherize in any app; the recipe opens in the sheet with the user's settings and is added to *Recent* in the app.
- **App** — paste a link, recent and saved recipes, kosher settings, optional account, AdMob banner ads (with the App Tracking Transparency prompt).
- `kosherize://open?url=…` opens a link directly (useful for an iOS Shortcut).

On a Mac with Xcode 15+:

```bash
brew install xcodegen
cd ios && xcodegen && open Kosherize.xcodeproj
```

Then in `ios/project.yml` set your bundle id prefix, team, App Group id, server URL and real AdMob ids (the checked-in ids are Google's public test ids).

## Ads

- **Web:** set `ADSENSE_CLIENT` and slot ids; `/ads.txt` is served automatically. Without them, placeholder slots show where ads go.
- **iPhone:** Google AdMob banner on the home and recipe screens. Not shown inside the Share Extension (AdMob does not support extensions).

## Known limits

- Reading a video takes 20 to 60 seconds on a Mac mini; Whisper runs on the CPU. Results are cached per link.
- Instagram usually needs a signed-in session to download reels: add a `cookies.txt` (see DEPLOY.md). Without it, Instagram falls back to the post text, then to pasting the caption.
- Platforms change often. The Docker container updates `yt-dlp` each time it starts; restart it if a platform stops working.
- Video reading needs `yt-dlp`, `ffmpeg` and `faster-whisper`, which the Docker image includes. Without them the server reads only the post text, as before.
