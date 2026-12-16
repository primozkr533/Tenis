import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { characterById, type CallKind, type CourtSide, type MatchEvent, type PublicPlayer, type PublicRoomState, type ScoreView, type TimingGrade } from '@swing/shared';
import { Stage } from '../game3d/stage';
import { NetSource, type FrameState } from '../game3d/world';
import { createExhibition } from '../game3d/warmup';
import { audio } from '../audio/engine';
import { useT, type MsgKey } from '../i18n';
import { useTvRoom } from './useTvRoom';
import { Lobby } from './Lobby';
import { Scoreboard, CallBanner, HitPopup, PauseOverlay, IntroCard, ServeHint, PracticeCounter } from './Hud';
import { Results } from './Results';
import { SoundGate } from './SoundGate';

export interface SlotView {
  name: string;
  characterId: string;
  color: string;
  human: boolean;
  playerId: string | null;
}

interface Popup {
  id: number;
  player: 0 | 1;
  grade: TimingGrade | 'miss';
  speed: number | null;
  at: number;
}

interface Banner {
  id: number;
  text: string;
  tone: 'neutral' | 'good' | 'bad' | 'big';
}

const CALL_KEYS: Partial<Record<CallKind, MsgKey>> = {
  fault: 'fault', doubleFault: 'doubleFault', let: 'let', out: 'out', ace: 'ace', game: 'game', set: 'set',
  gameSetMatch: 'gameSetMatch', deuce: 'deuce', advantage: 'advantage', changeEnds: 'changeOfEnds', tiebreak: 'tiebreak',
  matchPoint: 'matchPoint', setPoint: 'setPoint', breakPoint: 'breakPoint',
};

const params = new URLSearchParams(location.search);

export function TvApp() {
  const { t, lang } = useT();
  const hostRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Stage | null>(null);
  const netRef = useRef<NetSource | null>(null);
  const [score, setScore] = useState<ScoreView | null>(null);
  const [phase, setPhase] = useState<FrameState['phase'] | null>(null);
  const [popups, setPopups] = useState<Popup[]>([]);
  const [banner, setBanner] = useState<Banner | null>(null);
  const [serveHint, setServeHint] = useState<{ player: 0 | 1; second: boolean } | null>(null);
  const [practice, setPractice] = useState<{ good: number; total: number } | null>(null);
  const [debug, setDebug] = useState(params.has('debug'));
  const [soundReady, setSoundReady] = useState(false);
  const [motionPulse, setMotionPulse] = useState<Record<string, number>>({});
  const roomRef = useRef<PublicRoomState | null>(null);
  const seq = useRef(0);

  const say = useCallback(
    (e: Extract<MatchEvent, { type: 'call' }>) => {
      const key = CALL_KEYS[e.call];
      // Score calls ("Fifteen-love") stay in the traditional English umpire language.
      if (key && lang !== 'en') audio.say(t(key), lang);
      else audio.say(e.text, 'en');
    },
    [lang, t],
  );

  const handleEvents = useCallback(
    (ev: MatchEvent[]) => {
      const room = roomRef.current;
      const st = stageRef.current;
      if (!room || !st) return;
      st.renderer.onEvents(ev, netRef.current?.simNow() ?? 0);
      audio.onEvents(ev, room.settings.court, { skipPhysics: true });
      const humans = (room.matchSlots ?? []).map((s) => s.kind === 'human');
      // Lightweight counters for automated end-to-end tests and the diagnostics overlay.
      const w = window as unknown as { __tv?: { hits: number[]; whiffs: number[]; points: number; calls: string[] } };
      w.__tv ??= { hits: [0, 0], whiffs: [0, 0], points: 0, calls: [] };
      for (const e of ev) {
        if (e.type === 'hit') w.__tv.hits[e.player]!++;
        if (e.type === 'whiff') w.__tv.whiffs[e.player]!++;
        if (e.type === 'point') w.__tv.points++;
        if (e.type === 'call') w.__tv.calls.push(e.call);
      }
      for (const e of ev) {
        if (e.type === 'hit' && humans[e.player]) {
          const p: Popup = { id: ++seq.current, player: e.player, grade: e.timing, speed: room.settings.showSpeed && e.stroke !== 'volley' ? e.speedKmh : null, at: Date.now() };
          setPopups((ps) => [...ps.filter((x) => Date.now() - x.at < 1400), p]);
          setServeHint(null);
        } else if (e.type === 'whiff' && humans[e.player]) {
          setPopups((ps) => [...ps, { id: ++seq.current, player: e.player, grade: e.timing, speed: null, at: Date.now() }]);
        } else if (e.type === 'call') {
          say(e);
          const key = CALL_KEYS[e.call];
          const tone: Banner['tone'] = e.call === 'ace' || e.call === 'gameSetMatch' || e.call === 'set' ? 'big' : e.call === 'fault' || e.call === 'doubleFault' || e.call === 'out' ? 'bad' : 'neutral';
          if (e.call !== 'score' && e.call !== 'quietPlease') setBanner({ id: ++seq.current, text: key ? t(key) : e.text, tone });
          else setBanner({ id: ++seq.current, text: e.text, tone: 'neutral' });
        } else if (e.type === 'serveReady') {
          if (humans[e.player]) setServeHint({ player: e.player, second: e.second });
        } else if (e.type === 'practice') {
          setPractice({ good: e.good, total: e.total });
        }
      }
    },
    [say, t],
  );

  const conn = useTvRoom({
    onSnapshot: (s) => netRef.current?.pushSnapshot(s),
    onEvents: (e) => {
      netRef.current?.pushEvents(e);
      handleEvents(e);
    },
    onMotion: (d) => setMotionPulse((m) => ({ ...m, [d.playerId]: d.magnitude })),
  });
  const room = conn.room;
  roomRef.current = room;

  // Create the stage once.
  useEffect(() => {
    if (!hostRef.current) return;
    const st = new Stage(hostRef.current, params.get('quality'));
    stageRef.current = st;
    (window as unknown as { __stage?: Stage }).__stage = st;
    let lastUi = 0;
    st.onFrame = (fs) => {
      const now = performance.now();
      if (fs && now - lastUi > 120) {
        lastUi = now;
        setScore((prev) => (prev && JSON.stringify(prev) === JSON.stringify(fs.score) ? prev : fs.score));
        setPhase(fs.phase);
      }
    };
    if (!params.has('manual')) st.start();
    return () => {
      st.dispose();
      stageRef.current = null;
    };
  }, []);

  // Audio settings follow the host's settings.
  useEffect(() => {
    if (room) audio.apply(room.settings.audio);
    audio.lang = lang;
  }, [room?.settings.audio, lang, room]);

  const phaseKey = room ? `${room.phase}:${room.matchSlots?.map((s) => s.characterId).join(',') ?? ''}` : 'none';
  const lobbyPlayers = useMemo(() => (room ? room.players.filter((p) => p.status === 'approved') : []), [room]);
  const showcaseKey = lobbyPlayers.map((p) => `${p.characterId}:${p.hand}`).join('|');

  // Switch what the stage shows when the room phase changes.
  useEffect(() => {
    const st = stageRef.current;
    if (!st || !room) return;
    const r = st.renderer;
    if (room.phase === 'match' && room.matchSlots) {
      const ms = room.matchSlots;
      if (!netRef.current) {
        const ns = new NetSource(() => conn.clock.now(), room.settings.court);
        ns.onLocalPhysics = (e) => {
          if (e.type === 'bounce') audio.bounce(Math.hypot(e.vIn.x, e.vIn.y, e.vIn.z), room.settings.court);
          else if (e.type === 'net') audio.net(e.cord);
        };
        netRef.current = ns;
        st.setSource(ns);
        setPractice(null);
        if (room.settings.cinematics) r.playIntro(3400);
        audio.stopMusic();
        audio.ui('start');
      }
      r.setCourt(room.settings.court);
      r.setCharacters([ms[0]!.characterId, ms[1]!.characterId], [ms[0]!.hand, ms[1]!.hand]);
      r.preset = room.settings.camera;
      r.showMarker = room.settings.showBounceMarker;
      r.ballTrail = room.settings.ballTrail;
      r.layout = room.settings.playerMode === 'versus' && ms[1]!.kind === 'human' ? { kind: 'split' } : { kind: 'single', player: 0 };
    } else if (room.phase === 'results') {
      r.layout = { kind: 'broadcast' };
    } else {
      // Lobby
      netRef.current = null;
      r.setCourt(room.settings.court);
      if (lobbyPlayers.length) {
        const a = lobbyPlayers[0]!;
        const b = lobbyPlayers[1];
        r.setCharacters([a.characterId, b?.characterId ?? a.characterId], [a.hand, b?.hand ?? 'right']);
        r.layout = { kind: 'showcase', count: b ? 2 : 1 };
        r.showcaseShift = 1.45; // camera looks toward +z, so +x moves the characters to the right of the screen
        st.setSource(null);
      } else {
        const ex = createExhibition({ court: room.settings.court });
        const slots = ex.sim.config.slots;
        r.setCharacters([slots[0].characterId, slots[1].characterId], [slots[0].hand, slots[1].hand]);
        r.layout = { kind: 'broadcast' };
        ex.onEvents = (e) => r.onEvents(e, ex.sim.now);
        st.setSource(ex);
      }
      setScore(null);
      if (soundReady) audio.startMusic();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phaseKey, room?.settings.court, room?.settings.camera, room?.settings.playerMode, room?.settings.showBounceMarker, room?.settings.ballTrail, showcaseKey, soundReady]);

  // Pause handling (synchronised: simulation time freezes on the server; the TV freezes its prediction).
  useEffect(() => {
    netRef.current?.setPaused(!!room?.paused);
  }, [room?.paused]);

  // Crowd ambience rises in tight moments.
  useEffect(() => {
    if (!soundReady) return;
    audio.crowd(score?.pressure ? 0.8 : room?.phase === 'match' ? 0.35 : 0.15);
  }, [score?.pressure, room?.phase, soundReady]);

  // Keyboard: D toggles diagnostics, Enter/OK on the remote skips the intro is host-only, so no TV shortcuts here.
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'd' || e.key === 'D') setDebug((d) => !d);
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  useEffect(() => {
    if (!banner) return;
    const id = setTimeout(() => setBanner((b) => (b?.id === banner.id ? null : b)), banner.tone === 'big' ? 2600 : 1700);
    return () => clearTimeout(id);
  }, [banner]);

  useEffect(() => {
    if (!popups.length) return;
    const id = setTimeout(() => setPopups((ps) => ps.filter((x) => Date.now() - x.at < 1400)), 1500);
    return () => clearTimeout(id);
  }, [popups]);

  const slots: [SlotView, SlotView] | null = useMemo(() => {
    if (!room?.matchSlots) return null;
    return room.matchSlots.map((s, i): SlotView => {
      const p = room.players.find((x) => x.id === s.playerId);
      const name = p?.nickname ?? (s.kind === 'machine' ? t('practice') : `${t('computer')} · ${t(`diff_${room.settings.aiDifficulty}` as MsgKey)}`);
      return { name, characterId: s.characterId, color: i === 0 ? 'var(--color-p1)' : 'var(--color-p2)', human: s.kind === 'human', playerId: s.playerId };
    }) as [SlotView, SlotView];
  }, [room, t]);

  const split = room?.phase === 'match' && room.settings.playerMode === 'versus';
  const inMatch = room?.phase === 'match';
  const disconnectedName = room?.pauseReason === 'disconnect' ? room.players.find((p) => !p.connected && room.matchSlots?.some((s) => s.playerId === p.id))?.nickname : undefined;

  return (
    <div className="tv-root fixed inset-0 overflow-hidden bg-night-950 text-chalk" data-testid="tv">
      <div ref={hostRef} className="absolute inset-0" />
      {room && room.phase === 'lobby' && <Lobby room={room} motion={motionPulse} />}
      {inMatch && slots && score && (
        <>
          {phase !== 'intro' && <Scoreboard score={score} slots={slots} mode={room.settings.mode} />}
          {phase === 'intro' && <IntroCard slots={slots} court={room.settings.court} mode={room.settings.mode} />}
          {room.settings.mode === 'practice' && practice && <PracticeCounter good={practice.good} total={practice.total} />}
          {serveHint && <ServeHint player={serveHint.player} split={!!split} second={serveHint.second} />}
          {popups.map((p) => (
            <HitPopup key={p.id} grade={p.grade} speed={p.speed} side={split ? (p.player === 0 ? 'left' : 'right') : 'center'} />
          ))}
          {banner && <CallBanner key={banner.id} text={banner.text} tone={banner.tone} />}
          {split && <div className="pointer-events-none absolute inset-y-0 left-1/2 w-[0.3em] cx bg-night-950" />}
          {split && (
            <>
              <SideTag side="left" slot={slots[0]} end={score.ends[0]} />
              <SideTag side="right" slot={slots[1]} end={score.ends[1]} />
            </>
          )}
        </>
      )}
      {room?.paused && inMatch && <PauseOverlay resumeAt={room.resumeAt} now={() => conn.clock.now()} reason={room.pauseReason} who={disconnectedName} />}
      {room?.phase === 'results' && <Results room={room} />}
      {!conn.connected && <ConnectionLost />}
      {!soundReady && <SoundGate onDone={() => setSoundReady(true)} />}
      {debug && <Debug stage={stageRef.current} conn={conn} net={netRef.current} />}
    </div>
  );
}

function SideTag({ side, slot, end }: { side: 'left' | 'right'; slot: SlotView; end: CourtSide }) {
  void end;
  return (
    <div className={`absolute bottom-[4vh] ${side === 'left' ? 'left-[3vw]' : 'right-[3vw]'} flex items-center gap-[0.6em]`}>
      <div className="h-[1.6em] w-[0.5em]" style={{ background: slot.color }} />
      <div className="font-display text-[1.6em] font-bold uppercase italic drop-shadow">{slot.name}</div>
    </div>
  );
}

function ConnectionLost() {
  const { t } = useT();
  return (
    <div className="absolute left-1/2 top-[4vh] cx bg-danger px-[1.2em] py-[0.4em] font-display text-[1.4em] font-bold uppercase italic plate">
      {t('connection')} …
    </div>
  );
}

function Debug({ stage, conn, net }: { stage: Stage | null; conn: { clock: { rtt: number; offset: number } }; net: NetSource | null }) {
  const [, force] = useState(0);
  useEffect(() => {
    const id = setInterval(() => force((x) => x + 1), 500);
    return () => clearInterval(id);
  }, []);
  return (
    <div className="absolute right-[1vw] top-[1vh] bg-black/70 p-[0.6em] font-mono text-[0.8em] leading-snug" data-testid="tv-debug">
      <div>quality: {stage?.info.quality} ({stage?.info.reason})</div>
      <div>tv browser: {stage?.info.tvBrowser ?? 'no'}</div>
      <div>fps: {stage?.fps} · frame {stage?.renderer.frameMs.toFixed(1)} ms</div>
      <div>rtt: {conn.clock.rtt.toFixed(0)} ms · offset {conn.clock.offset.toFixed(0)} ms</div>
      <div>ball corrections: {net?.corrections ?? 0}</div>
    </div>
  );
}

export function slotName(p: PublicPlayer | undefined, fallback: string): string {
  return p?.nickname || fallback;
}

export const charName = (id: string) => characterById(id).name;
