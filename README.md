# SWATTED

A dark, unblocked browser-game arcade with live lobby chat. Pick a display name, launch a game, and the lobby opens on the right side of the screen so you can talk to everyone else playing it.

Built with Node.js, Express, Socket.IO, and plain HTML/CSS/JS. No bundler and no database for the normal site; an optional script builds the static GitHub Pages copy.

## Features

- Game library with search, category filters, sorting, and live player counts
- Display-name onboarding (stored in `localStorage`, no signup)
- Per-game chat lobbies plus a global chat room
- Live presence list, typing indicator, message history, rate limiting
- Game player with an always-on chat widget on the right (drawer on mobile)
- Password-protected `/admin` panel
- Add games by uploading a ZIP or pasting a single `index.html`
- Optional cover image, accent color, emoji, tags, and featured flag
- Edit metadata, replace game files, delete games
- Host-based subdomain shortcuts: `admin`, `chat`, `games`, `play`
- Seeded with 11 games, including original mini-games and third-party embeds
- Includes the official nitro.car multiplayer embed (online car football)
- Includes a Miniplay Krunker.io embed (online FPS)
- Includes iDev Games Truck Jumper and Undisputed MMA embeds (stunt driving, fighting)
- Includes an OnlineGames.io CS Online embed (Counter-Strike-style FPS)
- Includes Classroom Center embeds for KS2 Teams, Ragdoll Freefall, and Level 67
- Includes a fan-made Rainbow Six Siege browser build with peer-to-peer online rooms
- Includes the Getting Over It Scratch edition via a TurboWarp embed
- Optional static build for GitHub Pages (`npm run build:pages`), with games and a read-only catalogue

## Quick start

Requires Node.js 18+.

```bash
npm install
npm start
```

Open `http://localhost:3000`.

The admin panel is at `http://localhost:3000/admin`.

### Admin password

The local default is:

```
swatted-admin
```

Change it before exposing the site:

```bash
copy .env.example .env
```

Then edit `.env`:

```env
PORT=3000
ADMIN_PASSWORD=something-long-and-private
ADMIN_SECRET=optional-long-random-string
```

`ADMIN_SECRET` is optional. If omitted, a stable secret is derived from `ADMIN_PASSWORD`. Restart the server after changing either value.

## Subdomains

The server reads the `Host` header and redirects the root of these subdomains:

| Subdomain | Destination |
| --- | --- |
| `admin.localhost:3000` | `/admin` |
| `chat.localhost:3000` | `/chat` |
| `games.localhost:3000` | `/games` |
| `play.localhost:3000/<slug>` | `/play/<slug>` |

The normal path URLs (`/admin`, `/chat`, `/games`, `/play/<slug>`) always work too.

For a real domain, point wildcard DNS at the server (for example `*.swatted.example`) and put the Node app behind a reverse proxy that preserves the `Host` header. The app itself does not need to know the domain name.

On Windows, if you want to test custom local hostnames, add entries to `C:\Windows\System32\drivers\etc\hosts`:

```
127.0.0.1 swatted.test
127.0.0.1 admin.swatted.test
127.0.0.1 chat.swatted.test
127.0.0.1 games.swatted.test
127.0.0.1 play.swatted.test
```

Then visit `http://admin.swatted.test:3000`, etc.

## Adding games

Go to `/admin`, log in, and click **Add game**.

### Option 1 — Upload a ZIP

The ZIP must contain an `index.html` either at the root or inside a single top-level folder:

```
my-game.zip
├── index.html
├── style.css
├── game.js
└── assets/
    └── sprite.png
```

or:

```
my-game.zip
└── my-game/
    ├── index.html
    └── ...
```

The archive is extracted into `data/games/<slug>/` and served from `/game-content/<slug>/`. Relative asset paths work normally.

Limits: 60 MB ZIP, 120 MB extracted, 600 files, 20 MB per file.

### Option 2 — Paste HTML

Switch to **Paste HTML** and paste a complete single-file game. It is written to `data/games/<slug>/index.html`.

### Covers

Cover images are optional. If omitted, the card uses the game's emoji, accent color, and a generated grid cover. Covers are stored in `data/covers/` and served from `/covers/`.

### Embedded third-party games

**Nitro.car** is included as an official jsDelivr embed. Its game files are not stored in this project. The loader in `data/games/nitro-car/index.html` fetches the current release from `cdn.jsdelivr.net` (falling back to `fastly.jsdelivr.net`), and the game connects to `api.nitro.car` for online matchmaking.

That means Nitro.car needs those domains to be reachable from the player's network. School filters that block jsDelivr or nitro.car will prevent it from loading, even though the rest of the site works. It is also subject to nitro.car's own terms and privacy policy. To remove it, delete it from the admin panel.

**Krunker.io** uses the Miniplay embed at `https://www.miniplay.com/embed/krunker-io`. It needs `miniplay.com` and `krunker.io` to be reachable. Miniplay shows its own cookie-consent prompt and ads before the game starts, and the game is subject to Miniplay's and Krunker's terms. To remove it, delete it from the admin panel.

**Truck Jumper** and **Undisputed MMA** use the iDev Games embeds at `https://idev.games/embed/truck-jumper` and `https://idev.games/embed/undisputed-mma`, loaded in `data/games/truck-jumper/index.html` and `data/games/undisputed-mma/index.html`. They need `idev.games` to be reachable, and iDev may show its own ads or consent prompts around the frame. To remove either one, delete it from the admin panel.

**CS Online** uses the OnlineGames.io embed at `https://www.onlinegames.io/games/2023/unity2/cs-online/index.html`, loaded in `data/games/cs-online/index.html`. It needs `onlinegames.io` and its Unity asset hosts to be reachable, and may show the host's ads around the frame. To remove it, delete it from the admin panel.

**KS2 Teams**, **Ragdoll Freefall**, and **Level 67** come from the Classroom Center Google Site. Its embed code points at a `gstatic.com/atari/...` frame that only works inside the original Google Sites page, so `data/games/ks2-teams/`, `data/games/ragdoll-freefall/`, and `data/games/level-67/` instead fetch the real game HTML from the jsDelivr XML files the site uses (`11.xml`, `r8.xml`, and `s6.xml`) and load it into the frame. They need `cdn.jsdelivr.net` to be reachable for both the loader and the Unity assets, plus `script.google.com` for the ad banner the loader displays. To remove one, delete it from the admin panel.

**R6 Siege** is a fan-made browser project hosted at `https://chezburgar.github.io/R6/`, loaded in `data/games/r6-siege/index.html`. It is not an official Ubisoft product and is not affiliated with or endorsed by Ubisoft; "Rainbow Six" and "Rainbow Six Siege" are Ubisoft trademarks. Online rooms are peer-to-peer over WebRTC using the public PeerJS broker, so it needs `chezburgar.github.io` and `cdnjs.cloudflare.com` (PeerJS) to be reachable, and a network that allows WebRTC. Room codes are shared between players manually; up to 10 players can join and empty slots are filled with AI. To remove it, delete it from the admin panel.

**Getting Over It** is the Griffpatch Scratch edition of the game, embedded through TurboWarp at `https://turbowarp.org/389464290/embed`. It is not the original Steam release and is not affiliated with Bennett Foddy. It needs `turbowarp.org` to be reachable. The TurboWarp player adds a small control bar (green flag, stop, fullscreen) above the game, and sound may stay silent until the player clicks once, which browsers require. To remove it, delete it from the admin panel.

## How chat works

- A display name is saved in `localStorage` as `swatted.name`.
- Each game page joins the Socket.IO room `game:<slug>`.
- The `/chat` page joins `global`, and lets you switch into any game lobby.
- Presence, typing, and messages are broadcast only to the current room.
- The last 80 messages per room are kept in memory. Restarting the server clears them.
- Messages are rate-limited to 6 per 5 seconds per socket and capped at 500 characters.

No chat messages are written to disk.

## Project layout

```
swatted/
├── server.js                 Express + Socket.IO server
├── package.json
├── .env.example
├── data/
│   ├── games.json            Game metadata
│   ├── games/<slug>/         Uploaded game files
│   └── covers/               Uploaded cover images
├── public/
│   ├── index.html            Home
│   ├── games.html            Library
│   ├── chat.html             Global + game lobbies
│   ├── play.html             Game player + chat sidebar
│   ├── admin.html            Admin panel
│   ├── 404.html
│   ├── css/styles.css
│   ├── js/app.js             Shell, display name, cards, toasts
│   ├── js/home.js
│   ├── js/games.js
│   ├── js/chat.js            Reusable chat widget
│   ├── js/chat-page.js
│   ├── js/play.js
│   ├── js/admin.js
│   ├── js/static-site.js     GitHub Pages shim (links + read-only API)
│   └── js/static-chat.js     GitHub Pages offline chat panel
├── scripts/build-pages.js    Static GitHub Pages build (writes docs/)
├── docs/                     Committed GitHub Pages output
└── uploads/tmp/              Temporary uploads (cleaned automatically)
```

## Deploying

Swatted has two deployment modes:

- **Server** — the full Node.js app with live chat and the admin panel. It needs Node 18+, WebSocket support (Socket.IO), and a persistent disk for `data/`.
- **Static** — the GitHub Pages build, which has no chat or admin. See [GitHub Pages](#github-pages-static-no-server).

For the server:

1. Set a strong `ADMIN_PASSWORD` (and optionally `ADMIN_SECRET`).
2. Run behind HTTPS.
3. Use a reverse proxy that supports WebSockets (Socket.IO needs them).
4. Keep `data/` on persistent storage so games and metadata survive restarts.
5. Do not commit `.env`.
6. Back up `data/games.json`, `data/games/`, and `data/covers/`.

Ready-to-use examples live in `deploy/`:

- `deploy/swatted.service` — systemd unit for a VPS
- `deploy/Caddyfile` — Caddy reverse proxy with automatic HTTPS
- `Dockerfile` + `deploy/docker-entrypoint.sh` — container image that seeds a fresh volume

### Option 1 — VPS

Install Node 20 and copy the project to `/opt/swatted`, then:

```bash
cd /opt/swatted
npm ci --omit=dev
cp .env.example .env
nano .env
sudo chown -R www-data:www-data /opt/swatted
sudo cp deploy/swatted.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now swatted
```

Install Caddy and use `deploy/Caddyfile` as a starting point:

```bash
sudo apt install -y caddy
sudo cp deploy/Caddyfile /etc/caddy/Caddyfile
sudo nano /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

Caddy handles HTTPS certificates and WebSocket upgrades automatically.

### Option 2 — Railway / Fly.io / Render

- Build command: `npm install`
- Start command: `npm start`
- Set `ADMIN_PASSWORD` and `ADMIN_SECRET`
- Attach a persistent volume at the app's `data/` directory

With the included `Dockerfile`, mount the volume at `/app/data`. The entrypoint copies the bundled games into the volume the first time it is empty. Railway and Fly support WebSockets. Render's free tier does not include a persistent disk, so uploaded games are lost on redeploy unless you use a paid disk or external storage.

### Standalone bundle (file-count limits)

Some hosts count every uploaded file. `node_modules/` alone is over 1,000 files, so never upload it. If the host runs `npm install`, upload the project without `node_modules/` (about 32 files).

If the host does not run `npm install`, build the self-contained version:

```bash
npm run build:standalone
```

That creates `dist/` (26 files) and `swatted-deploy.zip` (under 1 MB). Upload either one. The server dependencies are bundled into `dist/server.js`, and the Socket.IO browser client is served from `public/js/socket.io.min.js`, so no install step is needed. Rebuild after changing the source or uploading games if you want them baked into the bundle; `dist/data/` is a copy of `data/`.

### GitHub Pages (static, no server)

GitHub Pages can only serve static files, so it runs a stripped-down copy of the
arcade. `npm run build:pages` writes that copy to `docs/`:

```bash
npm run build:pages
```

The build:

- bakes the catalogue into `docs/data/games.json`;
- writes one page per game at `docs/play/<slug>/`, so every game is directly linkable;
- copies the game wrappers to `docs/game-content/`, plus CSS, JS, assets, and covers;
- rewrites links to be relative, so it works at a custom domain, a user site
  (`https://<user>.github.io/`), or a project site (`https://<user>.github.io/<repo>/`);
- swaps the Socket.IO client and `/api` calls for static shims
  (`public/js/static-site.js` and `public/js/static-chat.js`), with serverless
  live lobby chat over MQTT/WSS (`public/js/mqtt.min.js`);
- adds `.nojekyll` so GitHub serves the files untouched.

To publish:

1. Push this folder to a GitHub repository.
2. Open the repository's **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**.
4. Pick your branch (usually `main`) and the `/docs` folder, then save.
5. GitHub publishes the site at `https://<user>.github.io/<repo>/` after a minute or two.

What works on the static build: the home page, library search/filter/sort, every game,
fullscreen, display names, a per-browser play counter stored in `localStorage`, and
live lobby chat (messages, typing indicators, and online presence) via public MQTT
over WebSockets (`wss://broker.emqx.io:8084/mqtt` with HiveMQ fallback). Every game
wrapper is included, including the jsDelivr embeds, so those still need
`cdn.jsdelivr.net` (and the other host domains listed above) to be reachable.

What needs a server and is replaced or disabled on GitHub Pages:

| Feature | Static behaviour |
| --- | --- |
| Live chat / presence | Serverless MQTT over WebSockets (`wss://`), synced between online peers + local history |
| Global/home online counts | Live on `/chat` and `/play/<slug>`; `0` on `/` until a chat view connects |
| Play counts | Starts from `data/games.json`, then counts locally per browser |
| Admin panel | Disabled; `/admin` explains the static build |
| Uploads / edits | Disabled; edit locally and rebuild |

Re-run `npm run build:pages` and commit `docs/` after adding or changing games. The
Node deployment is unaffected and keeps the live chat and admin panel.

### Netlify (static, no server)

The included [netlify.toml](netlify.toml) configures Netlify to publish `docs/` directly with no build step required:

1. Connect the GitHub repository in Netlify (**Add new site → Import an existing project**); Netlify detects `netlify.toml` and publishes `docs/`.
2. Or drag and drop the `docs/` folder onto **Netlify Drop** (`docs/_headers` is included for static headers).

All games, search/filters, display names, and serverless live chat work on Netlify without a Node server.

### Nginx example

If you use Nginx instead of Caddy:

```nginx
location / {
  proxy_pass http://127.0.0.1:3000;
  proxy_http_version 1.1;
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto $scheme;
  proxy_set_header Upgrade $http_upgrade;
  proxy_set_header Connection "upgrade";
}
```

## Security notes

- Uploaded games are served from the same origin as the rest of the site. Only upload files you trust. If you ever open uploads to untrusted users, serve game content from a separate domain and sandbox it.
- The admin cookie is signed, HTTP-only, and valid for 12 hours.
- Login attempts are rate-limited.
- ZIP extraction rejects absolute paths and `..` traversal.
- The default password is for local development only.

## Resetting

- Remove a game from the admin panel, or delete `data/games/<slug>/` and its entry in `data/games.json`.
- To restore the original 8 games, restore `data/games.json` and the matching folders from a backup.
- To clear chat history, restart the server.
