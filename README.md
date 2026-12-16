# Swing Tennis

Browser-based, motion-controlled 3D tennis for the living room. The **TV is the stadium** (open a URL, scan the
QR code) and **smartphones are the rackets** (motion sensors, no app install). One player plays against the
computer; two players play each other in vertical split-screen on the same TV.

Everything in version 1 is free: no accounts, payments, ads or subscriptions.

> **Status:** feature-complete v1 built and tested in automated browsers with *simulated* phones. It has **not
> yet been tested on physical phones or smart TVs** (see [docs/STATUS.md](docs/STATUS.md) for exactly what is
> verified and what still needs a real-device pass).

## Quick start (local)

Requirements: Node.js 22, pnpm 10 (`corepack enable`).

```bash
pnpm install
pnpm dev            # server on :3000, web (Vite) on :5173 with proxy
# open http://localhost:5173 on the "TV", and the URL in the QR code on a phone
```

Phones need **HTTPS** for motion sensors (iOS always, most Android browsers too). For LAN testing:

```bash
pnpm dev:https      # Vite with a self-signed certificate on https://<your-LAN-IP>:5173
```

Accept the certificate warning once on the phone. See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for proper HTTPS.

Production build, single process (server also serves the web app):

```bash
pnpm build && PORT=3000 pnpm start
```

Docker (app + Postgres): `docker compose up --build`.

## How to play

1. Open the site on the TV browser. It shows a QR code and a 6-character room code.
2. Scan with a phone. The **first phone becomes the host**. A second phone asks to join; the host approves.
3. Each phone: nickname → character → left/right hand → enable motion → 20-second calibration (or touch controls).
4. The host picks one or two players, mode, court, computer level, assistance and options, then starts.
5. Hold the phone like a racket handle and swing **forehand**, **backhand** or **overhead** when the ball arrives.
   Your player runs automatically; timing, swing speed and swing shape decide the shot.
6. Hold the pause button on the phone to pause; the host can resume, restart, rematch or end the session.

Developer pages: `/dev` (CPU vs CPU, keyboard play, simulated-motion play, split-screen and camera tests),
`/dev/motion` (live sensor graphs, swing classification, opt-in local recording). Add `?debug=1` to the TV URL
(or press **D**) for FPS, quality level, clock sync and prediction diagnostics. `?quality=compat` forces the
Canvas2D renderer.

## Repository layout

| Path | What |
| --- | --- |
| `apps/server` | Fastify + Socket.IO game server: rooms, authority, simulation loop, persistence |
| `apps/web` | React 19 + Vite + Tailwind 4: TV app, phone controller, dev tools; Three.js renderer |
| `packages/shared` | Protocol types, court geometry, characters/venues catalog, settings, validation |
| `packages/tennis-physics` | Ball flight (drag, Magnus), spin bounce, net, shot solver |
| `packages/tennis-rules` | Scoring for all formats, referee (in/out, lets, faults, double bounce) |
| `packages/motion-engine` | Sensor processing, swing detection/classification, calibration, fixtures |
| `packages/ai-opponent` | Computer player: 5 levels × 5 personalities |
| `packages/game-engine` | Authoritative match simulation (movement, timing, shots, lag compensation) |
| `e2e` | Playwright end-to-end tests (TV + simulated phones) |
| `docs` | Architecture and subsystem documentation |

## Scripts

| Command | |
| --- | --- |
| `pnpm dev` / `pnpm dev:https` | Development servers |
| `pnpm build` / `pnpm start` | Production build and run |
| `pnpm typecheck`, `pnpm lint` | Static checks |
| `pnpm test:unit`, `pnpm test:sim`, `pnpm test:integration` | Vitest suites |
| `pnpm test:e2e` | Playwright (needs a build; `CHROME_PATH` or `npx playwright install chromium`) |
| `LOAD_ROOMS=40 pnpm test:integration` | Heavier server load test |

## Documentation

[Architecture](docs/ARCHITECTURE.md) · [Motion engine](docs/MOTION_ENGINE.md) · [Tennis physics](docs/TENNIS_PHYSICS.md) ·
[Tennis rules](docs/TENNIS_RULES.md) · [AI opponent](docs/AI_OPPONENT.md) · [Networking](docs/NETWORKING.md) ·
[Character assets](docs/CHARACTER_ASSETS.md) · [Deployment](docs/DEPLOYMENT.md) · [Testing](docs/TESTING.md) ·
[Asset licences](docs/ASSET_LICENSES.md) · [Status & checklist](docs/STATUS.md)

## Safety and privacy

Swing gently, hold the phone securely (use a wrist strap if you have one) and keep clear space around you. The
game only uses motion sensors: no camera, microphone, contacts, location or photos. Raw motion data is processed
on the phone and never stored or uploaded. No personal data is collected; match summaries are anonymous.
