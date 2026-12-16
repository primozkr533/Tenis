# Networking

Transport: Socket.IO 4 over WebSocket (polling fallback). Channels per room: `tv:{roomId}` and `ph:{roomId}`.

## Clock synchronisation

`ClockSync` (web) sends `time:sync` bursts (8 samples) then every 2 s; offset is taken from the **minimum-RTT**
sample of the last 12 (NTP style). Phones convert sensor timestamps (performance.now) to server time with
`perfToServer`. Re-synced after every reconnect.

## Simulation and snapshots

- Server loop 60 Hz advancing each active `MatchSim` to `serverNow − simOffset` in fixed 240 Hz physics steps.
  Simulation time is separate from wall time and **stops while paused**; resuming moves the offset.
- Snapshots (players, ball, landing prediction, score, phase) with tick and timestamps: **30 Hz to the TV**,
  **8 Hz to phones** (score / own state only).
- Events are sent immediately: `ballState` (every launch), hits, bounces, calls, points, serve-ready.

## Input, prediction and lag compensation

1. The phone emits `phone:swingStart {seq, tContact(predicted), side}` as soon as the gesture starts; the server
   starts the racket animation so the TV shows the swing in time.
2. On swing completion the phone emits `phone:swing` with `seq`, `tStart`, `tContact` (server time), side,
   power, lift, aim, softness, confidence. Swings are validated (ranges, finite numbers, per-socket rate limit
   6/s) and the contact time is clamped to a plausible window.
3. **Bounded lag compensation:** the simulation keeps a history ring. If `tContact` is in the past, the
   simulation rewinds to that time (at most **200 ms**), applies the swing, and re-simulates to now. Point
   decisions are provisional for **170 ms** so a late-arriving but on-time hit can still overrule a "missed ball".
   Older inputs are applied at the earliest allowed time (they feel late, they are never rejected silently).
4. A per-room `displayLatencyMs` (TV lag compensation, default 40 ms, host-adjustable) is subtracted from contact
   times to account for TV processing delay.
5. **TV prediction:** the ball is simulated locally from each `ballState` with the same physics and reconciled
   to snapshots; players are dead-reckoned (≤150 ms) and smoothed. Result: the TV renders the ball at the true
   current time instead of 100 ms in the past.

## Reconnection

Each phone gets a random session token (stored hashed on the server, kept in `localStorage` per room code).
After a disconnect (screen lock, Wi-Fi switch, reload) the phone rejoins its own slot without re-approval. A
participant's disconnect pauses the match; when everyone is back a synchronised 3-second countdown
(`resumeAt` in server time) resumes it. If the host stays away longer than the grace period (30 s) another
connected player becomes host. The TV identity (room id + secret TV token) is in `sessionStorage`, so a TV
reload resumes the same room. Socket.IO connection-state recovery covers short drops.

## Security

- Room codes: 6 characters from a 32-letter alphabet without 0/O/1/I (≈1.07 billion combinations), plus an
  internal room UUID. Tokens are 32 random bytes, stored as SHA-256 hashes.
- Rate limits: per socket 80 msg/s (burst 160), swings 6/s, joins per IP 3/s (burst 60), new TV rooms per IP
  1/s (burst 30). Kicked/declined tokens cannot rejoin.
- All client input is validated and sanitised (nicknames: NFKC, control and markup characters stripped, 16 chars).
- Security headers include `Permissions-Policy: camera=(), microphone=(), geolocation=()`.
- No credentials in the repository; configuration via environment variables only.

## Measurements (this environment, simulated clients)

- 40 simultaneous rooms (40 TVs + 80 bot phones in the same Node process, all in matches): event-loop delay
  p50 ≈10 ms, p99 ≈14 ms; RSS growth ≈170 MB including the 120 test clients.
- E2E with 150 ms added phone latency (Chrome network emulation): matches continue and swings register.
- Real Wi-Fi / mobile network latency on physical devices: **not yet measured**.
