import { useEffect, useRef, useState } from 'react';
import { courtById, type HostCommand, type PhoneFeedback, type PublicRoomState, type ScoreView, type SwingInput, type SwingSide } from '@swing/shared';
import { Button, Chip, SectionLabel } from '../ui/Button';
import { BallMark } from '../ui/Logo';
import { useT, type MsgKey } from '../i18n';
import { AudioControls } from './HostPanel';

export interface FeedbackView {
  id: number;
  f: PhoneFeedback;
}

const FEEDBACK_TEXT: Record<PhoneFeedback['kind'], { key: MsgKey; color: string }> = {
  perfect: { key: 'perfect', color: '#c6ff3d' },
  contact: { key: 'good', color: '#7ee0ff' },
  whiff: { key: 'miss', color: '#ff4f5e' },
  fault: { key: 'fault', color: '#ff4f5e' },
  pointWon: { key: 'winner', color: '#c6ff3d' },
  pointLost: { key: 'out', color: '#9aa6d6' },
  victory: { key: 'victory', color: '#c6ff3d' },
  defeat: { key: 'defeat', color: '#9aa6d6' },
  yourServe: { key: 'yourServe', color: '#c6ff3d' },
};

const TIMING_KEY: Record<string, MsgKey> = { perfect: 'perfect', good: 'good', early: 'early', late: 'late', tooEarly: 'tooEarly', tooLate: 'tooLate', miss: 'miss' };

/** In-match phone screen: deliberately minimal so players look at the TV, not the phone. */
export function Controller({
  room,
  me,
  slot,
  isHost,
  feedback,
  score,
  touch,
  onTouchSwing,
  onTouchStart,
  command,
  onPause,
  onRecalibrate,
  sensitivity,
  onSensitivity,
  haptics,
  onHaptics,
  latency,
  sampleRate,
}: {
  room: PublicRoomState;
  me: string;
  slot: 0 | 1;
  isHost: boolean;
  feedback: FeedbackView | null;
  score: ScoreView | null;
  touch: boolean;
  onTouchSwing: (s: Omit<SwingInput, 'seq' | 'tStart' | 'tContact'> & { tStartPerf: number; tContactPerf: number }) => void;
  onTouchStart: (side: SwingSide) => void;
  command: (c: HostCommand) => void;
  onPause: () => void;
  onRecalibrate: () => void;
  sensitivity: number;
  onSensitivity: (v: number) => void;
  haptics: boolean;
  onHaptics: (v: boolean) => void;
  latency: number;
  sampleRate: number;
}) {
  const { t } = useT();
  void me;
  const color = slot === 0 ? 'var(--color-p1)' : 'var(--color-p2)';
  const fb = feedback ? FEEDBACK_TEXT[feedback.f.kind] : null;
  const showTiming = feedback && (feedback.f.kind === 'contact' || feedback.f.kind === 'perfect' || feedback.f.kind === 'whiff') && feedback.f.timing;
  const signal = latency < 80 ? 3 : latency < 160 ? 2 : 1;
  return (
    <div className="relative flex h-full flex-col overflow-hidden" style={{ background: `radial-gradient(120% 70% at 50% 0%, ${slot === 0 ? 'rgba(61,139,255,0.25)' : 'rgba(255,138,43,0.25)'}, transparent 60%), #040713` }} data-testid="controller">
      <div className="flex items-center gap-3 px-5 pt-[max(1rem,env(safe-area-inset-top))]">
        <div className="h-8 w-2" style={{ background: color }} />
        <div className="font-display text-2xl font-bold uppercase italic">{slot === 0 ? t('player1') : t('player2')}</div>
        {touch && <div className="bg-night-700 px-2 text-xs uppercase tracking-widest">{t('fallbackBadge')}</div>}
        <div className="ml-auto flex items-end gap-0.5" title={`${Math.round(latency)} ms`} aria-label={`${t('connection')} ${Math.round(latency)} ms`}>
          {[1, 2, 3].map((b) => (
            <div key={b} className={`w-1.5 ${b <= signal ? 'bg-lime' : 'bg-night-700'}`} style={{ height: 6 + b * 5 }} />
          ))}
        </div>
      </div>
      {score && <MiniScore score={score} slot={slot} />}

      <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
        {fb ? (
          <div key={feedback!.id} className="rise">
            <div className="font-display text-6xl font-extrabold uppercase italic leading-none" style={{ color: fb.color }} data-testid="phone-feedback">
              {showTiming ? t(TIMING_KEY[feedback!.f.timing!] ?? 'good') : t(fb.key)}
            </div>
            {feedback!.f.speedKmh ? <div className="mt-2 font-display text-3xl font-bold italic tabular">{Math.round(feedback!.f.speedKmh)} km/h</div> : null}
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3 text-night-400">
            <BallMark size={64} />
            <div className="font-display text-2xl font-bold uppercase italic">{t('lookAtTv')}</div>
          </div>
        )}
      </div>

      {touch && !room.paused && <TouchPad hand={room.players.find((p) => p.slot === slot)?.hand ?? 'right'} onStart={onTouchStart} onSwing={onTouchSwing} />}

      <div className="px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <HoldButton label={t('holdToPause')} onHold={onPause} />
      </div>
      {room.paused && (
        <PauseMenu
          room={room}
          isHost={isHost}
          command={command}
          onRecalibrate={onRecalibrate}
          sensitivity={sensitivity}
          onSensitivity={onSensitivity}
          haptics={haptics}
          onHaptics={onHaptics}
          latency={latency}
          sampleRate={sampleRate}
          touch={touch}
        />
      )}
    </div>
  );
}

function MiniScore({ score, slot }: { score: ScoreView; slot: 0 | 1 }) {
  const o = slot === 0 ? 1 : 0;
  const simple = score.simplePoints && !score.tiebreak && score.points[0] === '0' && score.games[0] === 0 && score.games[1] === 0;
  return (
    <div className="mx-5 mt-3 flex items-center justify-center gap-4 bg-night-900/80 py-2 font-display text-2xl font-bold italic tabular plate">
      {simple ? (
        <span>
          {score.simplePoints![slot]} – {score.simplePoints![o]}
        </span>
      ) : (
        <>
          <span className="text-night-300">
            {score.games[slot]}–{score.games[o]}
          </span>
          <span>
            {score.points[slot]} – {score.points[o]}
          </span>
        </>
      )}
    </div>
  );
}

/** Hold-to-pause avoids accidental pauses from swinging with a thumb on the screen. */
function HoldButton({ label, onHold }: { label: string; onHold: () => void }) {
  const [p, setP] = useState(0);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const stop = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    setP(0);
  };
  const start = () => {
    const t0 = performance.now();
    stop();
    timer.current = setInterval(() => {
      const u = (performance.now() - t0) / 800;
      setP(Math.min(1, u));
      if (u >= 1) {
        stop();
        onHold();
      }
    }, 30);
  };
  useEffect(() => stop, []);
  return (
    <button
      className="relative h-14 w-full overflow-hidden bg-night-800 font-display text-lg font-semibold uppercase italic tracking-wider text-night-300 plate no-select"
      onPointerDown={start}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(e) => e.preventDefault()}
      data-testid="hold-pause"
    >
      <div className="absolute inset-y-0 left-0 bg-night-600" style={{ width: `${p * 100}%` }} />
      <span className="relative inline-flex items-center gap-2">
        <span className="inline-flex gap-1" aria-hidden>
          <i className="block h-4 w-1.5 bg-current" />
          <i className="block h-4 w-1.5 bg-current" />
        </span>
        {label}
      </span>
    </button>
  );
}

function PauseMenu({
  room,
  isHost,
  command,
  onRecalibrate,
  sensitivity,
  onSensitivity,
  haptics,
  onHaptics,
  latency,
  sampleRate,
  touch,
}: {
  room: PublicRoomState;
  isHost: boolean;
  command: (c: HostCommand) => void;
  onRecalibrate: () => void;
  sensitivity: number;
  onSensitivity: (v: number) => void;
  haptics: boolean;
  onHaptics: (v: boolean) => void;
  latency: number;
  sampleRate: number;
  touch: boolean;
}) {
  const { t } = useT();
  return (
    <div className="absolute inset-0 z-10 overflow-y-auto bg-night-950/95 px-5 pb-8 pt-[max(1.25rem,env(safe-area-inset-top))] backdrop-blur" data-testid="pause-menu">
      <h1 className="font-display text-5xl font-extrabold uppercase italic">{t('paused')}</h1>
      {room.resumeAt && <div className="mt-1 text-lime">{t('resumingIn')} …</div>}
      <div className="mt-6 flex flex-col gap-3">
        {isHost ? (
          <>
            <Button big onClick={() => command({ type: 'resume' })} data-testid="resume">
              {t('resume')}
            </Button>
            <Button variant="secondary" onClick={() => command({ type: 'restart' })}>
              {t('restart')}
            </Button>
            <Button variant="secondary" onClick={() => command({ type: 'lobby' })}>
              {t('backToLobby')}
            </Button>
          </>
        ) : (
          <div className="text-night-300">{t('waitingForHost')}</div>
        )}
        {!touch && (
          <Button variant="secondary" onClick={onRecalibrate}>
            {t('recalibrate')}
          </Button>
        )}
      </div>
      <div className="mt-6">
        <SectionLabel>{t('sensitivity')}</SectionLabel>
        <input type="range" className="mt-2 h-10 w-full accent-[#c6ff3d]" min={0.5} max={1.5} step={0.05} value={sensitivity} onChange={(e) => onSensitivity(Number(e.target.value))} />
        <label className="mt-2 flex items-center gap-3 text-sm">
          <input type="checkbox" className="h-6 w-6 accent-[#c6ff3d]" checked={haptics} onChange={(e) => onHaptics(e.target.checked)} />
          {t('vibration')}
        </label>
      </div>
      {isHost && <AudioControls room={room} set={(p) => command({ type: 'settings', settings: p })} />}
      <div className="mt-6 text-xs text-night-400">
        {t('connection')}: {Math.round(latency)} ms · {t('sensors')}: {sampleRate} Hz · {courtById(room.settings.court).name}
      </div>
      {isHost && (
        <Button variant="danger" className="mt-6 w-full" onClick={() => command({ type: 'endSession' })}>
          {t('endSession')}
        </Button>
      )}
    </div>
  );
}

type Spin = 'topspin' | 'flat' | 'slice';

/**
 * Touch fallback racket. Swipe on the forehand or backhand half; the swipe's speed sets power, its vertical
 * direction adds lift (topspin/lob) or cut (slice), and its angle aims. Swipe straight up to serve or smash.
 */
function TouchPad({ hand, onStart, onSwing }: { hand: 'left' | 'right'; onStart: (side: SwingSide) => void; onSwing: (s: Omit<SwingInput, 'seq' | 'tStart' | 'tContact'> & { tStartPerf: number; tContactPerf: number }) => void }) {
  const { t } = useT();
  const [spin, setSpin] = useState<Spin>('topspin');
  const start = useRef<{ x: number; y: number; t: number; side: 'forehand' | 'backhand' } | null>(null);
  const [trail, setTrail] = useState<{ x: number; y: number }[]>([]);
  const fhOnRight = hand === 'right';
  return (
    <div className="mx-5 mb-3 flex flex-col gap-2">
      <div className="flex gap-2">
        {(['topspin', 'flat', 'slice'] as Spin[]).map((s) => (
          <Chip key={s} active={spin === s} onClick={() => setSpin(s)}>
            {t(`spin_${s}` as MsgKey)}
          </Chip>
        ))}
      </div>
      <div
        className="relative grid h-[38vh] touch-none grid-cols-2 overflow-hidden bg-night-850 plate no-select"
        data-testid="touch-pad"
        onPointerDown={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const right = e.clientX - r.left > r.width / 2;
          const side = right === fhOnRight ? 'forehand' : 'backhand';
          start.current = { x: e.clientX, y: e.clientY, t: performance.now(), side };
          setTrail([{ x: e.clientX - r.left, y: e.clientY - r.top }]);
          e.currentTarget.setPointerCapture(e.pointerId);
          onStart(side);
        }}
        onPointerMove={(e) => {
          if (!start.current) return;
          const r = e.currentTarget.getBoundingClientRect();
          setTrail((tr) => [...tr.slice(-12), { x: e.clientX - r.left, y: e.clientY - r.top }]);
        }}
        onPointerUp={(e) => {
          const s = start.current;
          start.current = null;
          setTimeout(() => setTrail([]), 150);
          if (!s) return;
          const now = performance.now();
          const dx = e.clientX - s.x;
          const dy = e.clientY - s.y;
          const dist = Math.hypot(dx, dy);
          const dt = Math.max(30, now - s.t);
          if (dist < 18) return; // a tap is not a swing
          const speed = dist / dt; // px/ms
          const power = Math.min(1, Math.max(0.15, speed / 2.4));
          const overhead = -dy > Math.abs(dx) * 1.4 && dist > 60;
          const spinLift = spin === 'topspin' ? 0.45 : spin === 'slice' ? -0.6 : 0;
          const lift = Math.max(-1, Math.min(1, spinLift + (overhead ? 0 : (-dy / dist) * 0.5)));
          // Swipe angle aims: drifting the swipe toward your right sends the ball to your right.
          const aim = Math.max(-1, Math.min(1, dx / 220));
          onSwing({
            side: overhead ? 'overhead' : s.side,
            power,
            lift,
            aim,
            softness: power < 0.3 ? 0.8 : 0,
            confidence: 1,
            source: 'touch',
            tStartPerf: s.t,
            tContactPerf: now,
          });
        }}
      >
        <div className={`flex items-end justify-center pb-3 font-display text-xl font-bold uppercase italic text-night-600 ${fhOnRight ? '' : 'order-2'}`}>BH</div>
        <div className={`flex items-end justify-center border-l border-night-700 pb-3 font-display text-xl font-bold uppercase italic text-night-600 ${fhOnRight ? '' : 'order-1'}`}>FH</div>
        <svg className="pointer-events-none absolute inset-0 h-full w-full">
          <polyline points={trail.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke="#c6ff3d" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" opacity="0.8" />
        </svg>
        <div className="pointer-events-none absolute inset-x-0 top-3 text-center text-xs text-night-400">{t('touchHint')}</div>
      </div>
    </div>
  );
}

export function PhoneResults({ room, slot, isHost, command }: { room: PublicRoomState; slot: 0 | 1 | null; isHost: boolean; command: (c: HostCommand) => void }) {
  const { t } = useT();
  const [copied, setCopied] = useState(false);
  const won = slot !== null && room.lastWinner === slot;
  const sc = room.lastScore;
  const scoreLine = sc ? (sc.simplePoints && room.settings.mode !== 'full' && room.settings.mode !== 'standard' && room.settings.mode !== 'quick' && room.settings.mode !== 'tiebreak' ? `${sc.simplePoints[0]}–${sc.simplePoints[1]}` : sc.sets.map((s) => `${s[0]}–${s[1]}`).join(' ')) : '';
  const share = async () => {
    const text = `Swing Tennis · ${t(`mode_${room.settings.mode}` as MsgKey)} · ${scoreLine}${room.lastStats ? ` · ${t('longestRally')} ${room.lastStats.longestRally}` : ''}`;
    try {
      if (navigator.share) await navigator.share({ text });
      else {
        await navigator.clipboard.writeText(text);
        setCopied(true);
      }
    } catch {
      /* user cancelled */
    }
  };
  return (
    <div className="mx-auto flex min-h-full w-full max-w-lg flex-col px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-[max(1.5rem,env(safe-area-inset-top))]" data-testid="phone-results">
      <div className={`font-display text-6xl font-extrabold uppercase italic leading-none ${won ? 'text-lime' : ''}`}>{slot === null ? t('matchStats') : won ? t('victory') : t('defeat')}</div>
      <div className="mt-2 font-display text-3xl font-bold italic tabular text-night-300">{scoreLine}</div>
      {room.lastStats && slot !== null && (
        <div className="mt-6 grid grid-cols-2 gap-y-2 text-lg">
          <span className="text-night-300">{t('pointsWon')}</span>
          <span className="text-right tabular">{room.lastStats.players[slot].pointsWon}</span>
          <span className="text-night-300">{t('winners')}</span>
          <span className="text-right tabular">{room.lastStats.players[slot].winners}</span>
          <span className="text-night-300">{t('perfectTiming')}</span>
          <span className="text-right tabular">
            {room.lastStats.players[slot].perfectHits}/{room.lastStats.players[slot].totalHits}
          </span>
          <span className="text-night-300">{t('fastestServe')}</span>
          <span className="text-right tabular">{Math.round(room.lastStats.players[slot].fastestServe) || '–'} km/h</span>
        </div>
      )}
      <div className="mt-auto flex flex-col gap-3 pt-8">
        {isHost ? (
          <>
            <Button big onClick={() => command({ type: 'rematch' })} data-testid="rematch">
              {t('rematch')}
            </Button>
            <Button variant="secondary" onClick={() => command({ type: 'lobby' })}>
              {t('changeCourt')} / {t('changePlayers')}
            </Button>
          </>
        ) : (
          <div className="text-center text-night-300">{t('waitingForHost')}</div>
        )}
        <Button variant="ghost" onClick={() => void share()}>
          {copied ? t('copied') : t('share')}
        </Button>
        {isHost && (
          <Button variant="ghost" onClick={() => command({ type: 'endSession' })}>
            {t('endSession')}
          </Button>
        )}
      </div>
    </div>
  );
}
