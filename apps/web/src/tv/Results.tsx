import { characterById, type PlayerStats, type PublicRoomState } from '@swing/shared';
import { Portrait } from '../ui/Portrait';
import { useT, type MsgKey } from '../i18n';

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '–');
const kmh = (v: number) => (v ? `${Math.round(v)} km/h` : '–');

export function Results({ room }: { room: PublicRoomState }) {
  const { t } = useT();
  const stats = room.lastStats;
  const score = room.lastScore;
  const slots = room.matchSlots;
  if (!stats || !slots) return null;
  const names = slots.map((s) => room.players.find((p) => p.id === s.playerId)?.nickname ?? (s.kind === 'machine' ? t('practice') : t('computer')));
  const w = room.lastWinner;
  const mode = room.settings.mode;
  const rows: { key: MsgKey; get: (p: PlayerStats) => string; best?: (p: PlayerStats) => number }[] = [
    { key: 'pointsWon', get: (p) => String(p.pointsWon), best: (p) => p.pointsWon },
    { key: 'aces', get: (p) => String(p.aces), best: (p) => p.aces },
    { key: 'doubleFaults', get: (p) => String(p.doubleFaults) },
    { key: 'firstServeIn', get: (p) => pct(p.firstServesIn, p.firstServes) },
    { key: 'firstServeWon', get: (p) => pct(p.firstServePointsWon, p.firstServesIn) },
    { key: 'secondServeWon', get: (p) => pct(p.secondServePointsWon, p.secondServesIn) },
    { key: 'winners', get: (p) => String(p.winners), best: (p) => p.winners },
    { key: 'unforcedErrors', get: (p) => String(p.unforcedErrors) },
    { key: 'fastestServe', get: (p) => kmh(p.fastestServe), best: (p) => p.fastestServe },
    { key: 'fastestForehand', get: (p) => kmh(p.fastestForehand), best: (p) => p.fastestForehand },
    { key: 'fastestBackhand', get: (p) => kmh(p.fastestBackhand), best: (p) => p.fastestBackhand },
    { key: 'perfectTiming', get: (p) => `${p.perfectHits} / ${p.totalHits}`, best: (p) => p.perfectHits },
    { key: 'successfulReturns', get: (p) => String(p.successfulReturns) },
    { key: 'netPoints', get: (p) => `${p.netPointsWon} / ${p.netPointsPlayed}` },
  ];
  const mins = Math.floor(stats.durationMs / 60000);
  const secs = Math.floor((stats.durationMs % 60000) / 1000);
  const setLine = score ? (mode === 'arcade' || mode === 'practice' ? `${score.simplePoints?.[0] ?? 0}–${score.simplePoints?.[1] ?? 0}` : score.sets.map((s) => `${s[0]}–${s[1]}`).join('  ')) : '';
  return (
    <div className="absolute inset-0 bg-night-950/85 backdrop-blur" data-testid="results">
      <div className="tv-safe flex flex-col">
        <div className="flex items-center gap-[1.6em]">
          {w !== null && (
            <div className="h-[7em] w-[7em] overflow-hidden" style={{ boxShadow: `0 0 0 0.25em ${w === 0 ? 'var(--color-p1)' : 'var(--color-p2)'}` }}>
              <Portrait c={characterById(slots[w]!.characterId)} size="100%" />
            </div>
          )}
          <div>
            <div className="font-display text-[1.4em] font-semibold uppercase tracking-[0.4em] text-lime">{mode === 'rally' ? t('mode_rally') : t('gameSetMatch')}</div>
            <div className="font-display text-[4.4em] font-extrabold uppercase italic leading-none">
              {mode === 'rally' ? `${t('best')}: ${score?.rallyBest ?? 0}` : w !== null ? `${names[w]} ${t('wins')}` : t('matchStats')}
            </div>
            <div className="mt-[0.2em] font-display text-[2em] font-bold italic tabular text-night-300">{setLine}</div>
          </div>
          <div className="ml-auto grid grid-cols-2 gap-x-[1.6em] gap-y-[0.2em] text-[1.1em]">
            <span className="text-night-300">{t('duration')}</span>
            <span className="tabular">
              {mins}:{String(secs).padStart(2, '0')}
            </span>
            <span className="text-night-300">{t('longestRally')}</span>
            <span className="tabular">{stats.longestRally}</span>
            <span className="text-night-300">{t('avgRally')}</span>
            <span className="tabular">{stats.pointsPlayed ? (stats.totalRallyShots / stats.pointsPlayed).toFixed(1) : '–'}</span>
          </div>
        </div>

        <div className="mt-[2em] grid grid-cols-[1fr_auto_1fr] items-center gap-y-[0.15em] text-[1.25em]">
          <div className="pb-[0.3em] font-display text-[1.4em] font-bold uppercase italic text-p1">{names[0]}</div>
          <div className="pb-[0.3em] text-center text-[0.9em] uppercase tracking-[0.3em] text-night-300">{t('matchStats')}</div>
          <div className="pb-[0.3em] text-right font-display text-[1.4em] font-bold uppercase italic text-p2">{names[1]}</div>
          {rows.map((r) => {
            const a = stats.players[0];
            const b = stats.players[1];
            const ba = r.best ? r.best(a) > r.best(b) : false;
            const bb = r.best ? r.best(b) > r.best(a) : false;
            return (
              <div key={r.key} className="contents">
                <div className={`border-b border-night-800 py-[0.18em] tabular ${ba ? 'font-bold text-lime' : ''}`}>{r.get(a)}</div>
                <div className="border-b border-night-800 px-[2em] py-[0.18em] text-center text-night-300">{t(r.key)}</div>
                <div className={`border-b border-night-800 py-[0.18em] text-right tabular ${bb ? 'font-bold text-lime' : ''}`}>{r.get(b)}</div>
              </div>
            );
          })}
        </div>

        <div className="mt-auto flex items-end justify-between">
          <div className="text-[1.05em] text-night-300">
            <div className="font-display text-[1.1em] font-semibold uppercase tracking-[0.3em] text-chalk">{t('roomRecords')}</div>
            {t('longestRally')}: {room.records.longestRally} · {t('fastestServe')}: {kmh(room.records.fastestServeKmh)}
            {room.records.rallyChallengeBest ? ` · ${t('mode_rally')}: ${room.records.rallyChallengeBest}` : ''}
          </div>
          <div className="max-w-[28em] text-right text-[1em] text-night-300">
            <div className="font-display text-[1.6em] font-bold uppercase italic text-lime">{t('rematchHint')}</div>
            {t('virtualSpeedNote')}
          </div>
        </div>
      </div>
    </div>
  );
}
