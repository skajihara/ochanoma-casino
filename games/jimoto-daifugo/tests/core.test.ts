import { describe, expect, it } from 'vitest';
import { beatsPlain, shapeOf, SPADE3, triggers } from '../src/core/cards';
import { cloneConfig, DEFAULT_CONFIG } from '../src/core/config';
import { applyAction, createGame, step, viewFor } from '../src/core/rules';
import { JOKER, type GameEvent, type GameState, type Seat } from '../src/core/types';

const card = (rank: number, suit = 0) => suit * 13 + rank - 1;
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
/** 配り終えたところで、手と地元ルールを差し替える */
function setup(hands: [number[], number[]], rules: [string[], string[]], first: Seat = 0) {
  const s = createGame(cloneConfig(DEFAULT_CONFIG), 1);
  run(s, (x) => x.phase === 'play');
  s.players[0].hand = hands[0];
  s.players[1].hand = hands[1];
  s.players[0].rules = rules[0] as never;
  s.players[1].rules = rules[1] as never;
  s.toAct = first;
  return s;
}

describe('ローカルルール大富豪：基本', () => {
  it('同じ数字だけ出せる。ジョーカーは何にでもなる', () => {
    expect(shapeOf([card(5), card(5, 1)])).toEqual({ rank: 5, count: 2 });
    expect(shapeOf([card(5), JOKER])).toEqual({ rank: 5, count: 2 });
    expect(shapeOf([card(5), card(6)])).toBeNull();
  });
  it('強さは 3＜…＜K＜A＜2、ジョーカー1枚は最強。革命で逆', () => {
    const f = { cards: [card(13)], rank: 13, count: 1, by: 0 as Seat };
    expect(beatsPlain([card(1)], f, false)).toBe(true);
    expect(beatsPlain([card(2)], { ...f, rank: 1 }, false)).toBe(true);
    expect(beatsPlain([card(3)], f, false)).toBe(false);
    expect(beatsPlain([card(3)], f, true)).toBe(true);
    expect(beatsPlain([JOKER], { ...f, rank: 2 }, false)).toBe(true);
  });
  it('パスすると場が流れて、相手から出す', () => {
    const s = setup([[card(4), card(9)], [card(6), card(7)]], [[], []]);
    act(s, { type: 'play', player: 0, cards: [card(4)], rule: null });
    expect(s.toAct).toBe(1);
    act(s, { type: 'pass', player: 1 });
    expect(s.field).toBeNull();
    expect(s.toAct).toBe(0);
  });
  it('手が空になったら上がり。残り枚数に応じて払う', () => {
    const s = setup([[card(4)], [card(6), card(7), card(8), card(9)]], [[], []]);
    act(s, { type: 'play', player: 0, cards: [card(4)], rule: null });
    expect(s.phase).toBe('gameEnd');
    expect(s.lastResult).toMatchObject({ winner: 0, stake: 2, loserCards: 4 });
  });
});

describe('地元ルール', () => {
  it('宣言は出し方に合うときだけ（8切りは8、救急車は9が2枚…）', () => {
    expect(triggers('eight', [card(8)], null)).toBe(true);
    expect(triggers('eight', [card(9)], null)).toBe(false);
    expect(triggers('ambulance', [card(9), card(9, 1)], null)).toBe(true);
    expect(triggers('spade3', [SPADE3], { cards: [JOKER], rank: 0, count: 1, by: 0 })).toBe(true);
  });

  it('本当に持っている8切り：突っ込まれなければ効いて、場が流れて自分から', () => {
    const s = setup([[card(8), card(4), card(5)], [card(6), card(7)]], [['eight'], []]);
    act(s, { type: 'play', player: 0, cards: [card(8)], rule: 'eight' });
    expect(s.phase).toBe('challenge');
    act(s, { type: 'challenge', player: 1, doubt: false });
    expect(s.field).toBeNull();
    expect(s.toAct).toBe(0);
    expect(s.players[0].rules).toEqual([]);
  });

  it('嘘の8切りでも、突っ込まれなければ効く', () => {
    const s = setup([[card(8), card(4), card(5)], [card(6), card(7)]], [[], []]);
    act(s, { type: 'play', player: 0, cards: [card(8)], rule: 'eight' });
    run(s, (x) => x.phase !== 'challenge');
    expect(s.toAct).toBe(0);
    expect(s.field).toBeNull();
  });

  it('「そんなルールねえよ」：嘘なら言った側が山から2枚と十円玉1枚、効き目はなし', () => {
    const s = setup([[card(8), card(4), card(5)], [card(6), card(7)]], [[], []]);
    act(s, { type: 'play', player: 0, cards: [card(8)], rule: 'eight' });
    const ev = act(s, { type: 'challenge', player: 1, doubt: true });
    expect(ev).toContainEqual({ type: 'reveal', by: 0, rule: 'eight', truth: false });
    expect(s.players[0].hand.length).toBe(4);
    expect(s.players[0].coins).toBe(DEFAULT_CONFIG.startingCoins - 1);
    run(s, (x) => x.phase !== 'reveal');
    expect(s.toAct).toBe(1);
    expect(s.field?.rank).toBe(8);
  });

  it('「そんなルールねえよ」：本当なら突っ込んだ側が罰。ルールは公開されて効く', () => {
    const s = setup([[card(8), card(4), card(5)], [card(6), card(7)]], [['eight'], []]);
    act(s, { type: 'play', player: 0, cards: [card(8)], rule: 'eight' });
    act(s, { type: 'challenge', player: 1, doubt: true });
    expect(s.players[1].hand.length).toBe(4);
    expect(s.players[0].shown).toEqual(['eight']);
    expect(viewFor(s, 1).opp.shown).toEqual(['eight']);
    run(s, (x) => x.phase !== 'reveal');
    expect(s.field).toBeNull();
    expect(s.toAct).toBe(0);
  });

  it('救急車は、ルールがないと出せない札（99）でも出せる。嘘がばれたら手に戻る', () => {
    const s = setup([[card(9), card(9, 1), card(4)], [card(1), card(1, 1), card(5)]], [[], []], 1);
    act(s, { type: 'play', player: 1, cards: [card(1), card(1, 1)], rule: null });
    expect(act(s, { type: 'play', player: 0, cards: [card(9), card(9, 1)], rule: null })).toEqual([]);
    act(s, { type: 'play', player: 0, cards: [card(9), card(9, 1)], rule: 'ambulance' });
    expect(s.field?.rank).toBe(9);
    act(s, { type: 'challenge', player: 1, doubt: true });
    expect(s.field?.rank).toBe(1);
    expect(s.players[0].hand).toEqual(expect.arrayContaining([card(9), card(9, 1)]));
  });

  it('7渡し：出した枚数だけ弱い札を相手に渡す。10捨て：捨てる', () => {
    const s = setup([[card(7), card(3), card(4), card(13)], [card(6), card(5)]], [['seven'], []]);
    act(s, { type: 'play', player: 0, cards: [card(7)], rule: 'seven' });
    act(s, { type: 'challenge', player: 1, doubt: false });
    expect(s.players[1].hand).toContain(card(3));
    expect(s.players[0].hand).toEqual([card(4), card(13)]);
    const t = setup([[card(10), card(3), card(13)], [card(6), card(5)]], [['ten'], []]);
    act(t, { type: 'play', player: 0, cards: [card(10)], rule: 'ten' });
    act(t, { type: 'challenge', player: 1, doubt: false });
    expect(t.players[0].hand).toEqual([card(13)]);
  });

  it('相手には、こちらの伏せた地元ルールも手札も見えない', () => {
    const s = setup([[card(8)], [card(6)]], [['eight', 'five'], ['ten']]);
    const v = viewFor(s, 1);
    expect(v.opp).toEqual({ coins: s.players[0].coins, handCount: 1, shown: [], shownMax: 2 });
    expect(v.me.rules).toEqual(['ten']);
  });
});
