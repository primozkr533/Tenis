# Status and implementation checklist

Last updated: 2026-12-16. Legend: ✅ done and covered by automated tests · 🟡 done, verified only in simulation /
headless browsers or partially · ⬜ not done.

**Important:** no physical phone or smart TV was available while building v1. Everything involving real sensors,
real TV browsers, haptics, audio output and home Wi-Fi is implemented but **not physically verified**.

## Core flow

| Item | Status | Notes |
| --- | --- | --- |
| TV creates isolated room (UUID + 6-char code + QR URL) | ✅ | e2e + integration |
| First phone becomes host atomically | ✅ | integration race test |
| Nickname before joining, approval / decline / remove, room full | ✅ | e2e `lobby.spec` |
| Character (8 originals), hand, motion permission, calibration | 🟡 | simulated sensors in e2e; iOS/Android permission flows untested on devices |
| Touch fallback controller | ✅ | e2e swipe test |
| Host settings: players, mode, court, AI level & style, assistance, ball speed, camera, options, audio | ✅ | |
| Start, pause (hold), resume countdown, restart, back to lobby, rematch, end session | ✅ | e2e pause test |
| Reconnection into same slot, auto pause/resume, host reassignment after grace | ✅ | e2e reload + integration |
| Results screen with statistics, room records, share | ✅ | |

## Gameplay

| Item | Status | Notes |
| --- | --- | --- |
| Ball physics: drag, Magnus, spin decay, spin bounce, net cord, CCD | ✅ | 12 unit tests |
| Rules: all scoring, tie-breaks, final-set options, lets, faults, ends changes | ✅ | 21 unit tests |
| Modes: quick, standard, full, tie-break, arcade, rally challenge, practice (7 drills) | ✅ | simulation tests |
| Automatic movement, intercept planning, split step, recovery | ✅ | |
| Timing grades (too early … perfect … too late) with assistance-scaled windows | ✅ | |
| Stroke selection: FH/BH, topspin/flat/slice, volley, smash, lob, drop, serve | 🟡 | logic tested; feel needs real players |
| AI: 5 levels × 5 personalities, same physics as humans | 🟡 | double faults too rare, level-1 first-serve % high |
| Three assistance levels, equal or per-player | ✅ | |

## Motion

| Item | Status | Notes |
| --- | --- | --- |
| Sensor input, unit detection, gravity tracking, early swing start | 🟡 | synthetic fixtures only |
| Classification, power curve with diminishing returns, rejections (walk/handle/shake) | 🟡 | 27 tests on synthetic data |
| Calibration with bounded learning, reduced-movement mode, sensitivity | 🟡 | |
| Diagnostics page with graphs and consented local recording | 🟡 | needs a real phone to be useful |

## TV / presentation

| Item | Status | Notes |
| --- | --- | --- |
| Single-player behind-the-player camera, 4 camera presets | ✅ | camera unit tests |
| Vertical split-screen, one world, two cameras, mirrored correctly | ✅ | unit + e2e |
| 4 venues (hard, clay, grass, night) with stadium, crowd, lighting | 🟡 | procedural art; see CHARACTER_ASSETS |
| Characters: rigged, animated, IK contact | 🟡 | procedural low-poly, not production 3D art |
| Ball visibility: min screen size, outline, shadow, trail, landing marker | ✅ | |
| Broadcast HUD, calls, timing popups, serve hint, intro card | ✅ | |
| Audio: synthesised sfx, crowd, music, umpire via speechSynthesis | 🟡 | not heard on real TV speakers; voice depends on device |
| Quality levels incl. Canvas2D compat, adaptive resolution, TV browser detection | 🟡 | no real TV tested; CSS/JS lowered for Chromium 68 |
| Overscan-safe layout 720p–4K | ✅ | visual QA screenshots |
| i18n EN / SL / IT | ✅ | key-parity unit test; umpire score calls stay English |

## Networking, security, ops

| Item | Status | Notes |
| --- | --- | --- |
| Server authority, 60 Hz loop, 240 Hz physics, snapshots 30/8 Hz | ✅ | |
| Clock sync, TV ball prediction + reconciliation, player dead reckoning | ✅ | unit test < 35 cm error |
| Bounded lag compensation (200 ms rewind, 170 ms provisional points) | ✅ | integration |
| Rate limits, validation, hashed tokens, no camera/mic/location | ✅ | |
| Postgres via Drizzle (optional) with migrations, in-memory fallback | 🟡 | migrations generated; not run against a live Postgres here |
| Load: 40 simultaneous rooms in one process | ✅ | `LOAD_ROOMS=40` |
| Docker, Compose, Railway config | 🟡 | image build not possible in the build sandbox (registry blocked); CI builds it |
| GitHub Actions: typecheck, lint, unit, simulation, integration, build, e2e, docker | ✅ | written; first run happens on GitHub |

## Remaining work that needs you / real hardware

1. Play on real phones (at least one recent iPhone and one Android) over HTTPS and tune motion thresholds with
   `/dev/motion`.
2. Open the TV URL on your smart TV browser (Samsung/LG/Android TV); report FPS from the `D` overlay and whether
   sound and the remote's OK button work. Fall back to `?quality=low` or `compat` if needed.
3. Choose hosting (Railway / VPS) and a domain; set `PUBLIC_URL`. No infrastructure has been purchased.
4. Decide on production character art and animation (commissioned or licensed glTF); approve any purchase.
5. Balance the AI and assistance after real play sessions.
