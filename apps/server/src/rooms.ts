import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import {
  CHARACTERS, DEFAULT_SETTINGS, MAX_PLAYERS, ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH, sanitizeNickname, sanitizeSettings,
  type ControllerKind, type HostCommand, type JoinRequest, type JoinResult, type Lang, type MatchEvent, type MatchSettings,
  type MatchStats, type MotionPermission, type PhoneFeedback, type ProfileUpdate, type PublicPlayer, type PublicRoomState,
  type RoomRecords, type ScoreView, type SwingInput, type SwingSide, type Handedness,
} from '@swing/shared';
import { MatchSim, type SlotConfig } from '@swing/game-engine';
import type { Store } from './store';

export const hashToken = (t: string): string => createHash('sha256').update(t).digest('hex');
const newToken = (): string => randomBytes(24).toString('base64url');

export interface PlayerRecord {
  id: string;
  tokenHash: string;
  socketId: string | null;
  nickname: string;
  characterId: string;
  hand: Handedness;
  lang: Lang;
  status: 'pending' | 'approved';
  ready: boolean;
  calibrated: boolean;
  controller: ControllerKind;
  permission: MotionPermission;
  sampleRate: number;
  sensitivity: number;
  reducedMotion: boolean;
  latencyMs: number;
  connected: boolean;
  disconnectedAt: number | null;
  joinedAt: number;
  slot: 0 | 1 | null;
}

/** Outbound side effects are collected and executed by the transport layer (keeps rooms testable). */
export interface RoomIO {
  state(room: Room): void;
  snapshot(room: Room, toPhones: boolean): void;
  events(room: Room, events: MatchEvent[]): void;
  feedback(room: Room, playerId: string, f: PhoneFeedback): void;
  kicked(room: Room, socketId: string): void;
  closed(room: Room, reason: string): void;
}

export class Room {
  readonly id = randomUUID();
  readonly code: string;
  tvTokenHash: string;
  tvSocketId: string | null = null;
  tvDisconnectedAt: number | null = null;
  players = new Map<string, PlayerRecord>();
  hostId: string | null = null;
  settings: MatchSettings = structuredClone(DEFAULT_SETTINGS);
  phase: PublicRoomState['phase'] = 'lobby';
  sim: MatchSim | null = null;
  /** serverNow - simNow while the match is running. */
  simOffset = 0;
  /** Mapping of simulation slots to player ids (null = computer / machine). */
  simSlots: [string | null, string | null] = [null, null];
  paused = false;
  pauseReason: PublicRoomState['pauseReason'] = null;
  resumeAt: number | null = null;
  pausedAtSim = 0;
  records: RoomRecords = { longestRally: 0, fastestServeKmh: 0, matchesPlayed: 0, rallyChallengeBest: 0 };
  lastStats: MatchStats | null = null;
  lastWinner: 0 | 1 | null = null;
  lastScore: ScoreView | null = null;
  lastActivity = Date.now();
  resultsAt: number | null = null;
  kickedTokens = new Set<string>();
  private lastSnapTv = 0;
  private lastSnapPhone = 0;
  private seedCounter = randomInt(1, 1_000_000);

  constructor(code: string, readonly joinBase: string, public tvToken: string) {
    this.code = code;
    this.tvTokenHash = hashToken(tvToken);
  }

  get joinUrl(): string {
    return `${this.joinBase}/p/${this.code}`;
  }

  approved(): PlayerRecord[] {
    return [...this.players.values()].filter((p) => p.status === 'approved');
  }

  publicState(): PublicRoomState {
    const players: PublicPlayer[] = [...this.players.values()]
      .sort((a, b) => a.joinedAt - b.joinedAt)
      .map((p) => ({
        id: p.id, slot: p.slot, nickname: p.nickname, characterId: p.characterId, hand: p.hand, isHost: p.id === this.hostId,
        connected: p.connected, status: p.status, ready: p.ready, calibrated: p.calibrated, controller: p.controller,
        permission: p.permission, sampleRate: Math.round(p.sampleRate), lang: p.lang, sensitivity: p.sensitivity,
        reducedMotion: p.reducedMotion, latencyMs: Math.round(p.latencyMs),
      }));
    return {
      roomId: this.id, code: this.code, joinUrl: this.joinUrl, phase: this.phase, hostId: this.hostId, players,
      settings: this.settings, tvConnected: this.tvSocketId !== null, paused: this.paused, pauseReason: this.pauseReason,
      resumeAt: this.resumeAt, records: this.records, lastStats: this.lastStats, lastWinner: this.lastWinner, lastScore: this.lastScore,
      matchSlots: this.sim
        ? this.sim.config.slots.map((c, i) => ({ playerId: this.simSlots[i] ?? null, characterId: c.characterId, hand: c.hand, kind: c.kind }))
        : null,
    };
  }

  /** Participants of the current/next match (player ids by simulation slot). */
  participants(): string[] {
    return this.simSlots.filter((x): x is string => x !== null);
  }

  nextSeed(): number {
    return (this.seedCounter = (this.seedCounter * 1103515245 + 12345) % 2147483647);
  }

  shouldSendSnapshot(now: number): { tv: boolean; phones: boolean } {
    const tv = now - this.lastSnapTv >= 1000 / 30 - 1;
    const phones = now - this.lastSnapPhone >= 1000 / 8;
    if (tv) this.lastSnapTv = now;
    if (phones) this.lastSnapPhone = now;
    return { tv, phones };
  }
}

export type CommandResult = { ok: true } | { ok: false; error: string };

/**
 * Owns every TV room. All mutations happen synchronously inside Socket.IO handlers on the single
 * Node.js event loop, which makes operations such as host assignment atomic without locks.
 * Rooms never share state: each has its own players, settings, simulation and statistics.
 */
export class RoomManager {
  rooms = new Map<string, Room>();
  byCode = new Map<string, Room>();
  private feedbackPrefs = new Map<string, boolean>();

  constructor(
    private io: RoomIO,
    private store: Store,
    private opts: { maxRooms: number; roomIdleMs: number; now?: () => number } = { maxRooms: 500, roomIdleMs: 15 * 60_000 },
  ) {}

  private now(): number {
    return this.opts.now ? this.opts.now() : Date.now();
  }

  private newCode(): string {
    for (let i = 0; i < 1000; i++) {
      let c = '';
      for (let k = 0; k < ROOM_CODE_LENGTH; k++) c += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
      if (!this.byCode.has(c)) return c;
    }
    throw new Error('Could not allocate a room code');
  }

  // ---------------------------------------------------------------------------------------------
  // TV
  // ---------------------------------------------------------------------------------------------

  tvHello(socketId: string, joinBase: string, roomId?: string, tvToken?: string): Room | null {
    if (roomId && tvToken) {
      const r = this.rooms.get(roomId);
      if (r && r.tvTokenHash === hashToken(tvToken)) {
        r.tvSocketId = socketId;
        r.tvDisconnectedAt = null;
        r.lastActivity = this.now();
        if (r.paused && r.pauseReason === 'disconnect') this.tryAutoResume(r);
        this.io.state(r);
        return r;
      }
    }
    if (this.rooms.size >= this.opts.maxRooms) {
      this.cleanup(true);
      if (this.rooms.size >= this.opts.maxRooms) return null;
    }
    const token = newToken();
    const room = new Room(this.newCode(), joinBase, token);
    room.tvSocketId = socketId;
    this.rooms.set(room.id, room);
    this.byCode.set(room.code, room);
    return room;
  }

  tvDisconnected(socketId: string): void {
    for (const r of this.rooms.values()) {
      if (r.tvSocketId === socketId) {
        r.tvSocketId = null;
        r.tvDisconnectedAt = this.now();
        if (r.phase === 'match' && !r.paused) this.pause(r, 'disconnect');
        this.io.state(r);
      }
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Phones
  // ---------------------------------------------------------------------------------------------

  join(socketId: string, req: JoinRequest): { result: JoinResult; room?: Room; player?: PlayerRecord } {
    const code = typeof req.code === 'string' ? req.code.toUpperCase().trim() : '';
    const room = this.byCode.get(code);
    if (!room) return { result: { ok: false, error: 'notFound' } };
    room.lastActivity = this.now();
    // Reconnection with an existing session token restores the identity.
    if (req.sessionToken && typeof req.sessionToken === 'string') {
      const h = hashToken(req.sessionToken);
      if (room.kickedTokens.has(h)) return { result: { ok: false, error: 'kicked' } };
      for (const p of room.players.values()) {
        if (p.tokenHash === h) {
          p.socketId = socketId;
          p.connected = true;
          p.disconnectedAt = null;
          if (!room.hostId) this.assignHost(room, p.id);
          this.tryAutoResume(room);
          this.io.state(room);
          return { result: { ok: true, playerId: p.id, sessionToken: req.sessionToken, roomId: room.id, code: room.code }, room, player: p };
        }
      }
    }
    if (room.players.size >= MAX_PLAYERS) {
      // A disconnected, never-approved pending player does not block the room.
      const stale = [...room.players.values()].find((p) => p.status === 'pending' && !p.connected);
      if (stale) room.players.delete(stale.id);
      else return { result: { ok: false, error: 'full' } };
    }
    const token = newToken();
    const isFirst = room.hostId === null && room.approved().length === 0;
    const used = new Set([...room.players.values()].map((p) => p.characterId));
    const character = CHARACTERS.find((c) => !used.has(c.id))?.id ?? CHARACTERS[0]!.id;
    const player: PlayerRecord = {
      id: randomUUID(), tokenHash: hashToken(token), socketId, nickname: sanitizeNickname(req.nickname) || `Player ${room.players.size + 1}`,
      characterId: character, hand: 'right', lang: req.lang === 'sl' || req.lang === 'it' ? req.lang : 'en',
      status: isFirst ? 'approved' : 'pending', ready: false, calibrated: false, controller: 'none', permission: 'unknown',
      sampleRate: 0, sensitivity: 1, reducedMotion: false, latencyMs: 0, connected: true, disconnectedAt: null,
      joinedAt: this.now() + room.players.size * 1e-3, slot: null,
    };
    room.players.set(player.id, player);
    if (isFirst) {
      // Atomic: this handler runs to completion before any other join is processed.
      this.assignHost(room, player.id);
      player.slot = 0;
    }
    this.io.state(room);
    return { result: { ok: true, playerId: player.id, sessionToken: token, roomId: room.id, code: room.code }, room, player };
  }

  private assignHost(room: Room, playerId: string): void {
    room.hostId = playerId;
    const p = room.players.get(playerId);
    if (p && p.status !== 'approved') p.status = 'approved';
  }

  findBySocket(socketId: string): { room: Room; player: PlayerRecord } | null {
    for (const room of this.rooms.values()) for (const p of room.players.values()) if (p.socketId === socketId) return { room, player: p };
    return null;
  }

  phoneDisconnected(socketId: string): void {
    const f = this.findBySocket(socketId);
    if (!f) return;
    const { room, player } = f;
    player.connected = false;
    player.socketId = null;
    player.disconnectedAt = this.now();
    if (room.phase === 'match' && room.participants().includes(player.id) && !room.paused) this.pause(room, 'disconnect');
    this.io.state(room);
  }

  leave(socketId: string): void {
    const f = this.findBySocket(socketId);
    if (!f) return;
    this.removePlayer(f.room, f.player.id);
  }

  profile(socketId: string, u: ProfileUpdate): void {
    const f = this.findBySocket(socketId);
    if (!f || !u || typeof u !== 'object') return;
    const p = f.player;
    if (u.nickname !== undefined) p.nickname = sanitizeNickname(u.nickname) || p.nickname;
    if (u.characterId !== undefined && CHARACTERS.some((c) => c.id === u.characterId)) p.characterId = u.characterId;
    if (u.hand === 'left' || u.hand === 'right') p.hand = u.hand;
    if (u.lang === 'en' || u.lang === 'sl' || u.lang === 'it') p.lang = u.lang;
    if (typeof u.ready === 'boolean') p.ready = u.ready;
    if (typeof u.calibrated === 'boolean') p.calibrated = u.calibrated;
    if (u.controller === 'motion' || u.controller === 'touch' || u.controller === 'none') p.controller = u.controller;
    if (u.permission && ['unknown', 'granted', 'denied', 'unsupported'].includes(u.permission)) p.permission = u.permission;
    if (typeof u.sampleRate === 'number' && Number.isFinite(u.sampleRate)) p.sampleRate = Math.min(1000, Math.max(0, u.sampleRate));
    if (typeof u.sensitivity === 'number' && Number.isFinite(u.sensitivity)) p.sensitivity = Math.min(1.5, Math.max(0.5, u.sensitivity));
    if (typeof u.reducedMotion === 'boolean') p.reducedMotion = u.reducedMotion;
    f.room.lastActivity = this.now();
    this.io.state(f.room);
  }

  latency(socketId: string, ms: number): void {
    const f = this.findBySocket(socketId);
    if (f && Number.isFinite(ms)) f.player.latencyMs = Math.min(5000, Math.max(0, ms));
  }

  setFeedbackPref(playerId: string, enabled: boolean): void {
    this.feedbackPrefs.set(playerId, enabled);
  }

  // ---------------------------------------------------------------------------------------------
  // Swings
  // ---------------------------------------------------------------------------------------------

  private simSlotOf(room: Room, playerId: string): 0 | 1 | null {
    if (room.simSlots[0] === playerId) return 0;
    if (room.simSlots[1] === playerId) return 1;
    return null;
  }

  /** Converts a server-clock timestamp to simulation time, compensating the TV's display latency. */
  private toSim(room: Room, serverT: number): number {
    return serverT - room.simOffset - room.settings.displayLatencyMs;
  }

  swingStart(socketId: string, d: { seq: number; tContact: number; side: SwingSide }): void {
    const f = this.findBySocket(socketId);
    if (!f || !f.room.sim || f.room.paused) return;
    const slot = this.simSlotOf(f.room, f.player.id);
    if (slot === null || typeof d?.tContact !== 'number') return;
    const now = this.now();
    const t = Math.min(now + 400, Math.max(now - 300, d.tContact));
    f.room.sim.swingStart(slot, this.toSim(f.room, t));
  }

  swing(socketId: string, s: SwingInput): { ok: boolean; reason?: string } {
    const f = this.findBySocket(socketId);
    if (!f || !f.room.sim) return { ok: false, reason: 'noMatch' };
    const room = f.room;
    if (room.paused) return { ok: false, reason: 'paused' };
    const slot = this.simSlotOf(room, f.player.id);
    if (slot === null) return { ok: false, reason: 'notPlaying' };
    if (!s || typeof s !== 'object') return { ok: false, reason: 'invalid' };
    const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
    const now = this.now();
    // Timestamp validation: contact times are in the (synchronised) server clock and must be recent.
    const tContact = num(s.tContact, now - 1000, now + 100, now);
    const input: SwingInput = {
      seq: Math.floor(num(s.seq, 0, Number.MAX_SAFE_INTEGER, 0)),
      tStart: this.toSim(room, num(s.tStart, now - 2000, now + 100, tContact - 200)),
      tContact: this.toSim(room, tContact),
      side: s.side === 'forehand' || s.side === 'backhand' || s.side === 'overhead' ? s.side : 'unknown',
      power: num(s.power, 0, 1, 0.5),
      lift: num(s.lift, -1, 1, 0),
      aim: num(s.aim, -1, 1, 0),
      softness: num(s.softness, 0, 1, 0),
      confidence: num(s.confidence, 0, 1, 0.5),
      source: s.source === 'touch' ? 'touch' : s.source === 'keyboard' ? 'keyboard' : 'motion',
    };
    room.lastActivity = now;
    const r = room.sim!.swing(slot, input);
    return { ok: r.accepted, reason: r.reason };
  }

  // ---------------------------------------------------------------------------------------------
  // Host commands
  // ---------------------------------------------------------------------------------------------

  command(socketId: string, c: HostCommand): CommandResult {
    const f = this.findBySocket(socketId);
    if (!f) return { ok: false, error: 'notInRoom' };
    const { room, player } = f;
    room.lastActivity = this.now();
    // Any participant may pause (safety); every other command is host-only.
    if (c?.type === 'pause') {
      if (room.phase !== 'match') return { ok: false, error: 'noMatch' };
      this.pause(room, player.id === room.hostId ? 'host' : 'player');
      return { ok: true };
    }
    if (player.id !== room.hostId) return { ok: false, error: 'notHost' };
    switch (c?.type) {
      case 'approve': {
        const p = room.players.get(c.playerId);
        if (!p || p.status !== 'pending') return { ok: false, error: 'noSuchPlayer' };
        if (c.accept) {
          p.status = 'approved';
          p.slot = room.approved().some((x) => x.slot === 0 && x.id !== p.id) ? 1 : 0;
          if (room.settings.playerMode === 'single' && room.approved().length === 2) room.settings = { ...room.settings, playerMode: 'versus' };
        } else {
          room.kickedTokens.add(p.tokenHash);
          if (p.socketId) this.io.kicked(room, p.socketId);
          room.players.delete(p.id);
        }
        break;
      }
      case 'kick': {
        if (c.playerId === player.id) return { ok: false, error: 'cannotKickSelf' };
        const p = room.players.get(c.playerId);
        if (!p) return { ok: false, error: 'noSuchPlayer' };
        room.kickedTokens.add(p.tokenHash);
        if (p.socketId) this.io.kicked(room, p.socketId);
        this.removePlayer(room, p.id);
        return { ok: true };
      }
      case 'settings': {
        const next = sanitizeSettings(c.settings ?? {}, room.settings);
        if (next.playerMode === 'versus' && room.approved().length < 2 && room.phase === 'lobby') {
          // Allowed: the TV then waits for the second player to join.
        }
        room.settings = next;
        break;
      }
      case 'start':
      case 'restart':
      case 'rematch': {
        const err = this.startMatch(room);
        if (err) return { ok: false, error: err };
        break;
      }
      case 'resume':
        if (!room.paused) return { ok: false, error: 'notPaused' };
        if (!this.allParticipantsConnected(room)) return { ok: false, error: 'playerMissing' };
        this.scheduleResume(room);
        break;
      case 'lobby':
        room.sim = null;
        room.phase = 'lobby';
        room.paused = false;
        room.resumeAt = null;
        for (const p of room.players.values()) p.ready = p.calibrated || p.controller === 'touch';
        break;
      case 'skipCinematic':
        if (room.sim) room.sim.skipIntro();
        break;
      case 'endSession':
        this.closeRoom(room, 'endedByHost');
        return { ok: true };
      default:
        return { ok: false, error: 'unknownCommand' };
    }
    this.io.state(room);
    return { ok: true };
  }

  private allParticipantsConnected(room: Room): boolean {
    return room.participants().every((id) => room.players.get(id)?.connected) && room.tvSocketId !== null;
  }

  startMatch(room: Room): string | null {
    const approved = room.approved().filter((p) => p.connected).sort((a, b) => a.joinedAt - b.joinedAt);
    if (!approved.length) return 'noPlayers';
    const s = room.settings;
    const host = room.players.get(room.hostId ?? '') ?? approved[0]!;
    const slots: [string | null, string | null] = [null, null];
    const coopOrVersus = s.playerMode === 'versus';
    if (coopOrVersus) {
      if (approved.length < 2) return 'needTwoPlayers';
      const p0 = approved.find((p) => p.slot === 0) ?? approved[0]!;
      const p1 = approved.find((p) => p.id !== p0.id)!;
      slots[0] = p0.id;
      slots[1] = p1.id;
    } else {
      slots[0] = host.id;
    }
    const kind1: SlotConfig['kind'] = slots[1] ? 'human' : s.mode === 'practice' ? 'machine' : 'ai';
    const mkSlot = (id: string | null, kind: SlotConfig['kind'], i: number): SlotConfig => {
      const p = id ? room.players.get(id) : undefined;
      const fallbackChar = CHARACTERS.find((c) => c.id !== room.players.get(slots[0] ?? '')?.characterId)?.id ?? CHARACTERS[1]!.id;
      return { kind, hand: p?.hand ?? (i === 1 ? 'right' : 'right'), characterId: p?.characterId ?? fallbackChar };
    };
    const now = this.now();
    room.simSlots = slots;
    room.sim = new MatchSim({
      settings: s,
      slots: [mkSlot(slots[0], 'human', 0), mkSlot(slots[1], kind1, 1)],
      seed: room.nextSeed(),
      startTime: 0,
      skipIntro: !s.cinematics,
      firstServer: (room.nextSeed() % 2) as 0 | 1,
    });
    room.simOffset = now;
    room.phase = 'match';
    room.paused = false;
    room.pauseReason = null;
    room.resumeAt = null;
    room.resultsAt = null;
    return null;
  }

  aiCharacter(room: Room): string {
    const used = room.players.get(room.simSlots[0] ?? '')?.characterId;
    return CHARACTERS.find((c) => c.id !== used)!.id;
  }

  pause(room: Room, reason: NonNullable<Room['pauseReason']>): void {
    if (!room.sim || room.paused) return;
    room.paused = true;
    room.pauseReason = reason;
    room.resumeAt = null;
    room.pausedAtSim = room.sim!.now;
    this.io.state(room);
  }

  /** Synchronised countdown resume: everyone sees the same resume time. */
  scheduleResume(room: Room, delayMs = 3000): void {
    room.resumeAt = this.now() + delayMs;
    this.io.state(room);
  }

  private tryAutoResume(room: Room): void {
    if (room.paused && room.pauseReason === 'disconnect' && this.allParticipantsConnected(room)) this.scheduleResume(room);
  }

  private removePlayer(room: Room, playerId: string): void {
    const p = room.players.get(playerId);
    if (!p) return;
    room.players.delete(playerId);
    if (room.phase === 'match' && room.participants().includes(playerId)) {
      room.sim = null;
      room.phase = 'lobby';
      room.paused = false;
    }
    if (room.hostId === playerId) {
      room.hostId = null;
      const next = room.approved().filter((x) => x.connected).sort((a, b) => a.joinedAt - b.joinedAt)[0];
      if (next) this.assignHost(room, next.id);
    }
    // Keep slot numbering compact.
    const ap = room.approved().sort((a, b) => a.joinedAt - b.joinedAt);
    ap.forEach((x, i) => (x.slot = i as 0 | 1));
    this.io.state(room);
  }

  closeRoom(room: Room, reason: string): void {
    this.io.closed(room, reason);
    this.rooms.delete(room.id);
    this.byCode.delete(room.code);
  }

  // ---------------------------------------------------------------------------------------------
  // Loop
  // ---------------------------------------------------------------------------------------------

  /** Called at ~60 Hz by the server loop. */
  tick(): void {
    const now = this.now();
    for (const room of this.rooms.values()) {
      if (room.phase === 'match' && room.sim) {
        if (room.paused && room.resumeAt !== null && now >= room.resumeAt) {
          room.paused = false;
          room.pauseReason = null;
          room.resumeAt = null;
          room.simOffset = now - room.pausedAtSim;
          this.io.state(room);
        }
        if (!room.paused) {
          room.sim.advanceTo(now - room.simOffset);
          const events = room.sim.drainEvents();
          if (events.length) {
            this.io.events(room, events);
            this.feedbackFor(room, events);
            if (events.some((e) => e.type === 'matchEnd')) this.onMatchEnd(room);
          }
        }
        const snap = room.shouldSendSnapshot(now);
        if (snap.tv || snap.phones) this.io.snapshot(room, snap.phones);
      } else if (room.phase === 'results' && room.resultsAt && now >= room.resultsAt) {
        room.resultsAt = null;
      }
    }
    this.hostGrace(now);
  }

  private hostGrace(now: number): void {
    for (const room of this.rooms.values()) {
      const host = room.hostId ? room.players.get(room.hostId) : null;
      if (host && !host.connected && host.disconnectedAt !== null && now - host.disconnectedAt > room.settings.reconnectGraceSec * 1000) {
        const next = room.approved().filter((p) => p.connected && p.id !== host.id).sort((a, b) => a.joinedAt - b.joinedAt)[0];
        if (next) {
          room.hostId = next.id;
          this.io.state(room);
        }
      }
    }
  }

  private feedbackFor(room: Room, events: MatchEvent[]): void {
    const idOf = (slot: 0 | 1) => room.simSlots[slot];
    const send = (slot: 0 | 1, f: PhoneFeedback) => {
      const id = idOf(slot);
      if (id) this.io.feedback(room, id, f);
    };
    for (const e of events) {
      switch (e.type) {
        case 'hit':
          if (e.stroke !== 'serve' || true) send(e.player, { kind: e.timing === 'perfect' ? 'perfect' : 'contact', timing: e.timing, speedKmh: e.speedKmh });
          break;
        case 'whiff':
          send(e.player, { kind: 'whiff', timing: e.timing });
          break;
        case 'call':
          if ((e.call === 'fault' || e.call === 'doubleFault') && e.player !== undefined) send(e.player, { kind: 'fault' });
          break;
        case 'serveReady':
          send(e.player, { kind: 'yourServe' });
          break;
        case 'point':
          if (room.settings.mode === 'rally' || room.settings.mode === 'practice') break;
          send(e.winner, { kind: 'pointWon' });
          send(e.winner === 0 ? 1 : 0, { kind: 'pointLost' });
          break;
        case 'matchEnd':
          if (e.winner !== null) {
            send(e.winner, { kind: 'victory' });
            send(e.winner === 0 ? 1 : 0, { kind: 'defeat' });
          }
          break;
        default:
          break;
      }
    }
  }

  private onMatchEnd(room: Room): void {
    const sim = room.sim!;
    const stats = sim.getStats();
    const score = sim.score.view();
    room.lastStats = stats;
    room.lastWinner = score.winner;
    room.lastScore = score;
    room.records.matchesPlayed++;
    room.records.longestRally = Math.max(room.records.longestRally, stats.longestRally);
    room.records.fastestServeKmh = Math.max(room.records.fastestServeKmh, stats.players[0].fastestServe, stats.players[1].fastestServe);
    if (room.settings.mode === 'rally') room.records.rallyChallengeBest = Math.max(room.records.rallyChallengeBest, score.rallyBest ?? 0);
    room.phase = 'results';
    room.resultsAt = this.now() + 3000;
    const names = room.simSlots.map((id, i) => {
      const p = id ? room.players.get(id) : undefined;
      return { nickname: p?.nickname ?? 'CPU', characterId: p?.characterId ?? sim.config.slots[i]!.characterId, kind: p ? ('human' as const) : ('ai' as const) };
    });
    this.store
      .saveMatch({
        roomCode: room.code, mode: room.settings.mode, court: room.settings.court, playerMode: room.settings.playerMode,
        aiDifficulty: room.simSlots[1] ? null : room.settings.aiDifficulty, players: names, winner: score.winner, score, stats, durationMs: stats.durationMs,
      })
      .catch(() => undefined);
    // The final frame stays on the TV; keep the sim so the results screen can show the last positions.
    this.io.state(room);
  }

  /** Remove idle rooms. With `force`, also rooms whose TV left a while ago. */
  cleanup(force = false): void {
    const now = this.now();
    for (const room of [...this.rooms.values()]) {
      const anyone = room.tvSocketId !== null || [...room.players.values()].some((p) => p.connected);
      const idle = now - room.lastActivity > this.opts.roomIdleMs;
      const tvGone = room.tvSocketId === null && room.tvDisconnectedAt !== null && now - room.tvDisconnectedAt > (force ? 60_000 : this.opts.roomIdleMs);
      if ((!anyone && idle) || tvGone) this.closeRoom(room, 'idle');
    }
  }

  metrics() {
    let players = 0;
    let matches = 0;
    for (const r of this.rooms.values()) {
      players += [...r.players.values()].filter((p) => p.connected).length;
      if (r.phase === 'match') matches++;
    }
    return { rooms: this.rooms.size, connectedPlayers: players, activeMatches: matches };
  }
}
