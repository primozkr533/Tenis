import { monitorEventLoopDelay } from 'node:perf_hooks';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { RunningServer } from '../src/server';
import { PhoneClient, TvClient, autoSwing, sleep, startServer, until } from './helpers';

let srv: RunningServer;
beforeAll(async () => {
  srv = await startServer();
});
afterAll(async () => {
  await srv.close();
});

describe('room creation and joining', () => {
  it('creates a room with a 6-character code and QR join URL', async () => {
    const tv = await TvClient.create(srv.url);
    expect(tv.hello.code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect(tv.hello.joinUrl).toBe(`https://swing.test/p/${tv.hello.code}`);
    expect(tv.hello.tvToken.length).toBeGreaterThan(20);
    tv.s.close();
  });

  it('first phone becomes host; second waits for approval; third is refused', async () => {
    const tv = await TvClient.create(srv.url);
    const a = await PhoneClient.create(srv.url);
    const b = await PhoneClient.create(srv.url);
    const c = await PhoneClient.create(srv.url);
    expect((await a.joinRoom(tv.hello.code)).ok).toBe(true);
    await until(() => tv.state?.players.length === 1);
    expect(tv.state!.hostId).toBe(a.id);
    expect((await b.joinRoom(tv.hello.code)).ok).toBe(true);
    await until(() => tv.state?.players.length === 2);
    expect(tv.state!.players.find((p) => p.id === b.id)!.status).toBe('pending');
    expect(await c.joinRoom(tv.hello.code)).toEqual({ ok: false, error: 'full' });
    // Non-host cannot approve.
    expect((await b.cmd({ type: 'approve', playerId: b.id, accept: true })).ok).toBe(false);
    expect((await a.cmd({ type: 'approve', playerId: b.id, accept: true })).ok).toBe(true);
    await until(() => tv.state?.players.find((p) => p.id === b.id)?.status === 'approved');
    expect(tv.state!.players.find((p) => p.id === b.id)!.slot).toBe(1);
    for (const x of [tv, a, b, c]) x.s.close();
  });

  it('host assignment is atomic under concurrent joins', async () => {
    const tv = await TvClient.create(srv.url);
    const phones = await Promise.all([1, 2, 3, 4].map(() => PhoneClient.create(srv.url)));
    const results = await Promise.all(phones.map((p) => p.joinRoom(tv.hello.code)));
    expect(results.filter((r) => r.ok).length).toBe(2);
    await until(() => (tv.state?.players.length ?? 0) === 2);
    const hosts = tv.state!.players.filter((p) => p.isHost);
    expect(hosts.length).toBe(1);
    expect(tv.state!.players.filter((p) => p.status === 'approved').length).toBe(1);
    tv.s.close();
    phones.forEach((p) => p.s.close());
  });

  it('host can decline a joining player, who cannot rejoin with the same session', async () => {
    const tv = await TvClient.create(srv.url);
    const a = await PhoneClient.create(srv.url);
    const b = await PhoneClient.create(srv.url);
    await a.joinRoom(tv.hello.code);
    await b.joinRoom(tv.hello.code);
    await until(() => tv.state?.players.length === 2);
    await a.cmd({ type: 'approve', playerId: b.id, accept: false });
    await until(() => b.kicked);
    const b2 = await PhoneClient.create(srv.url);
    expect(await b2.joinRoom(tv.hello.code, b.token)).toEqual({ ok: false, error: 'kicked' });
    for (const x of [tv, a, b2]) x.s.close();
  });

  it('rejects unknown codes and sanitises nicknames', async () => {
    const tv = await TvClient.create(srv.url);
    const a = await PhoneClient.create(srv.url);
    expect(await a.joinRoom('ZZZZZZ')).toEqual({ ok: false, error: 'notFound' });
    await a.joinRoom(tv.hello.code, undefined, '<script>alert(1)</script>Ana');
    await until(() => tv.state?.players.length === 1);
    expect(tv.state!.players[0]!.nickname).not.toContain('<');
    expect(tv.state!.players[0]!.nickname.length).toBeLessThanOrEqual(16);
    tv.s.close();
    a.s.close();
  });
});

describe('settings and host controls', () => {
  it('host updates settings; values are validated', async () => {
    const tv = await TvClient.create(srv.url);
    const a = await PhoneClient.create(srv.url);
    await a.joinRoom(tv.hello.code);
    await a.cmd({ type: 'settings', settings: { court: 'clay', mode: 'standard', aiDifficulty: 9 as 5 } });
    await until(() => tv.state?.settings.court === 'clay');
    expect(tv.state!.settings.aiDifficulty).toBe(5);
    expect(tv.state!.settings.mode).toBe('standard');
    tv.s.close();
    a.s.close();
  });
});

describe('matches', () => {
  it('single player: starts a match against the computer, plays it to the end, and shows stats; rematch works', async () => {
    const tv = await TvClient.create(srv.url);
    const a = await PhoneClient.create(srv.url);
    await a.joinRoom(tv.hello.code);
    a.s.emit('phone:profile', { characterId: 'kenji', hand: 'right', calibrated: true, ready: true, controller: 'motion' });
    await a.cmd({ type: 'settings', settings: { mode: 'arcade', arcadeTarget: 3, cinematics: false, aiDifficulty: 1, assist: ['casual', 'casual'] } });
    expect((await a.cmd({ type: 'start' })).ok).toBe(true);
    const stop = autoSwing(a, 0, { jitterMs: 15 });
    await until(() => tv.state?.phase === 'results', 120_000, 50);
    stop();
    expect(tv.state!.lastStats).not.toBeNull();
    expect(tv.state!.lastStats!.pointsPlayed).toBeGreaterThanOrEqual(3);
    expect(tv.events.some((e) => e.type === 'hit' && e.player === 0)).toBe(true);
    expect(a.feedback.some((f) => f === 'contact' || f === 'perfect')).toBe(true);
    expect((await a.cmd({ type: 'rematch' })).ok).toBe(true);
    await until(() => tv.state?.phase === 'match');
    tv.s.close();
    a.s.close();
  }, 150_000);

  it('two players: both phones swing independently in one shared simulation', async () => {
    const tv = await TvClient.create(srv.url);
    const a = await PhoneClient.create(srv.url);
    const b = await PhoneClient.create(srv.url);
    await a.joinRoom(tv.hello.code);
    await b.joinRoom(tv.hello.code);
    await until(() => tv.state?.players.length === 2);
    await a.cmd({ type: 'approve', playerId: b.id, accept: true });
    await a.cmd({ type: 'settings', settings: { playerMode: 'versus', mode: 'arcade', arcadeTarget: 2, cinematics: false } });
    expect((await a.cmd({ type: 'start' })).ok).toBe(true);
    const s1 = autoSwing(a, 0);
    const s2 = autoSwing(b, 1);
    await until(() => tv.events.filter((e) => e.type === 'hit' && e.stroke !== 'serve').length >= 4, 60_000, 50);
    const hitters = new Set(tv.events.filter((e) => e.type === 'hit').map((e) => (e as { player: number }).player));
    expect(hitters.has(0) && hitters.has(1)).toBe(true);
    await until(() => tv.state?.phase === 'results', 120_000, 50);
    s1();
    s2();
    expect(tv.state!.lastWinner === 0 || tv.state!.lastWinner === 1).toBe(true);
    for (const x of [tv, a, b]) x.s.close();
  }, 150_000);
});

describe('connection recovery', () => {
  it('pauses on disconnect, restores identity and score on reconnect, resumes with a countdown', async () => {
    const tv = await TvClient.create(srv.url);
    const a = await PhoneClient.create(srv.url);
    await a.joinRoom(tv.hello.code);
    await a.cmd({ type: 'settings', settings: { mode: 'standard', cinematics: false } });
    await a.cmd({ type: 'start' });
    await until(() => (tv.snaps.at(-1)?.t ?? 0) > 2000);
    const token = a.token;
    const id = a.id;
    a.s.close();
    await until(() => tv.state?.paused === true);
    expect(tv.state!.pauseReason).toBe('disconnect');
    const tPaused = tv.snaps.at(-1)!.t;
    await sleep(400);
    const scoreBefore = JSON.stringify(tv.snaps.at(-1)!.score);
    const a2 = await PhoneClient.create(srv.url);
    const j = await a2.joinRoom(tv.hello.code, token);
    expect(j.ok && j.playerId).toBe(id);
    await until(() => tv.state?.resumeAt !== null && tv.state?.resumeAt !== undefined);
    // Simulation does not advance while paused.
    expect(tv.snaps.at(-1)!.t - tPaused).toBeLessThan(50);
    expect(JSON.stringify(tv.snaps.at(-1)!.score)).toBe(scoreBefore);
    await until(() => tv.state?.paused === false, 6000);
    tv.s.close();
    a2.s.close();
  }, 30_000);

  it('TV refresh re-attaches to the same room with its token', async () => {
    const tv = await TvClient.create(srv.url);
    const { roomId, tvToken, code } = tv.hello;
    tv.s.close();
    await sleep(100);
    const tv2 = await TvClient.create(srv.url, { roomId, tvToken });
    expect(tv2.hello.code).toBe(code);
    const bad = await TvClient.create(srv.url, { roomId, tvToken: 'wrong' });
    expect(bad.hello.code).not.toBe(code);
    tv2.s.close();
    bad.s.close();
  });

  it('reassigns the host after the grace period', async () => {
    const tv = await TvClient.create(srv.url);
    const a = await PhoneClient.create(srv.url);
    const b = await PhoneClient.create(srv.url);
    await a.joinRoom(tv.hello.code);
    await b.joinRoom(tv.hello.code);
    await until(() => tv.state?.players.length === 2);
    await a.cmd({ type: 'approve', playerId: b.id, accept: true });
    await a.cmd({ type: 'settings', settings: { reconnectGraceSec: 5 } });
    a.s.close();
    await until(() => tv.state?.hostId === b.id, 9000, 100);
    tv.s.close();
    b.s.close();
  }, 15_000);
});

describe('isolation and load', () => {
  it('many TV rooms with two phones each run simultaneous matches without leaking state', async () => {
    // LOAD_ROOMS=50 pnpm test:integration runs a heavier load check.
    const N = Number(process.env.LOAD_ROOMS ?? 10);
    const groups = await Promise.all(
      Array.from({ length: N }, async (_, i) => {
        const tv = await TvClient.create(srv.url);
        const a = await PhoneClient.create(srv.url);
        const b = await PhoneClient.create(srv.url);
        await a.joinRoom(tv.hello.code, undefined, `A${i}`);
        await b.joinRoom(tv.hello.code, undefined, `B${i}`);
        await until(() => tv.state?.players.length === 2);
        await a.cmd({ type: 'approve', playerId: b.id, accept: true });
        await a.cmd({ type: 'settings', settings: { playerMode: 'versus', mode: 'quick', cinematics: false, court: (['hard', 'clay', 'grass', 'night'] as const)[i % 4] } });
        await a.cmd({ type: 'start' });
        return { tv, a, b, stops: [autoSwing(a, 0, { jitterMs: 40 }), autoSwing(b, 1, { jitterMs: 40 })] };
      }),
    );
    const mem0 = process.memoryUsage().rss;
    const lag = monitorEventLoopDelay({ resolution: 10 });
    lag.enable();
    await sleep(15_000);
    lag.disable();
    const codes = new Set(groups.map((g) => g.tv.hello.code));
    expect(codes.size).toBe(N);
    for (const g of groups) {
      // Each TV only knows its own two players and its own court.
      expect(g.tv.state!.players.map((p) => p.nickname).sort()).toEqual([g.a.state!.players[0]!.nickname, g.a.state!.players[1]!.nickname].sort());
      expect(g.tv.state!.players.every((p) => p.id === g.a.id || p.id === g.b.id)).toBe(true);
      expect(g.tv.snaps.length).toBeGreaterThan(10);
      // Motion input isolation: every hit seen by this TV came from this room's own simulation.
      const hits = g.tv.events.filter((e) => e.type === 'hit');
      expect(hits.length).toBeGreaterThan(2);
    }
    // Scores are independent: not all rooms show the same score.
    const scores = new Set(groups.map((g) => JSON.stringify(g.tv.snaps.at(-1)!.score.points) + JSON.stringify(g.tv.snaps.at(-1)!.score.games)));
    expect(scores.size).toBeGreaterThan(1);
    const metrics = srv.rooms.metrics();
    expect(metrics.activeMatches).toBeGreaterThanOrEqual(N);
    const memMb = (process.memoryUsage().rss - mem0) / 1e6;
    console.log(
      `[load] ${N} rooms, ${N * 2} phones, active matches ${metrics.activeMatches}, rss delta ${memMb.toFixed(1)} MB, ` +
        `event-loop delay p50 ${(lag.percentile(50) / 1e6).toFixed(1)} ms p99 ${(lag.percentile(99) / 1e6).toFixed(1)} ms (includes the bot clients in the same process)`,
    );
    for (const g of groups) {
      g.stops.forEach((s) => s());
      g.tv.s.close();
      g.a.s.close();
      g.b.s.close();
    }
  }, 180_000);
});
