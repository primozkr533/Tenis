import { useEffect, useRef, useState } from 'react';
import { COURTS, DEFAULT_SETTINGS, type CameraPreset, type CourtId, type GameMode, type MatchEvent, type SwingSide } from '@swing/shared';
import { MatchSim } from '@swing/game-engine';
import { Stage } from '../game3d/stage';
import { LocalSource } from '../game3d/world';
import { audio } from '../audio/engine';
import { MotionController } from '../phone/motion';
import type { Layout } from '../game3d/renderer';

type Who = 'cpu' | 'keyboard' | 'motion';

const params = new URLSearchParams(location.search);

/**
 * Developer demo (no phones needed): CPU vs CPU, keyboard play, simulated-motion play through the real
 * motion engine, split-screen and camera tests. Open /dev. Keys: J forehand, K backhand, Space serve/overhead,
 * arrows aim/lift, P pause, 1-4 camera presets, V layout.
 */
export function DevDemo() {
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage | null>(null);
  const src = useRef<LocalSource | null>(null);
  const [court, setCourt] = useState<CourtId>((params.get('court') as CourtId) ?? 'hard');
  const [mode, setMode] = useState<GameMode>((params.get('mode') as GameMode) ?? 'quick');
  const [p0, setP0] = useState<Who>((params.get('p0') as Who) ?? 'cpu');
  const [layout, setLayout] = useState<Layout['kind']>((params.get('layout') as Layout['kind']) ?? 'single');
  const [preset, setPreset] = useState<CameraPreset>('standard');
  const [level, setLevel] = useState(3);
  const [speed, setSpeed] = useState(1);
  const [paused, setPaused] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [hud, setHud] = useState('');
  const [seed, setSeed] = useState(Number(params.get('seed') ?? 7));
  const aim = useRef({ aim: 0, lift: 0.3 });
  const motion = useRef<MotionController | null>(null);

  useEffect(() => {
    if (!host.current) return;
    const st = new Stage(host.current, params.get('quality'));
    stage.current = st;
    (window as unknown as { __stage?: Stage }).__stage = st;
    let last = 0;
    st.onFrame = (fs) => {
      const now = performance.now();
      if (!fs || now - last < 150) return;
      last = now;
      const s = fs.score;
      setHud(`${fs.phase} · games ${s.games.join('-')} · points ${s.points.join('-')} · fps ${st.fps} · ${st.info.quality}`);
    };
    if (!params.has('manual')) st.start();
    return () => st.dispose();
  }, []);

  // (Re)build the local match whenever the setup changes.
  useEffect(() => {
    const st = stage.current;
    if (!st) return;
    const settings = { ...DEFAULT_SETTINGS, mode, court, aiDifficulty: level as 1 | 2 | 3 | 4 | 5, playerMode: layout === 'split' ? ('versus' as const) : ('single' as const), cinematics: false, camera: preset };
    const sim = new MatchSim({
      settings,
      slots: [
        { kind: p0 === 'cpu' ? 'ai' : 'human', hand: 'right', characterId: 'marco' },
        { kind: mode === 'practice' ? 'machine' : 'ai', hand: 'left', characterId: 'amara' },
      ],
      seed,
      skipIntro: true,
    });
    const ls = new LocalSource(sim);
    ls.timeScale = speed;
    ls.onEvents = (ev: MatchEvent[]) => {
      st.renderer.onEvents(ev, sim.now);
      audio.onEvents(ev, court);
      const lines = ev.filter((e) => e.type === 'hit' || e.type === 'point' || e.type === 'call' || e.type === 'whiff').map(describe);
      if (lines.length) setLog((l) => [...lines.reverse(), ...l].slice(0, 14));
    };
    src.current = ls;
    st.setSource(ls);
    st.renderer.setCourt(court);
    st.renderer.setCharacters(['marco', 'amara'], ['right', 'left']);
    st.renderer.preset = preset;
    st.renderer.layout = layout === 'split' ? { kind: 'split' } : layout === 'broadcast' ? { kind: 'broadcast' } : { kind: 'single', player: 0 };
    (window as unknown as { __sim?: MatchSim }).__sim = sim;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [court, mode, p0, level, layout, seed]);

  useEffect(() => {
    if (src.current) src.current.timeScale = speed;
  }, [speed]);
  useEffect(() => {
    if (src.current) src.current.paused = paused;
  }, [paused]);
  useEffect(() => {
    if (stage.current) stage.current.renderer.preset = preset;
  }, [preset]);

  // Simulated motion: synthetic gestures go through the real MotionEngine, then into the simulation.
  useEffect(() => {
    if (p0 !== 'motion') return;
    const m = new MotionController();
    m.enableSimulation();
    motion.current = m;
    const off = m.on((e) => {
      const sim = src.current?.sim;
      if (!sim) return;
      const toSim = (perf: number) => sim.now + (perf - performance.now()) * (src.current?.timeScale ?? 1);
      if (e.type === 'start') sim.swingStart(0, toSim(e.predictedContact));
      if (e.type === 'swing') {
        const s = e.swing;
        sim.swing(0, { seq: s.seq, tStart: toSim(s.tStart), tContact: toSim(s.tContact), side: s.side, power: s.power, lift: s.lift, aim: s.aim, softness: s.softness, confidence: s.confidence, source: 'replay' });
        setLog((l) => [`motion: ${s.side} power ${s.power.toFixed(2)} lift ${s.lift.toFixed(2)} conf ${s.confidence.toFixed(2)}`, ...l].slice(0, 14));
      }
    });
    return () => {
      off();
      m.dispose();
      motion.current = null;
    };
  }, [p0]);

  // Keyboard controls.
  useEffect(() => {
    const swing = (side: SwingSide) => {
      const sim = src.current?.sim;
      if (!sim) return;
      if (p0 === 'motion') {
        const prep = sim.snapshot().players[0].prep;
        const s = side === 'overhead' ? 'serve' : side === 'backhand' ? 'backhand' : 'forehand';
        // Aim the synthetic gesture so that its peak lands on the planned contact time (if known).
        const contactAt = prep ? performance.now() + Math.max(120, (prep.tc - sim.now) / (src.current?.timeScale ?? 1)) : undefined;
        motion.current?.simulateGesture(s, contactAt);
        return;
      }
      sim.swing(0, { seq: Math.floor(Math.random() * 1e9), tStart: sim.now - 200, tContact: sim.now, side, power: 0.75, lift: aim.current.lift, aim: aim.current.aim, softness: 0, confidence: 1, source: 'keyboard' });
    };
    const down = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.key === 'j' || e.key === 'J') swing('forehand');
      else if (e.key === 'k' || e.key === 'K') swing('backhand');
      else if (e.key === ' ') {
        e.preventDefault();
        swing('overhead');
      } else if (e.key === 'ArrowLeft') aim.current.aim = Math.max(-1, aim.current.aim - 0.5);
      else if (e.key === 'ArrowRight') aim.current.aim = Math.min(1, aim.current.aim + 0.5);
      else if (e.key === 'ArrowUp') aim.current.lift = Math.min(1, aim.current.lift + 0.3);
      else if (e.key === 'ArrowDown') aim.current.lift = Math.max(-1, aim.current.lift - 0.3);
      else if (e.key === 'p' || e.key === 'P') setPaused((p) => !p);
      else if (e.key >= '1' && e.key <= '4') setPreset((['standard', 'high', 'close', 'beginner'] as CameraPreset[])[Number(e.key) - 1]!);
      else if (e.key === 'v' || e.key === 'V') setLayout((l) => (l === 'single' ? 'split' : l === 'split' ? 'broadcast' : 'single'));
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, [p0]);

  const sel = 'h-9 bg-night-800 px-2 text-sm text-chalk';
  return (
    <div className="fixed inset-0 bg-night-950 text-chalk" data-testid="dev-demo">
      <div ref={host} className="absolute inset-0" />
      <div className="absolute left-2 top-2 flex max-w-[calc(100vw-1rem)] flex-wrap items-center gap-2 bg-night-950/85 p-2 text-sm">
        <b className="font-display text-lg italic">DEV DEMO</b>
        <select className={sel} value={p0} onChange={(e) => setP0(e.target.value as Who)} aria-label="player 1">
          <option value="cpu">CPU vs CPU</option>
          <option value="keyboard">Keyboard vs CPU</option>
          <option value="motion">Simulated motion vs CPU</option>
        </select>
        <select className={sel} value={mode} onChange={(e) => setMode(e.target.value as GameMode)} aria-label="mode">
          {(['quick', 'standard', 'full', 'tiebreak', 'arcade', 'rally', 'practice'] as GameMode[]).map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
        <select className={sel} value={court} onChange={(e) => setCourt(e.target.value as CourtId)} aria-label="court">
          {COURTS.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select className={sel} value={layout} onChange={(e) => setLayout(e.target.value as Layout['kind'])} aria-label="layout">
          <option value="single">single (behind player)</option>
          <option value="split">split-screen</option>
          <option value="broadcast">broadcast</option>
        </select>
        <select className={sel} value={preset} onChange={(e) => setPreset(e.target.value as CameraPreset)} aria-label="camera">
          {(['standard', 'high', 'close', 'beginner'] as CameraPreset[]).map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <label className="flex items-center gap-1">
          AI
          <input type="range" min={1} max={5} value={level} onChange={(e) => setLevel(Number(e.target.value))} />
          {level}
        </label>
        <label className="flex items-center gap-1">
          speed
          <input type="range" min={0.25} max={4} step={0.25} value={speed} onChange={(e) => setSpeed(Number(e.target.value))} />
          {speed}×
        </label>
        <button className="h-9 bg-night-700 px-3" onClick={() => setPaused((p) => !p)}>
          {paused ? 'resume' : 'pause'}
        </button>
        <button className="h-9 bg-night-700 px-3" onClick={() => setSeed((s) => s + 1)}>
          new seed
        </button>
        <button className="h-9 bg-night-700 px-3" onClick={() => void audio.unlock()}>
          sound
        </button>
      </div>
      <div className="absolute bottom-2 left-2 max-w-[48vw] bg-night-950/80 p-2 font-mono text-xs leading-snug" data-testid="dev-hud">
        <div className="text-lime">{hud}</div>
        {log.map((l, i) => (
          <div key={i} className="truncate text-night-300">
            {l}
          </div>
        ))}
        <div className="mt-1 text-night-400">J forehand · K backhand · Space serve/smash · arrows aim/lift · P pause · 1-4 camera · V layout</div>
      </div>
    </div>
  );
}

function describe(e: MatchEvent): string {
  switch (e.type) {
    case 'hit':
      return `P${e.player + 1} ${e.stroke}/${e.spin} ${e.timing} ${Math.round(e.speedKmh)} km/h`;
    case 'whiff':
      return `P${e.player + 1} whiff (${e.timing})`;
    case 'point':
      return `point → P${e.winner + 1} (${e.reason}, rally ${e.rally})`;
    case 'call':
      return `umpire: ${e.text}`;
    default:
      return e.type;
  }
}
