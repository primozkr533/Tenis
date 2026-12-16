import { useCallback, useEffect, useRef, useState } from 'react';
import type { HostCommand, JoinResult, Lang, MatchSnapshot, PhoneFeedback, ProfileUpdate, PublicRoomState } from '@swing/shared';
import { ClockSync, connectSocket, persist, type GameSocket } from '../net/socket';

export type JoinError = Extract<JoinResult, { ok: false }>['error'] | 'closed';

export interface PhoneRoom {
  socket: GameSocket | null;
  clock: ClockSync | null;
  room: PublicRoomState | null;
  playerId: string | null;
  connected: boolean;
  joining: boolean;
  error: JoinError | null;
  latency: number;
  join: (code: string, nickname: string, lang: Lang) => void;
  profile: (p: ProfileUpdate) => void;
  command: (c: HostCommand) => Promise<{ ok: boolean; error?: string }>;
  leave: () => void;
}

export interface PhoneHandlers {
  onFeedback?: (f: PhoneFeedback) => void;
  onSnapshot?: (s: MatchSnapshot) => void;
}

/**
 * Phone side of the room protocol. A per-room session token in localStorage lets a phone that lost its
 * connection (screen lock, network switch, page reload) take back its own slot without re-approval.
 */
export function usePhoneRoom(handlers: PhoneHandlers): PhoneRoom {
  const h = useRef(handlers);
  h.current = handlers;
  const sockRef = useRef<{ socket: GameSocket; clock: ClockSync } | null>(null);
  const joinReq = useRef<{ code: string; nickname: string; lang: Lang } | null>(null);
  const [room, setRoom] = useState<PublicRoomState | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<JoinError | null>(null);
  const [latency, setLatency] = useState(0);
  const roomRef = useRef<PublicRoomState | null>(null);
  const idRef = useRef<string | null>(null);
  roomRef.current = room;
  idRef.current = playerId;

  const doJoin = useCallback(() => {
    const s = sockRef.current?.socket;
    const req = joinReq.current;
    if (!s || !req || !s.connected) return;
    setJoining(true);
    const token = persist.get<string>(`token:${req.code}`) ?? undefined;
    s.emit('phone:join', { code: req.code, sessionToken: token, nickname: req.nickname, lang: req.lang }, (r) => {
      setJoining(false);
      if (r.ok) {
        persist.set(`token:${r.code}`, r.sessionToken);
        persist.set('lastCode', r.code);
        setPlayerId(r.playerId);
        setError(null);
      } else {
        if (r.error === 'notFound' || r.error === 'kicked') persist.del(`token:${req.code}`);
        setError(r.error);
        joinReq.current = null;
      }
    });
  }, []);

  useEffect(() => {
    const socket = connectSocket();
    const clock = new ClockSync(socket);
    sockRef.current = { socket, clock };
    socket.on('connect', () => {
      setConnected(true);
      doJoin();
    });
    socket.on('disconnect', () => setConnected(false));
    socket.on('room:state', setRoom);
    socket.on('phone:feedback', (f) => h.current.onFeedback?.(f));
    socket.on('match:snapshot', (s) => h.current.onSnapshot?.(s));
    socket.on('room:kicked', () => {
      // A request that was never approved was declined; an approved player was removed.
      const me = roomRef.current?.players.find((p) => p.id === idRef.current);
      setError(me?.status === 'pending' ? 'declined' : 'kicked');
      setRoom(null);
      setPlayerId(null);
      joinReq.current = null;
    });
    socket.on('room:closed', () => {
      setError('closed');
      setRoom(null);
      setPlayerId(null);
      joinReq.current = null;
    });
    clock.start();
    // Latency measurement: round trip of a tiny ack, reported to the host/TV for diagnostics.
    const ping = setInterval(() => {
      if (!socket.connected) return;
      const t0 = performance.now();
      socket.timeout(2000).emit('net:ping', (err) => {
        if (err) return;
        const rtt = performance.now() - t0;
        setLatency(rtt);
        socket.emit('phone:latency', rtt);
      });
    }, 3000);
    return () => {
      clearInterval(ping);
      clock.stop();
      socket.removeAllListeners();
      socket.disconnect();
      sockRef.current = null;
    };
  }, [doJoin]);

  const join = useCallback(
    (code: string, nickname: string, lang: Lang) => {
      joinReq.current = { code, nickname, lang };
      setError(null);
      doJoin();
    },
    [doJoin],
  );

  const profile = useCallback((p: ProfileUpdate) => {
    sockRef.current?.socket.emit('phone:profile', p);
  }, []);

  const command = useCallback(
    (c: HostCommand) =>
      new Promise<{ ok: boolean; error?: string }>((resolve) => {
        const s = sockRef.current?.socket;
        if (!s) return resolve({ ok: false, error: 'offline' });
        const timer = setTimeout(() => resolve({ ok: false, error: 'timeout' }), 4000);
        s.emit('host:command', c, (r) => {
          clearTimeout(timer);
          resolve(r ?? { ok: false, error: 'timeout' });
        });
      }),
    [],
  );

  const leave = useCallback(() => {
    const code = joinReq.current?.code ?? room?.code;
    sockRef.current?.socket.emit('phone:leave');
    if (code) persist.del(`token:${code}`);
    joinReq.current = null;
    setRoom(null);
    setPlayerId(null);
  }, [room?.code]);

  return { socket: sockRef.current?.socket ?? null, clock: sockRef.current?.clock ?? null, room, playerId, connected, joining, error, latency, join, profile, command, leave };
}
