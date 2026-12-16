# Tennis rules (`packages/tennis-rules`)

## Scoring (`TennisScore`)

- Points 0/15/30/40, deuce, advantage, optional **no-ad** (deciding point).
- Games and sets, tie-break at 6–6 to 7 (win by 2), tie-break serve rotation (1 then 2-2), ends change after odd
  games and every 6 points in a tie-break.
- Final-set options for full matches: tie-break, advantage set, or 10-point match tie-break.
- Pressure states for the broadcast UI: game point, break point, set point, match point.
- Umpire call text (Fifteen-love, Deuce, Advantage server, Game, Game and set, Game, set and match…).

## Formats (`formatFromSettings`)

| Mode | Format |
| --- | --- |
| Quick match | First to 3 games, tie-break at 2–2, no-ad by default |
| Standard | One set to 6, tie-break at 6–6 |
| Full match | Best of 3 or 5 sets, configurable final set |
| Tie-break challenge | Single tie-break to 7 or 10 |
| Arcade | Simple points to 7/11/15/21, faster pacing |
| Rally challenge | Longest cooperative rally, 5 attempts |
| Practice | Ball machine drills (forehand, backhand, mixed, serve, volley, target, timing) |

## Referee (`RallyReferee`)

Tracks the ball state per point: serve must land in the diagonal service box (lines are in), **let** when a
serve clips the cord and lands in, fault / double fault, ball must bounce at most once, out (singles court),
net, volleys are allowed except on the return of serve, hitting before the ball crosses the net is not allowed.
Point reasons: ace, winner, double bounce, out, net, double fault, unreturned serve, forced/unforced error,
missed ball, volley out.

## Statistics

Per player: points won, aces, double faults, 1st/2nd serve in and won %, winners (forehand/backhand), unforced
errors, fastest serve/forehand/backhand, perfect-timing hits, successful returns, net points; per match: duration,
longest rally, average rally. Room records (longest rally, fastest serve, matches played, rally best) persist for
the life of the room (and in Postgres if configured).

Tests: `packages/tennis-rules/test/score.test.ts` (21 cases including deuce/no-ad, tie-breaks, final-set
variants, ends changes, simple modes).
