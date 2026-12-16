import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ROOM_CODE_ALPHABET, characterById, isValidRoomCode, type Handedness, type HostCommand, type MatchSnapshot, type PhoneFeedback, type ScoreView } from '@swing/shared';
import { defaultProfile, keepScreenAwake, vibrate, type CalibrationProfile } from '@swing/motion-engine';
import { persist } from '../net/socket';
import { Button } from '../ui/Button';
import { Logo } from '../ui/Logo';
import { Portrait } from '../ui/Portrait';
import { useT } from '../i18n';
import { usePhoneRoom } from './usePhoneRoom';
import { MotionController, GESTURE_FOR_SIDE } from './motion';
import { CharacterStep, HandStep, MotionStep, NameStep, Screen } from './Setup';
import { Calibration } from './Calibration';
import { Approvals, HostPanel } from './HostPanel';
import { Controller, PhoneResults, type FeedbackView } from './Controller';

interface StoredProfile {
  nickname: string;
  characterId: string;
  hand: Handedness;
  sensitivity: number;
  reduced: boolean;
  haptics: boolean;
  calibration: CalibrationProfile | null;
}

type Step = 'name' | 'character' | 'hand' | 'motion' | 'calibrate' | 'lobby';

const params = new URLSearchParams(location.search);
/** `?sim=1` replaces the sensors with the synthetic motion source; `autoplay=1` swings automatically (tests/demo). */
const SIMULATED = params.has('sim');
const AUTOPLAY = params.has('autoplay');

const HAPTIC: Partial<Record<PhoneFeedback['kind'], number | number[]>> = {
  perfect: [18, 30, 40],
  contact: 25,
  whiff: [10, 30, 10],
  fault: [60, 40, 60],
  pointWon: [20, 50, 20],
  victory: [60, 60, 60, 60, 200],
  yourServe: 15,
};

export function PhoneApp({ code: initialCode }: { code: string }) {
  const { t, lang } = useT();
  const stored = useMemo<StoredProfile>(
    () => ({ nickname: '', characterId: '', hand: 'right', sensitivity: 1, reduced: false, haptics: true, calibration: null, ...(persist.get<StoredProfile>('profile') ?? {}) }),
    [],
  );
  const [prof, setProf] = useState<StoredProfile>(stored);
  const saveProf = useCallback((p: Partial<StoredProfile>) => {
    setProf((cur) => {
      const n = { ...cur, ...p };
      persist.set('profile', n);
      return n;
    });
  }, []);
  const [code, setCode] = useState(isValidRoomCode(initialCode) ? initialCode : '');
  const [step, setStep] = useState<Step>('character');
  // The nickname is entered before joining so the host sees who is asking. Returning phones skip it.
  const [named, setNamed] = useState(() => !!(isValidRoomCode(initialCode) && persist.get<string>(`token:${initialCode}`) && stored.nickname));
  const returning = useRef(named);
  const [feedback, setFeedback] = useState<FeedbackView | null>(null);
  const [score, setScore] = useState<ScoreView | null>(null);
  const [recal, setRecal] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const fbSeq = useRef(0);
  const lastSnap = useRef<MatchSnapshot | null>(null);
  const motionRef = useRef<MotionController | null>(null);
  if (!motionRef.current) {
    motionRef.current = new MotionController(stored.calibration ?? defaultProfile(stored.hand), stored.sensitivity, stored.reduced);
    motionRef.current.hand = stored.hand;
    if (SIMULATED) motionRef.current.enableSimulation();
  }
  const motion = motionRef.current;

  const pr = usePhoneRoom({
    onFeedback: (f) => {
      const pat = HAPTIC[f.kind];
      if (pat !== undefined) vibrate(pat, prof.haptics);
      setFeedback({ id: ++fbSeq.current, f });
    },
    onSnapshot: (s) => {
      lastSnap.current = s;
      setScore((prev) => (prev && JSON.stringify(prev) === JSON.stringify(s.score) ? prev : s.score));
    },
  });
  const { room, playerId } = pr;
  const me = room?.players.find((p) => p.id === playerId) ?? null;
  const isHost = !!me?.isHost;
  const matchSlot = room?.matchSlots ? (room.matchSlots.findIndex((s) => s.playerId === playerId) as -1 | 0 | 1) : -1;
  const slot: 0 | 1 | null = matchSlot === -1 ? null : matchSlot;
  const touch = me?.controller === 'touch';

  // Join as soon as we know the code and a name.
  const joinedOnce = useRef(false);
  useEffect(() => {
    if (!code || !named || joinedOnce.current) return;
    joinedOnce.current = true;
    pr.join(code, prof.nickname, lang);
  }, [code, named, pr, prof.nickname, lang]);

  // Returning player: if the server still has us as ready, skip the setup.
  useEffect(() => {
    if (!me || !returning.current) return;
    returning.current = false;
    if (me.ready) setStep('lobby');
  }, [me]);

  useEffect(() => {
    if (!feedback) return;
    const id = setTimeout(() => setFeedback((f) => (f?.id === feedback.id ? null : f)), feedback.f.kind === 'victory' || feedback.f.kind === 'defeat' ? 5000 : 1300);
    return () => clearTimeout(id);
  }, [feedback]);

  useEffect(() => (playerId ? keepScreenAwake() : undefined), [playerId]);

  // Detect a running sensor stream (after a reload iOS needs a new tap to grant motion again).
  useEffect(() => {
    const id = setInterval(() => setStreaming(performance.now() - motion.lastSampleAt < 1000), 700);
    return () => clearInterval(id);
  }, [motion]);

  // Swing pipeline: motion engine -> server (early swingStart for animation, then the full swing).
  const inPlay = room?.phase === 'match' && slot !== null && !room.paused && !recal;
  const swingSeq = useRef(0);
  useEffect(() => {
    const sock = pr.socket;
    const clock = pr.clock;
    if (!inPlay || !sock || !clock || touch) return;
    return motion.on((e) => {
      if (e.type === 'start') {
        sock.emit('phone:swingStart', { seq: ++swingSeq.current, tContact: clock.perfToServer(e.predictedContact), side: e.side });
      } else if (e.type === 'swing') {
        const s = e.swing;
        sock.emit('phone:swing', {
          seq: s.seq,
          tStart: clock.perfToServer(s.tStart),
          tContact: clock.perfToServer(s.tContact),
          side: s.side,
          power: s.power,
          lift: s.lift,
          aim: s.aim,
          softness: s.softness,
          confidence: s.confidence,
          source: 'motion',
        });
      }
    });
  }, [inPlay, pr.socket, pr.clock, motion, touch]);

  // Lobby: stream a coarse motion level so the TV can show that the phone is alive (no raw data).
  useEffect(() => {
    const sock = pr.socket;
    if (room?.phase !== 'lobby' || !sock || touch) return;
    let level = 0;
    motion.engine.onSample = (s) => (level = Math.max(level * 0.9, s.omega));
    const id = setInterval(() => {
      sock.emit('phone:motionLevel', Math.round(level * 10) / 10);
      level *= 0.5;
    }, 250);
    return () => {
      clearInterval(id);
      motion.engine.onSample = null;
    };
  }, [room?.phase, pr.socket, motion, touch]);

  // Simulated autoplay: swing so that the synthetic gesture peaks at the planned contact time.
  const scheduled = useRef<number>(-1);
  useEffect(() => {
    if (!AUTOPLAY || !inPlay) return;
    const id = setInterval(() => {
      const s = lastSnap.current;
      const clock = pr.clock;
      if (!s || slot === null || !clock) return;
      const p = s.players[slot];
      if (!p.prep || Math.abs(p.prep.tc - scheduled.current) < 1) return;
      const serverT = p.prep.tc + (s.st - s.t);
      const perfAt = performance.now() + (serverT - clock.now());
      if (perfAt < performance.now() + 120 || perfAt > performance.now() + 1500) return;
      scheduled.current = p.prep.tc;
      if (touch) return;
      motion.simulateGesture(GESTURE_FOR_SIDE[p.prep.side], perfAt + (Math.random() - 0.5) * 40);
    }, 50);
    return () => clearInterval(id);
  }, [inPlay, slot, pr.clock, motion, touch]);

  const command = useCallback((c: HostCommand) => pr.command(c), [pr]);

  // ---------------------------------------------------------------------------------------------
  // Screens
  // ---------------------------------------------------------------------------------------------
  if (pr.error) return <ErrorScreen error={pr.error} onRetry={() => location.assign('/join')} />;
  if (!code) return <CodeEntry onCode={(c) => setCode(c)} />;
  if (!named) {
    return (
      <NameStep
        initial={prof.nickname}
        onNext={(n) => {
          saveProf({ nickname: n });
          setNamed(true);
        }}
      />
    );
  }
  if (!room || !me) {
    return (
      <Screen title={t('joining')}>
        <div className="flex flex-1 items-center justify-center">
          <div className="h-16 w-16 animate-spin rounded-full border-4 border-night-700 border-t-lime" />
        </div>
      </Screen>
    );
  }
  if (me.status === 'pending') {
    return (
      <Screen title={t('waitingApproval')} sub={t('approvalHint')}>
        <div className="flex flex-1 items-center justify-center">
          <div className="pulse-ring flex h-32 w-32 items-center justify-center rounded-full bg-night-800 font-display text-3xl font-bold italic">{room.code}</div>
        </div>
      </Screen>
    );
  }

  if (recal) {
    return (
      <Calibration
        motion={motion}
        hand={prof.hand}
        reduced={prof.reduced}
        sensitivity={prof.sensitivity}
        onReducedChange={(v) => saveProf({ reduced: v })}
        onDone={(p) => {
          saveProf({ calibration: p });
          motion.setProfile(p, prof.sensitivity, prof.reduced);
          pr.profile({ calibrated: true, sampleRate: motion.rate });
          setRecal(false);
        }}
        onSkip={() => setRecal(false)}
      />
    );
  }

  if (room.phase === 'match' && slot !== null) {
    return (
      <div className="h-full">
        <Controller
          room={room}
          me={me.id}
          slot={slot}
          isHost={isHost}
          feedback={feedback}
          score={score}
          touch={touch}
          latency={pr.latency}
          sampleRate={motion.rate}
          sensitivity={prof.sensitivity}
          haptics={prof.haptics}
          onHaptics={(v) => saveProf({ haptics: v })}
          onSensitivity={(v) => {
            saveProf({ sensitivity: v });
            motion.engine.config = { ...motion.engine.config, sensitivity: v };
            pr.profile({ sensitivity: v });
          }}
          onPause={() => pr.socket?.emit('phone:pause')}
          onRecalibrate={() => setRecal(true)}
          command={(c) => void command(c)}
          onTouchStart={(side) => pr.socket?.emit('phone:swingStart', { seq: ++swingSeq.current, tContact: pr.clock!.perfToServer(performance.now() + 140), side })}
          onTouchSwing={(s) => {
            const clock = pr.clock!;
            const { tStartPerf, tContactPerf, ...rest } = s;
            pr.socket?.emit('phone:swing', { ...rest, seq: ++swingSeq.current, tStart: clock.perfToServer(tStartPerf), tContact: clock.perfToServer(tContactPerf) });
          }}
        />
        {!touch && !streaming && !SIMULATED && <SensorPrompt motion={motion} />}
      </div>
    );
  }

  if (room.phase === 'results') return <PhoneResults room={room} slot={slot} isHost={isHost} command={(c) => void command(c)} />;

  // Lobby / setup
  const taken = room.players.filter((p) => p.id !== me.id && p.status === 'approved').map((p) => p.characterId);
  let setupScreen: ReactNode = null;
  switch (step) {
    case 'name':
      setupScreen = (
        <NameStep
          initial={prof.nickname || me.nickname}
          onNext={(n) => {
            saveProf({ nickname: n });
            pr.profile({ nickname: n, lang });
            setStep('character');
          }}
        />
      );
      break;
    case 'character':
      setupScreen = (
        <CharacterStep
          initial={prof.characterId && !taken.includes(prof.characterId) ? prof.characterId : me.characterId}
          taken={taken}
          onBack={() => setStep('name')}
          onNext={(id) => {
            saveProf({ characterId: id });
            pr.profile({ characterId: id });
            setStep('hand');
          }}
        />
      );
      break;
    case 'hand':
      setupScreen = (
        <HandStep
          initial={prof.hand}
          onBack={() => setStep('character')}
          onNext={(h) => {
            saveProf({ hand: h });
            motion.hand = h;
            pr.profile({ hand: h });
            setStep('motion');
          }}
        />
      );
      break;
    case 'motion':
      setupScreen = (
        <MotionStep
          simulated={SIMULATED}
          onMotion={async () => {
            const r = await motion.enable();
            pr.profile({ permission: r === 'insecure' ? 'unsupported' : r, controller: r === 'granted' ? 'motion' : 'none' });
            if (r === 'granted') setStep('calibrate');
            return r;
          }}
          onTouch={() => {
            pr.profile({ controller: 'touch', ready: true });
            setStep('lobby');
          }}
        />
      );
      break;
    case 'calibrate':
      setupScreen = (
        <Calibration
          motion={motion}
          hand={prof.hand}
          reduced={prof.reduced}
          sensitivity={prof.sensitivity}
          onReducedChange={(v) => saveProf({ reduced: v })}
          onDone={(p) => {
            saveProf({ calibration: p });
            motion.setProfile(p, prof.sensitivity, prof.reduced);
            pr.profile({ calibrated: true, ready: true, controller: 'motion', sampleRate: motion.rate, sensitivity: prof.sensitivity, reducedMotion: prof.reduced });
            setStep('lobby');
          }}
        />
      );
      break;
    default:
      break;
  }
  if (setupScreen) {
    // The host must be able to admit a second player at any time, also while still in setup.
    const pendingReq = isHost && room.players.some((p) => p.status === 'pending');
    return (
      <>
        {pendingReq && (
          <div className="sticky top-0 z-30 bg-night-950/95 p-3">
            <Approvals room={room} command={(cmd) => void command(cmd)} />
          </div>
        )}
        {setupScreen}
      </>
    );
  }

  const c = characterById(me.characterId);
  return (
    <div className="mx-auto flex min-h-full w-full max-w-lg flex-col px-5 pt-[max(1.25rem,env(safe-area-inset-top))]" data-testid="phone-lobby">
      <div className="flex items-center gap-3">
        <div className="h-16 w-16 overflow-hidden plate">
          <Portrait c={c} size={64} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate font-display text-3xl font-extrabold uppercase italic leading-none">{me.nickname}</div>
          <div className="text-sm text-night-300">
            {c.name} · {me.controller === 'touch' ? t('touchControls') : t('motion')}
          </div>
        </div>
        {isHost && <div className="bg-lime px-2 font-display text-sm font-bold uppercase italic text-night-950">{t('host')}</div>}
      </div>
      <div className="mt-3 flex gap-2">
        <Button variant={me.ready ? 'secondary' : 'primary'} className="flex-1" onClick={() => pr.profile({ ready: !me.ready })} data-testid="ready-toggle">
          {me.ready ? `✓ ${t('ready')}` : t('imReady')}
        </Button>
        <Button variant="secondary" onClick={() => setStep('character')}>
          ↺
        </Button>
        {me.controller === 'motion' && (
          <Button variant="secondary" onClick={() => setStep('calibrate')}>
            {t('recalibrate')}
          </Button>
        )}
      </div>
      {!touch && !streaming && !SIMULATED && me.controller === 'motion' && <SensorPrompt motion={motion} inline />}
      {isHost ? (
        <HostPanel room={room} me={me.id} command={command} />
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 py-10 text-center">
          <Logo height={40} />
          <div className="font-display text-2xl font-bold uppercase italic text-night-300">{t('waitingForHost')}</div>
          <Approvals room={room} command={(cmd) => void command(cmd)} />
          <Button variant="ghost" onClick={pr.leave}>
            {t('back')}
          </Button>
        </div>
      )}
    </div>
  );
}

function SensorPrompt({ motion, inline }: { motion: MotionController; inline?: boolean }) {
  const { t } = useT();
  return (
    <div className={inline ? 'mt-3' : 'absolute inset-x-5 top-24 z-20'}>
      <Button className="w-full" onClick={() => void motion.enable()}>
        {t('enableMotion')}
      </Button>
    </div>
  );
}

function CodeEntry({ onCode }: { onCode: (c: string) => void }) {
  const { t } = useT();
  const [v, setV] = useState(persist.get<string>('lastCode') ?? '');
  const clean = v
    .toUpperCase()
    .split('')
    .filter((c) => ROOM_CODE_ALPHABET.includes(c))
    .join('')
    .slice(0, 6);
  return (
    <Screen
      title={t('joinTitle')}
      sub={t('enterCode')}
      footer={
        <Button big disabled={!isValidRoomCode(clean)} onClick={() => onCode(clean)} data-testid="code-join">
          {t('join')}
        </Button>
      }
    >
      <div className="mb-8">
        <Logo height={44} />
      </div>
      <input
        className="h-20 w-full bg-night-800 text-center font-display text-5xl font-extrabold uppercase italic tracking-[0.3em] outline-none plate"
        value={clean}
        onChange={(e) => setV(e.target.value)}
        autoCapitalize="characters"
        autoCorrect="off"
        spellCheck={false}
        inputMode="text"
        maxLength={8}
        data-testid="code-input"
        onKeyDown={(e) => {
          if (e.key === 'Enter' && isValidRoomCode(clean)) onCode(clean);
        }}
      />
    </Screen>
  );
}

function ErrorScreen({ error, onRetry }: { error: string; onRetry: () => void }) {
  const { t } = useT();
  const msg = error === 'notFound' ? t('roomNotFound') : error === 'full' ? t('roomFull') : error === 'declined' ? t('declined') : error === 'kicked' ? t('kicked') : error === 'rateLimited' ? t('rateLimited') : error === 'closed' ? t('endSession') : t('roomNotFound');
  return (
    <Screen
      title="Swing Tennis"
      footer={
        <Button big onClick={onRetry}>
          {t('join')}
        </Button>
      }
    >
      <div className="flex flex-1 items-center justify-center text-center text-xl" data-testid="phone-error">
        {msg}
      </div>
    </Screen>
  );
}
