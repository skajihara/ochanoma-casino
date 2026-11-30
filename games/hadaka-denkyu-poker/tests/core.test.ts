import { describe, expect, it } from 'vitest';
import { cloneConfig, DEFAULT_CONFIG } from '../src/core/config';
import { exposureAt } from '../src/core/pendulum';
import { applyAction, createGame, legalActions, step } from '../src/core/rules';
import type { GameEvent, GameState, Seat } from '../src/core/types';
import { viewFor } from '../src/core/view';
import { CpuController } from '../src/ai/cpu';
import { PERSONALITIES } from '../src/ai/personalities';
import { MatchHost } from '../src/match/host';
import { HumanController } from '../src/match/human';
import { loopbackPair, RemoteController, type ClientToHost, type HostToClient } from '../src/match/transport';

function calmConfig() {
  const c = cloneConfig(DEFAULT_CONFIG);
  c.blackoutChance = 0;
  c.pendulum.draftPerSec = 0;
  c.pendulum.dealBump = [0, 0];
  return c;
}

function runUntil(s: GameState, pred: (s: GameState) => boolean, max = 10000): GameEvent[] {
  const all: GameEvent[] = [];
  for (let i = 0; i < max && !pred(s); i++) {
    const ev: GameEvent[] = [];
    step(s, ev);
    all.push(...ev);
  }
  return all;
}

function toBetting(s: GameState) {
  runUntil(s, (x) => x.phase === 'scribble' || x.phase === 'betting');
  if (s.phase === 'scribble') {
    applyAction(s, { type: 'scribble', player: 0, value: null }, []);
    applyAction(s, { type: 'scribble', player: 1, value: null }, []);
  }
  expect(s.phase).toBe('betting');
}

describe('ルール', () => {
  it('参加費を払って手が始まり、親でない方から動く', () => {
    const s = createGame(calmConfig(), 1);
    toBetting(s);
    expect(s.players[0].committed).toBe(1);
    expect(s.players[1].committed).toBe(1);
    expect(s.toAct).not.toBe(s.dealer);
  });

  it('両者チェックで勝負になり、大きい数字が勝つ', () => {
    const s = createGame(calmConfig(), 2);
    toBetting(s);
    s.players[0].card = 12;
    s.players[1].card = 3;
    const first = s.toAct;
    applyAction(s, { type: 'bet', player: first, kind: 'check' }, []);
    const ev: GameEvent[] = [];
    applyAction(s, { type: 'bet', player: (1 - first) as Seat, kind: 'check' }, ev);
    const end = ev.find((e) => e.type === 'handEnd');
    expect(end && end.type === 'handEnd' && end.result.winner).toBe(0);
    expect(s.players[0].chips).toBe(21);
    expect(s.players[1].chips).toBe(19);
  });

  it('ベット→レイズ→コールでチップが正しく動く', () => {
    const s = createGame(calmConfig(), 3);
    toBetting(s);
    s.players[0].card = 2;
    s.players[1].card = 9;
    const a = s.toAct;
    const b = (1 - a) as Seat;
    expect(applyAction(s, { type: 'bet', player: a, kind: 'bet' }, [])).toBe(true);
    expect(legalActions(s, b).toCall).toBe(2);
    expect(applyAction(s, { type: 'bet', player: b, kind: 'raise' }, [])).toBe(true);
    expect(applyAction(s, { type: 'bet', player: a, kind: 'call' }, [])).toBe(true);
    // 参加費1 + ベット2 + レイズ分2 = 5ずつ
    expect(s.lastResult?.pot).toBe(10);
    expect(s.players[1].chips).toBe(25);
    expect(s.players[0].chips).toBe(15);
  });

  it('手番でない操作や不正な操作は無視される', () => {
    const s = createGame(calmConfig(), 4);
    toBetting(s);
    const notMe = (1 - s.toAct) as Seat;
    expect(applyAction(s, { type: 'bet', player: notMe, kind: 'check' }, [])).toBe(false);
    expect(applyAction(s, { type: 'bet', player: s.toAct, kind: 'call' }, [])).toBe(false);
    expect(applyAction(s, { type: 'flick', player: notMe, power: 2 }, [])).toBe(false);
  });

  it('時間切れは、チェックできればチェック、できなければ降りる', () => {
    const s = createGame(calmConfig(), 5);
    toBetting(s);
    const a = s.toAct;
    const ev = runUntil(s, (x) => x.toAct !== a || x.phase !== 'betting');
    expect(ev.some((e) => e.type === 'bet' && e.auto && e.kind === 'check')).toBe(true);
    applyAction(s, { type: 'bet', player: s.toAct, kind: 'bet' }, []);
    const ev2 = runUntil(s, (x) => x.phase !== 'betting');
    expect(ev2.some((e) => e.type === 'bet' && e.auto && e.kind === 'fold')).toBe(true);
  });

  it('弾くと電球は相手側へ振れ、1手番に1回だけ', () => {
    const s = createGame(calmConfig(), 6);
    toBetting(s);
    s.bulb = { angle: 0, vel: 0 };
    const me = s.toAct;
    expect(applyAction(s, { type: 'flick', player: me, power: 3 }, [])).toBe(true);
    expect(applyAction(s, { type: 'flick', player: me, power: 1 }, [])).toBe(false);
    let maxOpp = 0;
    for (let i = 0; i < 40; i++) {
      step(s, []);
      maxOpp = Math.max(maxOpp, exposureAt(s.bulb.angle, (1 - me) as Seat, s.config.pendulum));
    }
    expect(maxOpp).toBeGreaterThan(0.9);
  });

  it('マジックは1手に1回、インクを消費する', () => {
    const s = createGame(calmConfig(), 7);
    runUntil(s, (x) => x.phase === 'scribble');
    expect(applyAction(s, { type: 'scribble', player: 0, value: 13 }, [])).toBe(true);
    expect(s.players[0].ink).toBe(2);
    expect(applyAction(s, { type: 'scribble', player: 0, value: 5 }, [])).toBe(false);
    expect(applyAction(s, { type: 'scribble', player: 1, value: 99 }, [])).toBe(false);
  });
});

describe('ビュー（隠し情報）', () => {
  it('透けていなければ相手の札も落書きも一切入らない', () => {
    const s = createGame(calmConfig(), 8);
    runUntil(s, (x) => x.phase === 'scribble');
    applyAction(s, { type: 'scribble', player: 1, value: 11 }, []);
    applyAction(s, { type: 'scribble', player: 0, value: null }, []);
    s.bulb = { angle: 0, vel: 0 };
    const v = viewFor(s, 0);
    expect(v.opp.glyphs).toEqual([]);
    expect(v.opp.revealedCard).toBeNull();
    expect(JSON.stringify(v)).not.toContain('"scribble":11');
    expect(v.opp.ink).toBe(2);
  });

  it('相手側に振れると、本物と落書きの2つが見える（どちらが本物かは区別できない）', () => {
    const s = createGame(calmConfig(), 9);
    runUntil(s, (x) => x.phase === 'scribble');
    applyAction(s, { type: 'scribble', player: 1, value: 11 }, []);
    applyAction(s, { type: 'scribble', player: 0, value: null }, []);
    s.bulb = { angle: -0.6, vel: 0 }; // 席1側
    const v = viewFor(s, 0);
    expect(v.opp.exposure).toBe(1);
    const values = v.opp.glyphs.map((g) => g.value).sort((a, b) => a - b);
    expect(values).toEqual([s.players[1].card!, 11].sort((a, b) => a - b));
    expect(Object.keys(v.opp.glyphs[0]).sort()).toEqual(['slot', 'value']);
    expect(Object.keys(v.opp.glyphs[1]).sort()).toEqual(['slot', 'value']);
    // 席1側に振れているとき、席0の札は透けない
    expect(viewFor(s, 1).opp.glyphs).toEqual([]);
  });

  it('電球が真後ろ近くまで振れたときだけ、マジックの字（偽物）がテカって見分けられる', () => {
    const s = createGame(calmConfig(), 9);
    runUntil(s, (x) => x.phase === 'scribble');
    applyAction(s, { type: 'scribble', player: 1, value: 11 }, []);
    applyAction(s, { type: 'scribble', player: 0, value: null }, []);
    s.bulb = { angle: -0.8, vel: 0 };
    const g = viewFor(s, 0).opp.glyphs;
    expect(g.filter((x) => x.marker).map((x) => x.value)).toEqual([11]);
    expect(g.find((x) => !x.marker)!.value).toBe(s.players[1].card);
  });

  it('電球が切れている間は透けない', () => {
    const s = createGame(calmConfig(), 10);
    toBetting(s);
    s.bulb = { angle: -0.8, vel: 0 };
    s.darkTicks = 100;
    expect(viewFor(s, 0).opp.glyphs).toEqual([]);
  });
});

describe('再現性と通し対戦', () => {
  function cpuMatch(seed: number, a = 0, b = 1) {
    const cfg = cloneConfig(DEFAULT_CONFIG);
    const host = new MatchHost({ config: cfg, seed }, [
      new CpuController(0, PERSONALITIES[a], seed + 11),
      new CpuController(1, PERSONALITIES[b], seed + 22),
    ]);
    let n = 0;
    while (!host.finished && n < 60 * 60 * 60) {
      host.tick();
      n++;
    }
    return host.state;
  }

  it('同じシードなら同じ結果になる', () => {
    const x = cpuMatch(42);
    const y = cpuMatch(42);
    expect(JSON.stringify(x)).toBe(JSON.stringify(y));
  });

  it('CPU同士で試合が最後まで進み、チップの総数が保たれる', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const s = cpuMatch(seed, seed % 3, (seed + 1) % 3);
      expect(s.phase).toBe('matchEnd');
      expect(s.players[0].chips + s.players[1].chips).toBe(40);
    }
  });

  it('リモート用コントローラ経由でも操作が届く（通信対戦の配線確認）', async () => {
    const cfg = calmConfig();
    const [hostSide, clientSide] = loopbackPair<HostToClient, ClientToHost>();
    const remote = new RemoteController(1, hostSide);
    const local = new HumanController(0);
    const host = new MatchHost({ config: cfg, seed: 77 }, [local, remote]);
    let lastClientView: HostToClient['view'] | null = null;
    clientSide.onMessage((m) => {
      lastClientView = m.view;
    });
    for (let i = 0; i < 200 && host.state.phase !== 'scribble'; i++) host.tick();
    await new Promise((r) => setTimeout(r, 0));
    expect(lastClientView).not.toBeNull();
    expect(lastClientView!.seat).toBe(1);
    // 相手が席0を名乗っても、ホストは席1として扱う
    clientSide.send({ kind: 'action', action: { type: 'scribble', value: 7 } });
    await new Promise((r) => setTimeout(r, 0));
    host.tick();
    expect(host.state.players[1].scribble).toBe(7);
    expect(host.state.players[0].scribble).toBeNull();
  });
});
