// 型定義。GameState はホストだけが持つ「真の状態」（隠し情報を含む）。
// 各プレイヤー（人間・CPU・将来のリモート）には PlayerView だけを渡す。

import type { GameConfig, PendulumConfig } from './config';
import type { BulbState } from './pendulum';

export type Seat = 0 | 1;

export type Phase = 'deal' | 'scribble' | 'betting' | 'showdown' | 'matchEnd';

export interface PlayerState {
  chips: number;
  /** 手札（1〜13）。手の間は null */
  card: number | null;
  /** 札の表にマジックで書いた偽の数字 */
  scribble: number | null;
  /** 本物の数字が札のどちら側（0=左, 1=右）に印刷されているか。落書きは反対側に書く */
  realSlot: 0 | 1;
  scribbleDone: boolean;
  ink: number;
  /** この手で場に出したチップ（参加費込み） */
  committed: number;
  folded: boolean;
  /** この手で一番透けたときの透け具合（両者が電球を見ているので公開情報） */
  peakExposure: number;
}

export type HandOutcome = 'showdown' | 'fold';

export interface HandResult {
  handNo: number;
  outcome: HandOutcome;
  /** 勝者。引き分けは null */
  winner: Seat | null;
  cards: [number, number];
  scribbles: [number | null, number | null];
  pot: number;
  /** 各席のチップ増減 */
  delta: [number, number];
}

export interface GameState {
  config: GameConfig;
  rng: number;
  tick: number;
  phase: Phase;
  /** deal / scribble / showdown の残りtick */
  phaseTicks: number;
  handNo: number;
  dealer: Seat;
  deck: number[];
  players: [PlayerState, PlayerState];
  toAct: Seat;
  raises: number;
  checks: number;
  turnTicks: number;
  flickUsed: boolean;
  bulb: BulbState;
  /** 電球が切れている残りtick（0なら点灯） */
  darkTicks: number;
  lastResult: HandResult | null;
  matchWinner: Seat | null | 'draw';
}

export type BetKind = 'check' | 'bet' | 'call' | 'raise' | 'fold';

/** プレイヤーが送る操作。player はホストが接続元の席で上書きする */
export type Action =
  | { type: 'scribble'; player: Seat; value: number | null }
  | { type: 'bet'; player: Seat; kind: BetKind }
  | { type: 'flick'; player: Seat; power: 1 | 2 | 3 };

export type ActionInput =
  | { type: 'scribble'; value: number | null }
  | { type: 'bet'; kind: BetKind }
  | { type: 'flick'; power: 1 | 2 | 3 };

/** 描画・音・CPUに通知するイベント。隠し情報は含めない（全員に同じものを配る） */
export type GameEvent =
  | { type: 'handStart'; handNo: number; dealer: Seat }
  | { type: 'scribbled'; player: Seat; wrote: boolean }
  | { type: 'phase'; phase: Phase }
  | { type: 'bet'; player: Seat; kind: BetKind; amount: number; auto: boolean }
  | { type: 'flick'; player: Seat; power: 1 | 2 | 3 }
  | { type: 'draft'; strength: number }
  | { type: 'blackout' }
  | { type: 'relight' }
  | { type: 'handEnd'; result: HandResult }
  | { type: 'matchEnd'; winner: Seat | null | 'draw' };

export interface LegalActions {
  check: boolean;
  bet: boolean;
  call: boolean;
  raise: boolean;
  fold: boolean;
  flick: boolean;
  scribble: boolean;
  /** コールに必要な額 */
  toCall: number;
  /** ベット／レイズで上乗せされる額 */
  raiseAmount: number;
}

/** 札を透かして見えた数字。左右どちらに見えたかと数字だけで、どれが本物かは分からない */
export interface Glyph {
  slot: 0 | 1;
  value: number;
  /** 電球が真後ろ近くまで来たときだけ、マジックの文字はインクがテカって見分けられる */
  marker?: boolean;
}

export interface SeatView {
  chips: number;
  ink: number;
  committed: number;
  folded: boolean;
  scribbleDone: boolean;
  /** 今の透け具合（0〜1） */
  exposure: number;
  peakExposure: number;
}

export interface PlayerView {
  seat: Seat;
  tick: number;
  tickRate: number;
  phase: Phase;
  phaseTicks: number;
  handNo: number;
  maxHands: number;
  dealer: Seat;
  pot: number;
  toAct: Seat;
  turnTicks: number;
  turnTicksMax: number;
  /** 持ち時間があるか */
  timed: boolean;
  raises: number;
  bulb: BulbState;
  /** 振り子の物理定数（両者に公開。予測・補間に使う） */
  pendulum: PendulumConfig;
  dark: boolean;
  me: SeatView & { card: number | null; scribble: number | null; realSlot: 0 | 1 };
  opp: SeatView & {
    /** 札を透かして見えている数字（透けていなければ空） */
    glyphs: Glyph[];
    /** 勝負の後に公開された札 */
    revealedCard: number | null;
    revealedScribble: number | null;
  };
  legal: LegalActions;
  lastResult: HandResult | null;
  matchWinner: Seat | null | 'draw';
}
