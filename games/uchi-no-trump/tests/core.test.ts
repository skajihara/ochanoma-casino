import { describe, expect, it } from 'vitest';
import { couldBe, rankOf } from '../src/core/cards';
import { cloneConfig, DEFAULT_CONFIG } from '../src/core/config';
import { applyAction, createGame, step } from '../src/core/rules';
import { JOKER, type GameEvent, type GameState, type Seat } from '../src/core/types';
import { viewFor } from '../src/core/view';
import { winProb0 } from '../src/ai/odds';

function run(s: GameState, pred: (s: GameState) => boolean, max = 60 * 60): GameEvent[] {
  const all: GameEvent[] = [];
  for (let i = 0; i < max && !pred(s); i++) {
    const ev: GameEvent[] = [];
    step(s, ev);
    all.push(...ev);
  }
  return all;
}
const act = (s: GameState, a: Parameters<typeof applyAction>[1]) => {
  const ev: GameEvent[] = [];
  applyAction(s, a, ev);
  return ev;
};
const playing = (seed = 1) => {
  const s = createGame(cloneConfig(DEFAULT_CONFIG), seed);
  run(s, (x) => x.phase === 'play');
  return s;
};

describe('うちのトランプ', () => {
  it('ジョーカーだけ左上が折れている（みんな知っている）', () => {
    const s = createGame(cloneConfig(DEFAULT_CONFIG), 3);
    expect(s.marks[JOKER]).toContainEqual({ k: 'fold', c: 0, d: 2 });
  });

  it('配った直後、どちらの手にも対はなく、ジョーカー以外の数字は必ず相手も1枚持っている', () => {
    for (let seed = 1; seed < 20; seed++) {
      const s = playing(seed);
      const [a, b] = s.players.map((p) => p.hand.map(rankOf).filter((r) => r > 0));
      expect(new Set(a).size).toBe(a.length);
      expect(new Set(b).size).toBe(b.length);
      expect([...a].sort()).toEqual([...b].sort());
      expect(s.players[0].hand.length + s.players[1].hand.length + s.discards.length).toBe(53);
    }
  });

  it('ジョーカー以外を引けば揃って捨て、ジョーカーなら手に入る', () => {
    const s = playing(5);
    const d = s.toAct;
    const h = s.players[1 - d];
    const ji = h.hand.indexOf(JOKER);
    const nonJ = h.hand.findIndex((x) => x !== JOKER);
    const before = s.players[d].hand.length;
    const ev = act(s, { type: 'draw', player: d, index: nonJ });
    expect(ev.find((e) => e.type === 'draw')).toMatchObject({ paired: true });
    expect(s.players[d].hand.length).toBe(before - 1);
    if (ji >= 0 && s.phase === 'play') {
      // 次は相手が引く番。こちらはジョーカーを持たない
      expect(s.toAct).toBe(1 - d);
    }
  });

  it('手が空になった人の勝ち。負けた人が賭け金を払い、次の勝負で先に引く', () => {
    const s = playing(7);
    let guard = 0;
    while (s.phase === 'play' && guard++ < 200) act(s, { type: 'draw', player: s.toAct, index: 0 });
    expect(s.phase).toBe('gameEnd');
    const r = s.lastResult!;
    expect(s.players[r.winner].coins).toBe(DEFAULT_CONFIG.startingCoins + r.stake);
    expect(s.players[1 - r.winner].hand).toEqual([JOKER]);
    expect(s.nextFirst).toBe(1 - r.winner);
  });

  it('傷は試合を通して残る（次の勝負に持ち越す）', () => {
    const s = playing(9);
    const holder = (1 - s.toAct) as Seat;
    const id = s.players[holder].hand[0];
    act(s, { type: 'fold', player: holder, index: 0, corner: 3 });
    act(s, { type: 'fold', player: holder, index: 0, corner: 3 });
    expect(s.marks[id]).toContainEqual({ k: 'fold', c: 3, d: 2 });
    let guard = 0;
    while (s.phase === 'play' && guard++ < 200) act(s, { type: 'draw', player: s.toAct, index: 0 });
    run(s, (x) => x.gameNo === 2 && x.phase === 'play');
    expect(s.marks[id].some((m) => m.k === 'fold' && m.c === 3 && m.d >= 2)).toBe(true);
  });

  it('細工は持つ側だけ、回数まで。シミは押した場所に付く', () => {
    const s = playing(11);
    const drawer = s.toAct;
    const holder = (1 - drawer) as Seat;
    expect(act(s, { type: 'fold', player: drawer, index: 0, corner: 1 })).toEqual([]);
    for (let k = 0; k < 5; k++) act(s, { type: 'fold', player: holder, index: 0, corner: 1 });
    expect(s.players[holder].folds).toBe(0);
    act(s, { type: 'stain', player: holder, index: 0, x: 0.3, y: 0.7 });
    const m = s.marks[s.players[holder].hand[0]].find((x) => x.k === 'stain')!;
    expect(m).toMatchObject({ x: 0.3, y: 0.7 });
  });

  it('混ぜている間は引けず、時間も止まる', () => {
    const s = playing(13);
    const holder = (1 - s.toAct) as Seat;
    act(s, { type: 'shuffle', player: holder });
    expect(viewFor(s, s.toAct).legal.draw).toBe(false);
    const t = s.turnTicks;
    step(s, []);
    expect(s.turnTicks).toBe(t);
    run(s, (x) => x.players[holder].shuffling === 0);
    expect(viewFor(s, s.toAct).legal.draw).toBe(true);
  });

  it('上乗せ：受ければ続行、降りれば上乗せ前の額を払って負け', () => {
    const s = playing(15);
    const d = s.toAct;
    act(s, { type: 'raise', player: d });
    expect(s.phase).toBe('answer');
    expect(s.stake).toBe(2);
    act(s, { type: 'answer', player: (1 - d) as Seat, accept: false });
    expect(s.phase).toBe('gameEnd');
    expect(s.lastResult).toMatchObject({ winner: d, stake: 1, reason: 'fold' });
  });

  it('時間切れは、指を置いていた札を引く', () => {
    const s = playing(17);
    const d = s.toAct;
    const holder = s.players[1 - d];
    const target = holder.hand[1] ?? holder.hand[0];
    act(s, { type: 'hover', player: d, index: 1 });
    const ev = run(s, (x) => x.toAct !== d || x.phase !== 'play');
    expect(ev.some((e) => e.type === 'timeout')).toBe(true);
    expect(holder.hand.includes(target)).toBe(false);
  });

  it('相手の札は裏の傷しか見えない', () => {
    const s = playing(19);
    const v = viewFor(s, 0);
    for (const c of v.opp.hand) expect(Object.keys(c)).toEqual(['marks']);
    expect(v.me.hand.every((c) => typeof c.id === 'number')).toBe(true);
  });

  it('見た目の比較：傷は増える一方なので、覚えた傷が全部あれば同じ札でありうる', () => {
    expect(couldBe([{ k: 'fold', c: 0, d: 2 }], [{ k: 'fold', c: 0, d: 3 }, { k: 'fold', c: 2, d: 1 }])).toBe(true);
    expect(couldBe([{ k: 'fold', c: 0, d: 2 }], [{ k: 'fold', c: 0, d: 1 }])).toBe(false);
    expect(couldBe([{ k: 'stain', x: 0.5, y: 0.5, r: 0.1, t: 'oil' }], [{ k: 'stain', x: 0.55, y: 0.52, r: 0.1, t: 'oil' }])).toBe(true);
  });

  it('勝ち目：最後の2枚（ジョーカーと1枚）からの引き合いは、先に引く人が2/3', () => {
    // 席0がXを1枚、席1がジョーカーとX。席0が引く：半分で上がり、半分でジョーカーが来て今度は席1が引く…
    expect(winProb0([1, 2], 1, 0)).toBeCloseTo(2 / 3, 5);
    const p = winProb0([3, 4], 1, 0);
    expect(p).toBeGreaterThan(0.5);
    expect(p).toBeLessThan(1);
    // ジョーカーを引かない人（q=0）は、ジョーカーを持たない限り必ず勝つ
    expect(winProb0([3, 4], 1, 0, (d, h) => (d === 0 ? 0 : 1 / h))).toBeCloseTo(1, 5);
  });
});
