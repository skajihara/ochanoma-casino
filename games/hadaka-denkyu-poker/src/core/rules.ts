// ルール本体。DOMにもネットワークにも依存しない。
// ホストは「操作を適用 → 1tick進める」を繰り返すだけで、同じシードと同じ操作列なら必ず同じ結果になる。

import type { GameConfig } from './config';
import { exposureAt, sideSign, stepPendulum } from './pendulum';
import { rand, randRange, shuffle } from '@ochanoma/kit/rng';
import type {
  Action,
  BetKind,
  GameEvent,
  GameState,
  HandResult,
  LegalActions,
  PlayerState,
  Seat,
} from './types';

export const other = (s: Seat): Seat => (s === 0 ? 1 : 0);

function newPlayer(cfg: GameConfig): PlayerState {
  return {
    chips: cfg.startingChips,
    card: null,
    scribble: null,
    realSlot: 0,
    scribbleDone: false,
    ink: cfg.inkPerMatch,
    committed: 0,
    folded: false,
    peakExposure: 0,
  };
}

function freshDeck(): number[] {
  const d: number[] = [];
  for (let suit = 0; suit < 4; suit++) for (let v = 1; v <= 13; v++) d.push(v);
  return d;
}

export function createGame(config: GameConfig, seed: number): GameState {
  const s: GameState = {
    config,
    rng: seed | 0,
    tick: 0,
    phase: 'deal',
    phaseTicks: 0,
    handNo: 0,
    dealer: 1,
    deck: [],
    players: [newPlayer(config), newPlayer(config)],
    toAct: 0,
    raises: 0,
    checks: 0,
    turnTicks: 0,
    flickUsed: false,
    bulb: { angle: 0, vel: 0 },
    darkTicks: 0,
    lastResult: null,
    matchWinner: null,
  };
  s.dealer = rand(s) < 0.5 ? 0 : 1;
  return s;
}

const secs = (s: GameState, sec: number) => Math.round(sec * s.config.tickRate);

export function pot(s: GameState): number {
  return s.players[0].committed + s.players[1].committed;
}

export function exposure(s: GameState, seat: Seat): number {
  if (s.darkTicks > 0) return 0;
  if (s.phase !== 'scribble' && s.phase !== 'betting') return 0;
  return exposureAt(s.bulb.angle, seat, s.config.pendulum);
}

function commit(s: GameState, seat: Seat, amount: number): number {
  const p = s.players[seat];
  const a = Math.max(0, Math.min(amount, p.chips));
  p.chips -= a;
  p.committed += a;
  return a;
}

/** 次の手を始める。続けられなければ試合終了 */
export function startHand(s: GameState, ev: GameEvent[]): void {
  const cfg = s.config;
  const [a, b] = s.players;
  if (a.chips < cfg.ante || b.chips < cfg.ante || s.handNo >= cfg.maxHands) {
    endMatch(s, ev);
    return;
  }
  s.handNo += 1;
  s.dealer = other(s.dealer);
  if (s.deck.length < 10) s.deck = shuffle(s, freshDeck());
  for (const seat of [0, 1] as Seat[]) {
    const p = s.players[seat];
    p.card = s.deck.pop()!;
    p.scribble = null;
    p.realSlot = rand(s) < 0.5 ? 0 : 1;
    p.scribbleDone = p.ink <= 0;
    p.committed = 0;
    p.folded = false;
    p.peakExposure = 0;
    commit(s, seat, cfg.ante);
  }
  s.raises = 0;
  s.checks = 0;
  s.flickUsed = false;
  // 配るときに配り手の肩が電球に当たって揺れる
  const bump = randRange(s, cfg.pendulum.dealBump[0], cfg.pendulum.dealBump[1]);
  s.bulb.vel += (rand(s) < 0.5 ? -1 : 1) * bump;
  s.darkTicks = 0;
  s.phase = 'deal';
  s.phaseTicks = secs(s, cfg.dealSeconds);
  ev.push({ type: 'handStart', handNo: s.handNo, dealer: s.dealer });
}

function enterScribbleOrBetting(s: GameState, ev: GameEvent[]): void {
  if (s.players[0].scribbleDone && s.players[1].scribbleDone) {
    enterBetting(s, ev);
    return;
  }
  s.phase = 'scribble';
  s.phaseTicks = secs(s, s.config.scribbleSeconds);
  ev.push({ type: 'phase', phase: 'scribble' });
}

function enterBetting(s: GameState, ev: GameEvent[]): void {
  s.phase = 'betting';
  s.toAct = other(s.dealer);
  s.turnTicks = secs(s, s.config.turnSeconds);
  s.flickUsed = false;
  if (rand(s) < s.config.blackoutChance) {
    s.darkTicks = secs(s, s.config.blackoutSeconds);
    ev.push({ type: 'blackout' });
  }
  ev.push({ type: 'phase', phase: 'betting' });
}

function nextTurn(s: GameState): void {
  s.toAct = other(s.toAct);
  s.turnTicks = secs(s, s.config.turnSeconds);
  s.flickUsed = false;
}

export function legalActions(s: GameState, seat: Seat): LegalActions {
  const none: LegalActions = {
    check: false,
    bet: false,
    call: false,
    raise: false,
    fold: false,
    flick: false,
    scribble: false,
    toCall: 0,
    raiseAmount: 0,
  };
  const me = s.players[seat];
  const op = s.players[other(seat)];
  if (s.phase === 'scribble') {
    return { ...none, scribble: !me.scribbleDone && me.ink > 0 };
  }
  if (s.phase !== 'betting' || s.toAct !== seat) return none;
  const toCall = Math.max(0, op.committed - me.committed);
  // 相手が受けきれない額は上乗せしない
  const raiseAmount = Math.min(s.config.betSize, me.chips - toCall, op.chips);
  const canRaise = s.raises < s.config.maxRaises && raiseAmount > 0;
  return {
    ...none,
    check: toCall === 0,
    bet: toCall === 0 && canRaise,
    call: toCall > 0,
    raise: toCall > 0 && canRaise,
    fold: toCall > 0,
    flick: !s.flickUsed && s.darkTicks === 0,
    toCall,
    raiseAmount: Math.max(0, raiseAmount),
  };
}

/** 操作を適用する。ルール上できない操作は無視して false を返す */
export function applyAction(s: GameState, a: Action, ev: GameEvent[]): boolean {
  const legal = legalActions(s, a.player);
  const me = s.players[a.player];
  if (a.type === 'scribble') {
    if (s.phase !== 'scribble' || me.scribbleDone) return false;
    if (a.value !== null) {
      if (!legal.scribble || !Number.isInteger(a.value) || a.value < 1 || a.value > 13) return false;
      me.scribble = a.value;
      me.ink -= 1;
    }
    me.scribbleDone = true;
    ev.push({ type: 'scribbled', player: a.player, wrote: a.value !== null });
    if (s.players[0].scribbleDone && s.players[1].scribbleDone) enterBetting(s, ev);
    return true;
  }
  if (a.type === 'flick') {
    if (!legal.flick || ![1, 2, 3].includes(a.power)) return false;
    // 弾くと電球は相手側へ飛ぶ。ただし振り子なので、やがて自分側へ戻ってくる
    s.bulb.vel += -sideSign(a.player) * s.config.pendulum.flick[a.power - 1];
    s.flickUsed = true;
    ev.push({ type: 'flick', player: a.player, power: a.power });
    return true;
  }
  return applyBet(s, a.player, a.kind, false, ev);
}

function applyBet(s: GameState, seat: Seat, kind: BetKind, auto: boolean, ev: GameEvent[]): boolean {
  const legal = legalActions(s, seat);
  if (!legal[kind]) return false;
  let amount = 0;
  switch (kind) {
    case 'check':
      s.checks += 1;
      ev.push({ type: 'bet', player: seat, kind, amount, auto });
      if (s.checks >= 2) showdown(s, ev, 'showdown');
      else nextTurn(s);
      return true;
    case 'bet':
    case 'raise':
      amount = commit(s, seat, legal.toCall + legal.raiseAmount);
      s.raises += 1;
      s.checks = 0;
      ev.push({ type: 'bet', player: seat, kind, amount, auto });
      nextTurn(s);
      return true;
    case 'call':
      amount = commit(s, seat, legal.toCall);
      ev.push({ type: 'bet', player: seat, kind, amount, auto });
      showdown(s, ev, 'showdown');
      return true;
    case 'fold':
      s.players[seat].folded = true;
      ev.push({ type: 'bet', player: seat, kind, amount, auto });
      showdown(s, ev, 'fold');
      return true;
  }
}

function showdown(s: GameState, ev: GameEvent[], outcome: 'showdown' | 'fold'): void {
  const [a, b] = s.players;
  const total = pot(s);
  const before: [number, number] = [a.chips + a.committed, b.chips + b.committed];
  let winner: Seat | null;
  if (outcome === 'fold') winner = a.folded ? 1 : 0;
  else winner = a.card! > b.card! ? 0 : a.card! < b.card! ? 1 : null;
  if (winner === null) {
    const half = Math.floor(total / 2);
    a.chips += half;
    b.chips += half;
    // 端数は親でない方へ
    s.players[other(s.dealer)].chips += total - half * 2;
  } else {
    s.players[winner].chips += total;
  }
  const result: HandResult = {
    handNo: s.handNo,
    outcome,
    winner,
    cards: [a.card!, b.card!],
    scribbles: [a.scribble, b.scribble],
    pot: total,
    delta: [a.chips - before[0], b.chips - before[1]],
  };
  a.committed = 0;
  b.committed = 0;
  s.lastResult = result;
  s.phase = 'showdown';
  s.phaseTicks = secs(s, s.config.showdownSeconds);
  s.darkTicks = 0;
  ev.push({ type: 'handEnd', result });
}

function endMatch(s: GameState, ev: GameEvent[]): void {
  const [a, b] = s.players;
  s.matchWinner = a.chips > b.chips ? 0 : a.chips < b.chips ? 1 : 'draw';
  s.phase = 'matchEnd';
  ev.push({ type: 'matchEnd', winner: s.matchWinner });
}

/** 1tick進める */
export function step(s: GameState, ev: GameEvent[]): void {
  const cfg = s.config;
  const dt = 1 / cfg.tickRate;
  s.tick += 1;
  if (s.phase === 'matchEnd') {
    stepPendulum(s.bulb, cfg.pendulum, dt);
    return;
  }

  // すきま風
  if (rand(s) < cfg.pendulum.draftPerSec * dt) {
    const strength = randRange(s, -cfg.pendulum.draftImpulse, cfg.pendulum.draftImpulse);
    s.bulb.vel += strength;
    ev.push({ type: 'draft', strength });
  }
  stepPendulum(s.bulb, cfg.pendulum, dt);

  if (s.darkTicks > 0) {
    s.darkTicks -= 1;
    if (s.darkTicks === 0) ev.push({ type: 'relight' });
  }
  for (const seat of [0, 1] as Seat[]) {
    const e = exposure(s, seat);
    const p = s.players[seat];
    if (e > p.peakExposure) p.peakExposure = e;
  }

  switch (s.phase) {
    case 'deal':
      if (s.handNo === 0) {
        startHand(s, ev);
        return;
      }
      if (--s.phaseTicks <= 0) enterScribbleOrBetting(s, ev);
      return;
    case 'scribble':
      if (!cfg.timed) return;
      if (--s.phaseTicks <= 0) {
        for (const seat of [0, 1] as Seat[]) {
          if (!s.players[seat].scribbleDone) applyAction(s, { type: 'scribble', player: seat, value: null }, ev);
        }
      }
      return;
    case 'betting':
      if (!cfg.timed) return;
      if (--s.turnTicks <= 0) {
        const seat = s.toAct;
        const legal = legalActions(s, seat);
        applyBet(s, seat, legal.check ? 'check' : 'fold', true, ev);
      }
      return;
    case 'showdown':
      if (--s.phaseTicks <= 0) startHand(s, ev);
      return;
  }
}

export function randomSeed(): number {
  return (Math.random() * 2 ** 31) | 0;
}

