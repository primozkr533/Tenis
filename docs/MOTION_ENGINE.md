# Motion engine (`packages/motion-engine`)

Turns phone sensor data into tennis *intentions* without long double integration (which drifts within a second).

## Pipeline

1. **Input** – `devicemotion`: `rotationRate` (deg/s → rad/s, unit auto-detected for old Android builds),
   `acceleration` and `accelerationIncludingGravity`. iOS permission is requested inside the tap handler, motion
   and orientation separately.
2. **Gravity / up vector** – low-pass filter of `accelerationIncludingGravity`; **frozen while a gesture is
   active** so the swing itself does not tilt the reference.
3. **Features per sample** – angular speed |ω|, yaw rate (ω · up: rotation around the vertical, separates
   forehand/backhand), tilt rate, linear acceleration, vertical acceleration, a smoothed energy value.
4. **Gesture start** – |ω| crosses `max(base, min(0.24·refPeak, 3.6), 8·noise) / sensitivity`
   (base 2.1 rad/s, 1.3 in reduced-movement mode). A `start` event is emitted immediately with a
   **predicted contact time** (start + calibrated rise time). The phone forwards it as `swingStart` so the TV can
   start the racket animation before the swing completes.
5. **Contact** – the angular-speed peak. The swing is emitted when the speed has clearly fallen after the peak
   (≈80 ms after contact at 60 Hz; the server's lag compensation applies it at the true contact time).
6. **Classification** –
   - *side*: sign of the accumulated yaw × calibrated `forehandSign` → forehand / backhand; strong pitch with the
     phone pointing up and little yaw → **overhead** (serve / smash);
   - *lift*: short (≤ peak window) integration of vertical velocity only → topspin/lob (+) vs slice (−);
   - *aim*: yaw timing relative to the peak (early/late wrist) and lateral tilt;
   - *softness*: low peak with a long, gentle profile → drop-shot intention;
   - *power*: `1 − exp(−1.65·x)` with `x = peak/refPeak`, diminishing returns and a penalty above 2.6× the
     calibrated swing, so **violent swings do not help** and are discouraged;
   - *confidence*: how clean the profile was (single peak, dominant axis, sample rate).
   The server combines this with ball height/position to choose the stroke: forehand/backhand drive, topspin,
   slice, flat, volley, smash, lob, drop or serve.
7. **Rejections** – too short, too long (> 900 ms), too weak, shake (≥ 4 yaw sign flips in 1 s), interrupted
   sample stream (gap), ambiguous, cooldown (260 ms). Walking, picking the phone up, rotating it and shaking are
   covered by fixtures in the tests.

## Calibration

Neutral grip (1.6 s still: gravity direction, sensor noise, sample rate) → 3 forehands → 3 backhands → 2 serves.
The calibrator learns the forehand rotation sign (handles left-handers, grips and odd sensor axes), the typical
peak angular speed and the start-to-contact time. Every learned value is clamped by `boundProfile`
(`refPeak` 4.5–18 rad/s, 2.6 minimum in reduced-movement mode; `riseMs` 35–160) so calibration cannot create an
unfair advantage. A quality score (0–100 %) is shown. Players can recalibrate from the pause menu.

Settings: sensitivity 0.5–1.5, reduced-movement mode (smaller gestures), vibration on/off, touch fallback.

## Privacy

Samples are processed in memory and discarded. Only the swing summary (side, power, lift, aim, softness,
confidence, times) is sent. The `/dev/motion` page can record raw samples **only after explicit consent**, keeps
them on the device and offers a download.

## Fixtures and simulation

`fixtures.ts` generates **synthetic** sensor streams (stationary, all gesture kinds, walking, handling, shaking,
rotation, dropped gyro/linear). They are models, not recordings. The phone's `?sim=1` mode and `/dev` feed these
fixtures through the real engine in real time; `autoplay=1` times them to the planned contact.

## Known limits / needs real-device tuning

- Thresholds were tuned on synthetic data only. Real phones differ in sample rate (iOS 60 Hz, many Android
  100–200 Hz), gyroscope noise and axis conventions. Use `/dev/motion` on real phones to adjust
  `startThreshold`, power mapping and the overhead classifier.
- Measured on fixtures: start detected ~67 ms before contact; swing emitted ~83 ms after contact at 60 Hz.
