import { describe, expect, it } from 'vitest';
import { loopbackPair, RemoteController, type ClientToHost, type HostToClient } from '@ochanoma/kit/transport';
import { ChinchiroCpu } from '../src/ai/cpu';
import { CHINCHIRO_CPUS } from '../src/ai/personalities';
import { cloneConfig, DEFAULT_CONFIG } from '../src/core/config';
import { HumanController, MatchHost } from '../src/core/module';
import { applyAction, createGame, legalActions, roller, stanceMultipliers, step } from '../src/core/rules';
import type { ActionInput, ChinchiroView, GameEvent, GameState, Seat } from '../src/core/types';
import { viewFor } from '../src/core/view';
import { compareYaku, evalFaces, payout, specialYaku } from '../src/core/yaku';

function calm() {
  const c = cloneConfig(DEFAULT_CONFIG);
  c.eventChance = 0;
  return { ...c, stage: 'asagohan' as const };
}

function runUntil(s: GameState, pred: (s: GameState) => boolean, max = 60 * 60): GameEvent[] {
  const all: GameEvent[] = [];
  for (let i = 0; i < max && !pred(s); i++) {
    const ev: GameEvent[] = [];
    step(s, ev);
    all.push(...ev);
  }
  return all;
}

describe('役', () => {
  it('強さの順', () => {
    const order = [[1, 1, 1], [6, 6, 6], [2, 2, 2], [4, 5, 6], [3, 3, 6], [5, 5, 1], [1, 3, 5], [1, 2, 3]].map(evalFaces);
    for (let i = 0; i + 1 < order.length; i++) expect(compareYaku(order[i], order[i + 1])).toBe(1);
    expect(evalFaces([2, 5, 2]).kind).toBe('me');
    expect(evalFaces([2, 5, 2]).n).toBe(5);
    expect(evalFaces([1, 3, 5]).kind).toBe('menashi');
  });
  it('箸立ちが最強、ションベンは目なしより下、ヒフミは最弱で倍払い', () => {
    const h = specialYaku('hashidachi', [1, 2, 3]);
    expect(compareYaku(h, evalFaces([1, 1, 1]))).toBe(1);
    expect(compareYaku(specialYaku('shonben', []), evalFaces([1, 3, 5]))).toBe(-1);
    expect(payout(evalFaces([4, 4, 2]), evalFaces([1, 2, 3]), 3)).toBe(6);
    expect(payout(evalFaces([1, 1, 1]), evalFaces([4, 4, 2]), 2)).toBe(10);
  });
});

describe('進行', () => {
  it('子が賭け金を決め、親から振る', () => {
    const s = createGame(calm(), 1);
    runUntil(s, (x) => x.round > 0 && x.phase === 'stake');
    const ko = (1 - s.oya) as Seat;
    expect(legalActions(s, s.oya).stake).toBe(false);
    expect(applyAction(s, { type: 'stake', player: ko, amount: 3 }, [])).toBe(true);
    expect(s.stake).toBe(3);
    expect(s.phase).toBe('aim');
    expect(roller(s)).toBe(s.oya);
    expect(applyAction(s, { type: 'throw', player: ko, vessel: 'nabe' }, [])).toBe(false);
    expect(applyAction(s, { type: 'throw', player: s.oya, vessel: 'nabe' }, [])).toBe(true);
    expect(s.phase).toBe('rolling');
  });

  it('返しは振っていない側だけ、器ごとの受付時間内だけ', () => {
    const s = createGame(calm(), 2);
    runUntil(s, (x) => x.round > 0 && x.phase === 'stake');
    applyAction(s, { type: 'stake', player: (1 - s.oya) as Seat, amount: 1 }, []);
    applyAction(s, { type: 'throw', player: s.oya, vessel: 'chawan' }, []);
    const ko = (1 - s.oya) as Seat;
    runUntil(s, (x) => x.rollTicks >= 10);
    expect(legalActions(s, s.oya).flip).toBe(false);
    expect(legalActions(s, ko).flip).toBe(true);
    runUntil(s, (x) => x.rollTicks > 0.8 * 60 + 1 || x.phase !== 'rolling');
    expect(legalActions(s, ko).flip).toBe(false);
  });

  it('押さえ込み：相手の型は出し合いが終わるまで見えず、連打は1tick1回まで', () => {
    const s = createGame(calm(), 3);
    runUntil(s, (x) => x.round > 0 && x.phase === 'stake');
    const ko = (1 - s.oya) as Seat;
    applyAction(s, { type: 'stake', player: ko, amount: 1 }, []);
    applyAction(s, { type: 'throw', player: s.oya, vessel: 'nabe' }, []);
    runUntil(s, (x) => x.rollTicks >= 12);
    expect(applyAction(s, { type: 'flip', player: ko }, [])).toBe(true);
    expect(s.phase).toBe('struggle');
    applyAction(s, { type: 'stance', player: s.oya, stance: 2 }, []);
    expect(viewFor(s, ko).struggle!.oppStance).toBeNull();
    runUntil(s, (x) => x.struggle?.stage === 'mash');
    expect(viewFor(s, ko).struggle!.oppStance).toBe(2);
    expect(applyAction(s, { type: 'mash', player: ko }, [])).toBe(true);
    expect(applyAction(s, { type: 'mash', player: ko }, [])).toBe(false);
  });

  it('型の相性', () => {
    expect(stanceMultipliers([0, 1], 0, false).r).toBeCloseTo(1.6); // 持ち上げ vs 肘：返す側の読み勝ち
    expect(stanceMultipliers([0, 0], 0, false).r).toBeCloseTo(0.6); // 持ち上げ vs 両手：読まれた
    const face = stanceMultipliers([1, 2], 0, true);
    expect(face.mikanFace).toBe(true);
    expect(face.d).toBeLessThan(1);
  });

  function flipSucceeds(s: GameState, ko: Seat): GameEvent[] {
    runUntil(s, (x) => x.rollTicks >= 12);
    applyAction(s, { type: 'flip', player: ko }, []);
    runUntil(s, (x) => x.struggle?.stage === 'mash');
    const ev: GameEvent[] = [];
    for (let i = 0; i < 40; i++) {
      applyAction(s, { type: 'mash', player: ko }, ev);
      step(s, ev);
    }
    ev.push(...runUntil(s, (x) => x.phase === 'aim' || x.phase === 'result'));
    return ev;
  }

  it('返しが成功すると振り直し。ただし返された回は使ったことになり、返した側は片付け代を払う', () => {
    const s = createGame(calm(), 4);
    runUntil(s, (x) => x.round > 0 && x.phase === 'stake');
    const ko = (1 - s.oya) as Seat;
    applyAction(s, { type: 'stake', player: ko, amount: 1 }, []);
    applyAction(s, { type: 'throw', player: s.oya, vessel: 'nabe' }, []);
    const ev = flipSucceeds(s, ko);
    expect(ev.some((e) => e.type === 'flip' && e.fee === 1)).toBe(true);
    expect(s.phase).toBe('aim');
    expect(s.attempts).toBe(1);
    expect(s.players[ko].flips).toBe(2);
    expect(s.players[ko].coins).toBe(19);
    expect(s.players[s.oya].coins).toBe(21);
  });

  it('3回目を返されると、振り直せずに目なしで確定する', () => {
    const s = createGame(calm(), 6);
    runUntil(s, (x) => x.round > 0 && x.phase === 'stake');
    const ko = (1 - s.oya) as Seat;
    applyAction(s, { type: 'stake', player: ko, amount: 1 }, []);
    s.attempts = 2;
    applyAction(s, { type: 'throw', player: s.oya, vessel: 'nabe' }, []);
    expect(s.attempts).toBe(3);
    const ev = flipSucceeds(s, ko);
    const settled = ev.find((e) => e.type === 'settled');
    expect(settled && settled.type === 'settled' && settled.yaku.kind).toBe('menashi');
    expect(ev.some((e) => e.type === 'reset' && e.lostAll)).toBe(true);
  });

  it('返しを使い切ってから返そうとすると、おかんに没収される', () => {
    const s = createGame(calm(), 5);
    runUntil(s, (x) => x.round > 0 && x.phase === 'stake');
    const ko = (1 - s.oya) as Seat;
    s.players[ko].flips = 0;
    applyAction(s, { type: 'stake', player: ko, amount: 1 }, []);
    applyAction(s, { type: 'throw', player: s.oya, vessel: 'nabe' }, []);
    runUntil(s, (x) => x.rollTicks >= 12);
    expect(legalActions(s, ko).okan).toBe(true);
    const ev: GameEvent[] = [];
    applyAction(s, { type: 'flip', player: ko }, ev);
    expect(ev[0]).toMatchObject({ type: 'okan', player: ko, fine: 2 });
    expect(s.players[ko].coins).toBe(18);
    expect(s.phase).toBe('rolling');
  });
});

describe('通し対戦', () => {
  function cpuMatch(seed: number, a = 0, b = 1) {
    const cfg = { ...cloneConfig(DEFAULT_CONFIG), stage: (['asagohan', 'kotatsu', 'nabe'] as const)[seed % 3] };
    const host = new MatchHost({ config: cfg, seed }, [
      new ChinchiroCpu(0, CHINCHIRO_CPUS[a], seed + 11),
      new ChinchiroCpu(1, CHINCHIRO_CPUS[b], seed + 22),
    ]);
    const counts: Record<string, number> = {};
    host.onEvents = (ev) => {
      for (const e of ev) counts[e.type] = (counts[e.type] ?? 0) + 1;
    };
    let n = 0;
    while (!host.finished && n < 60 * 60 * 15) {
      host.tick();
      n++;
    }
    return { s: host.state, counts, n };
  }

  it('CPU同士で最後まで進み、十円玉の総数が保たれる', () => {
    for (const seed of [1, 2, 3]) {
      const { s, counts } = cpuMatch(seed, seed % 3, (seed + 1) % 3);
      expect(s.phase).toBe('matchEnd');
      expect(s.players[0].coins + s.players[1].coins).toBe(40);
      expect(counts.judge).toBeGreaterThan(0);
    }
  }, 120000);

  it('同じシードなら同じ結果', () => {
    const a = cpuMatch(9);
    const b = cpuMatch(9);
    expect(a.n).toBe(b.n);
    expect(JSON.stringify(a.s.players)).toBe(JSON.stringify(b.s.players));
    expect(JSON.stringify(a.s.lastJudge)).toBe(JSON.stringify(b.s.lastJudge));
  }, 120000);

  it('リモート用コントローラ経由でも操作が届く', async () => {
    const [hostSide, clientSide] = loopbackPair<HostToClient<ChinchiroView, GameEvent>, ClientToHost<ActionInput>>();
    const host = new MatchHost({ config: calm(), seed: 7 }, [new HumanController(0), new RemoteController(1, hostSide)]);
    let last: ChinchiroView | null = null;
    clientSide.onMessage((m) => (last = m.view));
    for (let i = 0; i < 5; i++) host.tick();
    await new Promise((r) => setTimeout(r, 0));
    expect(last!.seat).toBe(1);
    if (host.state.oya === 0) {
      clientSide.send({ kind: 'action', action: { type: 'stake', amount: 2 } });
      await new Promise((r) => setTimeout(r, 0));
      host.tick();
      expect(host.state.stake).toBe(2);
    } else {
      // 席1が親なら賭け金は決められない（席0の操作として扱われることもない）
      clientSide.send({ kind: 'action', action: { type: 'stake', amount: 2 } });
      await new Promise((r) => setTimeout(r, 0));
      host.tick();
      expect(host.state.phase).toBe('stake');
    }
  });
});

describe('物理の安全性', () => {
  it('猫が卓を降りたり小物を片付けた直後でも止まらない（多数の試合を通す）', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const cfg = { ...cloneConfig(DEFAULT_CONFIG), stage: 'kotatsu' as const, rounds: 4 };
      const host = new MatchHost({ config: cfg, seed: seed * 7919 }, [
        new ChinchiroCpu(0, CHINCHIRO_CPUS[seed % 3], seed, 'hard'),
        new ChinchiroCpu(1, CHINCHIRO_CPUS[(seed + 1) % 3], seed + 1, 'normal'),
      ]);
      let n = 0;
      expect(() => {
        while (!host.finished && n < 60 * 60 * 8) {
          host.tick();
          n++;
        }
      }).not.toThrow();
    }
  }, 300000);
});
