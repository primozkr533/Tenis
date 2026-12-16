import { useEffect, useRef, useState } from 'react';
import type { MatchEvent, MatchSnapshot, MatchStats, PublicRoomState } from '@swing/shared';
import { ClockSync, connectSocket, type GameSocket } from '../net/socket';

export interface TvConnection {
  socket: GameSocket;
  clock: ClockSync;
  room: PublicRoomState | null;
  connected: boolean;
}

export interface TvHandlers {
  onSnapshot: (s: MatchSnapshot) => void;
  onEvents: (e: MatchEvent[]) => void;
  onStats?: (s: MatchStats) => void;
  onMotion?: (d: { playerId: string; magnitude: number }) => void;
}

/**
 * TV side of the room protocol. The TV identity (room id + secret TV token) is kept in sessionStorage so a
 * page refresh resumes the same room, while a new browser tab always creates a new, isolated room.
 */
export function useTvRoom(handlers: TvHandlers): TvConnection {
  const h = useRef(handlers);
  h.current = handlers;
  const [state, setState] = useState<{ room: PublicRoomState | null; connected: boolean }>({ room: null, connected: false });
  const conn = useRef<{ socket: GameSocket; clock: ClockSync } | null>(null);
  if (!conn.current) {
    const socket = connectSocket();
    conn.current = { socket, clock: new ClockSync(socket) };
  }

  useEffect(() => {
    if (!conn.current) {
      const s = connectSocket();
      conn.current = { socket: s, clock: new ClockSync(s) };
    }
    const { socket, clock } = conn.current;
    const KEY = 'swing:tv';
    const hello = () => {
      let saved: { roomId?: string; tvToken?: string } = {};
      try {
        saved = JSON.parse(sessionStorage.getItem(KEY) ?? '{}') as typeof saved;
      } catch {
        /* ignore */
      }
      socket.emit('tv:hello', saved, (r) => {
        try {
          sessionStorage.setItem(KEY, JSON.stringify({ roomId: r.roomId, tvToken: r.tvToken }));
        } catch {
          /* ignore */
        }
      });
    };
    socket.on('connect', () => {
      setState((s) => ({ ...s, connected: true }));
      hello();
    });
    socket.on('disconnect', () => setState((s) => ({ ...s, connected: false })));
    socket.on('room:state', (room) => setState({ room, connected: true }));
    socket.on('match:snapshot', (s) => h.current.onSnapshot(s));
    socket.on('match:events', (e) => h.current.onEvents(e));
    socket.on('match:stats', (s) => h.current.onStats?.(s));
    socket.on('tv:motion', (d) => h.current.onMotion?.(d));
    socket.on('room:closed', () => {
      try {
        sessionStorage.removeItem(KEY);
      } catch {
        /* ignore */
      }
      setState({ room: null, connected: socket.connected });
      if (socket.connected) hello();
    });
    clock.start();
    if (socket.connected) hello();
    return () => {
      clock.stop();
      socket.removeAllListeners();
      socket.disconnect();
      conn.current = null;
    };
  }, []);

  if (!conn.current) {
    const s = connectSocket();
    conn.current = { socket: s, clock: new ClockSync(s) };
  }
  return { socket: conn.current.socket, clock: conn.current.clock, room: state.room, connected: state.connected };
}
