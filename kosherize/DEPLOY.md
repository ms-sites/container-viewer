# Deploy with Cloudflare Pages and Cloudflare Tunnel

Kosherize is deployed in two parts:

- **Cloudflare Pages** serves the website (`server/public`) from Cloudflare's network, and redeploys on every push to `main`. A small Pages Function passes `/api/*` on to your server, so the website keeps calling its own address.
- **Cloudflare Tunnel** publishes the API from a machine you run (a home server, a mini PC, a VPS) with Docker. No ports are opened and your IP stays hidden. This part holds your Claude API key and the database of accounts and saved recipes.

```
visitor ──> kosher.example.com (Pages) ──/api/*──> api.example.com (Tunnel) ──> your machine (Docker)
```

If your machine is offline, the website still loads and the sample recipe still works; pasting a link and accounts come back when the machine does.

You need a domain whose DNS is on Cloudflare (a free plan is enough), and a Claude API key. The examples use `kosher.example.com` for the website and `api.example.com` for the API.

## 1. Make a shared secret

```bash
openssl rand -hex 32
```

Keep the output: it is `PROXY_SECRET` in both parts below. It lets the server trust the visitor IP that Pages passes on, so rate limits apply per visitor.

## 2. The API, on your machine (Tunnel)

1. In the Cloudflare dashboard open **Zero Trust > Networks > Tunnels**, choose **Create a tunnel**, type **Cloudflared**, and name it `kosherize`.
2. On the install screen choose **Docker** and copy the long token after `--token`. That is your `TUNNEL_TOKEN`. You do not need to run the command shown.
3. Under **Public hostnames**, add `api.example.com` with service type **HTTP** and URL `app:3000`.
4. On your machine, clone the repository, then from the `kosherize` folder:

   ```bash
   cp server/.env.example .env
   ```

   Edit `.env` and set:

   - `ANTHROPIC_API_KEY`: your Claude API key
   - `AUTH_SECRET`: another long random string (`openssl rand -hex 32`)
   - `PROXY_SECRET`: the secret from step 1
   - `TUNNEL_TOKEN`: the token from above

   Keep `.env` private; it is not committed and not copied into the image.

5. Start it:

   ```bash
   docker compose up -d --build
   docker compose logs -f
   ```

   The app logs `Kosherize listening`, the tunnel logs `Registered tunnel connection`, and the dashboard shows the tunnel as **Healthy**. `https://api.example.com/api/config` should return JSON.

## 3. The website (Pages)

1. In the Cloudflare dashboard open **Workers & Pages > Create > Pages > Connect to Git** and choose `ms-sites/container-viewer`.
2. Build settings:
   - Production branch: `main`
   - Framework preset: **None**
   - Build command: leave empty
   - Root directory: `kosherize/server`
   - Build output directory: `public`
3. Under **Settings > Variables and Secrets**, add for Production (and Preview if you use it):
   - `API_ORIGIN` = `https://api.example.com`
   - `PROXY_SECRET` = the secret from step 1, as an encrypted **Secret**
4. Deploy, then under **Custom domains** add `kosher.example.com`.

Open `https://kosher.example.com` and paste a video link.

What the Pages project uses, all in `kosherize/server`:

- `public/`: the website.
- `functions/api/[[path]].js` and `functions/ads.txt.js`: forward `/api/*` and `/ads.txt` to `API_ORIGIN` (the code is in `pages/proxy.js`).
- `public/_redirects`: opens the app for `/share` and `/r` links from the iPhone app.
- `public/_headers`: keeps the service worker fresh so updates reach phones.

## Video reading

The API reads the videos themselves: it downloads each one, listens to what is said and looks at frames for ingredients and on-screen text. The Docker image includes everything for this, including the Whisper speech model (the first build downloads about 500 MB). A video takes about 20 to 60 seconds to read; the result is cached per link.

**Instagram** usually only lets signed-in sessions download reels. To enable it:

1. Sign in to Instagram in Chrome or Firefox on the Mac with an account you don't mind using for this (a separate one is best).
2. Install the browser extension **Get cookies.txt LOCALLY**, open instagram.com, and export the cookies in Netscape format.
3. Save the file as `kosherize/secrets/cookies.txt` (the `secrets` folder is not committed), then run `docker compose restart app`.

TikTok, YouTube and Facebook work without it. To use a different speech model, build with `docker compose build --build-arg WHISPER_MODEL=base app` (faster) or `medium` (more accurate, slower).

## Updates

Pushes to `main` redeploy the website by themselves. To update the API on your machine:

```bash
git pull
docker compose up -d --build
```

The app container also updates `yt-dlp` each time it starts, because TikTok, Instagram and YouTube change often. If one of them stops working, `docker compose restart app` is the first thing to try.

Accounts and saved recipes live in the `kosherize-data` Docker volume and survive updates and restarts.

## iPhone app

In `ios/project.yml`, set `KosherizeAPIBaseURL` (in both the app and the Share Extension) to the website address, for example `https://kosher.example.com`, then regenerate the Xcode project. Its API calls go through the same Pages proxy.

## Optional

- To keep the site private while you test, add a Cloudflare Access policy to `kosher.example.com` under **Zero Trust > Access > Applications**.
- You can also skip Pages and point the tunnel's hostname straight at `app:3000`: the Node server serves the website too. Then the whole site is down whenever your machine is.
