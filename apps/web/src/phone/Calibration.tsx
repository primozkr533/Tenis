import { useEffect, useRef, useState } from 'react';
import { Calibrator, vibrate, type CalibrationProfile, type MotionSample } from '@swing/motion-engine';
import type { Handedness } from '@swing/shared';
import { Button } from '../ui/Button';
import { useT, type MsgKey } from '../i18n';
import { Screen } from './Setup';
import type { MotionController } from './motion';

type Step = 'neutral' | 'forehand' | 'backhand' | 'serve' | 'done';
const NEED: Record<'forehand' | 'backhand' | 'serve', number> = { forehand: 3, backhand: 3, serve: 2 };
const TITLES: Record<Step, [MsgKey, MsgKey]> = {
  neutral: ['calNeutralTitle', 'calNeutralBody'],
  forehand: ['calForehandTitle', 'calForehandBody'],
  backhand: ['calBackhandTitle', 'calBackhandBody'],
  serve: ['calServeTitle', 'calServeBody'],
  done: ['calDoneTitle', 'calQuality'],
};

/**
 * Guided calibration: neutral grip (gravity direction + sensor noise), then forehand, backhand and serve
 * gestures. The result only adapts bounded parameters (direction, typical size and speed of the user's swing).
 */
export function Calibration({
  motion,
  hand,
  reduced,
  sensitivity,
  onDone,
  onReducedChange,
  onSkip,
}: {
  motion: MotionController;
  hand: Handedness;
  reduced: boolean;
  sensitivity: number;
  onDone: (p: CalibrationProfile) => void;
  onReducedChange: (v: boolean) => void;
  onSkip?: () => void;
}) {
  const { t } = useT();
  const [step, setStep] = useState<Step>('neutral');
  const [counts, setCounts] = useState({ forehand: 0, backhand: 0, serve: 0 });
  const [neutralState, setNeutralState] = useState<'idle' | 'holding' | 'moving'>('idle');
  const [flash, setFlash] = useState<'ok' | 'again' | null>(null);
  const [result, setResult] = useState<CalibrationProfile | null>(null);
  const [progress, setProgress] = useState(0);
  const cal = useRef<Calibrator>(new Calibrator(hand, reduced, sensitivity));
  const bufRef = useRef<MotionSample[]>([]);
  const stepRef = useRef(step);
  stepRef.current = step;

  // Route sensor samples into the calibrator for the duration of the screen.
  useEffect(() => {
    cal.current = new Calibrator(hand, reduced, sensitivity);
    const c = cal.current;
    const buf: MotionSample[] = [];
    bufRef.current = buf;
    motion.route((s) => {
      buf.push(s);
      if (buf.length > 400) buf.shift();
      c.engine.push(s);
    });
    const off = c.engine.on((e) => {
      const st = stepRef.current;
      if (st !== 'forehand' && st !== 'backhand' && st !== 'serve') return;
      if (e.type === 'swing') {
        const r = c.addSwing(st, e.swing);
        vibrate(30);
        setFlash('ok');
        setCounts((x) => ({ ...x, [st]: r.count }));
        if (r.count >= NEED[st]) {
          setTimeout(() => setStep(st === 'forehand' ? 'backhand' : st === 'backhand' ? 'serve' : 'done'), 450);
        }
      } else if (e.type === 'reject' && e.reason !== 'cooldown') {
        setFlash('again');
      }
    });
    return () => {
      off();
      motion.route(null);
    };
  }, [motion, hand, reduced, sensitivity]);

  useEffect(() => {
    if (!flash) return;
    const id = setTimeout(() => setFlash(null), 600);
    return () => clearTimeout(id);
  }, [flash]);

  useEffect(() => {
    if (step === 'done') setResult(cal.current.result());
  }, [step]);

  const holdStill = () => {
    setNeutralState('holding');
    const buf = bufRef.current;
    const start = performance.now();
    const id = setInterval(() => {
      const u = (performance.now() - start) / 1600;
      setProgress(Math.min(1, u));
      if (u < 1) return;
      clearInterval(id);
      const recent = buf.filter((s) => s.t >= start + 200);
      const r = cal.current.setNeutral(recent.length > 10 ? recent : buf.slice(-60));
      if (r.ok) {
        vibrate([20, 40, 20]);
        setNeutralState('idle');
        setStep('forehand');
      } else setNeutralState('moving');
      setProgress(0);
    }, 50);
  };

  const [titleK, bodyK] = TITLES[step];
  const swingStep = step === 'forehand' || step === 'backhand' || step === 'serve';
  return (
    <Screen
      title={t(titleK)}
      sub={step === 'done' ? null : t(bodyK)}
      step={[5, 5]}
      footer={
        step === 'neutral' ? (
          <>
            <Button big onClick={holdStill} disabled={neutralState === 'holding'} data-testid="cal-hold">
              {neutralState === 'holding' ? t('holdStill') : t('calibrate')}
            </Button>
            {onSkip && (
              <Button variant="ghost" onClick={onSkip}>
                {t('skip')}
              </Button>
            )}
          </>
        ) : step === 'done' ? (
          <>
            <Button big onClick={() => result && onDone(result)} data-testid="cal-done">
              {t('imReady')}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                cal.current = new Calibrator(hand, reduced, sensitivity);
                setCounts({ forehand: 0, backhand: 0, serve: 0 });
                setStep('neutral');
              }}
            >
              {t('repeatCalibration')}
            </Button>
          </>
        ) : (
          <Button
            variant="ghost"
            onClick={() => setStep(step === 'forehand' ? 'backhand' : step === 'backhand' ? 'serve' : 'done')}
          >
            {t('skip')}
          </Button>
        )
      }
    >
      {step === 'neutral' && (
        <div className="flex flex-1 flex-col items-center justify-center gap-6">
          <PhoneGrip />
          {neutralState === 'holding' && (
            <div className="h-2 w-full bg-night-800">
              <div className="h-full bg-lime" style={{ width: `${progress * 100}%` }} />
            </div>
          )}
          {neutralState === 'moving' && <div className="text-center text-lg text-danger">{t('moveLess')}</div>}
          <label className="flex items-center gap-3 text-sm text-night-300">
            <input type="checkbox" className="h-6 w-6 accent-[#c6ff3d]" checked={reduced} onChange={(e) => onReducedChange(e.target.checked)} />
            <span>
              <b className="text-chalk">{t('reducedMovement')}</b> — {t('reducedMovementHint')}
            </span>
          </label>
        </div>
      )}
      {swingStep && (
        <div className="flex flex-1 flex-col items-center justify-center gap-8">
          <div className={`flex h-48 w-48 items-center justify-center rounded-full border-4 transition ${flash === 'ok' ? 'border-lime bg-lime/15' : flash === 'again' ? 'border-danger' : 'border-night-700'}`}>
            <div className="font-display text-6xl font-extrabold italic">{counts[step]}</div>
            <div className="font-display text-3xl italic text-night-400">/{NEED[step]}</div>
          </div>
          <div className="font-display text-2xl font-bold uppercase italic text-lime">{flash === 'ok' ? t('detected') : flash === 'again' ? t('again') : t('swingNow')}</div>
          {motion.simulated && (
            <Button variant="secondary" onClick={() => motion.simulateGesture(step === 'serve' ? 'serve' : step)} data-testid="sim-gesture">
              Simulate {step}
            </Button>
          )}
        </div>
      )}
      {step === 'done' && result && (
        <div className="flex flex-1 flex-col justify-center gap-3">
          <div className="text-night-300">{t('calQuality')}</div>
          <div className="h-3 w-full bg-night-800">
            <div className="h-full" style={{ width: `${Math.round(result.quality * 100)}%`, background: result.quality > 0.7 ? '#c6ff3d' : result.quality > 0.45 ? '#ffd23d' : '#ff4f5e' }} />
          </div>
          <div className="font-display text-5xl font-extrabold italic tabular" data-testid="cal-quality">
            {Math.round(result.quality * 100)}%
          </div>
        </div>
      )}
    </Screen>
  );
}

function PhoneGrip() {
  return (
    <svg width="160" height="200" viewBox="0 0 160 200" aria-hidden>
      <rect x="55" y="20" width="50" height="96" rx="10" fill="#0f1a45" stroke="#f4f6fb" strokeWidth="4" />
      <rect x="62" y="30" width="36" height="72" rx="4" fill="#c6ff3d" opacity="0.25" />
      <path d="M40 120 C 40 100, 60 96, 70 104 L 110 104 C 122 104, 124 120, 112 124 L 72 128 L 72 180 L 46 180 Z" fill="#e3bf99" />
      <path d="M80 6 L 80 14 M 60 10 L 64 16 M 100 10 L 96 16" stroke="#c6ff3d" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}
