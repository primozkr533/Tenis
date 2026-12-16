import { useEffect, useRef, useState } from 'react';
import { motionSupport, type GestureKind, type MotionSample, type ProcessedSample, type SwingDetection } from '@swing/motion-engine';
import { MotionController } from '../phone/motion';
import { Button } from '../ui/Button';

const params = new URLSearchParams(location.search);

/**
 * Motion diagnostics (/dev/motion): live sensor graphs, sample rate, detected swings with all classified
 * parameters, rejection reasons, and an OPT-IN local recording that never leaves the phone unless the user
 * downloads it. Use it on a physical phone to tune and to collect fixtures.
 */
export function MotionLab() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const mc = useRef<MotionController | null>(null);
  const hist = useRef<ProcessedSample[]>([]);
  const [status, setStatus] = useState('not started');
  const [swings, setSwings] = useState<SwingDetection[]>([]);
  const [rejects, setRejects] = useState<string[]>([]);
  const [rate, setRate] = useState(0);
  const [consent, setConsent] = useState(false);
  const [recording, setRecording] = useState(false);
  const rec = useRef<MotionSample[]>([]);
  const [recCount, setRecCount] = useState(0);
  const [sens, setSens] = useState(1);
  const [lag, setLag] = useState<number | null>(null);

  if (!mc.current) {
    mc.current = new MotionController();
    if (params.has('sim')) mc.current.enableSimulation();
  }
  const m = mc.current;

  useEffect(() => {
    m.engine.onSample = (s) => {
      hist.current.push(s);
      if (hist.current.length > 400) hist.current.shift();
    };
    const off = m.on((e) => {
      if (e.type === 'swing') {
        setSwings((l) => [e.swing, ...l].slice(0, 12));
        // Detection latency: time from the contact (peak) sample to the moment the swing is emitted.
        setLag(performance.now() - e.swing.tContact);
      } else if (e.type === 'reject') setRejects((l) => [`${e.reason} (peak ${e.peak.toFixed(1)} rad/s)`, ...l].slice(0, 8));
      else if (e.type === 'shake') setRejects((l) => ['shake detected', ...l].slice(0, 8));
    });
    // Recording taps into the stream only while the user has explicitly started it.
    m.route((s) => {
      m.engine.push(s);
      if (recRef.current) {
        rec.current.push(s);
        if (rec.current.length % 50 === 0) setRecCount(rec.current.length);
      }
    });
    const id = setInterval(() => setRate(m.rate), 500);
    let raf = 0;
    const draw = () => {
      drawGraph(canvas.current, hist.current, m.engine.startThreshold);
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => {
      off();
      clearInterval(id);
      cancelAnimationFrame(raf);
      m.dispose();
    };
  }, [m]);

  const recRef = useRef(false);
  recRef.current = recording;

  const sup = motionSupport();
  const download = () => {
    const blob = new Blob([JSON.stringify({ ua: navigator.userAgent, samples: rec.current })], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `swing-motion-${Date.now()}.json`;
    a.click();
  };

  return (
    <div className="min-h-full bg-night-950 p-4 text-chalk" data-testid="motion-lab">
      <h1 className="font-display text-3xl font-extrabold uppercase italic">Motion diagnostics</h1>
      <div className="mt-1 text-sm text-night-300">
        secure: {String(sup.secure)} · DeviceMotion: {String(sup.motion)} · needs permission: {String(sup.needsPermission)} · status: {status}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button onClick={() => void m.enable().then((r) => setStatus(r))}>Enable sensors</Button>
        {(['forehand', 'backhand', 'serve', 'topspin', 'slice', 'lob', 'drop', 'smash'] as GestureKind[]).map((g) => (
          <Button key={g} variant="secondary" onClick={() => m.simulateGesture(g)}>
            sim {g}
          </Button>
        ))}
      </div>
      <canvas ref={canvas} width={800} height={260} className="mt-3 h-[260px] w-full bg-night-900" />
      <div className="mt-1 text-xs text-night-400">
        <span className="text-lime">■ |ω| rad/s</span> · <span className="text-[#7ee0ff]">■ yaw rate</span> · <span className="text-[#ff8a2b]">■ linear acc m/s²</span> · dashed = start threshold
      </div>
      <div className="mt-3 grid gap-4 md:grid-cols-2">
        <div>
          <div className="text-sm">
            sample rate: <b>{rate} Hz</b> · detection delay after contact: <b>{lag === null ? '–' : `${lag.toFixed(0)} ms`}</b>
          </div>
          <label className="mt-2 flex items-center gap-2 text-sm">
            sensitivity
            <input
              type="range"
              min={0.5}
              max={1.5}
              step={0.05}
              value={sens}
              onChange={(e) => {
                const v = Number(e.target.value);
                setSens(v);
                m.engine.config = { ...m.engine.config, sensitivity: v };
              }}
            />
            {sens.toFixed(2)}
          </label>
          <div className="mt-3 font-display text-lg font-bold uppercase italic">Detected swings</div>
          <table className="w-full text-xs tabular">
            <thead className="text-night-400">
              <tr>
                <th className="text-left">side</th>
                <th>power</th>
                <th>lift</th>
                <th>aim</th>
                <th>soft</th>
                <th>conf</th>
                <th>peak ω</th>
                <th>ms</th>
              </tr>
            </thead>
            <tbody>
              {swings.map((s) => (
                <tr key={s.seq}>
                  <td>{s.side}</td>
                  <td className="text-center">{s.power.toFixed(2)}</td>
                  <td className="text-center">{s.lift.toFixed(2)}</td>
                  <td className="text-center">{s.aim.toFixed(2)}</td>
                  <td className="text-center">{s.softness.toFixed(2)}</td>
                  <td className="text-center">{s.confidence.toFixed(2)}</td>
                  <td className="text-center">{s.peakOmega.toFixed(1)}</td>
                  <td className="text-center">{s.durationMs.toFixed(0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-3 font-display text-lg font-bold uppercase italic">Rejected</div>
          <ul className="text-xs text-night-300">
            {rejects.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
        </div>
        <div className="bg-night-900 p-3 text-sm">
          <div className="font-display text-lg font-bold uppercase italic">Optional recording</div>
          <p className="mt-1 text-night-300">Raw motion samples are never stored or uploaded by the game. Here you can record them locally to help tune the motion engine. The file stays on this device unless you download and share it yourself.</p>
          <label className="mt-2 flex items-center gap-2">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />I agree to record motion samples on this device
          </label>
          <div className="mt-2 flex gap-2">
            <Button disabled={!consent} onClick={() => setRecording((r) => !r)}>
              {recording ? 'Stop' : 'Record'}
            </Button>
            <Button variant="secondary" disabled={!recCount} onClick={download}>
              Download ({recCount})
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                rec.current = [];
                setRecCount(0);
              }}
            >
              Discard
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function drawGraph(c: HTMLCanvasElement | null, h: ProcessedSample[], thr: number): void {
  if (!c) return;
  const ctx = c.getContext('2d')!;
  const W = c.width;
  const H = c.height;
  ctx.clearRect(0, 0, W, H);
  ctx.strokeStyle = '#18265e';
  for (let y = 0; y <= 4; y++) {
    ctx.beginPath();
    ctx.moveTo(0, (y * H) / 4);
    ctx.lineTo(W, (y * H) / 4);
    ctx.stroke();
  }
  if (h.length < 2) return;
  const t1 = h[h.length - 1]!.t;
  const t0 = t1 - 4000;
  const X = (t: number) => ((t - t0) / 4000) * W;
  const Y = (v: number, max: number) => H / 2 - (v / max) * (H / 2);
  const line = (get: (s: ProcessedSample) => number, color: string, max: number) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    h.forEach((s, i) => (i ? ctx.lineTo(X(s.t), Y(get(s), max)) : ctx.moveTo(X(s.t), Y(get(s), max))));
    ctx.stroke();
  };
  ctx.setLineDash([6, 6]);
  ctx.strokeStyle = '#c6ff3d88';
  ctx.beginPath();
  ctx.moveTo(0, Y(thr, 20));
  ctx.lineTo(W, Y(thr, 20));
  ctx.stroke();
  ctx.setLineDash([]);
  line((s) => s.omega, '#c6ff3d', 20);
  line((s) => s.yawRate, '#7ee0ff', 20);
  line((s) => s.accLin, '#ff8a2b', 40);
}
