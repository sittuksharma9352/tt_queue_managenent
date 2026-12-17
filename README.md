# TT Arena – Office Table Tennis Management

A fair, automatic queue for one office table-tennis table: players scan a QR code to join, partners
are assigned in strict FIFO order, winners stay on, and a TV next to the table shows the live state.

- **Stack:** MongoDB Atlas · Express 5 · React 19 (Vite, Tailwind 4) · Node 24 · Socket.IO · TypeScript
- **Roles:** Player · Admin · public TV display (read-only, no login, names only)
- **Design and rules:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

```
client/   React app (player pages, admin panel, /display TV board)
server/   REST API + Socket.IO + queue/match engine (src/), tests (tests/)
docs/     architecture, state machines, API list
Dockerfile, render.yaml   one-container production deploy
```

---

## 1. Run locally (development)

Requirements: Node 20+ (24 recommended) and a MongoDB Atlas cluster (any tier; transactions need a
replica set, which every Atlas cluster is).

**Quick start on Windows:** double-click `start.cmd`. It checks Node, `server\.env` and free ports,
installs packages the first time, runs the API and the web app in the same terminal (no extra windows; run
`.\start.cmd` from the VS Code terminal) and opens the browser. Ctrl+C stops everything. `start.cmd prod` builds and runs the production version on one port, and
`start.cmd check` only checks the setup. Running `start.cmd` again restarts the app: a TT Arena already running from this folder is stopped first. `start.cmd stop` only stops it.

Or start them by hand:

```powershell
cd server
copy .env.example .env      # then fill in MONGODB_URI and the two JWT secrets
npm install
npm run dev                 # API on http://localhost:5000
```

```powershell
cd client
npm install
npm run dev                 # app on http://localhost:5173 (proxies /api and /socket.io to :5000)
```

Create the first admin once: run `.\start.cmd admin` (or `npm run seed:admin` in `server/`). It uses
`SEED_ADMIN_NAME`, `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` from `server/.env` when they are filled in and
asks for the rest (the password is typed hidden). If the email is already registered, that player becomes admin.
Delete `SEED_ADMIN_PASSWORD` from `.env` afterwards.

Generate a secret: `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`

### Tests

```powershell
cd server
npm test        # 128 tests: engine, concurrency, auth, admin, realtime, public display, static serving
```

Tests use an in-memory MongoDB replica set: they never touch Atlas.

---

## 2. Production deploy

The production app is **one Node process on one HTTPS origin**: it serves the API, Socket.IO
and the built React app. So there is no CORS, the refresh cookie stays `SameSite=Strict`, and
the QR code, the TV link and the app share one URL.

**HTTPS is required.** Phone cameras (QR scanner) only work on HTTPS, and cookies are `Secure`.
The server refuses to start in production with a non-https `CLIENT_ORIGIN` (localhost is allowed
for testing).

### Option A: Render (recommended, uses `render.yaml`)

1. Push the repo to GitHub (`.env` and `atlas-credentials.env` are git-ignored: keep it that way).
2. In Render choose **New → Blueprint**, then pick the repo. It creates the `tt-arena` web service from the Dockerfile.
3. Fill in the two values Render asks for:
   - `MONGODB_URI`: your Atlas connection string
   - `CLIENT_ORIGIN`: the service URL, e.g. `https://tt-arena.onrender.com` (or your own domain)

   The JWT and QR secrets are generated automatically.
4. Use an always-on plan. Free instances sleep, which stops the TV display, check-in timers and the
   daily reset.
5. Pick the **same region as your Atlas cluster**. Every queue action runs a transaction, so
   app-to-database distance is the biggest factor in response time.
6. Atlas → **Network Access**: allow the service's outbound IPs (Render lists them under
   *Connect → Outbound*), or `0.0.0.0/0` together with a strong database password.
7. Create the first admin from the service **Shell**:
   ```sh
   SEED_ADMIN_NAME="Your Name" SEED_ADMIN_EMAIL=you@company.com \
   SEED_ADMIN_PASSWORD='a-strong-password' npm run seed:admin:prod
   ```

### Option B: any Docker host (Railway, Fly.io, a VM with Nginx/Caddy)

```sh
docker build -t tt-arena .
docker run -d --restart unless-stopped -p 5000:5000 \
  -e MONGODB_URI='mongodb+srv://…' \
  -e CLIENT_ORIGIN=https://tt.example.com \
  -e JWT_ACCESS_SECRET=… -e JWT_REFRESH_SECRET=… -e QR_SECRET=… \
  tt-arena
```

Put an HTTPS reverse proxy in front of it, with WebSocket upgrade enabled for `/socket.io`.
Keep `TRUST_PROXY=1` for one proxy, or set `0` if the container is exposed directly.

### Option C: without Docker

```sh
cd client && npm ci && npm run build
cd ../server && npm ci && npm run build
NODE_ENV=production SERVE_CLIENT_DIR=../client/dist node dist/server.js
```

Run it under a process manager (pm2 / systemd) behind an HTTPS proxy.

### Production environment variables

| Variable | Required | Notes |
|---|---|---|
| `MONGODB_URI` | yes | Atlas connection string |
| `MONGODB_DB_NAME` | | default `tt_arena` |
| `CLIENT_ORIGIN` | yes | public https URL; the first one is used in QR codes and the TV link |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | yes | 32+ random characters each, and different from each other |
| `QR_SECRET` | recommended | signs QR codes; changing it invalidates printed static QR codes |
| `SERVE_CLIENT_DIR` | | set by the Dockerfile; path of the built client |
| `TRUST_PROXY` | | proxies in front of the app (default 1) |
| `COOKIE_SAME_SITE` | | keep `strict` for the single-origin deploy |
| `TABLE_ID` | | default `main` |

---

## 3. After the first deploy

1. Log in as the admin and open **Admin → Settings & QR**.
2. Open the **TV display link** on the screen next to the table (Chrome/Edge, full screen). It shows
   the live match, the queue and a QR code that changes every minute. The link contains a secret
   key: if it leaks, use **Generate a new link**.
3. Optional: download the **static QR** as a backup and print it. A printed code can be shared
   outside the office, so prefer the rotating code on the TV, and rotate the static code if needed.
4. Check the match rules (singles allowed, streak limit, check-in time, daily reset time).
5. Do a test round on a phone: register, scan, check in, report a score.

## 4. Operations

- **Health:** `GET /api/health` returns 200 when the database is connected and 503 otherwise
  (used by Docker and Render health checks).
- **Restarts are safe:** all state lives in MongoDB. On start the server recovers expired
  check-ins and any missed daily reset.
- **Daily reset:** at the configured time (Asia/Kolkata by default) the session closes and the
  queue is cleared. Match history and stats are kept.
- **Logs:** only server errors and lifecycle lines go to stdout. Passwords, tokens and secrets are
  never logged.
- **Backups:** enable Atlas backups (or a scheduled `mongodump`) for the `tt_arena` database.
- **Scaling:** designed for one instance (one table). Do not run several instances. The
  maintenance loop and Socket.IO rooms assume a single process.

## 5. Security summary

- bcrypt password hashing, zod validation on every input, rate limits on auth and public endpoints.
- Short-lived access token kept in memory; refresh token in an `HttpOnly; Secure; SameSite=Strict`
  cookie, revocable (logout-all, suspension).
- Admin APIs are role-checked on the server, and every admin action is written to the activity log.
- The queue position, partner and user identity always come from the server, never from the client.
- QR tokens are HMAC-signed: rotating codes expire, and scanning requires login.
- The public display API returns names only: no ids, emails or employee IDs.
- Security headers: helmet (CSP, HSTS, frame-ancestors), `Permissions-Policy` allowing only the
  camera, and no `x-powered-by` header.
