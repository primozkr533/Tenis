# Tennis physics (`packages/tennis-physics`)

Units: metres, seconds, kg. World: Y up, origin at the centre of the net, X across the court, Z along it.

## Ball flight

Fixed step **240 Hz**, midpoint (RK2) integration.

- Gravity 9.81 m/s².
- Drag: `F = ½ ρ Cd A v²`, ρ = 1.21, ball r = 33.5 mm, m = 57.7 g, `Cd = 0.55 + 0.12·S` where `S = rω/v` is the spin
  ratio (spinning balls have higher drag).
- Magnus lift: `Cl = min(0.32, 1 / (2 + 1/S))`, force along `ω × v`. Topspin dips, slice floats.
- Spin decays 4 %/s in flight.

## Bounce

Impulse model in the spirit of Brody / Cross: normal restitution per surface, tangential friction impulse that
either brings the contact point to rolling (`v_t = rω`) or slides with Coulomb friction, updating spin from the
moment of inertia (`I = 0.55·m·r²`). Topspin kicks forward and high, slice skids low.

| Surface | Restitution | Friction | Footing |
| --- | --- | --- | --- |
| Hard (Meridian Arena) | 0.76 | 0.55 | 1.00 |
| Clay (Terra Rossa Club) | 0.81 | 0.80 | 0.93 (slower movement) |
| Grass (Ashgrove Lawn) | 0.70 | 0.42 | 0.98 |
| Indoor hard (Neon Pavilion) | 0.78 | 0.50 | 1.00 |

## Collision

Swept (continuous) tests every step against the ground plane and the net plane, so fast balls cannot tunnel.
Net height follows the real sag: 0.914 m at the centre to 1.07 m at the singles sticks. A ball crossing within
the tape height can **clip the cord** (energy loss, deflection), producing lets on serve or dribblers in rallies.

## Shot solver

`solveShot(spec)` finds a launch for a desired landing point, speed and spin: bisection on elevation with a
1/120 s prediction step, speed reduction until the net clearance is met, azimuth correction for sidespin. Errors
(timing, assistance, AI skill) are applied afterwards as **angular perturbations of the launch**, so physics,
not a dice roll, decides whether the ball is in, out or in the net.

## Prediction on the TV

The TV runs the same `stepBall` from the last authoritative launch (`ballState` event) and reconciles against
30 Hz snapshots (corrections only above 30 cm). Unit test: max error < 35 cm over full rallies, < 5 corrections.

## Validation

`test/physics.test.ts` covers: free-fall, drag-limited speed, Magnus direction for topspin and slice, bounce
heights per surface, spin-dependent bounce angle, net collisions and cord, tunnelling at 70 m/s, solver accuracy.
