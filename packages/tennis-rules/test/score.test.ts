import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '@swing/shared';
import { formatFromSettings, TennisScore, RallyReferee } from '../src';

const fmt = (o: Partial<typeof DEFAULT_SETTINGS>) => formatFromSettings({ ...DEFAULT_SETTINGS, ...o });
const winGame = (s: TennisScore, p: 0 | 1) => {
  for (let i = 0; i < 4; i++) s.pointWon(p);
};

describe('game scoring', () => {
  it('counts love, 15, 30, 40, game', () => {
    const s = new TennisScore(fmt({ mode: 'standard' }));
    expect(s.pointLabels()).toEqual(['0', '0']);
    s.pointWon(0);
    expect(s.pointLabels()).toEqual(['15', '0']);
    expect(s.callText()).toBe('Fifteen-love');
    s.pointWon(0);
    s.pointWon(1);
    expect(s.callText()).toBe('Thirty-fifteen');
    s.pointWon(0);
    expect(s.pointLabels()).toEqual(['40', '15']);
    const r = s.pointWon(0);
    expect(r.gameWon).toBe(0);
    expect(s.view().games).toEqual([1, 0]);
  });

  it('handles deuce and advantage', () => {
    const s = new TennisScore(fmt({ mode: 'standard' }));
    for (let i = 0; i < 3; i++) {
      s.pointWon(0);
      s.pointWon(1);
    }
    expect(s.callText()).toBe('Deuce');
    expect(s.view().label).toBe('Deuce');
    s.pointWon(1);
    expect(s.pointLabels()).toEqual(['40', 'AD']);
    expect(s.callText()).toBe('Advantage receiver');
    s.pointWon(0);
    expect(s.callText()).toBe('Deuce');
    s.pointWon(0);
    expect(s.callText()).toBe('Advantage server');
    expect(s.pointWon(0).gameWon).toBe(0);
  });

  it('no-ad scoring decides at 40-40 with one point', () => {
    const s = new TennisScore(fmt({ mode: 'quick', quickNoAd: true }));
    for (let i = 0; i < 3; i++) {
      s.pointWon(0);
      s.pointWon(1);
    }
    expect(s.callText()).toBe('Deciding point');
    expect(s.pointWon(1).gameWon).toBe(1);
  });

  it('alternates service boxes', () => {
    const s = new TennisScore(fmt({ mode: 'standard' }));
    expect(s.serviceBox).toBe('deuce');
    s.pointWon(0);
    expect(s.serviceBox).toBe('ad');
    s.pointWon(0);
    expect(s.serviceBox).toBe('deuce');
  });

  it('rotates the server every game and changes ends after odd games', () => {
    const s = new TennisScore(fmt({ mode: 'standard' }));
    expect(s.server).toBe(0);
    let r = { changeEnds: false } as { changeEnds: boolean };
    for (let i = 0; i < 4; i++) r = s.pointWon(0);
    expect(s.server).toBe(1);
    expect(r.changeEnds).toBe(true);
    expect(s.ends).toEqual([1, 0]);
    for (let i = 0; i < 4; i++) r = s.pointWon(0);
    expect(r.changeEnds).toBe(false);
    expect(s.server).toBe(0);
  });
});

describe('sets and tie-breaks', () => {
  it('standard set: 6-4 wins, 6-5 does not, tie-break at 6-6', () => {
    const s = new TennisScore(fmt({ mode: 'standard' }));
    for (let i = 0; i < 5; i++) {
      winGame(s, 0);
      winGame(s, 1);
    }
    winGame(s, 0);
    expect(s.matchOver).toBe(false);
    expect(s.view().games).toEqual([6, 5]);
    winGame(s, 1);
    expect(s.inTiebreak).toBe(true);
    expect(s.view().label).toBe('Tie-break');
  });

  it('tie-break serve rotation: 1 point then every 2, ends every 6', () => {
    const s = new TennisScore(fmt({ mode: 'standard' }));
    for (let i = 0; i < 6; i++) {
      winGame(s, 0);
      winGame(s, 1);
    }
    expect(s.inTiebreak).toBe(true);
    const first = s.server;
    const servers: number[] = [s.server];
    let changes = 0;
    for (let i = 0; i < 6; i++) {
      const r = s.pointWon((i % 2) as 0 | 1);
      if (r.changeEnds) changes++;
      servers.push(s.server);
    }
    const o = first === 0 ? 1 : 0;
    expect(servers).toEqual([first, o, o, first, first, o, o]);
    expect(changes).toBe(1);
  });

  it('tie-break needs two clear points and finishes the set 7-6', () => {
    const s = new TennisScore(fmt({ mode: 'standard' }));
    for (let i = 0; i < 6; i++) {
      winGame(s, 0);
      winGame(s, 1);
    }
    for (let i = 0; i < 6; i++) {
      s.pointWon(0);
      s.pointWon(1);
    }
    expect(s.pointLabels()).toEqual(['6', '6']);
    s.pointWon(0);
    expect(s.matchOver).toBe(false);
    s.pointWon(0);
    expect(s.matchOver).toBe(true);
    expect(s.winner).toBe(0);
    expect(s.view().sets[0]).toEqual([7, 6]);
  });

  it('quick match: first to 3 games, tie-break at 2-2', () => {
    const s = new TennisScore(fmt({ mode: 'quick', quickNoAd: false }));
    winGame(s, 0);
    winGame(s, 1);
    winGame(s, 0);
    winGame(s, 1);
    expect(s.inTiebreak).toBe(true);
    for (let i = 0; i < 7; i++) s.pointWon(1);
    expect(s.matchOver).toBe(true);
    expect(s.winner).toBe(1);
    expect(s.view().sets[0]).toEqual([2, 3]);
  });

  it('best of three with match tie-break in the final set', () => {
    const s = new TennisScore(fmt({ mode: 'full', fullBestOf: 3, finalSet: 'matchTiebreak' }));
    for (let i = 0; i < 6; i++) winGame(s, 0);
    for (let i = 0; i < 6; i++) winGame(s, 1);
    expect(s.view().setsWon).toEqual([1, 1]);
    expect(s.inTiebreak).toBe(true);
    for (let i = 0; i < 9; i++) s.pointWon(0);
    expect(s.matchOver).toBe(false);
    s.pointWon(0);
    expect(s.matchOver).toBe(true);
    expect(s.winner).toBe(0);
  });

  it('advantage final set has no tie-break', () => {
    const s = new TennisScore(fmt({ mode: 'full', fullBestOf: 3, finalSet: 'advantage' }));
    for (let i = 0; i < 6; i++) winGame(s, 0);
    for (let i = 0; i < 6; i++) winGame(s, 1);
    for (let i = 0; i < 6; i++) {
      winGame(s, 0);
      winGame(s, 1);
    }
    expect(s.inTiebreak).toBe(false);
    winGame(s, 0);
    winGame(s, 0);
    expect(s.matchOver).toBe(true);
  });

  it('tie-break challenge to 10 needs a 2 point margin', () => {
    const s = new TennisScore(fmt({ mode: 'tiebreak', tiebreakTarget: 10 }));
    for (let i = 0; i < 9; i++) {
      s.pointWon(0);
      s.pointWon(1);
    }
    s.pointWon(0);
    expect(s.matchOver).toBe(false);
    s.pointWon(0);
    expect(s.matchOver).toBe(true);
  });

  it('arcade is first to target', () => {
    const s = new TennisScore(fmt({ mode: 'arcade', arcadeTarget: 5 }));
    for (let i = 0; i < 4; i++) s.pointWon(1);
    expect(s.matchOver).toBe(false);
    s.pointWon(1);
    expect(s.matchOver).toBe(true);
    expect(s.winner).toBe(1);
  });

  it('reports match point and break point', () => {
    const s = new TennisScore(fmt({ mode: 'quick', quickNoAd: false }));
    winGame(s, 0);
    winGame(s, 0); // 2-0, player 0 serves game 3
    s.pointWon(0);
    s.pointWon(0);
    s.pointWon(0);
    expect(s.pressure()).toEqual({ kind: 'matchPoint', for: 0 });
    const t = new TennisScore(fmt({ mode: 'standard' }));
    t.pointWon(1);
    t.pointWon(1);
    t.pointWon(1);
    expect(t.pressure()).toEqual({ kind: 'breakPoint', for: 1 });
  });
});

describe('faults', () => {
  it('second fault is a double fault awarded to the receiver', () => {
    const s = new TennisScore(fmt({ mode: 'standard' }));
    expect(s.fault().result).toBe('second');
    expect(s.secondServe).toBe(true);
    const r = s.fault();
    expect(r.result).toBe('double');
    expect(s.pointLabels()).toEqual(['0', '15']);
    expect(s.secondServe).toBe(false);
  });
});

describe('referee', () => {
  const ref = () => {
    const r = new RallyReferee();
    r.begin([0, 1], 'deuce');
    return r;
  };
  it('serve into the correct box is in play; wrong box is a fault', () => {
    const r = ref();
    r.serve(0);
    // Player 0 at z>0 serving deuce: target box x<0 (server's left), z in [-6.4, 0].
    expect(r.bounce(-2, -4).type).toBe('continue');
    const r2 = ref();
    r2.serve(0);
    expect(r2.bounce(2, -4)).toMatchObject({ type: 'fault' });
    const r3 = ref();
    r3.serve(0);
    expect(r3.bounce(-2, -7.5)).toMatchObject({ type: 'fault', reason: 'out' });
  });

  it('let when the serve clips the net and lands in the box', () => {
    const r = ref();
    r.serve(0);
    r.net();
    expect(r.bounce(-1, -3).type).toBe('let');
  });

  it('a serve that lands on the line is good', () => {
    const r = ref();
    r.serve(0);
    expect(r.bounce(-0.01, -6.42).type).toBe('continue');
  });

  it('rally: out ball loses, double bounce wins, net loses', () => {
    let r = ref();
    r.serve(0);
    r.bounce(-2, -4);
    r.hit(1);
    expect(r.bounce(0, 12.5)).toMatchObject({ type: 'point', winner: 0, reason: 'out' });
    r = ref();
    r.serve(0);
    r.bounce(-2, -4);
    r.hit(1);
    r.bounce(1, 8);
    expect(r.bounce(1, 14)).toMatchObject({ type: 'point', winner: 1, reason: 'winner' });
    r = ref();
    r.serve(0);
    r.bounce(-2, -4);
    r.hit(1);
    r.net();
    expect(r.bounce(0, -1)).toMatchObject({ type: 'point', winner: 0, reason: 'net' });
  });

  it('unreturned serve is an ace', () => {
    const r = ref();
    r.serve(0);
    r.bounce(-2, -4);
    expect(r.bounce(-3, -14)).toMatchObject({ type: 'point', winner: 0, reason: 'ace' });
  });

  it('volleys are legal during a rally but not on the return of serve', () => {
    let r = ref();
    r.serve(0);
    expect(r.hit(1)).toMatchObject({ type: 'point', winner: 0 });
    r = ref();
    r.serve(0);
    r.bounce(-2, -4);
    r.hit(1);
    expect(r.hit(0).type).toBe('continue');
  });
});
