# Architecture

```
 ┌──────────── TV browser ────────────┐        ┌──────────── Phone browser ───────────┐
 │ React UI (lobby, HUD, results)     │        │ React UI (setup, host panel, pause)  │
 │ Stage → GameRenderer (Three.js)    │        │ MotionController → MotionEngine      │
 │       → CompatRenderer (Canvas2D)  │        │   (DeviceMotion, 60–200 Hz, local)   │
 │ NetSource: clock sync, ball        │        │ ClockSync (perf time → server time)  │
 │   prediction, player smoothing     │        │ Touch fallback pad                   │
 │ AudioEngine (WebAudio + speech)    │        │ Haptics, wake lock                   │
 └───────────────┬────────────────────┘        └──────────────┬───────────────────────┘
                 │ Socket.IO (WebSocket)                      │ swingStart / swing / profile / host cmds
                 ▼                                            ▼
 ┌────────────────────────────── Game server (Node 22) ──────────────────────────────────┐
 │ Fastify (static web, /healthz, /api/metrics, /api/recent) + Socket.IO                 │
 │ RoomManager: isolated rooms, atomic host assignment, approval, reconnection tokens,   │
 │   rate limits, pause/resume countdown, records                                        │
 │ 60 Hz loop → MatchSim (game-engine) per active room: fixed 240 Hz physics,            │
 │   AI, referee, scoring, lag-compensated swing application                            │
 │ Snapshots 30 Hz → TV, 8 Hz → phones; events (hits, bounces, calls) immediately       │
 │ Store: Postgres via Drizzle (optional) or in-memory                                   │
 └───────────────────────────────────────────────────────────────────────────────────────┘
```

## Principles

- **Server authority.** Only the server simulation decides contact, ball flight, in/out and score. Phones send
  *intent* (side, power, lift, aim, softness, confidence, contact time); the TV only renders.
- **One world.** Split-screen renders the same scene twice with two cameras (scissor/viewport). There is one
  ball and one simulation.
- **Same code everywhere.** `game-engine` runs on the server for real matches and in the browser for the lobby
  exhibition and the developer demo; `tennis-physics` also runs in the TV for ball prediction.
- **Deterministic.** Seeded RNG (mulberry32) and a fixed step make simulations reproducible in tests.
- **Fair characters.** All characters share the same reach, speed and contact geometry. Differences are cosmetic.

## Packages

- `shared` – protocol (events, snapshots, room state), settings + `sanitizeSettings`, ITF court dimensions,
  characters/venues catalog, nickname sanitising, room-code alphabet (no 0/O/1/I).
- `tennis-physics` – see [TENNIS_PHYSICS.md](TENNIS_PHYSICS.md).
- `tennis-rules` – see [TENNIS_RULES.md](TENNIS_RULES.md).
- `motion-engine` – see [MOTION_ENGINE.md](MOTION_ENGINE.md).
- `ai-opponent` – see [AI_OPPONENT.md](AI_OPPONENT.md).
- `game-engine` – `MatchSim`: phases (intro → preServe → serving → rally → pointOver → changeEnds → matchOver),
  automatic player movement (intercept planner), timing grades, shot computation, practice/rally drills,
  statistics, history ring for rewind. See [NETWORKING.md](NETWORKING.md) for lag compensation.

## Web app

- Routing: `/` TV, `/p/CODE` phone, `/join` code entry, `/dev`, `/dev/motion`. TV, phone and dev bundles are
  code-split; the phone never downloads Three.js.
- Renderer: plain Three.js (no React Three Fiber) for full control of the render loop, scissor split-screen,
  instanced crowd and adaptive resolution. Quality levels: high / medium / low / compat (Canvas2D).
- Characters are procedurally built, rigged and animated in code (see [CHARACTER_ASSETS.md](CHARACTER_ASSETS.md)).
- i18n: English, Slovenian, Italian dictionaries with identical keys (unit-tested).

## Future commercial extensions (not built, but planned for)

The room/settings/catalog boundaries are where they would plug in: venue registration (`venues` table exists),
character/court catalogs as data, per-venue branding in `boardTexture`, accounts as an optional layer on top of
anonymous session tokens, and a `Store` interface that already abstracts persistence.
