import type { AudioSettings, Lang, MatchEvent } from '@swing/shared';

/**
 * Procedural audio engine. Every sound is synthesised with WebAudio at runtime, so the game ships with no
 * third-party audio files (see docs/ASSET_LICENSES.md). Umpire calls use the browser's speechSynthesis
 * voice when available; the visual call banner always appears regardless.
 *
 * Channels: master > (music, sfx, crowd, commentary). Smart TV browsers block audio until a user gesture,
 * so the TV shows an "Enable sound" prompt that calls unlock().
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private bus: Record<'music' | 'sfx' | 'crowd', GainNode> = {} as never;
  private noise!: AudioBuffer;
  private crowdBed: { src: AudioBufferSourceNode; gain: GainNode; filter: BiquadFilterNode } | null = null;
  private musicTimer: ReturnType<typeof setInterval> | null = null;
  private musicStep = 0;
  private settings: AudioSettings | null = null;
  lang: Lang = 'en';
  muted = false;

  get unlocked(): boolean {
    return !!this.ctx && this.ctx.state === 'running';
  }

  /** Must be called from a user gesture (click / key press). */
  async unlock(): Promise<boolean> {
    try {
      if (!this.ctx) {
        const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) return false;
        this.ctx = new Ctor({ latencyHint: 'interactive' });
        this.master = this.ctx.createGain();
        this.master.connect(this.ctx.destination);
        for (const k of ['music', 'sfx', 'crowd'] as const) {
          this.bus[k] = this.ctx.createGain();
          this.bus[k].connect(this.master);
        }
        this.noise = this.makeNoise(2);
        if (this.settings) this.apply(this.settings);
      }
      if (this.ctx.state !== 'running') await this.ctx.resume();
      // Prime speech synthesis inside the gesture (required on some TV / iOS browsers).
      try {
        if ('speechSynthesis' in window) window.speechSynthesis.getVoices();
      } catch {
        /* ignore */
      }
      return this.ctx.state === 'running';
    } catch {
      return false;
    }
  }

  apply(s: AudioSettings): void {
    this.settings = s;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.muted ? 0 : s.master, t, 0.05);
    this.bus.music.gain.setTargetAtTime(s.musicEnabled ? s.music * 0.5 : 0, t, 0.2);
    this.bus.sfx.gain.setTargetAtTime(s.sfx, t, 0.05);
    this.bus.crowd.gain.setTargetAtTime(s.crowd, t, 0.2);
  }

  private makeNoise(sec: number): AudioBuffer {
    const ctx = this.ctx!;
    const b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * sec), ctx.sampleRate);
    const d = b.getChannelData(0);
    let pink = 0;
    for (let i = 0; i < d.length; i++) {
      const w = Math.random() * 2 - 1;
      pink = pink * 0.97 + w * 0.03;
      d[i] = w * 0.6 + pink * 4;
    }
    return b;
  }

  private burst(opts: { freq: number; q: number; dur: number; gain: number; type?: BiquadFilterType; when?: number; bus?: 'sfx' | 'crowd'; attack?: number }): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = opts.when ?? ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 1;
    const f = ctx.createBiquadFilter();
    f.type = opts.type ?? 'bandpass';
    f.frequency.value = opts.freq;
    f.Q.value = opts.q;
    const g = ctx.createGain();
    const a = opts.attack ?? 0.002;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(opts.gain, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + opts.dur);
    src.connect(f).connect(g).connect(this.bus[opts.bus ?? 'sfx']);
    src.start(t, Math.random() * 1.5);
    src.stop(t + a + opts.dur + 0.05);
  }

  private tone(freq: number, dur: number, gain: number, type: OscillatorType = 'sine', when?: number, bus: 'sfx' | 'music' = 'sfx', glide?: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = when ?? ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (glide) o.frequency.exponentialRampToValueAtTime(glide, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.bus[bus]);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  /** Racket impact: a short "pock" (string bed resonance) plus a click; louder and brighter for harder hits. */
  hit(speedKmh: number, perfect: boolean): void {
    const k = Math.min(1, speedKmh / 180);
    this.tone(420 + k * 260, 0.07, 0.35 + k * 0.35, 'triangle', undefined, 'sfx', 260);
    this.burst({ freq: 2400 + k * 1600, q: 1.2, dur: 0.05, gain: 0.4 + k * 0.4 });
    if (perfect) this.tone(1320, 0.18, 0.12, 'sine', (this.ctx?.currentTime ?? 0) + 0.02);
  }

  bounce(speed: number, court: string): void {
    const k = Math.min(1, speed / 25);
    const freq = court === 'clay' ? 700 : court === 'grass' ? 500 : 1000;
    this.tone(180 + k * 60, 0.06, 0.25 * (0.3 + k), 'sine', undefined, 'sfx', 110);
    this.burst({ freq, q: 0.9, dur: court === 'clay' ? 0.09 : 0.05, gain: 0.25 * (0.3 + k) });
  }

  net(cord: boolean): void {
    this.burst({ freq: cord ? 1800 : 300, q: 0.7, dur: cord ? 0.12 : 0.22, gain: 0.35, type: cord ? 'bandpass' : 'lowpass' });
  }

  whoosh(): void {
    this.burst({ freq: 900, q: 0.6, dur: 0.22, gain: 0.18, attack: 0.08 });
  }

  ui(kind: 'tap' | 'join' | 'ready' | 'error' | 'start'): void {
    const t = this.ctx?.currentTime ?? 0;
    if (kind === 'tap') this.tone(880, 0.06, 0.12, 'sine');
    if (kind === 'join') [660, 880].forEach((f, i) => this.tone(f, 0.12, 0.15, 'sine', t + i * 0.09));
    if (kind === 'ready') [523, 659, 784].forEach((f, i) => this.tone(f, 0.14, 0.14, 'triangle', t + i * 0.07));
    if (kind === 'start') [392, 523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.2, 0.14, 'triangle', t + i * 0.08));
    if (kind === 'error') this.tone(220, 0.25, 0.18, 'sawtooth', t, 'sfx', 150);
  }

  /** Continuous crowd ambience; level rises with excitement. */
  crowd(level: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (!this.crowdBed) {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 700;
      filter.Q.value = 0.5;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(this.bus.crowd);
      src.start();
      this.crowdBed = { src, gain, filter };
    }
    this.crowdBed.gain.gain.setTargetAtTime(0.02 + level * 0.12, ctx.currentTime, 0.4);
  }

  applause(strength: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const n = Math.round(20 + strength * 70);
    const dur = 1.2 + strength * 1.6;
    for (let i = 0; i < n; i++) {
      const when = ctx.currentTime + Math.random() * dur;
      this.burst({ freq: 1500 + Math.random() * 2500, q: 2, dur: 0.03, gain: 0.05 + Math.random() * 0.08 * (0.5 + strength), when, bus: 'crowd' });
    }
    // A cheer swell for big points.
    if (strength > 0.6) this.burst({ freq: 600, q: 0.6, dur: 1.4, gain: 0.25 * strength, attack: 0.25, bus: 'crowd' });
  }

  groan(): void {
    this.burst({ freq: 380, q: 1.2, dur: 0.9, gain: 0.18, attack: 0.15, bus: 'crowd' });
  }

  /** Simple generative lounge loop for menus (original, procedurally composed). */
  startMusic(): void {
    if (!this.ctx || this.musicTimer) return;
    const chords = [
      [220, 277.2, 329.6, 415.3],
      [196, 246.9, 293.7, 370],
      [174.6, 220, 261.6, 329.6],
      [196, 246.9, 293.7, 392],
    ];
    const beat = 0.42;
    this.musicTimer = setInterval(() => {
      const ctx = this.ctx;
      if (!ctx) return;
      const step = this.musicStep++;
      const chord = chords[Math.floor(step / 8) % chords.length]!;
      const t = ctx.currentTime + 0.05;
      if (step % 8 === 0) chord.forEach((f) => this.tone(f, beat * 7.5, 0.035, 'triangle', t, 'music'));
      const arp = chord[[0, 2, 1, 3, 2, 1, 3, 2][step % 8]!]! * 2;
      this.tone(arp, beat * 0.9, 0.04, 'sine', t, 'music');
      if (step % 2 === 0) this.tone(chord[0]! / 2, beat * 1.6, 0.06, 'sine', t, 'music');
    }, beat * 1000);
  }

  stopMusic(): void {
    if (this.musicTimer) clearInterval(this.musicTimer);
    this.musicTimer = null;
  }

  /** Umpire voice. Uses speechSynthesis (no cloud TTS, no credits). */
  say(text: string, lang: Lang = this.lang): void {
    const s = this.settings;
    if (!s || !s.commentaryEnabled || this.muted || !text) return;
    try {
      if (!('speechSynthesis' in window)) return;
      const u = new SpeechSynthesisUtterance(text);
      u.lang = lang === 'sl' ? 'sl-SI' : this.lang === 'it' ? 'it-IT' : 'en-GB';
      const voice = window.speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith(u.lang.slice(0, 2)));
      if (voice) u.voice = voice;
      u.rate = 0.95;
      u.pitch = 0.9;
      u.volume = Math.min(1, s.master * s.commentary);
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
    } catch {
      /* speech not available on this TV */
    }
  }

  /** Map match events to sounds. Bounces/net come from local prediction when available (onlyLocal=true). */
  onEvents(ev: MatchEvent[], court: string, opts: { skipPhysics?: boolean } = {}): void {
    for (const e of ev) {
      if (e.type === 'hit') this.hit(e.speedKmh, e.timing === 'perfect');
      else if (e.type === 'whiff') this.whoosh();
      else if (e.type === 'bounce' && !opts.skipPhysics) this.bounce(e.speed, court);
      else if (e.type === 'net' && !opts.skipPhysics) this.net(e.cord);
      else if (e.type === 'point') {
        const big = e.reason === 'ace' || e.reason === 'winner' || e.rally > 8;
        if (e.reason === 'doubleFault' || e.reason === 'net') this.groan();
        this.applause(big ? 0.9 : 0.45);
      } else if (e.type === 'matchEnd') this.applause(1);
      else if (e.type === 'call') this.say(e.text);
    }
  }

  dispose(): void {
    this.stopMusic();
    void this.ctx?.close();
    this.ctx = null;
  }
}

export const audio = new AudioEngine();
