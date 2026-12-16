import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents } from '@swing/shared';

export type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export function connectSocket(): GameSocket {
  const url = import.meta.env.VITE_SERVER_URL as string | undefined;
  return io(url ?? '/', {
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionDelay: 400,
    reconnectionDelayMax: 3000,
    timeout: 8000,
  });
}

/**
 * NTP-style clock synchronisation. Takes several samples and keeps the offset from the sample with the
 * lowest round-trip time (least affected by queueing). Re-syncs periodically and after reconnects.
 */
export class ClockSync {
  offset = 0;
  rtt = 0;
  private best = Infinity;
  private timer: ReturnType<typeof setInterval> | null = null;
  private samples: { rtt: number; offset: number; at: number }[] = [];

  constructor(private socket: GameSocket) {}

  start(): void {
    this.burst();
    this.socket.on('connect', () => {
      this.best = Infinity;
      this.samples = [];
      this.burst();
    });
    this.timer = setInterval(() => this.sample(), 2000);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private burst(): void {
    for (let i = 0; i < 8; i++) setTimeout(() => this.sample(), i * 120);
  }

  sample(): void {
    if (!this.socket.connected) return;
    const t0 = performance.now();
    const wall0 = Date.now();
    this.socket.timeout(3000).emit('time:sync', wall0, (err, r) => {
      if (err || !r) return;
      const rtt = performance.now() - t0;
      const offset = r.serverTime + rtt / 2 - (wall0 + rtt);
      this.samples.push({ rtt, offset, at: Date.now() });
      if (this.samples.length > 20) this.samples.shift();
      // Prefer the minimum-RTT sample among recent ones.
      const recent = this.samples.slice(-12);
      const bestS = recent.reduce((a, b) => (b.rtt < a.rtt ? b : a));
      this.offset = bestS.offset;
      this.rtt = recent.reduce((a, b) => a + b.rtt, 0) / recent.length;
      this.best = bestS.rtt;
    });
  }

  /** Current server time estimate (ms). */
  now(): number {
    return Date.now() + this.offset;
  }

  /** Converts a performance.now() timestamp (sensor events) to server time. */
  perfToServer(perfT: number): number {
    return Date.now() - (performance.now() - perfT) + this.offset;
  }
}

const store = typeof localStorage !== 'undefined' ? localStorage : undefined;
export const persist = {
  get<T>(key: string): T | null {
    try {
      const v = store?.getItem(`swing:${key}`);
      return v ? (JSON.parse(v) as T) : null;
    } catch {
      return null;
    }
  },
  set(key: string, v: unknown): void {
    try {
      store?.setItem(`swing:${key}`, JSON.stringify(v));
    } catch {
      /* private mode */
    }
  },
  del(key: string): void {
    try {
      store?.removeItem(`swing:${key}`);
    } catch {
      /* ignore */
    }
  },
};
