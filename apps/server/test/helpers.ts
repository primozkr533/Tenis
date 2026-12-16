import { io as ioc, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, JoinResult, MatchSnapshot, PublicRoomState, ServerToClientEvents, TvHelloResult, HostCommand, MatchEvent } from '@swing/shared';
import { createServer, type RunningServer } from '../src/server';

export type C = Socket<ServerToClientEvents, ClientToServerEvents>;

export async function startServer(): Promise<RunningServer> {
  return createServer({ port: 0, host: '127.0.0.1', publicUrl: 'https://swing.test', webDist: '/nonexistent', databaseUrl: null, httpsKey: null, httpsCert: null, roomIdleMs: 600_000, maxRooms: 200, logLevel: 'silent', limits: { join: [200, 2000], tv: [200, 2000] } });
}

export function connect(url: string): Promise<C> {
  return new Promise((res, rej) => {
    const s: C = ioc(url, { transports: ['websocket'], forceNew: true, reconnection: false });
    s.on('connect', () => res(s));
    s.on('connect_error', rej);
  });
}

export class TvClient {
  state: PublicRoomState | null = null;
  snaps: MatchSnapshot[] = [];
  events: MatchEvent[] = [];
  hello!: TvHelloResult;
  constructor(public s: C) {
    s.on('room:state', (st) => (this.state = st));
    s.on('match:snapshot', (sn) => {
      this.snaps.push(sn);
      if (this.snaps.length > 50) this.snaps.shift();
    });
    s.on('match:events', (e) => this.events.push(...e));
  }
  static async create(url: string, resume?: { roomId: string; tvToken: string }): Promise<TvClient> {
    const tv = new TvClient(await connect(url));
    tv.hello = await new Promise<TvHelloResult>((r) => tv.s.emit('tv:hello', resume ?? {}, r));
    return tv;
  }
}

export class PhoneClient {
  state: PublicRoomState | null = null;
  join: JoinResult | null = null;
  lastSnap: MatchSnapshot | null = null;
  feedback: string[] = [];
  kicked = false;
  constructor(public s: C) {
    s.on('room:state', (st) => (this.state = st));
    s.on('match:snapshot', (sn) => (this.lastSnap = sn));
    s.on('phone:feedback', (f) => this.feedback.push(f.kind));
    s.on('room:kicked', () => (this.kicked = true));
  }
  static async create(url: string): Promise<PhoneClient> {
    return new PhoneClient(await connect(url));
  }
  async joinRoom(code: string, sessionToken?: string, nickname = 'Tester'): Promise<JoinResult> {
    this.join = await new Promise<JoinResult>((r) => this.s.emit('phone:join', { code, sessionToken, nickname }, r));
    return this.join;
  }
  cmd(c: HostCommand): Promise<{ ok: boolean; error?: string }> {
    return new Promise((r) => this.s.emit('host:command', c, r));
  }
  get id(): string {
    return this.join && this.join.ok ? this.join.playerId : '';
  }
  get token(): string {
    return this.join && this.join.ok ? this.join.sessionToken : '';
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function until(cond: () => boolean, timeoutMs = 5000, step = 10): Promise<void> {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > timeoutMs) throw new Error('timeout waiting for condition');
    await sleep(step);
  }
}

/**
 * A simulated phone that swings at the right moment using the predicted contact time published in the
 * snapshots (prep.tc), like a skilled human watching the TV. `jitterMs` adds timing noise.
 */
export function autoSwing(p: PhoneClient, slot: 0 | 1, opts: { jitterMs?: number; delayMs?: number } = {}): () => void {
  let seq = 0;
  let lastTc = -1;
  const timer = setInterval(() => {
    const sn = p.lastSnap;
    if (!sn) return;
    const prep = sn.players[slot].prep;
    if (!prep || prep.tc === lastTc) return;
    lastTc = prep.tc;
    const offset = sn.st - sn.t; // server time - sim time
    const contactServer = prep.tc + offset + 40 /* display latency comp */ + (opts.jitterMs ? (Math.random() - 0.5) * 2 * opts.jitterMs : 0);
    const wait = contactServer - Date.now() + (opts.delayMs ?? 30);
    setTimeout(() => {
      p.s.emit('phone:swing', {
        seq: ++seq, tStart: contactServer - 200, tContact: contactServer, side: prep.side === 'overhead' ? 'overhead' : prep.side,
        power: 0.75, lift: 0.3, aim: (Math.random() - 0.5) * 0.6, softness: 0, confidence: 0.9, source: 'motion',
      });
    }, Math.max(0, wait));
  }, 20);
  return () => clearInterval(timer);
}
