// ルール本体（純粋なデータの変換）。
//
// 2人の大富豪。同じ数字の1〜4枚出し（ジョーカーは何にでもなる）、4枚で革命、パスすると場が流れる。
// 毎回、2人とも「地元ルール」を3つ伏せて持つ。出すときに「うちの地元じゃこうだから」と宣言すると効く。
// 持っていないルールを宣言してもよい（ハッタリ）。相手は「そんなルールねえよ」と突っ込める。
// 突っ込まれたら手の内を見せ、嘘をついた方・言いがかりをつけた方が罰（山から2枚・十円玉1枚）。

import { rand, shuffle } from '@ochanoma/kit/rng';
import { beatsPlain, beatsWithRule, RULE_IDS, shapeOf, sortHand, triggers } from './cards';
import type { DaifugoConfig } from './config';
import type { Action, CardId, DaifugoView, GameEvent, GameResult, GameState, PlayerState, RuleId, Seat } from './types';

export const other = (s: Seat): Seat => (s === 0 ? 1 : 0);
const secs = (s: GameState, sec: number) => Math.round(sec * s.config.tickRate);

const newPlayer = (cfg: DaifugoConfig): PlayerState => ({ coins: cfg.startingCoins, hand: [], rules: [], shown: [] });

export function createGame(config: DaifugoConfig, seed: number): GameState {
  const s: GameState = {
    config,
    rng: seed | 0,
    tick: 0,
    phase: 'deal',
    phaseTicks: 1,
    gameNo: 0,
    players: [newPlayer(config), newPlayer(config)],
    stock: [],
    field: null,
    revolution: false,
    jback: false,
    toAct: 0,
    turnTicks: 0,
    pending: null,
    reveal: null,
    afterReveal: null,
    nextFirst: 0,
    lastResult: null,
    results: [],
    matchWinner: null,
  };
  s.nextFirst = rand(s) < 0.5 ? 0 : 1;
  return s;
}

export const reversed = (s: { revolution: boolean; jback: boolean }) => s.revolution !== s.jback;

function startGame(s: GameState, ev: GameEvent[]): void {
  s.gameNo += 1;
  const cfg = s.config;
  const deck = shuffle(s, Array.from({ length: 53 }, (_, i) => i));
  const rules = shuffle(s, [...RULE_IDS]);
  for (const [k, p] of s.players.entries()) {
    p.hand = deck.splice(0, cfg.handSize);
    p.rules = rules.slice(k * cfg.rulesEach, (k + 1) * cfg.rulesEach);
    p.shown = [];
  }
  s.stock = deck;
  s.field = null;
  s.revolution = false;
  s.jback = false;
  s.pending = null;
  s.reveal = null;
  s.afterReveal = null;
  s.toAct = s.nextFirst;
  s.phase = 'deal';
  s.phaseTicks = secs(s, cfg.dealSeconds);
  ev.push({ type: 'gameStart', gameNo: s.gameNo, first: s.toAct });
}

function beginTurn(s: GameState, who: Seat): void {
  s.toAct = who;
  s.turnTicks = secs(s, s.config.turnSeconds);
  s.phase = 'play';
}

function clearField(s: GameState, ev: GameEvent[]): void {
  s.field = null;
  if (s.jback) s.jback = false;
  ev.push({ type: 'clear' });
}

/** 出せるか（地元ルールの宣言込み） */
export function canPlayCards(s: GameState, seat: Seat, cards: CardId[], rule: RuleId | null): boolean {
  if (s.phase !== 'play' || s.toAct !== seat) return false;
  const hand = s.players[seat].hand;
  if (new Set(cards).size !== cards.length || !cards.every((c) => hand.includes(c))) return false;
  if (!shapeOf(cards)) return false;
  if (rule && !triggers(rule, cards, s.field)) return false;
  return beatsPlain(cards, s.field, reversed(s)) || (!!rule && beatsWithRule(rule, cards, s.field));
}

/** 札を手から場へ */
function putDown(s: GameState, seat: Seat, cards: CardId[]): void {
  const p = s.players[seat];
  p.hand = p.hand.filter((c) => !cards.includes(c));
  const sh = shapeOf(cards)!;
  s.field = { cards: [...cards], rank: sh.rank, count: sh.count, by: seat };
  // 4枚出しは、どこの地元でも革命
  if (sh.count === 4) {
    s.revolution = !s.revolution;
  }
}

function finishGame(s: GameState, winner: Seat, ev: GameEvent[]): void {
  const loser = other(winner);
  const left = s.players[loser].hand.length;
  const stake = Math.min(s.players[loser].coins, 1 + Math.floor(left / 3));
  s.players[loser].coins -= stake;
  s.players[winner].coins += stake;
  const result: GameResult = { gameNo: s.gameNo, winner, stake, loserCards: left };
  s.lastResult = result;
  s.results.push(result);
  s.nextFirst = loser;
  s.phase = 'gameEnd';
  s.phaseTicks = secs(s, s.config.gameEndSeconds);
  s.pending = null;
  ev.push({ type: 'gameEnd', result });
}

/** 手が空になったら上がり */
function checkOut(s: GameState, seat: Seat, ev: GameEvent[]): boolean {
  if (s.players[seat].hand.length === 0) {
    finishGame(s, seat, ev);
    return true;
  }
  return false;
}

/** いらない札（いまの向きで弱い順） */
function weakest(s: GameState, seat: Seat, n: number): CardId[] {
  return sortHand(s.players[seat].hand, reversed(s)).slice(0, n);
}

/** 宣言が通った（突っ込まれなかった、または本当だった）ときの効き目 */
function applyRule(s: GameState, pend: { by: Seat; rule: RuleId; cards: CardId[] }, ev: GameEvent[]): void {
  const me = pend.by;
  const p = s.players[me];
  const n = pend.cards.length;
  let moved: number | undefined;
  let next: Seat = other(me);
  switch (pend.rule) {
    case 'eight':
    case 'sandstorm':
    case 'ambulance':
    case 'spade3':
      clearField(s, ev);
      next = me;
      break;
    case 'five':
      next = me;
      break;
    case 'jback':
      s.jback = true;
      break;
    case 'rev3':
      s.revolution = !s.revolution;
      ev.push({ type: 'revolution', on: s.revolution });
      break;
    case 'seven': {
      const give = weakest(s, me, n);
      p.hand = p.hand.filter((c) => !give.includes(c));
      s.players[other(me)].hand.push(...give);
      moved = give.length;
      break;
    }
    case 'ten': {
      const drop = weakest(s, me, n);
      p.hand = p.hand.filter((c) => !drop.includes(c));
      moved = drop.length;
      break;
    }
  }
  ev.push({ type: 'effect', by: me, rule: pend.rule, ...(moved !== undefined ? { moved } : {}) });
  if (checkOut(s, me, ev)) return;
  beginTurn(s, next);
}

function penalize(s: GameState, seat: Seat, ev: GameEvent[]): void {
  const cfg = s.config;
  const drawn = s.stock.splice(0, cfg.penaltyCards);
  s.players[seat].hand.push(...drawn);
  const coins = Math.min(cfg.penaltyCoins, s.players[seat].coins);
  s.players[seat].coins -= coins;
  s.players[other(seat)].coins += coins;
  ev.push({ type: 'penalty', player: seat, cards: drawn.length, coins });
}

/** 宣言の決着。doubt=突っ込まれた */
function resolve(s: GameState, doubt: boolean, ev: GameEvent[]): void {
  const pend = s.pending!;
  s.pending = null;
  const p = s.players[pend.by];
  const truth = p.rules.includes(pend.rule);
  if (truth) p.rules = p.rules.filter((r) => r !== pend.rule);
  if (!doubt) {
    applyRule(s, pend, ev);
    return;
  }
  ev.push({ type: 'reveal', by: pend.by, rule: pend.rule, truth });
  s.reveal = { by: pend.by, rule: pend.rule, truth };
  if (truth) {
    p.shown.push(pend.rule);
    penalize(s, other(pend.by), ev);
  } else {
    penalize(s, pend.by, ev);
    if (pend.needsRule) {
      // ルールなしでは出せなかった札は手に戻し、場も元どおり
      p.hand.push(...pend.cards);
      s.field = pend.prevField;
      if (pend.cards.length === 4) s.revolution = !s.revolution;
    }
  }
  s.phase = 'reveal';
  s.phaseTicks = secs(s, s.config.revealSeconds);
  // 決着を見せ終えるまで次の手番は止めておく
  s.afterReveal = { truth, pend };
}

export function applyAction(s: GameState, a: Action, ev: GameEvent[]): void {
  switch (a.type) {
    case 'play': {
      if (!canPlayCards(s, a.player, a.cards, a.rule)) return;
      const prevField = s.field;
      const needsRule = !beatsPlain(a.cards, s.field, reversed(s));
      putDown(s, a.player, a.cards);
      ev.push({ type: 'play', player: a.player, cards: [...a.cards], rule: a.rule });
      if (a.cards.length === 4) ev.push({ type: 'revolution', on: s.revolution });
      if (a.rule) {
        s.pending = { by: a.player, rule: a.rule, cards: [...a.cards], needsRule, prevField };
        s.phase = 'challenge';
        s.phaseTicks = secs(s, s.config.challengeSeconds);
        return;
      }
      if (checkOut(s, a.player, ev)) return;
      beginTurn(s, other(a.player));
      return;
    }
    case 'pass':
      if (s.phase !== 'play' || s.toAct !== a.player || !s.field) return;
      ev.push({ type: 'pass', player: a.player });
      clearField(s, ev);
      beginTurn(s, other(a.player));
      return;
    case 'challenge':
      if (s.phase !== 'challenge' || !s.pending || s.pending.by === a.player) return;
      ev.push({ type: 'challenge', player: a.player, doubt: a.doubt });
      resolve(s, a.doubt, ev);
      return;
  }
}

export function step(s: GameState, ev: GameEvent[]): void {
  s.tick += 1;
  switch (s.phase) {
    case 'deal':
      if (s.gameNo === 0) {
        if (s.tick > 1) startGame(s, ev);
        return;
      }
      if (--s.phaseTicks <= 0) beginTurn(s, s.toAct);
      return;
    case 'play':
      if (!s.config.timed) return;
      if (--s.turnTicks <= 0) {
        ev.push({ type: 'timeout', player: s.toAct });
        if (s.field) applyAction(s, { type: 'pass', player: s.toAct }, ev);
        else {
          // 場が空なら、いちばん弱い札を1枚出す
          const c = sortHand(s.players[s.toAct].hand, reversed(s))[0];
          applyAction(s, { type: 'play', player: s.toAct, cards: [c], rule: null }, ev);
        }
      }
      return;
    case 'challenge':
      if (!s.config.timed) return;
      if (--s.phaseTicks <= 0) {
        ev.push({ type: 'challenge', player: other(s.pending!.by), doubt: false });
        resolve(s, false, ev);
      }
      return;
    case 'reveal':
      if (--s.phaseTicks > 0) return;
      s.reveal = null;
      {
        const r = s.afterReveal;
        s.afterReveal = null;
        if (!r) {
          beginTurn(s, s.toAct);
          return;
        }
        if (r.truth) {
          applyRule(s, r.pend, ev);
        } else {
          // 嘘がばれた：ルールは効かない。札が場に残ったなら上がりの判定、手番は相手へ
          if (!r.pend.needsRule && checkOut(s, r.pend.by, ev)) return;
          beginTurn(s, other(r.pend.by));
        }
      }
      return;
    case 'gameEnd':
      if (--s.phaseTicks > 0) return;
      if (s.gameNo >= s.config.games || s.players.some((p) => p.coins <= 0)) {
        const [a, b] = s.players.map((p) => p.coins);
        s.matchWinner = a === b ? 'draw' : a > b ? 0 : 1;
        s.phase = 'matchEnd';
        ev.push({ type: 'matchEnd', winner: s.matchWinner });
        return;
      }
      startGame(s, ev);
      return;
    case 'matchEnd':
      return;
  }
}

export function viewFor(s: GameState, seat: Seat): DaifugoView {
  const me = s.players[seat];
  const op = s.players[other(seat)];
  const cfg = s.config;
  return {
    seat,
    tick: s.tick,
    tickRate: cfg.tickRate,
    phase: s.phase,
    phaseTicks: s.phaseTicks,
    phaseTicksMax: secs(s, s.phase === 'challenge' ? cfg.challengeSeconds : s.phase === 'reveal' ? cfg.revealSeconds : 1),
    gameNo: s.gameNo,
    games: cfg.games,
    toAct: s.toAct,
    turnTicks: s.turnTicks,
    timed: cfg.timed,
    turnTicksMax: secs(s, cfg.turnSeconds),
    me: { coins: me.coins, hand: sortHand(me.hand, reversed(s)), rules: [...me.rules], shown: [...me.shown] },
    opp: { coins: op.coins, handCount: op.hand.length, shown: [...op.shown], shownMax: cfg.rulesEach },
    stockCount: s.stock.length,
    field: s.field ? { ...s.field, cards: [...s.field.cards] } : null,
    revolution: s.revolution,
    jback: s.jback,
    pending: s.pending ? { by: s.pending.by, rule: s.pending.rule, cards: [...s.pending.cards] } : null,
    reveal: s.reveal ? { ...s.reveal } : null,
    lastResult: s.lastResult,
    results: s.results,
    matchWinner: s.matchWinner,
    canPlay: s.phase === 'play' && s.toAct === seat,
    canPass: s.phase === 'play' && s.toAct === seat && !!s.field,
    canChallenge: s.phase === 'challenge' && !!s.pending && s.pending.by !== seat,
  };
}
