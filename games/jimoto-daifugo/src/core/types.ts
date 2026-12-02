// ローカルルール大富豪の型。
// GameState はホストだけが持つ真の状態。各席には DaifugoView（自分から見えるものだけ）を渡す。

import type { DaifugoConfig } from './config';

export type Seat = 0 | 1;

/** 0〜51：スート×13＋(数字-1)（数字は 1=A … 13=K）、52：ジョーカー */
export type CardId = number;
export const JOKER: CardId = 52;

/** 地元ルール（どれも実在するローカルルール） */
export type RuleId = 'eight' | 'jback' | 'five' | 'seven' | 'ten' | 'sandstorm' | 'ambulance' | 'spade3' | 'rev3';

export interface PlayerState {
  coins: number;
  hand: CardId[];
  /** 伏せて持っている地元ルール（まだ使っていない） */
  rules: RuleId[];
  /** 突っ込まれて「本当にあった」と見せたルール（公開） */
  shown: RuleId[];
}

export interface Field {
  cards: CardId[];
  /** 出した札の数字（ジョーカーだけなら 0） */
  rank: number;
  count: number;
  by: Seat;
}

export interface Pending {
  by: Seat;
  rule: RuleId;
  cards: CardId[];
  /** この宣言がないと出せなかった札か（嘘がばれたら手に戻す） */
  needsRule: boolean;
  /** 出す前の場（嘘がばれたら戻す） */
  prevField: Field | null;
}

export type Phase = 'deal' | 'play' | 'challenge' | 'reveal' | 'gameEnd' | 'matchEnd';

export interface GameResult {
  gameNo: number;
  winner: Seat;
  stake: number;
  loserCards: number;
}

export interface GameState {
  config: DaifugoConfig;
  rng: number;
  tick: number;
  phase: Phase;
  phaseTicks: number;
  gameNo: number;
  players: [PlayerState, PlayerState];
  stock: CardId[];
  field: Field | null;
  /** 革命中 */
  revolution: boolean;
  /** 11バック中（場が流れるまで） */
  jback: boolean;
  toAct: Seat;
  turnTicks: number;
  pending: Pending | null;
  /** 突っ込みの結果を見せている間 */
  reveal: { by: Seat; rule: RuleId; truth: boolean } | null;
  /** 突っ込みの結果を見せ終えたら行うこと */
  afterReveal: { truth: boolean; pend: Pending } | null;
  nextFirst: Seat;
  lastResult: GameResult | null;
  results: GameResult[];
  matchWinner: Seat | 'draw' | null;
}

export type Action =
  | { type: 'play'; player: Seat; cards: CardId[]; rule: RuleId | null }
  | { type: 'pass'; player: Seat }
  | { type: 'challenge'; player: Seat; doubt: boolean };

type Omit2<T, K extends keyof never> = T extends unknown ? Omit<T, K> : never;
export type ActionInput = Omit2<Action, 'player'>;

export type GameEvent =
  | { type: 'gameStart'; gameNo: number; first: Seat }
  | { type: 'play'; player: Seat; cards: CardId[]; rule: RuleId | null }
  | { type: 'pass'; player: Seat }
  /** 地元ルールの宣言に、相手が「そんなルールねえよ」と突っ込んだか（doubt=false は「…あるね」） */
  | { type: 'challenge'; player: Seat; doubt: boolean }
  /** 突っ込まれた結果。truth=本当に持っていた */
  | { type: 'reveal'; by: Seat; rule: RuleId; truth: boolean }
  /** ルールが効いた */
  | { type: 'effect'; by: Seat; rule: RuleId; moved?: number }
  | { type: 'penalty'; player: Seat; cards: number; coins: number }
  | { type: 'clear' }
  | { type: 'revolution'; on: boolean }
  | { type: 'timeout'; player: Seat }
  | { type: 'gameEnd'; result: GameResult }
  | { type: 'matchEnd'; winner: Seat | 'draw' };

export interface DaifugoView {
  seat: Seat;
  tick: number;
  tickRate: number;
  phase: Phase;
  phaseTicks: number;
  phaseTicksMax: number;
  gameNo: number;
  games: number;
  toAct: Seat;
  turnTicks: number;
  turnTicksMax: number;
  /** 持ち時間があるか */
  timed: boolean;
  me: { coins: number; hand: CardId[]; rules: RuleId[]; shown: RuleId[] };
  /** shownMax：1人が持つ地元ルールの数 */
  opp: { coins: number; handCount: number; shown: RuleId[]; shownMax: number };
  stockCount: number;
  field: Field | null;
  revolution: boolean;
  jback: boolean;
  pending: { by: Seat; rule: RuleId; cards: CardId[] } | null;
  reveal: { by: Seat; rule: RuleId; truth: boolean } | null;
  lastResult: GameResult | null;
  results: GameResult[];
  matchWinner: Seat | 'draw' | null;
  canPlay: boolean;
  canPass: boolean;
  canChallenge: boolean;
}
