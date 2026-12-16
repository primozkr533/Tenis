import type { CourtSide } from './court';
import type { Handedness, Lang, MatchSettings } from './settings';

export type StrokeType = 'forehand' | 'backhand' | 'serve' | 'volley' | 'smash' | 'lob' | 'drop';
export type SpinType = 'flat' | 'topspin' | 'slice';
export type TimingGrade = 'tooEarly' | 'early' | 'good' | 'perfect' | 'late' | 'tooLate';
export type SwingSide = 'forehand' | 'backhand' | 'overhead' | 'unknown';
export type InputSource = 'motion' | 'touch' | 'keyboard' | 'ai' | 'replay';

/** Stroke intention derived on the phone. Contact time is in the phone's clock and converted on the server. */
export interface SwingInput {
  seq: number;
  tStart: number;
  tContact: number;
  side: SwingSide;
  /** 0..1 after the bounded non-linear response curve. */
  power: number;
  /** -1 (strong downward / slice) .. 1 (strong upward / topspin or lob). */
  lift: number;
  /** -1 (player's left) .. 1 (player's right). */
  aim: number;
  /** 0..1, how soft and short the gesture was (drop shot intention). */
  softness: number;
  confidence: number;
  source: InputSource;
}

export type ActionKind =
  | 'idle' | 'ready' | 'split' | 'forehand' | 'backhand' | 'volleyFh' | 'volleyBh' | 'smash' | 'serve' | 'toss'
  | 'celebrate' | 'disappointed' | 'victory' | 'defeat' | 'walk';

export interface ActionSnap {
  kind: ActionKind;
  /** Server ms when the action started and when racket contact happens (or happened). */
  start: number;
  contact: number;
  /** Lateral offset of the contact point relative to the body (+ = dominant side). */
  reach: number;
  height: number;
}

export interface PlayerSnap {
  x: number;
  z: number;
  vx: number;
  vz: number;
  /** Yaw in radians; 0 means facing -z. */
  yaw: number;
  action: ActionSnap;
  hand: Handedness;
  /** Racket preparation for an incoming ball: which side and the planned contact time (sim ms). */
  prep: { side: 'forehand' | 'backhand' | 'overhead'; tc: number; kind: 'ground' | 'volley' | 'smash' | 'serve' } | null;
  /** Running speed scaled 0..1 for animation blending. */
  effort: number;
}

export interface BallSnap {
  p: [number, number, number];
  v: [number, number, number];
  w: [number, number, number];
  visible: boolean;
  inPlay: boolean;
}

export type MatchPhase = 'intro' | 'preServe' | 'serving' | 'rally' | 'pointOver' | 'changeEnds' | 'paused' | 'matchOver';

export interface ScoreView {
  /** Display strings for the current game points, e.g. ["40","AD"] or tie-break numbers. */
  points: [string, string];
  games: [number, number];
  /** Completed and current set games. */
  sets: [number, number][];
  setsWon: [number, number];
  tiebreak: boolean;
  server: 0 | 1;
  /** Which court end each player is on. */
  ends: [CourtSide, CourtSide];
  serviceBox: 'deuce' | 'ad';
  secondServe: boolean;
  pressure: null | 'breakPoint' | 'setPoint' | 'matchPoint' | 'gamePoint';
  pressureFor: 0 | 1 | null;
  matchOver: boolean;
  winner: 0 | 1 | null;
  /** For arcade / rally / practice modes. */
  simplePoints?: [number, number];
  rallyCount?: number;
  rallyBest?: number;
  label?: string;
}

export type CallKind =
  | 'fault' | 'doubleFault' | 'let' | 'out' | 'net' | 'ace' | 'winner' | 'game' | 'set' | 'gameSetMatch'
  | 'deuce' | 'advantage' | 'score' | 'changeEnds' | 'tiebreak' | 'matchPoint' | 'setPoint' | 'breakPoint' | 'quietPlease';

export type MatchEvent =
  | { type: 'swingStart'; t: number; player: 0 | 1; contact: number }
  | { type: 'hit'; t: number; player: 0 | 1; stroke: StrokeType; spin: SpinType; timing: TimingGrade; speedKmh: number; pos: [number, number, number]; target: [number, number]; confidence: number; body?: [number, number] }
  | { type: 'whiff'; t: number; player: 0 | 1; timing: TimingGrade | 'miss' }
  | { type: 'bounce'; t: number; pos: [number, number, number]; in: boolean; side: CourtSide; speed: number }
  | { type: 'net'; t: number; pos: [number, number, number]; cord: boolean }
  | { type: 'toss'; t: number; player: 0 | 1 }
  | { type: 'serveReady'; t: number; player: 0 | 1; box: 'deuce' | 'ad'; second: boolean }
  | { type: 'call'; t: number; call: CallKind; text: string; player?: 0 | 1 }
  | { type: 'point'; t: number; winner: 0 | 1; reason: PointReason; score: ScoreView; rally: number }
  | { type: 'changeEnds'; t: number }
  | { type: 'rally'; t: number; count: number }
  | { type: 'matchEnd'; t: number; winner: 0 | 1 | null }
  | { type: 'ballState'; t: number; p: [number, number, number]; v: [number, number, number]; w: [number, number, number] }
  | { type: 'target'; t: number; x: number; z: number; r: number }
  | { type: 'practice'; t: number; good: number; total: number; result: 'good' | 'miss' | 'target' };

export type PointReason =
  | 'ace' | 'winner' | 'doubleBounce' | 'out' | 'net' | 'doubleFault' | 'unreturnedServe' | 'forcedError' | 'unforcedError' | 'missedBall' | 'volleyOut';

export interface MatchSnapshot {
  /** Simulation time (ms). Simulation time stops while paused. */
  t: number;
  /** Server wall-clock time (ms) when this snapshot was taken. */
  st: number;
  tick: number;
  phase: MatchPhase;
  ball: BallSnap;
  players: [PlayerSnap, PlayerSnap];
  /** Predicted landing point of the ball in flight, if any. */
  landing: [number, number] | null;
  score: ScoreView;
}

export interface PlayerStats {
  pointsWon: number;
  aces: number;
  doubleFaults: number;
  firstServesIn: number;
  firstServes: number;
  secondServesIn: number;
  secondServes: number;
  firstServePointsWon: number;
  secondServePointsWon: number;
  winners: number;
  unforcedErrors: number;
  forehandWinners: number;
  backhandWinners: number;
  fastestServe: number;
  fastestForehand: number;
  fastestBackhand: number;
  perfectHits: number;
  totalHits: number;
  successfulReturns: number;
  netPointsWon: number;
  netPointsPlayed: number;
}

export interface MatchStats {
  durationMs: number;
  longestRally: number;
  totalRallyShots: number;
  pointsPlayed: number;
  players: [PlayerStats, PlayerStats];
}

export const emptyPlayerStats = (): PlayerStats => ({
  pointsWon: 0, aces: 0, doubleFaults: 0, firstServesIn: 0, firstServes: 0, secondServesIn: 0, secondServes: 0,
  firstServePointsWon: 0, secondServePointsWon: 0, winners: 0, unforcedErrors: 0, forehandWinners: 0, backhandWinners: 0,
  fastestServe: 0, fastestForehand: 0, fastestBackhand: 0, perfectHits: 0, totalHits: 0, successfulReturns: 0,
  netPointsWon: 0, netPointsPlayed: 0,
});

// ---------------------------------------------------------------------------------------------
// Room / lobby protocol
// ---------------------------------------------------------------------------------------------

export type RoomPhase = 'lobby' | 'match' | 'results';
export type PlayerStatus = 'pending' | 'approved';
export type ControllerKind = 'motion' | 'touch' | 'none';
export type MotionPermission = 'unknown' | 'granted' | 'denied' | 'unsupported';

export interface PublicPlayer {
  id: string;
  slot: 0 | 1 | null;
  nickname: string;
  characterId: string;
  hand: Handedness;
  isHost: boolean;
  connected: boolean;
  status: PlayerStatus;
  ready: boolean;
  calibrated: boolean;
  controller: ControllerKind;
  permission: MotionPermission;
  sampleRate: number;
  lang: Lang;
  sensitivity: number;
  reducedMotion: boolean;
  latencyMs: number;
}

export interface RoomRecords {
  longestRally: number;
  fastestServeKmh: number;
  matchesPlayed: number;
  rallyChallengeBest: number;
}

export interface PublicRoomState {
  roomId: string;
  code: string;
  joinUrl: string;
  phase: RoomPhase;
  hostId: string | null;
  players: PublicPlayer[];
  settings: MatchSettings;
  tvConnected: boolean;
  paused: boolean;
  pauseReason: null | 'host' | 'player' | 'disconnect';
  resumeAt: number | null;
  records: RoomRecords;
  lastStats: MatchStats | null;
  lastWinner: 0 | 1 | null;
  lastScore: ScoreView | null;
  /** Who occupies each simulation slot of the current / last match (null in the lobby before the first match). */
  matchSlots: MatchSlotInfo[] | null;
}

export interface MatchSlotInfo {
  playerId: string | null;
  characterId: string;
  hand: Handedness;
  kind: 'human' | 'ai' | 'machine';
}

export interface ProfileUpdate {
  nickname?: string;
  characterId?: string;
  hand?: Handedness;
  lang?: Lang;
  ready?: boolean;
  calibrated?: boolean;
  controller?: ControllerKind;
  permission?: MotionPermission;
  sampleRate?: number;
  sensitivity?: number;
  reducedMotion?: boolean;
}

export type HostCommand =
  | { type: 'approve'; playerId: string; accept: boolean }
  | { type: 'kick'; playerId: string }
  | { type: 'settings'; settings: Partial<MatchSettings> }
  | { type: 'start' }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'restart' }
  | { type: 'rematch' }
  | { type: 'lobby' }
  | { type: 'endSession' }
  | { type: 'skipCinematic' };

export interface JoinRequest {
  code: string;
  sessionToken?: string;
  nickname?: string;
  lang?: Lang;
}

export type JoinResult =
  | { ok: true; playerId: string; sessionToken: string; roomId: string; code: string }
  | { ok: false; error: 'notFound' | 'full' | 'declined' | 'rateLimited' | 'invalid' | 'kicked' };

export interface TvHello {
  roomId?: string;
  tvToken?: string;
}

export interface TvHelloResult {
  roomId: string;
  code: string;
  tvToken: string;
  joinUrl: string;
}

/** Feedback pushed to a single phone. */
export interface PhoneFeedback {
  kind: 'contact' | 'perfect' | 'fault' | 'pointWon' | 'pointLost' | 'victory' | 'defeat' | 'whiff' | 'yourServe';
  timing?: TimingGrade | 'miss';
  speedKmh?: number;
}

export interface ServerToClientEvents {
  'room:state': (s: PublicRoomState) => void;
  'match:snapshot': (s: MatchSnapshot) => void;
  'match:events': (e: MatchEvent[]) => void;
  'match:stats': (s: MatchStats) => void;
  'phone:feedback': (f: PhoneFeedback) => void;
  'room:closed': (reason: string) => void;
  'room:kicked': () => void;
  'tv:motion': (d: { playerId: string; magnitude: number; t: number }) => void;
}

export interface ClientToServerEvents {
  'tv:hello': (h: TvHello, ack: (r: TvHelloResult) => void) => void;
  'phone:join': (r: JoinRequest, ack: (r: JoinResult) => void) => void;
  'phone:profile': (p: ProfileUpdate) => void;
  'phone:swingStart': (d: { seq: number; tContact: number; side: SwingSide }) => void;
  'phone:swing': (s: SwingInput) => void;
  'phone:pause': () => void;
  'phone:leave': () => void;
  'phone:motionLevel': (m: number) => void;
  'host:command': (c: HostCommand, ack?: (r: { ok: boolean; error?: string }) => void) => void;
  'time:sync': (clientTime: number, ack: (r: { clientTime: number; serverTime: number }) => void) => void;
  'net:ping': (ack: (serverTime: number) => void) => void;
  'phone:latency': (ms: number) => void;
}

export const PLAYER_COLORS = { 0: '#3d8bff', 1: '#ff8a2b' } as const;
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 6;
export const MAX_PLAYERS = 2;

export function sanitizeNickname(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  // Strip control characters, markup-significant characters and collapse whitespace.
  const cleaned = raw
    .normalize('NFKC')
    .replace(/[\u0000-\u001f\u007f-\u009f<>"'`\\{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return Array.from(cleaned).slice(0, 16).join('');
}

export function isValidRoomCode(code: unknown): code is string {
  return typeof code === 'string' && code.length === ROOM_CODE_LENGTH && [...code].every((c) => ROOM_CODE_ALPHABET.includes(c));
}
