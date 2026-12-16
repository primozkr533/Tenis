# Deployment

The game is one Node.js process: it serves the built web app, the REST endpoints and the Socket.IO realtime
channel. Postgres is optional (anonymous match summaries and room records); without `DATABASE_URL` an in-memory
store is used.

**Phones require HTTPS** for motion sensors. Any production deployment must be served over HTTPS, and
`PUBLIC_URL` should be set so the QR code points at the HTTPS address.

Nothing in this repository purchases or provisions infrastructure. The steps below are for you to run when you
choose a host.

## Environment variables

See [`.env.example`](../.env.example). Important ones: `PORT`, `PUBLIC_URL`, `DATABASE_URL`, `HTTPS_KEY_FILE` /
`HTTPS_CERT_FILE` (direct TLS), `ROOM_IDLE_MINUTES`, `MAX_ROOMS`, `LOG_LEVEL`.

## Docker / Compose

```bash
docker compose up --build            # app on :3000 + Postgres (migrations run automatically on start)
PUBLIC_URL=https://tennis.example.com docker compose up -d --build
```

The image is a two-stage build (`pnpm install` + build, then a slim runtime with only the server's production
dependencies, `apps/server/dist`, migrations and `apps/web/dist`). If Docker Hub rate-limits you, pass
`--build-arg NODE_IMAGE=<mirror>/node:22-slim`.

## Railway

1. Create a project from the GitHub repo (`railway.json` selects the Dockerfile and `/healthz` health check).
2. Optional: add the Postgres plugin and set `DATABASE_URL=${{Postgres.DATABASE_URL}}`.
3. Set `PUBLIC_URL` to the generated `https://…up.railway.app` domain (or your custom domain).
4. Keep **one replica**: rooms live in memory of a single process (see Scaling).

## VPS (Ubuntu) with HTTPS

```bash
# as a sudo user
sudo apt install -y caddy                       # automatic Let's Encrypt certificates
git clone https://github.com/primozkr533/Tenis.git && cd Tenis
docker compose up -d --build                    # or: corepack enable && pnpm install && pnpm build && pnpm start
```

`/etc/caddy/Caddyfile`:

```
tennis.example.com {
  reverse_proxy 127.0.0.1:3000
}
```

Set `PUBLIC_URL=https://tennis.example.com`. Caddy proxies WebSockets automatically. (nginx works too: enable
`proxy_http_version 1.1` and the `Upgrade`/`Connection` headers for `/socket.io/`.)

## Testing on your own phones at home (LAN)

Option A – dev server with self-signed HTTPS:

```bash
pnpm install
pnpm dev:https                                   # https://<LAN-IP>:5173
```

Open `https://<LAN-IP>:5173` on the TV browser; scan the QR code with the phone and accept the certificate
warning once. iOS: Settings → Safari → Motion & Orientation Access must be enabled (older iOS) and the in-game
"Enable motion sensors" button grants permission.

Option B – trusted local certificate with [mkcert](https://github.com/FiloSottile/mkcert):

```bash
mkcert -install && mkcert 192.168.1.20
HTTPS_KEY_FILE=./192.168.1.20-key.pem HTTPS_CERT_FILE=./192.168.1.20.pem PUBLIC_URL=https://192.168.1.20:3000 pnpm start
```

(install the mkcert root CA on the phone for a warning-free connection). Option C: a tunnelling service that
gives you a public HTTPS URL.

## Smart TV notes

- Samsung (Tizen), LG (webOS) and Android/Google TV browsers are detected and default to the *medium* quality
  level; add `?quality=low` or `?quality=compat` if the TV struggles. Press **D** (or `?debug=1`) to see FPS.
- TVs block audio until a key press: the lobby shows an *Enable sound* button that works with the remote's OK
  key.
- UI keeps a 5 % overscan-safe margin. If your TV adds noticeable input/display lag, the host can raise
  *TV lag compensation* in the options.
- A laptop/PC connected to the TV with HDMI and a full-screen browser (F11) is the most reliable setup.

## Scaling

Each room's simulation runs in the process that owns it. One small instance handled 40 simultaneous matches in
testing. To scale horizontally later: sticky sessions by room code (e.g. route `/p/CODE` and the socket
handshake to the owning instance) and the Socket.IO Redis adapter for cross-instance broadcast.

## Operations

- `GET /healthz` – liveness + counts. `GET /api/metrics` – rooms, players, matches, memory.
- `GET /api/recent` – last anonymous match summaries.
- Logs: pino JSON (`LOG_LEVEL`).
