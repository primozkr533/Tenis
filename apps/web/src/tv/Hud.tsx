import { useEffect, useState } from 'react';
import { characterById, courtById, type CourtId, type GameMode, type PublicRoomState, type ScoreView, type TimingGrade } from '@swing/shared';
import { Portrait } from '../ui/Portrait';
import { BallMark } from '../ui/Logo';
import { useT, type MsgKey } from '../i18n';
import type { SlotView } from './TvApp';

/** Broadcast-style score bug (top-left). Adapts to standard scoring, tie-breaks and the simple-count modes. */
export function Scoreboard({ score, slots, mode }: { score: ScoreView; slots: [SlotView, SlotView]; mode: GameMode }) {
  const { t } = useT();
  const simple = mode === 'arcade' || mode === 'rally' || mode === 'practice';
  const pressureKey: Record<NonNullable<ScoreView['pressure']>, MsgKey> = { breakPoint: 'breakPoint', setPoint: 'setPoint', matchPoint: 'matchPoint', gamePoint: 'gamePoint' };
  const showSets = mode === 'full' || mode === 'standard';
  const sets = score.sets;
  if (mode === 'rally') {
    return (
      <div className="absolute left-[3vw] top-[4vh] flex items-stretch" data-testid="scoreboard">
        <div className="flex flex-col justify-center bg-night-950/90 px-[1em] py-[0.4em] plate-l">
          <div className="font-display text-[1em] font-semibold uppercase tracking-[0.3em] text-night-300">{t('rally')}</div>
          <div className="font-display text-[3em] font-extrabold italic leading-none tabular">{score.rallyCount ?? 0}</div>
        </div>
        <div className="flex flex-col justify-center bg-night-800/90 px-[1em] py-[0.4em] plate-r">
          <div className="text-[0.9em] uppercase tracking-widest text-night-300">{t('best')}</div>
          <div className="font-display text-[1.8em] font-bold italic tabular text-lime">{score.rallyBest ?? 0}</div>
          <div className="text-[0.85em] text-night-300">
            {t('attemptsLeft')}: {score.label}
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="absolute left-[3vw] top-[4vh] flex flex-col gap-[0.15em]" data-testid="scoreboard">
      {[0, 1].map((i) => {
        const p = i as 0 | 1;
        const serving = score.server === p && !simple;
        return (
          <div key={i} className="flex h-[2.5em] items-stretch">
            <div className="w-[0.4em]" style={{ background: slots[p].color }} />
            <div className="flex w-[15em] items-center gap-[0.5em] bg-night-950/90 px-[0.7em]">
              <div className="truncate font-display text-[1.5em] font-bold uppercase italic leading-none">{slots[p].name}</div>
              <div className="ml-auto w-[1.1em]">{serving && <BallMark size="1.1em" />}</div>
            </div>
            {showSets &&
              sets.slice(0, -1).map((g, si) => (
                <div key={si} className="flex w-[1.9em] items-center justify-center bg-night-850/95 font-display text-[1.4em] font-semibold tabular text-night-300">
                  {g[p]}
                </div>
              ))}
            {!simple && (
              <div className="flex w-[2.1em] items-center justify-center bg-night-800/95 font-display text-[1.5em] font-bold tabular">{score.games[p]}</div>
            )}
            <div className="flex w-[2.8em] items-center justify-center bg-chalk font-display text-[1.6em] font-extrabold italic tabular text-night-950">
              {simple ? (score.simplePoints?.[p] ?? 0) : score.points[p]}
            </div>
          </div>
        );
      })}
      <div className="flex gap-[0.3em]">
        {score.tiebreak && <div className="bg-lime px-[0.6em] font-display text-[1.05em] font-bold uppercase italic text-night-950">{t('tiebreak')}</div>}
        {score.secondServe && !simple && <div className="bg-night-700 px-[0.6em] font-display text-[1.05em] font-bold uppercase italic">{t('secondServe')}</div>}
        {score.pressure && (
          <div className="bg-danger px-[0.6em] font-display text-[1.05em] font-bold uppercase italic" data-testid="pressure">
            {t(pressureKey[score.pressure])}
          </div>
        )}
      </div>
    </div>
  );
}

const GRADE_STYLE: Record<TimingGrade | 'miss', { key: MsgKey; color: string }> = {
  perfect: { key: 'perfect', color: '#c6ff3d' },
  good: { key: 'good', color: '#7ee0ff' },
  early: { key: 'early', color: '#ffd23d' },
  late: { key: 'late', color: '#ffd23d' },
  tooEarly: { key: 'tooEarly', color: '#ff8a5c' },
  tooLate: { key: 'tooLate', color: '#ff8a5c' },
  miss: { key: 'miss', color: '#ff4f5e' },
};

export function HitPopup({ grade, speed, side }: { grade: TimingGrade | 'miss'; speed: number | null; side: 'left' | 'right' | 'center' }) {
  const { t } = useT();
  const g = GRADE_STYLE[grade];
  const left = side === 'left' ? '25%' : side === 'right' ? '75%' : '50%';
  return (
    <div className="pointer-events-none absolute top-[56%] cx" style={{ left }} data-testid="hit-popup">
      <div className="pop flex flex-col items-center">
      <div className="font-display text-[3.2em] font-extrabold uppercase italic leading-none" style={{ color: g.color, textShadow: '0 0.08em 0.3em rgba(0,0,0,0.7)' }}>
        {t(g.key)}
      </div>
      {speed !== null && <div className="mt-[0.15em] font-display text-[1.6em] font-bold italic tabular drop-shadow">{Math.round(speed)} km/h</div>}
      </div>
    </div>
  );
}

export function CallBanner({ text, tone }: { text: string; tone: 'neutral' | 'good' | 'bad' | 'big' }) {
  const bg = tone === 'bad' ? 'bg-danger' : tone === 'big' ? 'bg-lime text-night-950' : 'bg-night-950/90';
  return (
    <div className="banner pointer-events-none absolute left-1/2 top-[20vh] cx" data-testid="call-banner">
      <div className={`${bg} px-[1.6em] py-[0.25em] font-display ${tone === 'big' ? 'text-[4em]' : 'text-[2.6em]'} font-extrabold uppercase italic plate`}>{text}</div>
    </div>
  );
}

export function ServeHint({ player, split, second }: { player: 0 | 1; split: boolean; second: boolean }) {
  const { t } = useT();
  const left = split ? (player === 0 ? '25%' : '75%') : '50%';
  return (
    <div className="pointer-events-none absolute bottom-[9vh] cx text-center" style={{ left }}>
      <div className="rise">
        <div className="font-display text-[1.9em] font-bold uppercase italic text-lime drop-shadow">{second ? t('secondServe') : t('yourServe')}</div>
        <div className="text-[1.1em] text-chalk drop-shadow">{t('swingToServe')}</div>
      </div>
    </div>
  );
}

export function PracticeCounter({ good, total }: { good: number; total: number }) {
  const { t } = useT();
  return (
    <div className="absolute right-[3vw] top-[4vh] bg-night-950/90 px-[1em] py-[0.4em] text-right plate">
      <div className="font-display text-[1em] font-semibold uppercase tracking-[0.3em] text-night-300">{t('practice')}</div>
      <div className="font-display text-[2.4em] font-extrabold italic tabular leading-none">
        <span className="text-lime">{good}</span>
        <span className="text-night-400"> / {total}</span>
      </div>
    </div>
  );
}

export function IntroCard({ slots, court, mode }: { slots: [SlotView, SlotView]; court: CourtId; mode: GameMode }) {
  const { t } = useT();
  const c = courtById(court);
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-[8vh] flex flex-col items-center" data-testid="intro-card">
      <div className="rise font-display text-[1.2em] font-semibold uppercase tracking-[0.4em] text-lime">
        {c.name} · {c.location} · {t(`mode_${mode}` as MsgKey)}
      </div>
      <div className="rise mt-[0.6em] flex items-center gap-[1.4em]">
        {slots.map((s, i) => (
          <div key={i} className={`flex items-center gap-[0.8em] ${i === 1 ? 'flex-row-reverse text-right' : ''}`}>
            <div className="h-[5em] w-[5em] overflow-hidden" style={{ boxShadow: `0 0 0 0.2em ${s.color}` }}>
              <Portrait c={characterById(s.characterId)} size="100%" />
            </div>
            <div>
              <div className="font-display text-[2.6em] font-extrabold uppercase italic leading-none">{s.name}</div>
              <div className="text-[1em] text-night-300">{characterById(s.characterId).name}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function PauseOverlay({ resumeAt, now, reason, who }: { resumeAt: number | null; now: () => number; reason: PublicRoomState['pauseReason']; who?: string }) {
  const { t } = useT();
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    if (resumeAt === null) {
      setN(null);
      return;
    }
    const id = setInterval(() => setN(Math.max(0, Math.ceil((resumeAt - now()) / 1000))), 50);
    return () => clearInterval(id);
  }, [resumeAt, now]);
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center bg-night-950/70 backdrop-blur-sm" data-testid="pause-overlay">
      {n !== null ? (
        <>
          <div className="font-display text-[1.6em] font-semibold uppercase tracking-[0.4em] text-night-300">{t('resumingIn')}</div>
          <div key={n} className="pop font-display text-[9em] font-extrabold italic leading-none text-lime">{n || 'GO'}</div>
        </>
      ) : (
        <>
          <div className="font-display text-[5em] font-extrabold uppercase italic">{t('paused')}</div>
          {reason === 'disconnect' && (
            <div className="mt-[0.4em] text-[1.4em] text-night-300">
              {t('waitingFor')} <b className="text-chalk">{who ?? '…'}</b> {t('toReconnect')}
            </div>
          )}
        </>
      )}
    </div>
  );
}
