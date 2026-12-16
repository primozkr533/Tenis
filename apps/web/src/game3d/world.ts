import { DEFAULT_PHYSICS, cloneBall, stepBall, type BallState, type PhysicsEvent, type SurfaceParams } from '@swing/tennis-physics';
import { courtById, type MatchEvent, type MatchPhase, type MatchSnapshot, type PlayerSnap, type ScoreView } from '@swing/shared';
import type { MatchSim } from '@swing/game-engine';

/** What the renderer needs for one frame. */
export interface FrameState {
  simNow: number;
  phase: MatchPhase;
  players: [PlayerSnap, PlayerSnap];
  ball: { x: number; y: number; z: number; visible: boolean; inPlay: boolean };
  landing: [number, number] | null;
  score: ScoreView;
}

export interface WorldSource {
  frame(realDtMs: number): FrameState | null;
  /** Locally predicted bounces/net touches (for perfectly synchronised sound). */
  onLocalPhysics?: (e: PhysicsEvent) => void;
  onEvents?: (e: MatchEvent[]) => void;
  dispose(): void;
}

/** Runs a MatchSim inside the browser (lobby warm-up rally, developer demo, keyboard testing). */
export class LocalSource implements WorldSource {
  onEvents?: (e: MatchEvent[]) => void;
  timeScale = 1;
  paused = false;
  constructor(public sim: MatchSim) {}
  frame(realDtMs: number): FrameState {
    if (!this.paused) this.sim.advanceBy(Math.min(100, realDtMs) * this.timeScale);
    const ev = this.sim.drainEvents();
    if (ev.length) this.onEvents?.(ev);
    return fromSnapshot(this.sim.snapshot(), this.sim.now);
  }
  dispose(): void {}
}

function fromSnapshot(s: MatchSnapshot, simNow: number): FrameState {
  return {
    simNow,
    phase: s.phase,
    players: s.players,
    ball: { x: s.ball.p[0], y: s.ball.p[1], z: s.ball.p[2], visible: s.ball.visible, inPlay: s.ball.inPlay },
    landing: s.landing,
    score: s.score,
  };
}

/**
 * Client-side view of an authoritative server match.
 *  - Clock: server time is estimated with NTP-style sync; sim time = server time - (snapshot.st - snapshot.t).
 *  - Ball: predicted locally with the SAME deterministic physics from the last authoritative launch, so it
 *    is rendered at the true current time (no interpolation delay). Snapshots reconcile any drift.
 *  - Players: dead-reckoned from the latest snapshot velocity, smoothed.
 */
export class NetSource implements WorldSource {
  onLocalPhysics?: (e: PhysicsEvent) => void;
  onEvents?: (e: MatchEvent[]) => void;
  private latest: MatchSnapshot | null = null;
  private ball: BallState | null = null;
  private ballT = 0;
  private flying = false;
  private surface: SurfaceParams;
  private renderPlayers: { x: number; z: number }[] = [
    { x: 0, z: 0 },
    { x: 0, z: 0 },
  ];
  private history: { t: number; x: number; y: number; z: number }[] = [];
  paused = false;
  private frozenSim: number | null = null;
  corrections = 0;

  constructor(private serverNow: () => number, courtId: string) {
    const c = courtById(courtId);
    this.surface = { restitution: c.physics.restitution, friction: c.physics.friction };
  }

  setCourt(courtId: string): void {
    const c = courtById(courtId);
    this.surface = { restitution: c.physics.restitution, friction: c.physics.friction };
  }

  pushSnapshot(s: MatchSnapshot): void {
    const first = !this.latest;
    this.latest = s;
    if (first) this.renderPlayers = s.players.map((p) => ({ x: p.x, z: p.z }));
    if (!s.ball.inPlay || !s.ball.visible) {
      if (this.flying && s.phase !== 'rally' && s.phase !== 'pointOver') this.flying = false;
    }
    // Reconcile the predicted ball against the authoritative sample at s.t.
    if (this.flying && s.ball.visible) {
      const h = this.sampleHistory(s.t);
      if (h) {
        const err = Math.hypot(h.x - s.ball.p[0], h.y - s.ball.p[1], h.z - s.ball.p[2]);
        if (err > 0.3) {
          this.corrections++;
          this.ball = { p: { x: s.ball.p[0], y: s.ball.p[1], z: s.ball.p[2] }, v: { x: s.ball.v[0], y: s.ball.v[1], z: s.ball.v[2] }, w: { x: s.ball.w[0], y: s.ball.w[1], z: s.ball.w[2] } };
          this.ballT = s.t;
          this.history = [];
        }
      }
    }
  }

  pushEvents(ev: MatchEvent[]): void {
    for (const e of ev) {
      if (e.type === 'ballState') {
        this.ball = { p: { x: e.p[0], y: e.p[1], z: e.p[2] }, v: { x: e.v[0], y: e.v[1], z: e.v[2] }, w: { x: e.w[0], y: e.w[1], z: e.w[2] } };
        this.ballT = e.t;
        this.flying = true;
        this.history = [];
      }
      if (e.type === 'point' || e.type === 'changeEnds') {
        // Keep the ball flying for visuals; it is hidden once the server says so.
      }
    }
    this.onEvents?.(ev);
  }

  get simOffset(): number {
    return this.latest ? this.latest.st - this.latest.t : 0;
  }

  simNow(): number {
    if (this.frozenSim !== null) return this.frozenSim;
    return this.serverNow() - this.simOffset;
  }

  setPaused(p: boolean): void {
    this.paused = p;
    this.frozenSim = p ? (this.latest?.t ?? 0) : null;
  }

  private sampleHistory(t: number) {
    const h = this.history;
    for (let i = h.length - 1; i > 0; i--) {
      if (h[i - 1]!.t <= t && h[i]!.t >= t) {
        const a = h[i - 1]!;
        const b = h[i]!;
        const f = (t - a.t) / (b.t - a.t || 1);
        return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f };
      }
    }
    return null;
  }

  frame(realDtMs: number): FrameState | null {
    const s = this.latest;
    if (!s) return null;
    const now = this.paused ? s.t : Math.max(s.t, this.simNow());
    // Players: dead reckoning, capped, then smoothed.
    const lead = Math.min(150, now - s.t) / 1000;
    const k = Math.min(1, (realDtMs / 1000) * 14);
    const players = s.players.map((p, i) => {
      const tx = p.x + p.vx * lead;
      const tz = p.z + p.vz * lead;
      const r = this.renderPlayers[i]!;
      if (Math.hypot(tx - r.x, tz - r.z) > 3) {
        r.x = tx;
        r.z = tz;
      } else {
        r.x += (tx - r.x) * k;
        r.z += (tz - r.z) * k;
      }
      return { ...p, x: r.x, z: r.z };
    }) as [PlayerSnap, PlayerSnap];
    let ball = { x: s.ball.p[0], y: s.ball.p[1], z: s.ball.p[2], visible: s.ball.visible, inPlay: s.ball.inPlay };
    if (this.flying && this.ball && s.ball.visible) {
      const ev: PhysicsEvent[] = [];
      let guard = 0;
      while (this.ballT + DEFAULT_PHYSICS.dt * 1000 <= now && guard++ < 600) {
        ev.length = 0;
        stepBall(this.ball, this.surface, DEFAULT_PHYSICS, this.ballT, ev);
        this.ballT += DEFAULT_PHYSICS.dt * 1000;
        for (const e of ev) this.onLocalPhysics?.(e);
      }
      this.history.push({ t: this.ballT, x: this.ball.p.x, y: this.ball.p.y, z: this.ball.p.z });
      if (this.history.length > 240) this.history.shift();
      ball = { x: this.ball.p.x, y: this.ball.p.y, z: this.ball.p.z, visible: true, inPlay: s.ball.inPlay };
    } else if (!s.ball.visible) {
      this.flying = false;
    }
    return { simNow: now, phase: this.paused ? 'paused' : s.phase, players, ball, landing: s.landing, score: s.score };
  }

  /** Expose a copy of the predicted ball (tests / diagnostics). */
  predictedBall(): BallState | null {
    return this.ball ? cloneBall(this.ball) : null;
  }

  dispose(): void {}
}
