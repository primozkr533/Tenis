import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import { Server as IOServer, type Socket } from 'socket.io';
import fs from 'node:fs';
import path from 'node:path';
import type { ClientToServerEvents, ServerToClientEvents } from '@swing/shared';
import { KeyedLimiter, TokenBucket } from './ratelimit';
import { RoomManager, type Room, type RoomIO } from './rooms';
import { createStore, type Store } from './store';
import type { ServerConfig } from './config';

export interface RunningServer {
  app: FastifyInstance;
  io: IOServer<ClientToServerEvents, ServerToClientEvents>;
  rooms: RoomManager;
  store: Store;
  url: string;
  close: () => Promise<void>;
}

type S = Socket<ClientToServerEvents, ServerToClientEvents>;

const tvChannel = (r: Room) => `tv:${r.id}`;
const phoneChannel = (r: Room) => `ph:${r.id}`;

export async function createServer(cfg: ServerConfig): Promise<RunningServer> {
  const https = cfg.httpsKey && cfg.httpsCert ? { key: fs.readFileSync(cfg.httpsKey), cert: fs.readFileSync(cfg.httpsCert) } : null;
  const app = Fastify({ logger: cfg.logLevel === 'silent' ? false : { level: cfg.logLevel }, trustProxy: true, ...(https ? { https } : {}) }) as unknown as FastifyInstance;
  const store = await createStore(cfg.databaseUrl, (m) => app.log.info(m));

  const io = new IOServer<ClientToServerEvents, ServerToClientEvents>(app.server, {
    cors: { origin: true },
    pingInterval: 5000,
    pingTimeout: 8000,
    maxHttpBufferSize: 64 * 1024,
    connectionStateRecovery: { maxDisconnectionDuration: 30_000, skipMiddlewares: true },
  });

  const roomIO: RoomIO = {
    state: (r) => io.to([tvChannel(r), phoneChannel(r)]).emit('room:state', r.publicState()),
    snapshot: (r, toPhones) => {
      if (!r.sim) return;
      const snap = r.sim.snapshot(Date.now());
      io.to(tvChannel(r)).emit('match:snapshot', snap);
      if (toPhones) io.to(phoneChannel(r)).emit('match:snapshot', snap);
    },
    events: (r, ev) => io.to([tvChannel(r), phoneChannel(r)]).emit('match:events', ev),
    feedback: (r, playerId, f) => {
      const p = r.players.get(playerId);
      if (p?.socketId) io.to(p.socketId).emit('phone:feedback', f);
    },
    kicked: (_r, socketId) => {
      io.to(socketId).emit('room:kicked');
      io.sockets.sockets.get(socketId)?.disconnect(true);
    },
    closed: (r, reason) => {
      io.to([tvChannel(r), phoneChannel(r)]).emit('room:closed', reason);
      io.in([tvChannel(r), phoneChannel(r)]).socketsLeave([tvChannel(r), phoneChannel(r)]);
    },
  };
  const rooms = new RoomManager(roomIO, store, { maxRooms: cfg.maxRooms, roomIdleMs: cfg.roomIdleMs });
  const joinLimiter = new KeyedLimiter(...(cfg.limits?.join ?? [3, 60]));
  const tvLimiter = new KeyedLimiter(...(cfg.limits?.tv ?? [1, 30]));

  const joinBaseFor = (s: S): string => {
    if (cfg.publicUrl) return cfg.publicUrl;
    const h = s.handshake.headers;
    const origin = typeof h.origin === 'string' ? h.origin : null;
    if (origin) return origin.replace(/\/$/, '');
    const proto = (h['x-forwarded-proto'] as string | undefined) ?? (https ? 'https' : 'http');
    return `${proto}://${h.host ?? 'localhost'}`;
  };

  io.on('connection', (socket: S) => {
    const ip = socket.handshake.address;
    const bucket = new TokenBucket(80, 160);
    const swingBucket = new TokenBucket(6, 10);
    socket.use((packet, next) => {
      const name = String(packet[0]);
      if (name === 'phone:swing' ? !swingBucket.take() : !bucket.take()) return next(new Error('rateLimited'));
      next();
    });
    socket.on('error', () => undefined);

    socket.on('time:sync', (clientTime, ack) => {
      if (typeof ack === 'function') ack({ clientTime: Number(clientTime) || 0, serverTime: Date.now() });
    });
    socket.on('net:ping', (ack) => {
      if (typeof ack === 'function') ack(Date.now());
    });

    socket.on('tv:hello', (h, ack) => {
      if (typeof ack !== 'function') return;
      const resuming = !!(h && h.roomId && h.tvToken);
      if (!resuming && !tvLimiter.take(ip)) return socket.disconnect(true);
      const room = rooms.tvHello(socket.id, joinBaseFor(socket), h?.roomId, h?.tvToken);
      if (!room) return socket.emit('room:closed', 'capacity');
      for (const ch of socket.rooms) if (ch !== socket.id) socket.leave(ch);
      socket.join(tvChannel(room));
      socket.data.role = 'tv';
      ack({ roomId: room.id, code: room.code, tvToken: room.tvToken, joinUrl: room.joinUrl });
      socket.emit('room:state', room.publicState());
    });

    socket.on('phone:join', (req, ack) => {
      if (typeof ack !== 'function') return;
      if (!joinLimiter.take(ip)) return ack({ ok: false, error: 'rateLimited' });
      // A socket belongs to at most one room.
      if (rooms.findBySocket(socket.id)) rooms.phoneDisconnected(socket.id);
      const { result, room } = rooms.join(socket.id, req ?? { code: '' });
      if (result.ok && room) {
        for (const ch of socket.rooms) if (ch !== socket.id) socket.leave(ch);
        socket.join(phoneChannel(room));
        socket.data.role = 'phone';
      }
      ack(result);
      if (result.ok && room) socket.emit('room:state', room.publicState());
    });

    socket.on('phone:profile', (p) => rooms.profile(socket.id, p));
    socket.on('phone:latency', (ms) => rooms.latency(socket.id, Number(ms)));
    socket.on('phone:swingStart', (d) => {
      rooms.swingStart(socket.id, d);
      const f = rooms.findBySocket(socket.id);
      if (f) io.to(tvChannel(f.room)).emit('tv:motion', { playerId: f.player.id, magnitude: 1, t: Date.now() });
    });
    socket.on('phone:swing', (s) => {
      rooms.swing(socket.id, s);
    });
    socket.on('phone:motionLevel', (m) => {
      const f = rooms.findBySocket(socket.id);
      if (f && Number.isFinite(m)) io.to(tvChannel(f.room)).emit('tv:motion', { playerId: f.player.id, magnitude: Math.min(1, Math.max(0, Number(m))), t: Date.now() });
    });
    socket.on('phone:pause', () => {
      rooms.command(socket.id, { type: 'pause' });
    });
    socket.on('phone:leave', () => rooms.leave(socket.id));
    socket.on('host:command', (c, ack) => {
      const r = rooms.command(socket.id, c);
      if (typeof ack === 'function') ack(r.ok ? { ok: true } : { ok: false, error: r.error });
    });

    socket.on('disconnect', () => {
      if (socket.data.role === 'tv') rooms.tvDisconnected(socket.id);
      else rooms.phoneDisconnected(socket.id);
    });
  });

  // ---- HTTP ------------------------------------------------------------------------------------
  app.get('/healthz', async () => ({ ok: true, ...rooms.metrics(), store: store.kind, uptime: process.uptime() }));
  app.get('/api/metrics', async () => ({ ...rooms.metrics(), memoryMb: Math.round(process.memoryUsage().rss / 1e6) }));
  app.get('/api/recent', async () => (await store.recentMatches(20)).map((m) => ({ mode: m.mode, court: m.court, winner: m.winner, createdAt: m.createdAt, score: m.score.sets })));

  const webDist = cfg.webDist ?? [path.resolve(process.cwd(), 'apps/web/dist'), path.resolve(process.cwd(), '../web/dist')].find((p) => fs.existsSync(path.join(p, 'index.html')));
  if (webDist && fs.existsSync(path.join(webDist, 'index.html'))) {
    await app.register(fastifyStatic, {
      root: webDist,
      prefix: '/',
      maxAge: '1h',
      setHeaders: (reply, p) => {
        if (p.endsWith('index.html')) reply.header('Cache-Control', 'no-cache');
      },
    });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/') || req.url.startsWith('/socket.io')) return reply.code(404).send({ error: 'notFound' });
      return reply.type('text/html').sendFile('index.html');
    });
  }
  app.addHook('onSend', async (_req, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), accelerometer=(self), gyroscope=(self)');
  });

  const loop = setInterval(() => rooms.tick(), 1000 / 60);
  const cleanup = setInterval(() => rooms.cleanup(), 60_000);

  await app.listen({ port: cfg.port, host: cfg.host });
  const addr = app.server.address();
  const port = typeof addr === 'object' && addr ? addr.port : cfg.port;
  const url = `${https ? 'https' : 'http'}://localhost:${port}`;

  return {
    app, io, rooms, store, url,
    close: async () => {
      clearInterval(loop);
      clearInterval(cleanup);
      io.close();
      await app.close();
      await store.close();
    },
  };
}
