import type { CourtSide, ScoreView, ServiceBox } from '@swing/shared';
import type { ScoringFormat } from './format';

type P = 0 | 1;
const other = (p: P): P => (p === 0 ? 1 : 0);

export interface PointResult {
  gameWon: P | null;
  setWon: P | null;
  matchWon: P | null;
  changeEnds: boolean;
  tiebreakStarted: boolean;
}

interface State {
  points: [number, number];
  games: [number, number];
  sets: [number, number][];
  setsWon: [number, number];
  tiebreak: boolean;
  /** Points played in the current tie-break. */
  tbPlayed: number;
  /** Player who served first in the current tie-break. */
  tbFirstServer: P;
  server: P;
  ends: [CourtSide, CourtSide];
  secondServe: boolean;
  matchOver: boolean;
  winner: P | null;
  simple: [number, number];
  rallyCount: number;
  rallyBest: number;
  attemptsLeft: number;
  /** For simple scoring: points played, used for serve rotation. */
  simplePlayed: number;
}

/**
 * Pure tennis scoring engine shared by every mode (single player and two players use the same code).
 * It knows nothing about physics: the referee reports who won each point.
 */
export class TennisScore {
  private s: State;

  constructor(public readonly format: ScoringFormat, firstServer: P = 0) {
    this.s = {
      points: [0, 0], games: [0, 0], sets: [[0, 0]], setsWon: [0, 0],
      tiebreak: format.kind === 'tiebreakOnly', tbPlayed: 0, tbFirstServer: firstServer,
      server: firstServer, ends: [0, 1], secondServe: false, matchOver: false, winner: null,
      simple: [0, 0], rallyCount: 0, rallyBest: 0, attemptsLeft: format.attempts, simplePlayed: 0,
    };
  }

  snapshot(): string {
    return JSON.stringify(this.s);
  }

  restore(json: string): void {
    this.s = JSON.parse(json) as State;
  }

  clone(): TennisScore {
    const c = new TennisScore(this.format);
    c.restore(this.snapshot());
    return c;
  }

  get server(): P {
    return this.s.server;
  }
  get receiver(): P {
    return other(this.s.server);
  }
  get ends(): [CourtSide, CourtSide] {
    return [...this.s.ends] as [CourtSide, CourtSide];
  }
  get secondServe(): boolean {
    return this.s.secondServe;
  }
  get matchOver(): boolean {
    return this.s.matchOver;
  }
  get winner(): P | null {
    return this.s.winner;
  }
  get inTiebreak(): boolean {
    return this.s.tiebreak;
  }

  /** Deuce court when an even number of points has been played in the game / tie-break. */
  get serviceBox(): ServiceBox {
    const played = this.s.tiebreak ? this.s.tbPlayed : this.format.kind === 'simple' ? this.s.simplePlayed : this.s.points[0] + this.s.points[1];
    return played % 2 === 0 ? 'deuce' : 'ad';
  }

  private get isFinalSet(): boolean {
    return this.s.setsWon[0] === this.format.setsToWin - 1 && this.s.setsWon[1] === this.format.setsToWin - 1;
  }

  private get isMatchTiebreakSet(): boolean {
    return this.format.kind === 'standard' && this.format.setsToWin > 1 && this.isFinalSet && this.format.finalSet === 'matchTiebreak';
  }

  /** A service fault. Returns 'second' if a second serve follows, or 'double' (point awarded to receiver). */
  fault(): { result: 'second' } | { result: 'double'; point: PointResult } {
    if (!this.s.secondServe) {
      this.s.secondServe = true;
      return { result: 'second' };
    }
    return { result: 'double', point: this.pointWon(this.receiver) };
  }

  // --- Rally challenge (cooperative) ------------------------------------------------------------
  rallyReturn(): void {
    this.s.rallyCount++;
    this.s.rallyBest = Math.max(this.s.rallyBest, this.s.rallyCount);
  }
  rallyEnded(): { matchOver: boolean } {
    this.s.rallyCount = 0;
    this.s.attemptsLeft--;
    if (this.s.attemptsLeft <= 0) {
      this.s.matchOver = true;
    }
    return { matchOver: this.s.matchOver };
  }
  get rallyCount(): number {
    return this.s.rallyCount;
  }
  get rallyBest(): number {
    return this.s.rallyBest;
  }

  pointWon(w: P): PointResult {
    const res: PointResult = { gameWon: null, setWon: null, matchWon: null, changeEnds: false, tiebreakStarted: false };
    if (this.s.matchOver) return res;
    this.s.secondServe = false;
    const f = this.format;

    if (f.kind === 'practice' || f.kind === 'rally') {
      this.s.simple[w]++;
      return res;
    }

    if (f.kind === 'simple') {
      this.s.simple[w]++;
      this.s.simplePlayed++;
      if (this.s.simplePlayed % 2 === 0) this.s.server = other(this.s.server);
      const [a, b] = this.s.simple;
      if (Math.max(a, b) >= f.targetPoints && (!f.winByTwo || Math.abs(a - b) >= 2)) {
        this.finishMatch(a > b ? 0 : 1, res);
      }
      if (this.s.simplePlayed % 6 === 0 && !this.s.matchOver) {
        this.swapEnds();
        res.changeEnds = true;
      }
      return res;
    }

    if (this.s.tiebreak) {
      this.s.points[w]++;
      this.s.tbPlayed++;
      const [a, b] = this.s.points;
      const target = f.kind === 'tiebreakOnly' ? f.targetPoints : this.isMatchTiebreakSet ? f.matchTiebreakPoints : f.tiebreakPoints;
      if (Math.max(a, b) >= target && Math.abs(a - b) >= 2) {
        if (f.kind === 'tiebreakOnly') {
          this.finishMatch(w, res);
          return res;
        }
        // Tie-break counts as one game; the set is won 7-6 (or matchTB 1-0).
        this.s.games[w]++;
        this.syncSet();
        res.gameWon = w;
        // Player who received first in the tie-break serves first in the next set.
        this.s.server = other(this.s.tbFirstServer);
        this.s.tiebreak = false;
        this.s.tbPlayed = 0;
        this.s.points = [0, 0];
        this.winSet(w, res);
        // Ends: the tie-break counts as a game, so total games in the set (odd) => change.
        this.swapEnds();
        res.changeEnds = !this.s.matchOver;
        return res;
      }
      // Serve: first point by tbFirstServer, then alternating every two points.
      const n = this.s.tbPlayed;
      this.s.server = Math.floor((n + 1) / 2) % 2 === 0 ? this.s.tbFirstServer : other(this.s.tbFirstServer);
      if (n % 6 === 0) {
        this.swapEnds();
        res.changeEnds = true;
      }
      return res;
    }

    // Regular game.
    this.s.points[w]++;
    const [a, b] = this.s.points;
    const lead = Math.abs(a - b);
    const top = Math.max(a, b);
    const won = f.noAd ? top >= 4 : top >= 4 && lead >= 2;
    if (!won) return res;
    this.s.games[w]++;
    this.syncSet();
    this.s.points = [0, 0];
    res.gameWon = w;
    this.s.server = other(this.s.server);

    const [ga, gb] = this.s.games;
    const G = f.gamesPerSet;
    const tbAt = this.isFinalSet && f.setsToWin > 1 && f.finalSet === 'advantage' ? null : f.tiebreakAt;
    const totalGames = ga + gb;
    if (Math.max(ga, gb) >= G && Math.abs(ga - gb) >= 2) {
      this.winSet(w, res);
    } else if (tbAt !== null && ga === tbAt && gb === tbAt) {
      this.startTiebreak(res);
    }
    if (totalGames % 2 === 1 && !this.s.matchOver) {
      this.swapEnds();
      res.changeEnds = true;
    }
    return res;
  }

  private startTiebreak(res: PointResult): void {
    this.s.tiebreak = true;
    this.s.tbPlayed = 0;
    this.s.tbFirstServer = this.s.server;
    this.s.points = [0, 0];
    res.tiebreakStarted = true;
  }

  private syncSet(): void {
    this.s.sets[this.s.sets.length - 1] = [this.s.games[0], this.s.games[1]];
  }

  private winSet(w: P, res: PointResult): void {
    this.s.setsWon[w]++;
    res.setWon = w;
    if (this.s.setsWon[w] >= this.format.setsToWin) {
      this.finishMatch(w, res);
      return;
    }
    this.s.games = [0, 0];
    this.s.sets.push([0, 0]);
    if (this.isMatchTiebreakSet) {
      this.startTiebreak(res);
    }
  }

  private finishMatch(w: P, res: PointResult): void {
    this.s.matchOver = true;
    this.s.winner = w;
    res.matchWon = w;
  }

  private swapEnds(): void {
    this.s.ends = [this.s.ends[1], this.s.ends[0]];
  }

  /** Who would gain what if they won the next point. */
  pressure(): { kind: ScoreView['pressure']; for: P | null } {
    if (this.s.matchOver || this.format.kind === 'practice' || this.format.kind === 'rally') return { kind: null, for: null };
    for (const p of [0, 1] as P[]) {
      const c = this.clone();
      const r = c.pointWon(p);
      if (r.matchWon !== null) return { kind: 'matchPoint', for: p };
    }
    for (const p of [0, 1] as P[]) {
      const c = this.clone();
      if (c.pointWon(p).setWon !== null) return { kind: 'setPoint', for: p };
    }
    if (this.format.kind === 'standard' && !this.s.tiebreak) {
      const recv = this.receiver;
      const c = this.clone();
      if (c.pointWon(recv).gameWon !== null) return { kind: 'breakPoint', for: recv };
      const c2 = this.clone();
      if (c2.pointWon(this.server).gameWon !== null) return { kind: 'gamePoint', for: this.server };
    }
    return { kind: null, for: null };
  }

  pointLabels(): [string, string] {
    const f = this.format;
    if (f.kind === 'simple' || f.kind === 'practice' || f.kind === 'rally') return [String(this.s.simple[0]), String(this.s.simple[1])];
    if (this.s.tiebreak) return [String(this.s.points[0]), String(this.s.points[1])];
    const [a, b] = this.s.points;
    const names = ['0', '15', '30', '40'];
    if (a >= 3 && b >= 3 && !f.noAd) {
      if (a === b) return ['40', '40'];
      return a > b ? ['AD', '40'] : ['40', 'AD'];
    }
    return [names[Math.min(a, 3)]!, names[Math.min(b, 3)]!];
  }

  /** Spoken / displayed umpire call for the current game score, e.g. "Thirty-fifteen". */
  callText(): string {
    const f = this.format;
    if (f.kind !== 'standard' || this.s.tiebreak) {
      const [a, b] = f.kind === 'standard' || f.kind === 'tiebreakOnly' ? this.s.points : this.s.simple;
      const sv = this.s.server;
      const hi = sv === 0 ? a : b;
      const lo = sv === 0 ? b : a;
      return hi === lo ? `${hi} all` : `${hi}-${lo}`;
    }
    const [a, b] = this.s.points;
    if (a + b === 0) return '';
    const words = ['Love', 'Fifteen', 'Thirty', 'Forty'];
    if (a >= 3 && b >= 3) {
      if (a === b) return f.noAd ? 'Deciding point' : 'Deuce';
      const lead: P = a > b ? 0 : 1;
      return lead === this.s.server ? 'Advantage server' : 'Advantage receiver';
    }
    const sv = this.s.server;
    const s1 = sv === 0 ? a : b;
    const s2 = sv === 0 ? b : a;
    if (s1 === s2) return `${words[s1]}-all`;
    return `${words[s1]}-${words[s2]!.toLowerCase()}`;
  }

  view(): ScoreView {
    const p = this.pressure();
    const v: ScoreView = {
      points: this.pointLabels(),
      games: [...this.s.games] as [number, number],
      sets: this.s.sets.map((x) => [...x] as [number, number]),
      setsWon: [...this.s.setsWon] as [number, number],
      tiebreak: this.s.tiebreak,
      server: this.s.server,
      ends: this.ends,
      serviceBox: this.serviceBox,
      secondServe: this.s.secondServe,
      pressure: p.kind,
      pressureFor: p.for,
      matchOver: this.s.matchOver,
      winner: this.s.winner,
    };
    if (this.format.kind !== 'standard' && this.format.kind !== 'tiebreakOnly') v.simplePoints = [...this.s.simple] as [number, number];
    if (this.format.kind === 'rally') {
      v.rallyCount = this.s.rallyCount;
      v.rallyBest = this.s.rallyBest;
      v.label = `${this.s.attemptsLeft}`;
    }
    if (this.s.tiebreak) v.label = 'Tie-break';
    const [a, b] = this.s.points;
    if (!this.s.tiebreak && this.format.kind === 'standard' && a >= 3 && b >= 3) v.label = a === b ? (this.format.noAd ? 'Deciding point' : 'Deuce') : 'Advantage';
    return v;
  }
}
