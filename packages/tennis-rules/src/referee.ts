import { inRect, inSinglesCourt, serviceBoxRect, sideOfZ, type CourtSide, type PointReason, type ServiceBox } from '@swing/shared';

type P = 0 | 1;

export type RefereeOutcome =
  | { type: 'continue' }
  | { type: 'fault'; reason: 'out' | 'net' | 'wrongBox' }
  | { type: 'let' }
  | { type: 'point'; winner: P; reason: PointReason; lastHitter: P | null };

/**
 * Tracks one point while the ball is live and decides when and how it ends. It only receives
 * semantic events (hit, bounce, net touch) from the simulation, so it is independent of physics.
 */
export class RallyReferee {
  private lastHitter: P | null = null;
  private isServe = false;
  private bounces = 0;
  private bounceSide: CourtSide | null = null;
  private netTouched = false;
  private shots = 0;
  private serverSide: CourtSide = 0;
  private box: ServiceBox = 'deuce';
  private ends: [CourtSide, CourtSide] = [0, 1];
  private done = false;

  /** Number of legal shots in the rally (serve included). */
  get rallyLength(): number {
    return this.shots;
  }
  get lastHit(): P | null {
    return this.lastHitter;
  }
  get bouncesSinceHit(): number {
    return this.bounces;
  }
  get finished(): boolean {
    return this.done;
  }
  get serving(): boolean {
    return this.isServe;
  }

  clone(): RallyReferee {
    const c = Object.assign(Object.create(RallyReferee.prototype) as RallyReferee, this);
    (c as unknown as { ends: [CourtSide, CourtSide] }).ends = [...this.ends] as [CourtSide, CourtSide];
    return c;
  }

  /** Start a non-serve point (practice / rally challenge feed) as if `feeder` had just hit the ball. */
  feed(feeder: P): void {
    this.lastHitter = feeder;
    this.isServe = false;
    this.bounces = 0;
    this.netTouched = false;
    this.shots = 0;
  }

  begin(ends: [CourtSide, CourtSide], box: ServiceBox): void {
    this.ends = ends;
    this.box = box;
    this.lastHitter = null;
    this.isServe = false;
    this.bounces = 0;
    this.bounceSide = null;
    this.netTouched = false;
    this.shots = 0;
    this.done = false;
  }

  private sideOf(p: P): CourtSide {
    return this.ends[p];
  }

  private end(o: RefereeOutcome): RefereeOutcome {
    this.done = true;
    return o;
  }

  serve(server: P): void {
    this.lastHitter = server;
    this.isServe = true;
    this.serverSide = this.sideOf(server);
    this.bounces = 0;
    this.netTouched = false;
    this.shots = 1;
  }

  hit(player: P): RefereeOutcome {
    if (this.done) return { type: 'continue' };
    const opp: P = player === 0 ? 1 : 0;
    if (this.lastHitter === player && this.bounces === 0) {
      // Double hit (or volleying your own shot): lose the point.
      return this.end({ type: 'point', winner: opp, reason: 'unforcedError', lastHitter: player });
    }
    if (this.isServe && this.bounces === 0) {
      // Receiver volleyed the serve before it bounced: point to the server.
      return this.end({ type: 'point', winner: opp, reason: 'unforcedError', lastHitter: player });
    }
    if (this.bounces >= 2) return this.end({ type: 'point', winner: opp, reason: 'doubleBounce', lastHitter: this.lastHitter });
    if (this.bounces === 1 && this.bounceSide !== this.sideOf(player)) {
      // Ball bounced on the other side and came back? Cannot legally reach; treat as missed.
      return this.end({ type: 'point', winner: opp, reason: 'missedBall', lastHitter: this.lastHitter });
    }
    this.lastHitter = player;
    this.isServe = false;
    this.bounces = 0;
    this.bounceSide = null;
    this.netTouched = false;
    this.shots++;
    return { type: 'continue' };
  }

  net(): RefereeOutcome {
    this.netTouched = true;
    return { type: 'continue' };
  }

  bounce(x: number, z: number): RefereeOutcome {
    if (this.done || this.lastHitter === null) return { type: 'continue' };
    const hitter = this.lastHitter;
    const opp: P = hitter === 0 ? 1 : 0;
    const side = sideOfZ(z);
    this.bounces++;
    if (this.bounces === 1) {
      this.bounceSide = side;
      if (this.isServe) {
        const rect = serviceBoxRect(this.serverSide, this.box);
        if (inRect(x, z, rect)) {
          if (this.netTouched) return this.end({ type: 'let' });
          return { type: 'continue' };
        }
        return this.end({ type: 'fault', reason: side === this.serverSide ? 'net' : this.netTouched ? 'net' : 'out' });
      }
      if (side === this.sideOf(hitter)) {
        return this.end({ type: 'point', winner: opp, reason: 'net', lastHitter: hitter });
      }
      if (!inSinglesCourt(x, z)) {
        return this.end({ type: 'point', winner: opp, reason: 'out', lastHitter: hitter });
      }
      return { type: 'continue' };
    }
    // Second bounce without a return: the hitter wins.
    return this.end({ type: 'point', winner: hitter, reason: this.shots === 1 ? 'ace' : 'winner', lastHitter: hitter });
  }

  /** The ball stopped or left the play volume without a decisive bounce (safety net). */
  dead(): RefereeOutcome {
    if (this.done) return { type: 'continue' };
    if (this.lastHitter === null) return this.end({ type: 'let' });
    const hitter = this.lastHitter;
    const opp: P = hitter === 0 ? 1 : 0;
    if (this.isServe && this.bounces === 0) return this.end({ type: 'fault', reason: 'net' });
    if (this.bounces >= 1 && this.bounceSide !== this.sideOf(hitter)) return this.end({ type: 'point', winner: hitter, reason: 'winner', lastHitter: hitter });
    return this.end({ type: 'point', winner: opp, reason: 'net', lastHitter: hitter });
  }
}
