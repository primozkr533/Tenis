# Testing

| Suite | Command | What |
| --- | --- | --- |
| Unit | `pnpm test:unit` | physics, scoring/referee, motion engine (fixtures), match engine, i18n parity, camera mirroring, client ball prediction |
| Simulation | `pnpm test:sim` | full CPU-vs-CPU matches on every court/level/personality; rally lengths, serve stats, rule invariants |
| Integration | `pnpm test:integration` | real server + Socket.IO clients: rooms, atomic host, approval/decline/kick, full room, reconnection with tokens, pause/countdown, lag-compensated swings, validation and rate limits, 10-room load (`LOAD_ROOMS=40` for more) |
| End-to-end | `pnpm test:e2e` | Playwright with real Chrome: TV + phones in separate browser contexts |
| Static | `pnpm typecheck`, `pnpm lint` | TypeScript strict, ESLint |

## End-to-end scenarios (`e2e/`)

1. **Single player** – TV room with QR, phone joins and becomes host, nickname/character/hand, simulated motion
   calibration, quick match vs computer; real hits and points are verified via TV counters.
2. **Two players** – second phone asks to join, host approves, both calibrate, two-player mode, TV renders
   split-screen, both players' swings register.
3. **Admission** – rooms are isolated; decline, room full (third phone), host removes a player; invalid code.
4. **Reconnection** – phone reload mid-match: pause on disconnect, rejoin into the same slot, resume.
5. **Pause** – hold-to-pause, synchronised countdown on resume.
6. **Touch fallback** – swipe controller in practice mode registers swings.
7. **Languages** – Slovenian TV and Italian phone strings.
8. **Network** – 150 ms added phone latency via Chrome network emulation; match continues.
9. **Visual QA** – screenshots at TV 1280×720, 1920×1080, 3840×2160 and phones 360×740, 390×844, 430×932,
   844×390 (landscape) into `qa-screenshots/`; checks overscan-safe placement and no horizontal scrolling.

Phones run with `?sim=1` (synthetic sensor stream through the real motion engine) and `autoplay=1` (swings
timed to the planned contact from snapshots). This exercises the complete pipeline – sensors → engine → socket →
lag compensation → simulation → TV – **except the physical sensors themselves**.

Run against an installed Chrome: `CHROME_PATH=/usr/bin/google-chrome pnpm test:e2e`. Software WebGL
(SwiftShader) is used in headless runs, so FPS numbers from these runs are not representative.

## What still needs physical devices

See the checklist in [STATUS.md](STATUS.md): real iOS/Android sensor behaviour and permission flows, gesture
thresholds with real people, haptics, wake lock, real TV browsers (Tizen, webOS, Android TV) performance and
audio, real Wi-Fi latency.
