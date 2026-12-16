import type { CourtId } from './catalog';

export type GameMode = 'quick' | 'standard' | 'full' | 'tiebreak' | 'arcade' | 'practice' | 'rally';
export type PlayerMode = 'single' | 'versus';
export type AssistLevel = 'casual' | 'standard' | 'expert';
export type AiDifficulty = 1 | 2 | 3 | 4 | 5;
export type AiPersonality = 'defensive' | 'aggressive' | 'serveVolley' | 'allCourt' | 'counterpuncher';
export type Handedness = 'right' | 'left';
export type BallSpeed = 'slow' | 'normal' | 'fast';
export type CameraPreset = 'standard' | 'high' | 'close' | 'beginner';
export type PracticeDrill = 'forehand' | 'backhand' | 'mixed' | 'serve' | 'volley' | 'target' | 'timing';
export type FinalSetRule = 'tiebreak' | 'advantage' | 'matchTiebreak';
export type Lang = 'en' | 'sl' | 'it';

export interface AudioSettings {
  master: number;
  music: number;
  sfx: number;
  crowd: number;
  commentary: number;
  feedback: number;
  musicEnabled: boolean;
  commentaryEnabled: boolean;
}

export interface MatchSettings {
  mode: GameMode;
  playerMode: PlayerMode;
  court: CourtId;
  aiDifficulty: AiDifficulty;
  aiPersonality: AiPersonality;
  /** Assistance per player slot. When `equalAssist` is set both use slot 0's value. */
  assist: [AssistLevel, AssistLevel];
  equalAssist: boolean;
  ballSpeed: BallSpeed;
  quickNoAd: boolean;
  fullBestOf: 3 | 5;
  finalSet: FinalSetRule;
  tiebreakTarget: 7 | 10;
  arcadeTarget: number;
  practiceDrill: PracticeDrill;
  practiceSpeed: number; // 0.5 .. 1.5
  practiceDirection: number; // -1 (left) .. 1 (right), 0 = mixed
  camera: CameraPreset;
  showSpeed: boolean;
  showBounceMarker: boolean;
  ballTrail: boolean;
  cinematics: boolean;
  audio: AudioSettings;
  /** Seconds a disconnected player may take to return before the host is reassigned. */
  reconnectGraceSec: number;
  /** TV display/processing latency compensation in ms, subtracted from swing contact times. */
  displayLatencyMs: number;
}

export const DEFAULT_SETTINGS: MatchSettings = {
  mode: 'quick',
  playerMode: 'single',
  court: 'hard',
  aiDifficulty: 2,
  aiPersonality: 'allCourt',
  assist: ['standard', 'standard'],
  equalAssist: true,
  ballSpeed: 'normal',
  quickNoAd: true,
  fullBestOf: 3,
  finalSet: 'tiebreak',
  tiebreakTarget: 7,
  arcadeTarget: 11,
  practiceDrill: 'mixed',
  practiceSpeed: 1,
  practiceDirection: 0,
  camera: 'standard',
  showSpeed: true,
  showBounceMarker: true,
  ballTrail: true,
  cinematics: true,
  audio: { master: 0.8, music: 0.5, sfx: 0.9, crowd: 0.6, commentary: 0.9, feedback: 0.8, musicEnabled: true, commentaryEnabled: true },
  reconnectGraceSec: 30,
  displayLatencyMs: 40,
};

export const BALL_SPEED_FACTOR: Record<BallSpeed, number> = { slow: 0.86, normal: 1, fast: 1.12 };

export const ASSIST_PROFILE: Record<AssistLevel, {
  /** Half-width multipliers applied to the timing windows. */
  timingScale: number;
  moveSpeed: number;
  reach: number;
  /** 0..1 how strongly the target is pulled toward a safe in-court point. */
  aimAssist: number;
  autoStroke: boolean;
  errorScale: number;
  bounceMarker: boolean;
  speedScale: number;
}> = {
  casual: { timingScale: 1.6, moveSpeed: 7.4, reach: 1.55, aimAssist: 0.75, autoStroke: true, errorScale: 0.45, bounceMarker: true, speedScale: 0.88 },
  standard: { timingScale: 1.15, moveSpeed: 6.8, reach: 1.4, aimAssist: 0.45, autoStroke: false, errorScale: 0.8, bounceMarker: true, speedScale: 1 },
  expert: { timingScale: 0.85, moveSpeed: 6.6, reach: 1.32, aimAssist: 0.15, autoStroke: false, errorScale: 1.05, bounceMarker: false, speedScale: 1.05 },
};

export function sanitizeSettings(input: Partial<MatchSettings>, base: MatchSettings = DEFAULT_SETTINGS): MatchSettings {
  const s: MatchSettings = { ...base, ...pick(input), audio: { ...base.audio, ...(input.audio ?? {}) } };
  const modes: GameMode[] = ['quick', 'standard', 'full', 'tiebreak', 'arcade', 'practice', 'rally'];
  if (!modes.includes(s.mode)) s.mode = base.mode;
  if (s.playerMode !== 'single' && s.playerMode !== 'versus') s.playerMode = base.playerMode;
  if (!['hard', 'clay', 'grass', 'night'].includes(s.court)) s.court = base.court;
  s.aiDifficulty = Math.min(5, Math.max(1, Math.round(Number(s.aiDifficulty) || 2))) as AiDifficulty;
  if (!['defensive', 'aggressive', 'serveVolley', 'allCourt', 'counterpuncher'].includes(s.aiPersonality)) s.aiPersonality = base.aiPersonality;
  const okAssist = (a: unknown): a is AssistLevel => a === 'casual' || a === 'standard' || a === 'expert';
  const a0 = Array.isArray(s.assist) && okAssist(s.assist[0]) ? s.assist[0] : base.assist[0];
  const a1 = Array.isArray(s.assist) && okAssist(s.assist[1]) ? s.assist[1] : base.assist[1];
  s.assist = s.equalAssist ? [a0, a0] : [a0, a1];
  if (!['slow', 'normal', 'fast'].includes(s.ballSpeed)) s.ballSpeed = base.ballSpeed;
  s.fullBestOf = s.fullBestOf === 5 ? 5 : 3;
  if (!['tiebreak', 'advantage', 'matchTiebreak'].includes(s.finalSet)) s.finalSet = base.finalSet;
  s.tiebreakTarget = s.tiebreakTarget === 10 ? 10 : 7;
  s.arcadeTarget = Math.min(31, Math.max(3, Math.round(Number(s.arcadeTarget) || 11)));
  if (!['forehand', 'backhand', 'mixed', 'serve', 'volley', 'target', 'timing'].includes(s.practiceDrill)) s.practiceDrill = base.practiceDrill;
  s.practiceSpeed = Math.min(1.5, Math.max(0.5, Number(s.practiceSpeed) || 1));
  s.practiceDirection = Math.min(1, Math.max(-1, Number(s.practiceDirection) || 0));
  if (!['standard', 'high', 'close', 'beginner'].includes(s.camera)) s.camera = base.camera;
  s.reconnectGraceSec = Math.min(300, Math.max(5, Math.round(Number(s.reconnectGraceSec) || 30)));
  s.displayLatencyMs = Math.min(250, Math.max(0, Math.round(Number(s.displayLatencyMs) || 0)));
  for (const k of ['master', 'music', 'sfx', 'crowd', 'commentary', 'feedback'] as const) {
    s.audio[k] = Math.min(1, Math.max(0, Number(s.audio[k])));
    if (Number.isNaN(s.audio[k])) s.audio[k] = base.audio[k];
  }
  for (const k of ['showSpeed', 'showBounceMarker', 'ballTrail', 'cinematics', 'quickNoAd', 'equalAssist'] as const) s[k] = Boolean(s[k]);
  s.audio.musicEnabled = Boolean(s.audio.musicEnabled);
  s.audio.commentaryEnabled = Boolean(s.audio.commentaryEnabled);
  return s;
}

const SETTINGS_KEYS = Object.keys(DEFAULT_SETTINGS) as (keyof MatchSettings)[];
function pick(input: Partial<MatchSettings>): Partial<MatchSettings> {
  const out: Record<string, unknown> = {};
  if (!input || typeof input !== 'object') return {};
  for (const k of SETTINGS_KEYS) if (k !== 'audio' && k in input) out[k] = (input as Record<string, unknown>)[k];
  return out as Partial<MatchSettings>;
}
