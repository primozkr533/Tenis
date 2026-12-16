import {
  ASSIST_PROFILE, COURT, clamp, createRng, emptyPlayerStats, inSinglesCourt, serverStance, sideOfZ, sideSign,
  type ActionKind, type ActionSnap, type AssistLevel, type Handedness, type MatchEvent, type MatchPhase,
  type MatchSettings, type MatchSnapshot, type MatchStats, type PlayerSnap, type PointReason, type StrokeType,
  type SwingInput, type TimingGrade, courtById,
} from '@swing/shared';
import { cloneBall, predict, solveShot, stepBall, DEFAULT_PHYSICS, type BallState, type PhysicsEvent, type SurfaceParams } from '@swing/tennis-physics';
import { formatFromSettings, RallyReferee, TennisScore, type RefereeOutcome } from '@swing/tennis-rules';
import { AiOpponent, type AiShot } from '@swing/ai-opponent';
import { facingYaw, toLocal, toWorld } from './frames';
import { planIntercept, type InterceptPlan } from './planner';
import { computeServe, computeShot, gradeTiming } from './shots';
import { MAX_REWIND_MS, PHASE_MS, POINT_COMMIT_DELAY_MS, SERVE_TIMING_SCALE, SWING_COOLDOWN_MS } from './tuning';

export type SlotKind = 'human' | 'ai' | 'machine';

export interface SlotConfig {
  kind: SlotKind;
  hand: Handedness;
  characterId: string;
}

export interface MatchConfig {
  settings: MatchSettings;
  slots: [SlotConfig, SlotConfig];
  seed: number;
  startTime?: number;
  skipIntro?: boolean;
  /** Who serves first (default 0). */
  firstServer?: 0 | 1;
}

type P = 0 | 1;
const other = (p: P): P => (p === 0 ? 1 : 0);
const STEP_MS = DEFAULT_PHYSICS.dt * 1000;

interface PSim {
  idx: P;
  kind: SlotKind;
  hand: Handedness;
  x: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  maxSpeed: number;
  accel: number;
  reaction: number;
  assist: AssistLevel;
  atNet: boolean;
  plan: InterceptPlan | null;
  target: { x: number; z: number } | null;
  action: ActionSnap;
  lastSwingAt: number;
  lastSeq: number;
  ai: AiOpponent | null;
  aiShot: AiShot | null;
  /** Hits scheduled in the future (early swing, AI). */
  scheduled: { at: number; input: SwingInput; timingDt: number } | null;
}

interface HistEntry {
  t: number;
  ball: BallState;
  flying: boolean;
  ref: RallyReferee;
  pk: { x: number; z: number; vx: number; vz: number }[];
}

interface PendingDecision {
  outcome: RefereeOutcome;
  decidedAt: number;
  commitAt: number;
}

interface PointLog {
  serveNumber: 1 | 2;
  /** Who served this point (captured at the serve: the score may already have rotated the server when the point is committed). */
  server: P | null;
  lastStroke: [StrokeType | null, StrokeType | null];
  lastTiming: [TimingGrade | null, TimingGrade | null];
  lastStretch: [number, number];
  lastIncoming: [number, number];
  netPlay: [boolean, boolean];
  missedReachable: [boolean, boolean];
}

export interface SwingResult {
  accepted: boolean;
  reason?: 'duplicate' | 'cooldown' | 'noBall' | 'tooOld' | 'notYourServe' | 'phase';
  timing?: TimingGrade | 'miss';
}

/**
 * Authoritative tennis match simulation. Deterministic for a given seed and input sequence. Runs a
 * fixed 240 Hz physics step; the server advances it in real time, tests advance it as fast as possible.
 * Both single player and two player matches use exactly this class: there is one world and one ball.
 */
export class MatchSim {
  readonly settings: MatchSettings;
  readonly surface: SurfaceParams;
  readonly score: TennisScore;
  now: number;
  phase: MatchPhase = 'intro';
  private phaseEnd = 0;
  private referee = new RallyReferee();
  ball: BallState = { p: { x: 0, y: -5, z: 0 }, v: { x: 0, y: 0, z: 0 }, w: { x: 0, y: 0, z: 0 } };
  private flying = false;
  private ballVisible = false;
  private ballInPlay = false;
  private flightTime = 0;
  readonly players: [PSim, PSim];
  private events: MatchEvent[] = [];
  private history: HistEntry[] = [];
  private pending: PendingDecision | null = null;
  private toss: { start: number; server: P; p0: { x: number; y: number; z: number } } | null = null;
  private serveAt = 0;
  private rng: () => number;
  private tick = 0;
  private landing: [number, number] | null = null;
  private log: PointLog = this.freshLog();
  private startedAt: number;
  private endedAt: number | null = null;
  private stats: MatchStats;
  private rallyShots = 0;
  private resimulating = false;
  private practice = { good: 0, total: 0, target: null as null | { x: number; z: number; r: number } };
  private readonly fast: boolean;
  private serveCountedIn = false;

  constructor(readonly config: MatchConfig) {
    const s = config.settings;
    this.settings = s;
    const court = courtById(s.court);
    this.surface = { restitution: court.physics.restitution, friction: court.physics.friction };
    this.rng = createRng(config.seed);
    this.score = new TennisScore(formatFromSettings(s), config.firstServer ?? 0);
    this.now = config.startTime ?? 0;
    this.startedAt = this.now;
    this.fast = s.mode === 'arcade' || s.mode === 'practice' || s.mode === 'rally';
    const mk = (idx: P): PSim => {
      const slot = config.slots[idx];
      const assist: AssistLevel = s.assist[idx];
      const ap = ASSIST_PROFILE[assist];
      let ai: AiOpponent | null = null;
      if (slot.kind === 'ai') ai = new AiOpponent(s.aiDifficulty, s.aiPersonality, createRng(config.seed * 31 + idx * 7 + 1));
      const footing = court.physics.footing;
      return {
        idx, kind: slot.kind, hand: slot.hand, x: 0, z: 0, vx: 0, vz: 0, yaw: 0,
        maxSpeed: (ai ? ai.profile.moveSpeed : ap.moveSpeed) * footing,
        accel: 13 * footing,
        reaction: ai ? ai.profile.reaction : 0.12,
        assist, atNet: false, plan: null, target: null,
        action: { kind: 'idle', start: this.now, contact: this.now, reach: 0, height: 1 },
        lastSwingAt: -1e9, lastSeq: -1, ai, aiShot: null, scheduled: null,
      };
    };
    this.players = [mk(0), mk(1)];
    this.stats = { durationMs: 0, longestRally: 0, totalRallyShots: 0, pointsPlayed: 0, players: [emptyPlayerStats(), emptyPlayerStats()] };
    this.placeForServe(true);
    if (config.skipIntro) this.enterPreServe();
    else this.phaseEnd = this.now + PHASE_MS.intro;
  }

  // ------------------------------------------------------------------------------------------------
  // Public API
  // ------------------------------------------------------------------------------------------------

  get matchOver(): boolean {
    return this.phase === 'matchOver';
  }

  /** Practice / rally challenge counters. */
  get practiceStats() {
    return { good: this.practice.good, total: this.practice.total };
  }

  drainEvents(): MatchEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  skipIntro(): void {
    if (this.phase === 'intro') this.enterPreServe();
  }

  /** Advance the simulation to sim time `t` in fixed steps. */
  advanceTo(t: number): void {
    let guard = 0;
    while (this.now + STEP_MS <= t && guard++ < 2400) this.step();
  }

  advanceBy(ms: number): void {
    this.advanceTo(this.now + ms);
  }

  /** Early swing notification (gesture start). Only drives animation; never changes the outcome. */
  swingStart(idx: P, predictedContact: number): void {
    const pl = this.players[idx];
    const c = clamp(predictedContact, this.now - 50, this.now + 400);
    if (pl.action.contact > this.now - 150 && ['forehand', 'backhand', 'serve', 'smash', 'volleyFh', 'volleyBh'].includes(pl.action.kind)) return;
    const kind = this.actionKindFor(pl, pl.plan?.side ?? 'forehand', pl.plan?.kind ?? 'ground');
    this.setAction(pl, this.isServerWaiting(idx) ? 'serve' : kind, c - 260, c);
    this.emit({ type: 'swingStart', t: this.now, player: idx, contact: c });
  }

  /**
   * Apply a swing. `input.tContact` must already be converted to SIM time. Bounded lag compensation:
   * a swing is evaluated at its (clamped) contact time using the stored history, at most MAX_REWIND_MS back.
   */
  swing(idx: P, input: SwingInput): SwingResult {
    const pl = this.players[idx];
    if (input.seq <= pl.lastSeq && input.source !== 'ai') return { accepted: false, reason: 'duplicate' };
    pl.lastSeq = Math.max(pl.lastSeq, input.seq);
    if (this.phase === 'intro' || this.phase === 'pointOver' || this.phase === 'changeEnds' || this.phase === 'matchOver' || this.phase === 'paused') {
      return { accepted: false, reason: 'phase' };
    }
    let tc = input.tContact;
    if (!Number.isFinite(tc)) tc = this.now;
    if (tc > this.now + 30) tc = this.now; // timestamps from the future are clamped
    if (tc < this.now - MAX_REWIND_MS) tc = this.now - MAX_REWIND_MS; // stale timestamps are clamped
    if (tc - pl.lastSwingAt < SWING_COOLDOWN_MS) return { accepted: false, reason: 'cooldown' };
    pl.lastSwingAt = tc;

    // Serve.
    if (this.phase === 'serving' && this.toss && this.toss.server === idx) return this.resolveServe(pl, input, tc);
    if (this.phase === 'serving' && this.score.server === idx && !this.toss) return { accepted: false, reason: 'phase' };

    const plan = pl.plan;
    if (!plan || !this.flying || this.pending) {
      this.whiff(pl, tc, 'miss', false);
      return { accepted: true, timing: 'miss' };
    }
    const scale = ASSIST_PROFILE[pl.assist].timingScale * (this.settings.mode === 'arcade' ? 1.25 : 1);
    const dt = tc - plan.tc;
    const grade = gradeTiming(dt, scale);
    if (grade === 'miss') {
      // A very early swing is a practice swing: the player may still swing again.
      this.whiff(pl, tc, 'miss', dt > 0);
      return { accepted: true, timing: 'miss' };
    }
    const tHit = plan.tc + dt * 0.35;
    if (tHit > this.now + STEP_MS) {
      pl.scheduled = { at: tHit, input, timingDt: dt };
      this.setAction(pl, this.actionKindFor(pl, plan.side, plan.kind), tHit - 330, tHit);
      return { accepted: true, timing: grade };
    }
    this.executeHit(pl, input, tHit, dt);
    return { accepted: true, timing: grade };
  }

  snapshot(serverTime = this.now): MatchSnapshot {
    const ps = this.players.map((p): PlayerSnap => ({
      x: p.x, z: p.z, vx: p.vx, vz: p.vz, yaw: p.yaw, action: { ...p.action }, hand: p.hand,
      prep: p.plan && this.flying && !this.pending
        ? { side: p.plan.kind === 'smash' ? 'overhead' : p.plan.side, tc: p.plan.tc, kind: p.plan.kind }
        : this.isServerWaiting(p.idx) && this.toss
          ? { side: 'overhead', tc: this.toss.start + PHASE_MS.tossToIdeal, kind: 'serve' }
          : null,
      effort: clamp(Math.hypot(p.vx, p.vz) / p.maxSpeed, 0, 1),
    })) as [PlayerSnap, PlayerSnap];
    const v = this.score.view();
    if (this.settings.mode === 'practice') v.simplePoints = [this.practice.good, this.practice.total];
    return {
      t: this.now, st: serverTime, tick: this.tick, phase: this.phase,
      ball: {
        p: [this.ball.p.x, this.ball.p.y, this.ball.p.z],
        v: [this.ball.v.x, this.ball.v.y, this.ball.v.z],
        w: [this.ball.w.x, this.ball.w.y, this.ball.w.z],
        visible: this.ballVisible,
        inPlay: this.ballInPlay,
      },
      players: ps,
      landing: this.landing,
      score: v,
    };
  }

  getStats(): MatchStats {
    return { ...this.stats, durationMs: (this.endedAt ?? this.now) - this.startedAt, players: [{ ...this.stats.players[0] }, { ...this.stats.players[1] }] };
  }

  // ------------------------------------------------------------------------------------------------
  // Main step
  // ------------------------------------------------------------------------------------------------

  private step(): void {
    this.now += STEP_MS;
    this.tick++;
    this.updatePhase();
    this.updateToss();
    this.runScheduled();
    this.stepBall();
    this.movePlayers(STEP_MS / 1000);
    this.commitPending();
    this.pushHistory();
  }

  private updatePhase(): void {
    const t = this.now;
    switch (this.phase) {
      case 'intro':
        if (t >= this.phaseEnd) this.enterPreServe();
        break;
      case 'preServe':
        if (t >= this.phaseEnd) this.enterServing();
        break;
      case 'pointOver':
        if (t >= this.phaseEnd) {
          if (this.score.matchOver) this.enterMatchOver();
          else if (this.pendingChangeEnds) {
            this.pendingChangeEnds = false;
            this.phase = 'changeEnds';
            this.phaseEnd = t + PHASE_MS.changeEnds;
            this.emit({ type: 'changeEnds', t });
            this.emit({ type: 'call', t, call: 'changeEnds', text: 'Change of ends' });
          } else this.enterPreServe();
        }
        break;
      case 'changeEnds':
        if (t >= this.phaseEnd) {
          this.placeForServe(true);
          this.enterPreServe();
        }
        break;
      default:
        break;
    }
  }

  private pendingChangeEnds = false;

  private get mode() {
    return this.settings.mode;
  }

  private get isFeedMode(): boolean {
    return this.mode === 'rally' || (this.mode === 'practice' && this.settings.practiceDrill !== 'serve');
  }

  private enterPreServe(): void {
    this.phase = 'preServe';
    this.phaseEnd = this.now + (this.fast ? PHASE_MS.preServeFast : PHASE_MS.preServe);
    this.ballVisible = false;
    this.ballInPlay = false;
    this.flying = false;
    this.landing = null;
    this.toss = null;
    this.pending = null;
    for (const p of this.players) {
      p.plan = null;
      p.aiShot = null;
      p.scheduled = null;
      p.atNet = this.mode === 'practice' && this.settings.practiceDrill === 'volley' && p.idx === 0;
      this.setAction(p, 'ready', this.now, this.now);
    }
    this.placeForServe(false);
    if (!this.score.secondServe) this.log = this.freshLog();
  }

  private enterServing(): void {
    this.phase = 'serving';
    this.referee.begin(this.score.ends, this.serveBox);
    if (this.isFeedMode) {
      this.serveAt = this.now + PHASE_MS.feedDelay * 0.4;
    } else {
      const server = this.servingPlayer;
      this.serveAt = this.now + (this.players[server].kind === 'ai' ? 700 + this.rng() * 500 : PHASE_MS.serveWait);
      this.emit({ type: 'serveReady', t: this.now, player: server, box: this.serveBox, second: this.score.secondServe });
      this.ballVisible = true;
      this.placeBallInHand(server);
    }
    if (this.mode === 'practice' && this.settings.practiceDrill === 'target') {
      const tx = (this.rng() * 2 - 1) * 2.6;
      const tz = -sideSign(this.score.ends[0]) * (6 + this.rng() * 4);
      this.practice.target = { x: tx, z: tz, r: 1.3 };
      this.emit({ type: 'target', t: this.now, x: tx, z: tz, r: 1.3 });
    }
  }

  private get serveBox(): 'deuce' | 'ad' {
    if (this.mode === 'practice') return this.practice.total % 2 === 0 ? 'deuce' : 'ad';
    return this.score.serviceBox;
  }

  private get servingPlayer(): P {
    if (this.mode === 'practice') return 0;
    return this.score.server;
  }

  private isServerWaiting(idx: P): boolean {
    return this.phase === 'serving' && !this.isFeedMode && this.servingPlayer === idx;
  }

  private enterMatchOver(): void {
    this.phase = 'matchOver';
    this.endedAt = this.now;
    this.stats.durationMs = this.now - this.startedAt;
    const w = this.score.winner;
    for (const p of this.players) {
      if (w === null) this.setAction(p, 'idle', this.now, this.now);
      else this.setAction(p, p.idx === w ? 'victory' : 'defeat', this.now, this.now);
    }
    this.emit({ type: 'matchEnd', t: this.now, winner: w });
  }

  // ------------------------------------------------------------------------------------------------
  // Serve
  // ------------------------------------------------------------------------------------------------

  private placeBallInHand(server: P): void {
    const p = this.players[server];
    const side = this.score.ends[server];
    const hs = p.hand === 'right' ? 1 : -1;
    const loc = toLocal(side, p.x, p.z);
    const w = toWorld(side, loc.x - hs * 0.25, loc.d + 0.35);
    this.ball = { p: { x: w.x, y: 1.0, z: w.z }, v: { x: 0, y: 0, z: 0 }, w: { x: 0, y: 0, z: 0 } };
  }

  private updateToss(): void {
    if (this.phase !== 'serving') return;
    if (this.isFeedMode) {
      if (!this.flying && this.now >= this.serveAt) this.feed();
      return;
    }
    const server = this.servingPlayer;
    if (!this.toss && !this.flying && this.now >= this.serveAt) {
      const p = this.players[server];
      const side = this.score.ends[server];
      const hs = p.hand === 'right' ? 1 : -1;
      const loc = toLocal(side, p.x, p.z);
      const w = toWorld(side, loc.x + hs * 0.32, loc.d + 0.45);
      this.toss = { start: this.now, server, p0: { x: w.x, y: 1.55, z: w.z } };
      this.ballVisible = true;
      this.setAction(p, 'toss', this.now, this.now + PHASE_MS.tossToIdeal);
      this.emit({ type: 'toss', t: this.now, player: server });
      if (p.ai) {
        const d = p.ai.decideServe(this.score.secondServe);
        const at = this.now + PHASE_MS.tossToIdeal + clamp(d.timingErr, -200, 200);
        p.scheduled = { at, input: { ...d.input, seq: 0, tStart: at - 300, tContact: at }, timingDt: 0 };
      }
    }
    if (this.toss && !this.flying) {
      const tt = (this.now - this.toss.start) / 1000;
      const p0 = this.toss.p0;
      this.ball.p = { x: p0.x, y: p0.y + 5.0 * tt - 0.5 * 9.81 * tt * tt, z: p0.z };
      this.ball.v = { x: 0, y: 5.0 - 9.81 * tt, z: 0 };
      if (this.now - this.toss.start > PHASE_MS.tossMax) {
        // Ball caught: re-toss without penalty.
        this.toss = null;
        this.serveAt = this.now + 700;
        this.placeBallInHand(server);
        this.setAction(this.players[server], 'ready', this.now, this.now);
        this.players[server].scheduled = null;
      }
    }
  }

  private tossPosAt(t: number): { x: number; y: number; z: number } {
    const tt = (t - this.toss!.start) / 1000;
    const p0 = this.toss!.p0;
    return { x: p0.x, y: p0.y + 5.0 * tt - 0.5 * 9.81 * tt * tt, z: p0.z };
  }

  private resolveServe(pl: PSim, input: SwingInput, tc: number): SwingResult {
    const toss = this.toss!;
    const ideal = toss.start + PHASE_MS.tossToIdeal;
    const scale = ASSIST_PROFILE[pl.assist].timingScale * SERVE_TIMING_SCALE;
    const dt = tc - ideal;
    const grade = gradeTiming(dt, scale);
    if (grade === 'miss') {
      this.whiff(pl, tc, 'miss', false);
      return { accepted: true, timing: 'miss' };
    }
    const tHit = Math.max(toss.start + 250, ideal + dt * 0.4);
    if (tHit > this.now + STEP_MS) {
      pl.scheduled = { at: tHit, input, timingDt: dt };
      this.setAction(pl, 'serve', tHit - 420, tHit);
      return { accepted: true, timing: grade };
    }
    this.executeServe(pl, input, tHit, grade);
    return { accepted: true, timing: grade };
  }

  private executeServe(pl: PSim, input: SwingInput, tHit: number, grade: TimingGrade): void {
    if (!this.toss) return;
    if (tHit < this.now - STEP_MS * 0.5) this.rewindTo(tHit);
    const from = this.tossPosAt(this.now);
    const second = this.score.secondServe;
    const res = computeServe(
      { from, serverSide: this.score.ends[pl.idx], box: this.serveBox, input, timing: grade, assist: pl.assist, ballSpeed: this.settings.ballSpeed, second, rng: this.rng },
      this.surface,
    );
    this.toss = null;
    this.launch(res.state);
    this.referee.serve(pl.idx);
    this.serveCountedIn = false;
    this.log.serveNumber = second ? 2 : 1;
    this.log.server = pl.idx;
    const st = this.stats.players[pl.idx];
    if (second) st.secondServes++;
    else st.firstServes++;
    st.fastestServe = Math.max(st.fastestServe, Math.round(res.speedKmh));
    if (grade === 'perfect') st.perfectHits++;
    st.totalHits++;
    this.setAction(pl, 'serve', tHit - 420, tHit);
    this.emit({ type: 'hit', t: tHit, player: pl.idx, stroke: 'serve', spin: res.spin, timing: grade, speedKmh: Math.round(res.speedKmh), pos: [from.x, from.y, from.z], target: [res.target.x, res.target.z], confidence: input.confidence, body: [pl.x, pl.z] });
    this.log.lastStroke[pl.idx] = 'serve';
    this.log.lastTiming[pl.idx] = grade;
    this.afterLaunch(pl.idx);
    if (this.serverFollowsToNet(pl)) pl.atNet = true;
    this.catchUp(tHit);
  }

  private serverFollowsToNet(pl: PSim): boolean {
    return !!pl.ai && pl.ai.traits.serveAndVolley && !this.score.secondServe;
  }

  /** Ball machine / cooperative feed from player 1's end. */
  private feed(): void {
    const feeder: P = 1;
    const recv: P = 0;
    const fp = this.players[feeder];
    const rp = this.players[recv];
    const fs = this.score.ends[feeder];
    const rs = this.score.ends[recv];
    const drill = this.settings.practiceDrill;
    const rallyMode = this.mode === 'rally';
    let lx: number;
    if (drill === 'forehand' || drill === 'backhand') {
      const hs = rp.hand === 'right' ? 1 : -1;
      lx = (drill === 'forehand' ? hs : -hs) * (1.6 + this.rng() * 1.2);
    } else if (this.settings.practiceDirection !== 0 && !rallyMode) {
      lx = this.settings.practiceDirection * (1.2 + this.rng() * 1.6);
    } else lx = (this.rng() * 2 - 1) * 2.4;
    const volley = drill === 'volley' && !rallyMode;
    const depthFromNet = volley ? 5.5 : 8.6 + this.rng() * 1.6;
    const tw = toWorld(rs, lx, COURT.halfLength - depthFromNet);
    const from = toWorld(fs, 0, fp.kind === 'machine' ? -0.5 : toLocal(fs, fp.x, fp.z).d);
    const speedMul = rallyMode ? 0.8 : this.settings.practiceSpeed;
    const speed = (volley ? 17 : 22) * speedMul;
    const src = { x: from.x, y: 1.0, z: from.z };
    const sol = solveShot({ from: src, target: tw, speed, topspin: volley ? 30 : 160, sidespin: 0, minNetClearance: volley ? 0.25 : 0.6 }, this.surface);
    const speedKmh = Math.hypot(sol.state.v.x, sol.state.v.y, sol.state.v.z) * 3.6;
    this.ballVisible = true;
    this.referee.feed(feeder);
    this.launch(sol.state);
    if (fp.kind !== 'machine') this.setAction(fp, 'forehand', this.now - 300, this.now);
    this.emit({ type: 'hit', t: this.now, player: feeder, stroke: 'forehand', spin: 'topspin', timing: 'good', speedKmh: Math.round(speedKmh), pos: [from.x, 1, from.z], target: [tw.x, tw.z], confidence: 1 });
    this.afterLaunch(feeder);
    this.phase = 'rally';
  }

  // ------------------------------------------------------------------------------------------------
  // Hitting
  // ------------------------------------------------------------------------------------------------

  private runScheduled(): void {
    for (const p of this.players) {
      // AI decides as soon as it has a plan and the reaction delay has elapsed.
      if (p.ai && p.plan && !p.scheduled && !p.aiShot && this.flying && !this.pending && p.plan.reachable) {
        const plan = p.plan;
        const me = toLocal(this.score.ends[p.idx], p.x, p.z);
        const o = this.players[other(p.idx)];
        const oppLocal = toLocal(this.score.ends[o.idx], o.x, o.z);
        const shot = p.ai.decideShot({
          now: this.now, contactTime: plan.tc, contactHeight: plan.contact.y, kind: plan.kind, side: plan.side,
          me: { x: me.x, d: me.d }, opp: { x: -oppLocal.x, d: oppLocal.d }, incomingSpeed: plan.incomingSpeed,
          stretch: plan.stretch, cooperative: this.mode === 'rally', rallyLength: this.score.rallyCount,
        });
        p.aiShot = shot;
        const err = shot.swingAt - plan.tc;
        const at = Math.max(this.now, plan.tc + err * 0.35);
        p.scheduled = { at, input: { ...shot.input, seq: 0, tStart: at - 300, tContact: at }, timingDt: err };
        this.setAction(p, this.actionKindFor(p, plan.side, plan.kind), at - 330, at);
        if (shot.approachNet) p.atNet = true;
      }
      const s = p.scheduled;
      if (s && this.now >= s.at) {
        p.scheduled = null;
        if (this.toss && this.toss.server === p.idx && this.phase === 'serving') {
          const ideal = this.toss.start + PHASE_MS.tossToIdeal;
          const grade = gradeTiming(s.at - ideal, ASSIST_PROFILE[p.assist].timingScale * SERVE_TIMING_SCALE);
          if (grade === 'miss') this.whiff(p, s.at, 'miss', false);
          else this.executeServe(p, s.input, s.at, grade);
        } else if (p.plan && this.flying && !this.pending) {
          const dt = s.timingDt;
          const scale = ASSIST_PROFILE[p.assist].timingScale;
          const grade = gradeTiming(dt, scale);
          if (grade === 'miss') this.whiff(p, s.at, 'miss', dt > 0);
          else this.executeHit(p, s.input, s.at, dt);
        }
      }
    }
  }

  private executeHit(pl: PSim, input: SwingInput, tHit: number, dt: number): void {
    const plan = pl.plan;
    if (!plan) return;
    // Lag compensation: rewind to the contact time if it is in the past.
    if (tHit < this.now - STEP_MS * 0.5) {
      if (!this.rewindTo(tHit)) {
        this.whiff(pl, tHit, 'miss', true);
        return;
      }
    }
    // Reach check: the body must be where the plan needs it (no impossible returns).
    const slack = ASSIST_PROFILE[pl.assist].reach - 0.85 + (pl.ai ? 0 : 0.05);
    const off = Math.hypot(pl.x - plan.body.x, pl.z - plan.body.z);
    const ballOff = this.distanceToContactZone(pl, plan);
    if (!plan.reachable || off > slack || ballOff > 1.25) {
      this.log.missedReachable[pl.idx] = plan.reachable;
      this.whiff(pl, tHit, 'miss', true);
      this.catchUp(tHit);
      return;
    }
    const scale = ASSIST_PROFILE[pl.assist].timingScale * (this.mode === 'arcade' ? 1.25 : 1);
    const grade = gradeTiming(dt, scale);
    if (grade === 'miss') return;
    const side = this.score.ends[pl.idx];
    const from = { ...this.ball.p };
    const coop = this.mode === 'rally';
    const res = computeShot(
      {
        from, hitterSide: side, hand: pl.hand, input, planSide: plan.side, planKind: plan.kind, timing: grade, timingDt: dt,
        timingScale: scale, assist: pl.assist, ballSpeed: this.settings.ballSpeed, stretch: plan.stretch,
        incomingSpeed: plan.incomingSpeed, speedBonus: coop ? Math.min(0.3, this.score.rallyCount * 0.012) : 0, rng: this.rng,
      },
      this.surface,
    );
    const outcome = this.referee.hit(pl.idx);
    this.launch(res.state);
    this.rallyShots++;
    const st = this.stats.players[pl.idx];
    st.totalHits++;
    if (grade === 'perfect') st.perfectHits++;
    if (res.stroke === 'forehand') st.fastestForehand = Math.max(st.fastestForehand, Math.round(res.speedKmh));
    if (res.stroke === 'backhand') st.fastestBackhand = Math.max(st.fastestBackhand, Math.round(res.speedKmh));
    if (res.stroke === 'volley' || res.stroke === 'smash') this.log.netPlay[pl.idx] = true;
    this.log.lastStroke[pl.idx] = res.stroke === 'drop' || res.stroke === 'lob' ? plan.side : res.stroke;
    this.log.lastTiming[pl.idx] = grade;
    this.log.lastStretch[pl.idx] = plan.stretch;
    this.log.lastIncoming[pl.idx] = plan.incomingSpeed;
    this.setAction(pl, this.actionKindFor(pl, plan.side, plan.kind), tHit - 330, tHit, plan);
    this.emit({
      type: 'hit', t: tHit, player: pl.idx, stroke: res.stroke, spin: res.spin, timing: grade, speedKmh: Math.round(res.speedKmh),
      pos: [from.x, from.y, from.z], target: [res.target.x, res.target.z], confidence: input.confidence, body: [pl.x, pl.z],
    });
    pl.plan = null;
    pl.aiShot = null;
    // Net approach: a ball struck from inside the court invites the player forward.
    const loc = toLocal(side, pl.x, pl.z);
    if (plan.kind !== 'ground' || (loc.d > 4.2 && !pl.ai)) pl.atNet = true;
    else if (loc.d < 1.5 && !(pl.ai && pl.atNet)) pl.atNet = false;
    if (this.mode === 'practice' && this.settings.practiceDrill === 'volley' && pl.idx === 0) pl.atNet = true;
    if (outcome.type !== 'continue') this.decide(outcome);
    this.afterLaunch(pl.idx);
    this.catchUp(tHit);
  }

  private distanceToContactZone(pl: PSim, plan: InterceptPlan): number {
    return Math.hypot(this.ball.p.x - plan.contact.x, this.ball.p.z - plan.contact.z);
  }

  private whiff(pl: PSim, t: number, timing: TimingGrade | 'miss', late: boolean): void {
    const kind = this.isServerWaiting(pl.idx) ? 'serve' : this.actionKindFor(pl, pl.plan?.side ?? 'forehand', pl.plan?.kind ?? 'ground');
    this.setAction(pl, kind, t - 330, t);
    this.emit({ type: 'whiff', t, player: pl.idx, timing });
    if (late && pl.plan) this.log.missedReachable[pl.idx] = pl.plan.reachable;
  }

  private actionKindFor(pl: PSim, side: 'forehand' | 'backhand', kind: 'ground' | 'volley' | 'smash'): ActionKind {
    void pl;
    if (kind === 'smash') return 'smash';
    if (kind === 'volley') return side === 'forehand' ? 'volleyFh' : 'volleyBh';
    return side;
  }

  private setAction(pl: PSim, kind: ActionKind, start: number, contact: number, plan?: InterceptPlan): void {
    let reach = 0;
    let height = 1;
    if (plan) {
      const side = this.score.ends[pl.idx];
      const c = toLocal(side, plan.contact.x, plan.contact.z);
      const b = toLocal(side, pl.x, pl.z);
      reach = Math.abs(c.x - b.x);
      height = plan.contact.y;
    }
    pl.action = { kind, start, contact, reach, height };
  }

  private launch(state: BallState): void {
    this.ball = cloneBall(state);
    this.flying = true;
    this.ballVisible = true;
    this.ballInPlay = true;
    this.flightTime = 0;
    if (this.phase !== 'pointOver') this.phase = 'rally';
  }

  /** After any launch: predict landing for the bounce marker and let the receiver plan its intercept. */
  private afterLaunch(hitter: P): void {
    const pred = predict(this.ball, this.surface, { maxTime: 3, maxBounces: 1, sampleEvery: 8 });
    const b = pred.bounces[0];
    this.landing = b ? [b.p.x, b.p.z] : null;
    this.emit({ type: 'ballState', t: this.now, p: [this.ball.p.x, this.ball.p.y, this.ball.p.z], v: [this.ball.v.x, this.ball.v.y, this.ball.v.z], w: [this.ball.w.x, this.ball.w.y, this.ball.w.z] });
    const recv = other(hitter);
    this.players[hitter].plan = null;
    this.planFor(recv);
  }

  private planFor(idx: P): void {
    const pl = this.players[idx];
    pl.plan = null;
    pl.aiShot = null;
    pl.scheduled = null;
    if (pl.kind === 'machine') return;
    if (this.mode === 'practice' && idx === 1) return;
    if (this.mode === 'practice' && this.settings.practiceDrill === 'serve') return;
    const misread = pl.ai ? pl.ai.misread() : 0;
    const plan = planIntercept(
      { x: pl.x, z: pl.z, vx: pl.vx, vz: pl.vz, side: this.score.ends[idx], hand: pl.hand, maxSpeed: pl.maxSpeed, accel: pl.accel, atNet: pl.atNet },
      this.ball, this.now, this.surface,
      { reaction: this.referee.serving ? pl.reaction * 0.55 : pl.reaction, misread, preferEarly: pl.ai ? 0.12 + (pl.ai.traits.powerBias > 0 ? 0.2 : 0) : 0.15, allowVolley: pl.atNet },
    );
    if (plan && this.referee.serving && plan.kind !== 'ground') {
      // Return of serve must bounce first: re-plan without volleys.
      const p2 = planIntercept(
        { x: pl.x, z: pl.z, vx: pl.vx, vz: pl.vz, side: this.score.ends[idx], hand: pl.hand, maxSpeed: pl.maxSpeed, accel: pl.accel, atNet: false },
        this.ball, this.now, this.surface, { reaction: pl.reaction * 0.55, misread, allowVolley: false },
      );
      pl.plan = p2 && p2.kind === 'ground' ? p2 : null;
    } else pl.plan = plan;
  }

  // ------------------------------------------------------------------------------------------------
  // Ball & referee
  // ------------------------------------------------------------------------------------------------

  private physEvents: PhysicsEvent[] = [];

  private stepBall(): void {
    if (!this.flying) return;
    this.physEvents.length = 0;
    stepBall(this.ball, this.surface, DEFAULT_PHYSICS, this.now, this.physEvents);
    this.flightTime += STEP_MS;
    for (const e of this.physEvents) {
      if (e.type === 'bounce') {
        const inCourt = inSinglesCourt(e.p.x, e.p.z);
        {
          this.emit({ type: 'bounce', t: this.now, pos: [e.p.x, 0, e.p.z], in: inCourt, side: sideOfZ(e.p.z), speed: Math.hypot(e.vIn.x, e.vIn.y, e.vIn.z) });
        }
        if (this.ballInPlay && !this.pending) {
          const wasServe = this.referee.serving;
          const out = this.referee.bounce(e.p.x, e.p.z);
          if (out.type === 'continue' && this.referee.bouncesSinceHit === 1) {
            if (wasServe && !this.serveCountedIn) {
              this.serveCountedIn = true;
              const srv = this.referee.lastHit!;
              if (this.log.serveNumber === 1) this.stats.players[srv].firstServesIn++;
              else this.stats.players[srv].secondServesIn++;
            } else if (!wasServe && this.referee.lastHit !== null) {
              const h = this.referee.lastHit;
              this.stats.players[h].successfulReturns++;
              if (this.mode === 'rally') {
                this.score.rallyReturn();
                this.emit({ type: 'rally', t: this.now, count: this.score.rallyCount });
              }
              if (this.mode === 'practice' && h === 0) this.practiceResult(true, e.p.x, e.p.z);
            }
          }
          if (out.type !== 'continue') this.decide(out);
        }
        // After the first bounce the landing marker is no longer useful.
        this.landing = null;
      } else {
        this.emit({ type: 'net', t: this.now, pos: [e.p.x, e.p.y, e.p.z], cord: e.cord });
        if (this.ballInPlay && !this.pending) {
          this.referee.net();
          // A net cord changes the trajectory: re-plan the receiver.
          const lh = this.referee.lastHit;
          if (lh !== null && e.over) this.planFor(other(lh));
          else if (lh !== null) {
            const recv = this.players[other(lh)];
            recv.plan = null;
            recv.scheduled = null;
          }
        }
      }
    }
    const speed = Math.hypot(this.ball.v.x, this.ball.v.y, this.ball.v.z);
    const dead = (this.ball.p.y <= DEFAULT_PHYSICS.radius + 0.002 && speed < 0.6) || Math.abs(this.ball.p.z) > COURT.halfLength + 9 || Math.abs(this.ball.p.x) > 13 || this.flightTime > 9000;
    if (dead) {
      if (this.ballInPlay && !this.pending) this.decide(this.referee.dead());
      this.flying = false;
      if (this.phase === 'pointOver' || this.phase === 'preServe') this.ballVisible = false;
    }
  }

  private practiceResult(good: boolean, x?: number, z?: number): void {
    this.practice.total++;
    let result: 'good' | 'miss' | 'target' = good ? 'good' : 'miss';
    if (good) {
      this.practice.good++;
      const tg = this.practice.target;
      if (tg && x !== undefined && z !== undefined && Math.hypot(x - tg.x, z - tg.z) <= tg.r) result = 'target';
    }
    this.emit({ type: 'practice', t: this.now, good: this.practice.good, total: this.practice.total, result });
  }

  private decide(outcome: RefereeOutcome): void {
    if (outcome.type === 'continue' || this.pending) return;
    this.pending = { outcome, decidedAt: this.now, commitAt: this.now + POINT_COMMIT_DELAY_MS };
    for (const p of this.players) {
      p.plan = null;
      p.scheduled = null;
    }
  }

  private commitPending(): void {
    const pd = this.pending;
    if (!pd || this.now < pd.commitAt || this.resimulating) return;
    this.pending = null;
    this.ballInPlay = false;
    const o = pd.outcome;
    const t = this.now;
    const server = this.servingPlayer;

    if (this.mode === 'practice') {
      if (this.settings.practiceDrill !== 'serve' && o.type === 'point' && o.winner !== 0) this.practiceResult(false);
      if (this.settings.practiceDrill === 'serve') {
        const good = o.type === 'point' && o.winner === 0;
        this.practiceResult(good);
        if (o.type === 'fault') this.emit({ type: 'call', t, call: 'fault', text: 'Fault' });
        if (o.type === 'point' && o.reason === 'ace') this.emit({ type: 'call', t, call: 'ace', text: 'Ace' });
      } else if (o.type === 'point' && o.reason === 'out') this.emit({ type: 'call', t, call: 'out', text: 'Out' });
      this.toPointOver(null);
      return;
    }

    if (this.mode === 'rally') {
      const r = this.score.rallyEnded();
      this.stats.longestRally = Math.max(this.stats.longestRally, this.score.rallyBest);
      this.emit({ type: 'point', t, winner: 0, reason: o.type === 'point' ? o.reason : 'net', score: this.score.view(), rally: this.score.rallyBest });
      this.toPointOver(null, r.matchOver);
      return;
    }

    if (o.type === 'let') {
      this.emit({ type: 'call', t, call: 'let', text: 'Let' });
      this.toPointOver(null, false, true);
      return;
    }
    if (o.type === 'fault') {
      const f = this.score.fault();
      if (f.result === 'second') {
        this.emit({ type: 'call', t, call: 'fault', text: 'Fault', player: server });
        this.toPointOver(null, false, true);
        return;
      }
      this.stats.players[server].doubleFaults++;
      this.emit({ type: 'call', t, call: 'doubleFault', text: 'Double fault', player: server });
      this.finishPoint(other(server), 'doubleFault', f.point);
      return;
    }
    if (o.type === 'point') {
      let reason: PointReason = o.reason;
      const loser = other(o.winner);
      if (reason === 'out') this.emit({ type: 'call', t, call: 'out', text: 'Out' });
      // Classify winners vs errors for the statistics.
      if ((reason === 'winner' || reason === 'ace' || reason === 'doubleBounce' || reason === 'missedBall') && this.log.missedReachable[loser]) {
        reason = 'unforcedError';
      }
      if (reason === 'out' || reason === 'net') {
        const h = o.lastHitter ?? loser;
        const tm = this.log.lastTiming[h];
        const easy = (tm === 'perfect' || tm === 'good') && this.log.lastStretch[h] < 0.5 && this.log.lastIncoming[h] < 31;
        if (easy && this.log.lastStroke[h] !== 'serve') this.stats.players[h].unforcedErrors++;
      }
      if (reason === 'unforcedError') this.stats.players[loser].unforcedErrors++;
      const res = this.score.pointWon(o.winner);
      this.finishPoint(o.winner, reason, res);
    }
  }

  private finishPoint(winner: P, reason: PointReason, res: ReturnType<TennisScore['pointWon']>): void {
    const t = this.now;
    const ps = this.stats.players;
    const server = this.log.server ?? this.servingPlayer;
    this.stats.pointsPlayed++;
    ps[winner].pointsWon++;
    const rally = this.referee.rallyLength;
    this.stats.longestRally = Math.max(this.stats.longestRally, rally);
    this.stats.totalRallyShots += rally;
    if (reason === 'ace') {
      ps[winner].aces++;
      this.emit({ type: 'call', t, call: 'ace', text: 'Ace', player: winner });
    }
    if (reason === 'winner' || reason === 'ace' || reason === 'doubleBounce' || reason === 'missedBall') {
      if (reason !== 'ace') ps[winner].winners++;
      const ls = this.log.lastStroke[winner];
      if (ls === 'forehand') ps[winner].forehandWinners++;
      if (ls === 'backhand') ps[winner].backhandWinners++;
    }
    if (winner === server) {
      if (this.log.serveNumber === 1) ps[server].firstServePointsWon++;
      else ps[server].secondServePointsWon++;
    }
    for (const p of [0, 1] as P[]) {
      if (this.log.netPlay[p]) {
        ps[p].netPointsPlayed++;
        if (p === winner) ps[p].netPointsWon++;
      }
    }
    const view = this.score.view();
    this.emit({ type: 'point', t, winner, reason, score: view, rally });
    // Umpire calls.
    if (res.matchWon !== null) this.emit({ type: 'call', t, call: 'gameSetMatch', text: 'Game, set and match', player: res.matchWon });
    else if (res.setWon !== null) this.emit({ type: 'call', t, call: 'set', text: 'Game and set', player: res.setWon });
    else if (res.gameWon !== null) this.emit({ type: 'call', t, call: 'game', text: 'Game', player: res.gameWon });
    else {
      const txt = this.score.callText();
      if (txt) this.emit({ type: 'call', t, call: txt === 'Deuce' ? 'deuce' : txt.startsWith('Advantage') ? 'advantage' : 'score', text: txt });
    }
    if (res.tiebreakStarted) this.emit({ type: 'call', t, call: 'tiebreak', text: 'Tie-break' });
    if (!res.matchWon && view.pressure === 'matchPoint') this.emit({ type: 'call', t, call: 'matchPoint', text: 'Match point', player: view.pressureFor ?? undefined });
    else if (!res.matchWon && view.pressure === 'setPoint') this.emit({ type: 'call', t, call: 'setPoint', text: 'Set point', player: view.pressureFor ?? undefined });
    else if (!res.matchWon && view.pressure === 'breakPoint') this.emit({ type: 'call', t, call: 'breakPoint', text: 'Break point', player: view.pressureFor ?? undefined });
    if (res.changeEnds) this.pendingChangeEnds = true;
    this.log = this.freshLog();
    this.toPointOver(winner, res.matchWon !== null);
  }

  private toPointOver(winner: P | null, matchOver = false, quick = false): void {
    this.phase = 'pointOver';
    this.phaseEnd = this.now + (quick ? 1100 : this.fast ? PHASE_MS.pointOverFast : PHASE_MS.pointOver);
    if (matchOver) this.phaseEnd = this.now + 1800;
    for (const p of this.players) {
      p.plan = null;
      p.scheduled = null;
      if (winner === null) continue;
      this.setAction(p, p.idx === winner ? 'celebrate' : 'disappointed', this.now + 250, this.now + 250);
    }
    if (matchOver && this.mode === 'rally') {
      // Rally challenge has no winner.
    }
  }

  private freshLog(): PointLog {
    return { serveNumber: 1, server: null, lastStroke: [null, null], lastTiming: [null, null], lastStretch: [0, 0], lastIncoming: [0, 0], netPlay: [false, false], missedReachable: [false, false] };
  }

  // ------------------------------------------------------------------------------------------------
  // Lag compensation history
  // ------------------------------------------------------------------------------------------------

  private pushHistory(): void {
    if (this.resimulating) return;
    this.history.push({
      t: this.now, ball: cloneBall(this.ball), flying: this.flying, ref: this.referee.clone(),
      pk: this.players.map((p) => ({ x: p.x, z: p.z, vx: p.vx, vz: p.vz })),
    });
    const cutoff = this.now - MAX_REWIND_MS - 40;
    while (this.history.length && this.history[0]!.t < cutoff) this.history.shift();
  }

  private catchUpTarget: number | null = null;

  /** Restore the world to the history entry at (or just before) time t. Returns false if too old. */
  private rewindTo(t: number): boolean {
    if (t < this.now - MAX_REWIND_MS - 5) return false;
    let e: HistEntry | undefined;
    for (let i = this.history.length - 1; i >= 0; i--) {
      if (this.history[i]!.t <= t) {
        e = this.history[i];
        break;
      }
    }
    if (!e) return false;
    if (this.pending && this.pending.decidedAt <= e.t) return false; // point already decided before the contact
    this.catchUpTarget = this.now;
    this.ball = cloneBall(e.ball);
    this.flying = e.flying;
    this.referee = e.ref.clone();
    if (this.pending && this.pending.decidedAt > e.t) {
      this.pending = null;
      this.ballInPlay = true;
    }
    this.players.forEach((p, i) => Object.assign(p, e!.pk[i]));
    // Drop history after the rewind point: it described the world that is being replaced.
    this.history = this.history.filter((h) => h.t <= e!.t);
    this.now = e.t;
    return true;
  }

  /** Re-simulate from the rewound time back to the present. */
  private catchUp(from: number): void {
    void from;
    const target = this.catchUpTarget;
    this.catchUpTarget = null;
    if (target === null) return;
    while (this.now + STEP_MS <= target + 0.001) this.step();
  }

  // ------------------------------------------------------------------------------------------------
  // Movement
  // ------------------------------------------------------------------------------------------------

  private placeForServe(snap: boolean): void {
    const serving = this.servingPlayer;
    for (const p of this.players) {
      const side = this.score.ends[p.idx];
      let tx: number;
      let tz: number;
      if (this.isFeedMode) {
        const d = p.idx === 0 && this.settings.practiceDrill === 'volley' && this.mode === 'practice' ? 8.2 : -0.6;
        const w = toWorld(side, 0, p.kind === 'machine' ? -0.5 : d);
        tx = w.x;
        tz = w.z;
      } else if (p.idx === serving) {
        const s = serverStance(side, this.serveBox);
        tx = s.x;
        tz = s.z;
      } else {
        const lx = this.serveBox === 'deuce' ? 2.3 : -2.3;
        const d = this.mode === 'practice' ? -3 : -0.9;
        const w = toWorld(side, lx, d);
        tx = w.x;
        tz = w.z;
      }
      p.target = { x: tx, z: tz };
      p.yaw = facingYaw(side);
      if (snap) {
        p.x = tx;
        p.z = tz;
        p.vx = 0;
        p.vz = 0;
      }
    }
  }

  private recoveryTarget(p: PSim): { x: number; z: number } {
    const side = this.score.ends[p.idx];
    if (p.kind === 'machine') return toWorld(side, 0, -0.5);
    let base = p.ai ? p.ai.basePosition(p.atNet) : p.atNet ? { x: 0, d: 8.2 } : { x: 0, d: -0.7 };
    if (this.mode === 'practice' && p.idx === 0 && this.settings.practiceDrill === 'volley') base = { x: 0, d: 8.2 };
    // Shade toward the side of the last outgoing ball (bisect the angle of possible replies).
    const lx = clamp(toLocal(side, this.ball.p.x, this.ball.p.z).x * 0.25, -1.4, 1.4);
    return toWorld(side, base.x + (this.flying ? lx : 0), base.d);
  }

  private movePlayers(dt: number): void {
    for (const p of this.players) {
      const side = this.score.ends[p.idx];
      let target: { x: number; z: number } | null;
      if (this.phase === 'preServe' || this.phase === 'serving' || this.phase === 'intro') target = p.target;
      else if (this.phase === 'changeEnds' || this.phase === 'matchOver') target = null;
      else if (p.plan && this.flying && !this.pending) target = p.plan.body;
      else target = this.recoveryTarget(p);
      if (p.kind === 'machine' && this.mode === 'practice') target = toWorld(side, 0, -0.5);

      let ax: number;
      let az: number;
      if (target) {
        const dx = target.x - p.x;
        const dz = target.z - p.z;
        const dist = Math.hypot(dx, dz);
        // Arrive behaviour: decelerate smoothly so players plant their feet instead of sliding past.
        const desired = dist < 0.02 ? 0 : Math.min(p.maxSpeed, Math.sqrt(2 * p.accel * 0.8 * dist));
        const dvx = (dist > 1e-6 ? (dx / dist) * desired : 0) - p.vx;
        const dvz = (dist > 1e-6 ? (dz / dist) * desired : 0) - p.vz;
        const dv = Math.hypot(dvx, dvz);
        const maxDv = p.accel * dt;
        const k = dv > maxDv ? maxDv / dv : 1;
        ax = dvx * k;
        az = dvz * k;
      } else {
        const sp = Math.hypot(p.vx, p.vz);
        const k = sp > 1e-6 ? Math.max(0, sp - p.accel * dt) / sp : 0;
        ax = p.vx * (k - 1);
        az = p.vz * (k - 1);
      }
      p.vx += ax;
      p.vz += az;
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      // Stay on your own half, inside the run-off.
      const sgn = sideSign(side);
      if (p.z * sgn < 0.9) {
        p.z = 0.9 * sgn;
        p.vz = 0;
      }
      if (Math.abs(p.z) > COURT.halfLength + 5.5) {
        p.z = Math.sign(p.z) * (COURT.halfLength + 5.5);
        p.vz = 0;
      }
      if (Math.abs(p.x) > COURT.singlesHalfWidth + 3.4) {
        p.x = Math.sign(p.x) * (COURT.singlesHalfWidth + 3.4);
        p.vx = 0;
      }
      p.yaw = facingYaw(side);
    }
  }

  private emit(e: MatchEvent): void {
    this.events.push(e);
  }
}
