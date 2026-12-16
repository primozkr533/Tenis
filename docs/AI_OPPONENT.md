# AI opponent (`packages/ai-opponent`)

The computer plays through the **same physics, movement limits and stroke rules** as humans. It does not
teleport, does not know the future perfectly and does not have extra reach.

## Levels

| Level | Reaction (s) | Move speed (m/s) | Timing σ (ms) | Read error | Aim width | Power | Tactics | Blunder |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 Beginner | 0.42 | 4.6 | 95 | 0.55 | 0.20 | 0.50 | 0.00 | 12 % |
| 2 Easy | 0.34 | 5.3 | 70 | 0.38 | 0.40 | 0.62 | 0.05 | 7 % |
| 3 Intermediate | 0.26 | 5.9 | 50 | 0.24 | 0.66 | 0.74 | 0.20 | 5 % |
| 4 Advanced | 0.20 | 6.4 | 36 | 0.14 | 0.75 | 0.82 | 0.45 | 2 % |
| 5 Professional | 0.16 | 6.8 | 26 | 0.07 | 0.85 | 0.90 | 0.65 | 0.8 % |

- *Reaction*: delay before it starts moving after the opponent's contact (×0.55 on serve returns, which are read
  from the toss).
- *Timing σ*: Gaussian timing error converted into the same timing grades as humans (perfect … too late), which
  map to launch-angle errors.
- *Read error*: misjudgement of the landing point (more for fast, heavy-spin balls).
- *Tactics*: probability of choosing a pattern (wide then open court, approach on short balls, lob a net rusher,
  drop shot from the baseline) instead of a safe cross-court ball.

## Personalities

Defensive baseliner, aggressive baseliner, serve-and-volley, all-court, counterpuncher. They bias court position,
net approaches, risk, pace and spin. Levels set *how well*, personalities set *how*.

## Serve

Power per level 0.30 / 0.48 / 0.66 / 0.84 / 0.93, target choice (T, body, wide) by personality and score
pressure, second serves with more kick and margin.

## Measured balance (simulation, 40 CPU-vs-CPU matches per run)

`packages/game-engine/test/match.sim.test.ts` checks rallies, serve percentages and that every level can win
and lose points. Sweep (`test/sweep.ts`): level 1 average rally ≈3.8 shots, level 3 ≈7.3. **Known gap:** double
faults are rarer than in real tennis and level-1 first-serve percentage is high; tuning against human players
on real phones is still needed.
