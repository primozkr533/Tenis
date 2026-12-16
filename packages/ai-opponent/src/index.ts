import { clamp, type AiDifficulty, type AiPersonality, type SwingInput } from '@swing/shared';

/** Physical and decision limits of a computer player. All levels use the same physics and stroke rules. */
export interface AiProfile {
  /** Seconds before the AI starts reacting to a new incoming ball. */
  reaction: number;
  /** Max running speed in m/s (humans with standard assistance: 6.8). */
  moveSpeed: number;
  /** Standard deviation of swing timing error in ms. */
  timingSigma: number;
  /** Positional misjudgement of the contact point, metres (affects positioning). */
  readError: number;
  /** 0..1 how far from the centre the AI dares to aim. */
  aimWidth: number;
  /** 0..1 preferred power. */
  power: number;
  /** Probability of choosing a tactical shot (lob/drop/approach) when the situation suggests it. */
  tactics: number;
  /** Probability of an outright unforced error (wild swing). */
  blunder: number;
  serve: { power: number; aimWidth: number; timingSigma: number };
}

export const AI_LEVELS: Record<AiDifficulty, AiProfile> = {
  1: { reaction: 0.42, moveSpeed: 4.6, timingSigma: 95, readError: 0.55, aimWidth: 0.2, power: 0.5, tactics: 0, blunder: 0.12, serve: { power: 0.3, aimWidth: 0.1, timingSigma: 60 } },
  2: { reaction: 0.34, moveSpeed: 5.3, timingSigma: 70, readError: 0.38, aimWidth: 0.4, power: 0.62, tactics: 0.05, blunder: 0.07, serve: { power: 0.48, aimWidth: 0.3, timingSigma: 50 } },
  3: { reaction: 0.26, moveSpeed: 5.9, timingSigma: 50, readError: 0.24, aimWidth: 0.66, power: 0.74, tactics: 0.2, blunder: 0.05, serve: { power: 0.66, aimWidth: 0.5, timingSigma: 40 } },
  4: { reaction: 0.2, moveSpeed: 6.4, timingSigma: 36, readError: 0.14, aimWidth: 0.75, power: 0.82, tactics: 0.45, blunder: 0.02, serve: { power: 0.84, aimWidth: 0.7, timingSigma: 30 } },
  5: { reaction: 0.16, moveSpeed: 6.8, timingSigma: 26, readError: 0.07, aimWidth: 0.85, power: 0.9, tactics: 0.65, blunder: 0.008, serve: { power: 0.93, aimWidth: 0.85, timingSigma: 22 } },
};

export interface PersonalityTraits {
  /** Base court position distance behind the baseline (m). Negative = inside. */
  baselineDepth: number;
  /** Probability of approaching the net after a short ball / own serve. */
  approach: number;
  serveAndVolley: boolean;
  powerBias: number;
  topspinBias: number;
  aimBias: number;
  lobBias: number;
  dropBias: number;
}

export const PERSONALITIES: Record<AiPersonality, PersonalityTraits> = {
  defensive: { baselineDepth: 1.6, approach: 0.02, serveAndVolley: false, powerBias: -0.1, topspinBias: 0.35, aimBias: -0.15, lobBias: 0.15, dropBias: 0 },
  aggressive: { baselineDepth: 0.3, approach: 0.25, serveAndVolley: false, powerBias: 0.12, topspinBias: 0.1, aimBias: 0.15, lobBias: 0, dropBias: 0.05 },
  serveVolley: { baselineDepth: 0.6, approach: 0.7, serveAndVolley: true, powerBias: 0.05, topspinBias: -0.1, aimBias: 0.05, lobBias: 0, dropBias: 0.1 },
  allCourt: { baselineDepth: 0.8, approach: 0.25, serveAndVolley: false, powerBias: 0, topspinBias: 0.15, aimBias: 0, lobBias: 0.07, dropBias: 0.07 },
  counterpuncher: { baselineDepth: 1.3, approach: 0.05, serveAndVolley: false, powerBias: -0.05, topspinBias: 0.25, aimBias: 0.05, lobBias: 0.12, dropBias: 0.02 },
};

/** What the AI can legitimately observe when deciding a shot. No access to future human gestures. */
export interface AiShotContext {
  now: number;
  /** Ideal contact time the AI *estimated* (ms). */
  contactTime: number;
  contactHeight: number;
  kind: 'ground' | 'volley' | 'smash';
  side: 'forehand' | 'backhand';
  /** Own position in own local frame: x = right, d = distance from own baseline toward net (0 at baseline). */
  me: { x: number; d: number };
  /** Opponent position in the AI's local frame (x right, d = distance of opponent from THEIR baseline). */
  opp: { x: number; d: number };
  incomingSpeed: number;
  /** How stretched the AI is: 0 comfortable .. 1 barely reaching. */
  stretch: number;
  cooperative: boolean;
  rallyLength: number;
}

export interface AiShot {
  swingAt: number;
  input: Omit<SwingInput, 'seq' | 'tStart' | 'tContact'>;
  approachNet: boolean;
}

function gauss(rng: () => number): number {
  // Box-Muller, deterministic with the provided RNG.
  const u = Math.max(1e-9, rng());
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export class AiOpponent {
  readonly profile: AiProfile;
  readonly traits: PersonalityTraits;

  constructor(public readonly level: AiDifficulty, public readonly personality: AiPersonality, private rng: () => number) {
    this.profile = AI_LEVELS[level];
    this.traits = PERSONALITIES[personality];
  }

  /** Decide how to play an incoming ball. */
  decideShot(ctx: AiShotContext): AiShot {
    const p = this.profile;
    const t = this.traits;
    const r = this.rng;
    const timingErr = gauss(r) * p.timingSigma * (1 + ctx.stretch * 0.8) + (r() < p.blunder ? (r() < 0.5 ? -1 : 1) * 160 : 0);
    let aim: number;
    let power = clamp(p.power + t.powerBias + (r() - 0.5) * 0.15, 0.25, 1);
    let lift = clamp(0.25 + t.topspinBias + (r() - 0.5) * 0.3, -1, 1);
    let softness = 0;
    let approachNet = false;

    if (ctx.cooperative) {
      // Rally challenge: keep it in play, gently.
      aim = (r() - 0.5) * 0.3;
      power = 0.45 + Math.min(0.35, ctx.rallyLength * 0.015);
      lift = 0.35;
    } else {
      // Aim away from the opponent (open court) with probability rising with level; otherwise rally cross-court.
      const open = -Math.sign(ctx.opp.x || (r() - 0.5));
      const exploit = r() < 0.25 + p.tactics * 0.6;
      const width = clamp(p.aimWidth + t.aimBias, 0.05, 0.95);
      aim = exploit ? open * width * (0.75 + r() * 0.25) : (r() * 2 - 1) * width;

      const oppAtNet = ctx.opp.d > 7;
      const oppDeep = ctx.opp.d < 0.5;
      if (ctx.kind === 'smash') {
        power = clamp(power + 0.2, 0, 1);
        lift = -0.4;
      } else if (oppAtNet && r() < p.tactics * (0.5 + t.lobBias)) {
        // Lob over a net rusher, or pass them.
        if (r() < 0.5) {
          lift = 0.9;
          power = 0.45;
        } else {
          aim = open * Math.min(0.95, width + 0.1);
          power = clamp(power + 0.1, 0, 1);
        }
      } else if (oppDeep && ctx.kind === 'ground' && ctx.me.d > 2.5 && r() < p.tactics * (0.25 + t.dropBias)) {
        softness = 0.85;
        power = 0.3;
        lift = -0.4;
      } else if (ctx.stretch > 0.6) {
        // Defensive: high and deep through the middle, often sliced.
        aim *= 0.4;
        lift = r() < 0.5 ? -0.5 : 0.5;
        power = clamp(power - 0.15, 0.3, 1);
      }
      if (ctx.kind === 'ground' && ctx.me.d > 1.2 && r() < t.approach * (0.5 + p.tactics)) approachNet = true;
      if (ctx.kind === 'volley') {
        lift = -0.3;
        power = clamp(power, 0.4, 0.8);
      }
    }
    return {
      swingAt: ctx.contactTime + timingErr,
      input: {
        side: ctx.kind === 'smash' ? 'overhead' : ctx.side,
        power,
        lift,
        aim: clamp(aim, -1, 1),
        softness,
        confidence: 1,
        source: 'ai',
      },
      approachNet,
    };
  }

  /** Serve choice: aim -1 = wide/left, 0 = body, 1 = T/right in the server's local frame; second serves are safer. */
  decideServe(second: boolean): { timingErr: number; input: Omit<SwingInput, 'seq' | 'tStart' | 'tContact'> } {
    const s = this.profile.serve;
    const r = this.rng;
    const safety = second ? 0.7 : 1;
    return {
      timingErr: gauss(r) * s.timingSigma * (second ? 0.7 : 1),
      input: {
        side: 'overhead',
        power: clamp(s.power * safety + (r() - 0.5) * 0.08, 0.3, 1),
        lift: second ? 0.6 : 0,
        aim: clamp((r() * 2 - 1) * s.aimWidth * safety, -1, 1),
        softness: 0,
        confidence: 1,
        source: 'ai',
      },
    };
  }

  /** Where the AI wants to wait between shots (local frame: d = metres from own baseline toward net). */
  basePosition(atNet: boolean): { x: number; d: number } {
    return atNet ? { x: 0, d: 8.4 } : { x: 0, d: -this.traits.baselineDepth };
  }

  /** Imperfect read of where the ball will be: AI positioning error, larger for weaker levels. */
  misread(): number {
    return gauss(this.rng) * this.profile.readError;
  }
}
