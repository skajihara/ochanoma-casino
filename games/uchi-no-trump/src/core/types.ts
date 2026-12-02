// 型定義。GameState はホストだけが持つ真の状態（相手の札の中身を含む）。
// 各席には TrumpView（自分の席から見えるものだけ）を渡す。

import type { TrumpConfig } from './config';

export type Seat = 0 | 1;

/** 札の番号：0〜51 が普通の札（スート×13＋数字-1）、52 がジョーカー */
export type CardId = number;
export const JOKER: CardId = 52;

/**
 * 札の裏の傷。試合を通して残り、増える一方（消えない）。
 * 角：0=左上 1=右上 2=左下 3=右下（裏から見て）
 */
export type Mark =
  | { k: 'fold'; c: 0 | 1 | 2 | 3; d: 1 | 2 | 3 }
  | { k: 'stain'; x: number; y: number; r: number; t: 'oil' | 'soy' }
  | { k: 'tear'; e: 0 | 1 | 2 | 3; p: number };

export type Phase = 'deal' | 'play' | 'answer' | 'gameEnd' | 'matchEnd';

export interface PlayerState {
  coins: number;
  hand: CardId[];
  /** 飛び出させている札の位置（なければ null） */
  popped: number | null;
  /** 混ぜている残りtick */
  shuffling: number;
  folds: number;
  stains: number;
  /** 細工の途中（持ち時間なしのとき、相手はこれが終わるまで引けない） */
  busy: boolean;
}

export interface GameResult {
  gameNo: number;
  winner: Seat;
  stake: number;
  reason: 'empty' | 'fold' | 'broke';
  /** 終わったときジョーカーの裏に付いていた傷 */
  jokerMarks: Mark[];
}

export interface GameState {
  config: TrumpConfig;
  rng: number;
  tick: number;
  phase: Phase;
  phaseTicks: number;
  gameNo: number;
  players: [PlayerState, PlayerState];
  /** 札ごとの傷（試合を通して残る） */
  marks: Mark[][];
  /** 引く番の人 */
  toAct: Seat;
  turnTicks: number;
  stake: number;
  /** この番で上乗せしたか */
  raisedThisTurn: boolean;
  /** 引く人が指を置いている位置 */
  hover: number | null;
  discards: CardId[];
  /** 次の勝負で先に引く人 */
  nextFirst: Seat;
  lastResult: GameResult | null;
  results: GameResult[];
  matchWinner: Seat | 'draw' | null;
}

/** プレイヤーが送る操作（player はホストが接続元の席で上書きする） */
export type Action =
  | { type: 'hover'; player: Seat; index: number | null }
  | { type: 'draw'; player: Seat; index: number }
  | { type: 'raise'; player: Seat }
  | { type: 'answer'; player: Seat; accept: boolean }
  | { type: 'fold'; player: Seat; index: number; corner: 0 | 1 | 2 | 3 }
  | { type: 'stain'; player: Seat; index: number; x: number; y: number }
  | { type: 'shuffle'; player: Seat }
  | { type: 'pop'; player: Seat; index: number | null }
  | { type: 'busy'; player: Seat; on: boolean };

type Omit2<T, K extends keyof never> = T extends unknown ? Omit<T, K> : never;
export type ActionInput = Omit2<Action, 'player'>;

/** 全員に同じものを配るイベント（隠し情報は入れない） */
export type GameEvent =
  | { type: 'gameStart'; gameNo: number; first: Seat }
  | { type: 'dealt'; sizes: [number, number] }
  /** 引いた札。揃ったら rank と、引いた人の手から一緒に捨てた札の位置 mateIndex。ジョーカーなら insertAt（手のどこに入れたか） */
  | { type: 'draw'; drawer: Seat; index: number; paired: boolean; rank?: number; mateIndex?: number; insertAt?: number }
  /** 札に傷が付いた（owner の手の index 番目）。natural は自然に付いた傷 */
  | { type: 'mark'; owner: Seat; index: number; mark: Mark; natural: boolean }
  | { type: 'shuffle'; player: Seat }
  | { type: 'pop'; player: Seat; index: number | null }
  | { type: 'raise'; player: Seat; stake: number }
  | { type: 'answer'; player: Seat; accept: boolean }
  | { type: 'timeout'; player: Seat }
  | { type: 'gameEnd'; result: GameResult }
  | { type: 'matchEnd'; winner: Seat | 'draw' };

export interface OwnCard {
  id: CardId;
  rank: number;
  suit: number;
  joker: boolean;
  marks: Mark[];
}

export interface BackCard {
  marks: Mark[];
}

export interface TrumpView {
  seat: Seat;
  tick: number;
  tickRate: number;
  phase: Phase;
  phaseTicks: number;
  gameNo: number;
  games: number;
  toAct: Seat;
  turnTicks: number;
  turnTicksMax: number;
  /** 持ち時間があるか */
  timed: boolean;
  stake: number;
  maxStake: number;
  raisedThisTurn: boolean;
  hover: number | null;
  me: { coins: number; hand: OwnCard[]; popped: number | null; shuffling: number; folds: number; stains: number; busy: boolean };
  opp: { coins: number; hand: BackCard[]; popped: number | null; shuffling: number; folds: number; stains: number; busy: boolean };
  discards: number[];
  lastResult: GameResult | null;
  results: GameResult[];
  matchWinner: Seat | 'draw' | null;
  legal: Legal;
}

export interface Legal {
  draw: boolean;
  raise: boolean;
  answer: boolean;
  tools: boolean;
  shuffle: boolean;
}
