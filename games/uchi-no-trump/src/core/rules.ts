// ルール本体。純粋なデータの変換だけを行う（描画・音は持たない）。
//
// 2人のババ抜き：自分の札の対になる札は必ず相手が持っているので、ジョーカー以外を引けば必ず揃って捨てられる。
// つまり毎番「どれがジョーカーか」だけの勝負。そしてトランプはボロボロで、傷は試合を通して残る。

import { rand, randInt, shuffle } from '@ochanoma/kit/rng';
import { addFold, addStain, addTear, DECK_SIZE, initialMarks, rankOf } from './cards';
import type { TrumpConfig } from './config';
import { JOKER, type Action, type CardId, type GameEvent, type GameResult, type GameState, type Legal, type PlayerState, type Seat } from './types';

export const other = (s: Seat): Seat => (s === 0 ? 1 : 0);
const secs = (s: GameState, sec: number) => Math.round(sec * s.config.tickRate);

function newPlayer(cfg: TrumpConfig): PlayerState {
  return { coins: cfg.startingCoins, hand: [], popped: null, shuffling: 0, folds: cfg.folds, stains: cfg.stains, busy: false };
}

export function createGame(config: TrumpConfig, seed: number): GameState {
  const s: GameState = {
    config,
    rng: seed | 0,
    tick: 0,
    phase: 'deal',
    phaseTicks: 1,
    gameNo: 0,
    players: [newPlayer(config), newPlayer(config)],
    marks: [],
    toAct: 0,
    turnTicks: 0,
    stake: config.ante,
    raisedThisTurn: false,
    hover: null,
    discards: [],
    nextFirst: 0,
    lastResult: null,
    results: [],
    matchWinner: null,
  };
  s.marks = initialMarks(s);
  s.nextFirst = rand(s) < 0.5 ? 0 : 1;
  return s;
}

/** 同じ数字を2枚ずつ捨てる */
function discardPairs(s: GameState, p: PlayerState): void {
  const byRank = new Map<number, CardId[]>();
  for (const id of p.hand) {
    const r = rankOf(id);
    if (r === 0) continue;
    byRank.set(r, [...(byRank.get(r) ?? []), id]);
  }
  const drop = new Set<CardId>();
  for (const ids of byRank.values()) {
    for (let i = 0; i + 1 < ids.length; i += 2) {
      drop.add(ids[i]);
      drop.add(ids[i + 1]);
    }
  }
  p.hand = p.hand.filter((id) => !drop.has(id));
  s.discards.push(...drop);
}

function startGame(s: GameState, ev: GameEvent[]): void {
  s.gameNo += 1;
  const cfg = s.config;
  // 切り混ぜる。古いトランプなので、混ぜるだけでもたまに傷む
  const deck = shuffle(s, Array.from({ length: DECK_SIZE }, (_, i) => i));
  for (const id of deck) if (rand(s) < cfg.wearShuffle) addFold(s.marks[id], randInt(s, 0, 3) as 0 | 1 | 2 | 3);
  s.discards = [];
  for (const p of s.players) {
    p.hand = [];
    p.popped = null;
    p.shuffling = 0;
    p.folds = cfg.folds;
    p.stains = cfg.stains;
  }
  const first = s.nextFirst;
  // 先に引く人から配り始める
  deck.forEach((id, i) => s.players[i % 2 === 0 ? first : other(first)].hand.push(id));
  for (const p of s.players) {
    discardPairs(s, p);
    shuffle(s, p.hand);
  }
  s.toAct = first;
  s.stake = Math.min(cfg.ante, s.players[0].coins, s.players[1].coins);
  s.hover = null;
  s.raisedThisTurn = false;
  s.phase = 'deal';
  s.phaseTicks = secs(s, cfg.dealSeconds);
  ev.push({ type: 'gameStart', gameNo: s.gameNo, first });
  ev.push({ type: 'dealt', sizes: [s.players[0].hand.length, s.players[1].hand.length] });
}

function beginTurn(s: GameState): void {
  s.turnTicks = secs(s, s.config.drawSeconds);
  for (const p of s.players) p.busy = false;
  s.hover = null;
  s.raisedThisTurn = false;
}

export function legalActions(s: GameState, seat: Seat): Legal {
  const play = s.phase === 'play';
  const drawer = play && s.toAct === seat;
  const holder = play && s.toAct !== seat;
  const holderP = s.players[other(seat)];
  return {
    draw: drawer && holderP.shuffling === 0 && holderP.hand.length > 0 && (s.config.timed || !holderP.busy),
    raise:
      drawer &&
      !s.raisedThisTurn &&
      s.stake < s.config.maxStake &&
      s.players[0].coins > s.stake &&
      s.players[1].coins > s.stake,
    answer: s.phase === 'answer' && s.toAct !== seat,
    tools: holder && s.players[seat].shuffling === 0,
    shuffle: holder && s.players[seat].shuffling === 0 && s.players[seat].hand.length > 1,
  };
}

function finishGame(s: GameState, winner: Seat, reason: GameResult['reason'], ev: GameEvent[]): void {
  const loser = other(winner);
  const stake = Math.min(s.stake, s.players[loser].coins);
  s.players[loser].coins -= stake;
  s.players[winner].coins += stake;
  const result: GameResult = { gameNo: s.gameNo, winner, stake, reason, jokerMarks: s.marks[JOKER].map((m) => ({ ...m })) };
  s.lastResult = result;
  s.results.push(result);
  // 負けた人（ジョーカーが残った人）から次を引く
  s.nextFirst = loser;
  s.phase = 'gameEnd';
  s.phaseTicks = secs(s, s.config.gameEndSeconds);
  s.hover = null;
  ev.push({ type: 'gameEnd', result });
}

/** どちらかの手が空になったら、その人の勝ち */
function checkEnd(s: GameState, ev: GameEvent[]): boolean {
  for (const seat of [s.toAct, other(s.toAct)] as Seat[]) {
    if (s.players[seat].hand.length === 0) {
      finishGame(s, seat, 'empty', ev);
      return true;
    }
  }
  return false;
}

function doDraw(s: GameState, drawer: Seat, index: number, ev: GameEvent[]): void {
  const cfg = s.config;
  const me = s.players[drawer];
  const holder = s.players[other(drawer)];
  const i = Math.max(0, Math.min(holder.hand.length - 1, index));
  const [id] = holder.hand.splice(i, 1);
  if (holder.popped !== null) holder.popped = null;
  // 引かれた札は傷みやすい
  const natural: { mark: ReturnType<typeof addFold> }[] = [];
  if (rand(s) < cfg.wearFold) natural.push({ mark: addFold(s.marks[id], randInt(s, 0, 3) as 0 | 1 | 2 | 3) });
  if (rand(s) < cfg.wearTear) natural.push({ mark: addTear(s.marks[id], s) });
  if (id === JOKER) {
    const at = randInt(s, 0, me.hand.length);
    me.hand.splice(at, 0, id);
    if (me.popped !== null && me.popped >= at) me.popped += 1;
    ev.push({ type: 'draw', drawer, index: i, paired: false, insertAt: at });
    for (const n of natural) ev.push({ type: 'mark', owner: drawer, index: at, mark: n.mark, natural: true });
  } else {
    const r = rankOf(id);
    const j = me.hand.findIndex((x) => rankOf(x) === r);
    if (j >= 0) {
      const [mate] = me.hand.splice(j, 1);
      s.discards.push(id, mate);
      if (me.popped !== null) me.popped = me.popped === j ? null : me.popped > j ? me.popped - 1 : me.popped;
    } else {
      // 2人のババ抜きでは起きないはず（念のため手に入れておく）
      me.hand.push(id);
    }
    ev.push({ type: 'draw', drawer, index: i, paired: j >= 0, rank: r, ...(j >= 0 ? { mateIndex: j } : {}) });
  }
  if (checkEnd(s, ev)) return;
  s.toAct = other(drawer);
  beginTurn(s);
}

export function applyAction(s: GameState, a: Action, ev: GameEvent[]): void {
  const L = legalActions(s, a.player);
  const me = s.players[a.player];
  switch (a.type) {
    case 'hover':
      if (s.phase === 'play' && s.toAct === a.player) {
        const n = s.players[other(a.player)].hand.length;
        s.hover = a.index === null ? null : Math.max(0, Math.min(n - 1, a.index));
      }
      return;
    case 'draw':
      if (L.draw) doDraw(s, a.player, a.index, ev);
      return;
    case 'raise':
      if (!L.raise) return;
      s.stake += 1;
      s.raisedThisTurn = true;
      s.phase = 'answer';
      s.phaseTicks = secs(s, s.config.answerSeconds);
      ev.push({ type: 'raise', player: a.player, stake: s.stake });
      return;
    case 'answer':
      if (!L.answer) return;
      ev.push({ type: 'answer', player: a.player, accept: a.accept });
      if (a.accept) s.phase = 'play';
      else {
        // 降りたら、上乗せの前の額を払って負け
        s.stake -= 1;
        finishGame(s, s.toAct, 'fold', ev);
      }
      return;
    case 'fold': {
      if (!L.tools || me.folds <= 0 || a.index < 0 || a.index >= me.hand.length) return;
      me.folds -= 1;
      const mark = addFold(s.marks[me.hand[a.index]], a.corner);
      ev.push({ type: 'mark', owner: a.player, index: a.index, mark, natural: false });
      return;
    }
    case 'stain': {
      if (!L.tools || me.stains <= 0 || a.index < 0 || a.index >= me.hand.length) return;
      me.stains -= 1;
      const mark = addStain(s.marks[me.hand[a.index]], s, 'oil', { x: a.x, y: a.y });
      ev.push({ type: 'mark', owner: a.player, index: a.index, mark, natural: false });
      return;
    }
    case 'shuffle':
      if (!L.shuffle) return;
      shuffle(s, me.hand);
      me.popped = null;
      me.shuffling = secs(s, s.config.shuffleSeconds);
      if (s.hover !== null) s.hover = null;
      ev.push({ type: 'shuffle', player: a.player });
      return;
    case 'busy':
      me.busy = !!a.on && s.phase === 'play' && s.toAct !== a.player;
      return;
    case 'pop':
      if (!L.tools) return;
      me.popped = a.index === null || a.index < 0 || a.index >= me.hand.length ? null : a.index;
      ev.push({ type: 'pop', player: a.player, index: me.popped });
      return;
  }
}

export function step(s: GameState, ev: GameEvent[]): void {
  s.tick += 1;
  for (const p of s.players) if (p.shuffling > 0) p.shuffling -= 1;
  switch (s.phase) {
    case 'deal':
      if (s.gameNo === 0) {
        if (s.tick > 1) startGame(s, ev);
        return;
      }
      if (--s.phaseTicks <= 0) {
        s.phase = 'play';
        beginTurn(s);
        checkEnd(s, ev);
      }
      return;
    case 'play': {
      // 相手が混ぜている間は、時間を止める
      if (s.players[other(s.toAct)].shuffling > 0) return;
      if (!s.config.timed) return;
      if (--s.turnTicks <= 0) {
        ev.push({ type: 'timeout', player: s.toAct });
        // 時間切れ：指を置いていた札、なければ適当な札を引く
        const n = s.players[other(s.toAct)].hand.length;
        doDraw(s, s.toAct, s.hover ?? randInt(s, 0, n - 1), ev);
      }
      return;
    }
    case 'answer':
      if (!s.config.timed) return;
      if (--s.phaseTicks <= 0) {
        // 返事がなければ受けたことにする
        ev.push({ type: 'answer', player: other(s.toAct), accept: true });
        s.phase = 'play';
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
