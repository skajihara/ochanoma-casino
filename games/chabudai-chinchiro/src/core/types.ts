import type { Seat } from '@ochanoma/kit/host';
import type { ChinchiroConfig, StageKind, VesselKind, VesselSpec } from './config';
import type { Phys, PropKind, Transform, Zone } from './physics';
import type { Yaku } from './yaku';

export type { Seat };

export type Phase = 'stake' | 'aim' | 'rolling' | 'struggle' | 'flipping' | 'result' | 'judge' | 'matchEnd';

/** 押さえ込みの型。返す側：0=持ち上げ 1=傾け 2=膝蹴り／押さえる側：0=両手 1=肘 2=顔面 */
export type Stance = 0 | 1 | 2;

/**
 * 来訪者。takuhai・kabedon は投げた瞬間に起きる出来事。
 * oton・jiichan・baachan・ototo は局のはじめから卓に居座る家族
 */
export type VisitorKind = 'takuhai' | 'kabedon' | 'oton' | 'jiichan' | 'baachan' | 'ototo';

export const FAMILY: VisitorKind[] = ['oton', 'jiichan', 'baachan', 'ototo'];

export interface PlayerState {
  coins: number;
  flips: number;
  /** ぎっくり腰で返せない残り局数 */
  gikkuri: number;
  vessel: VesselKind;
}

export interface Struggle {
  returner: Seat;
  stage: 'stance' | 'mash';
  ticks: number;
  stances: [Stance | null, Stance | null];
  taps: [number, number];
  /** 同じtickでの連打は1回と数える */
  lastTapTick: [number, number];
}

export interface JudgeResult {
  round: number;
  yaku: [Yaku | null, Yaku | null];
  winner: Seat | null;
  amount: number;
  stake: number;
}

export interface GameState {
  config: ChinchiroConfig;
  rng: number;
  tick: number;
  phase: Phase;
  phaseTicks: number;
  stage: StageKind;
  round: number;
  oya: Seat;
  stake: number;
  rollerIdx: 0 | 1;
  attempts: number;
  results: [Yaku | null, Yaku | null];
  lastThrow: Yaku | null;
  rollTicks: number;
  settleTicks: number;
  flipLocked: boolean;
  visitor: { kind: VisitorKind; roller: Seat; fired: boolean; kabedonAt: number } | null;
  /** 半返しで卓が傾いている残りtickと、下がっている側 */
  tilt: { ticks: number; side: 1 | -1 } | null;
  /** 返しで天井まで飛んで、まだ落ちてきていない物 */
  pendingFall: PropKind[];
  /** 落ちてくるのは、投げてからこのtick（0なら未定） */
  fallAt: number;
  struggle: Struggle | null;
  lastStruggle: StruggleOutcome | null;
  players: [PlayerState, PlayerState];
  phys: Phys;
  lastJudge: JudgeResult | null;
  matchWinner: Seat | 'draw' | null;
}

export type StruggleResult = 'flip' | 'fail' | 'half';

export interface StruggleOutcome {
  returner: Seat;
  result: StruggleResult;
  ratio: number;
  stances: [Stance | null, Stance | null];
  taps: [number, number];
}

export type Action =
  | { type: 'stake'; player: Seat; amount: number }
  | { type: 'throw'; player: Seat; vessel: VesselKind }
  | { type: 'flip'; player: Seat }
  | { type: 'stance'; player: Seat; stance: Stance }
  | { type: 'mash'; player: Seat };

export type ActionInput =
  | { type: 'stake'; amount: number }
  | { type: 'throw'; vessel: VesselKind }
  | { type: 'flip' }
  | { type: 'stance'; stance: Stance }
  | { type: 'mash' };

export type GameEvent =
  | { type: 'roundStart'; round: number; oya: Seat }
  | { type: 'tell'; visitor: VisitorKind }
  | { type: 'stake'; player: Seat; amount: number; auto: boolean }
  | { type: 'throw'; player: Seat; vessel: VesselKind; attempt: number }
  | { type: 'clack'; surface: string; strength: number }
  | { type: 'settled'; player: Seat; yaku: Yaku; attempt: number }
  | { type: 'flipCall'; player: Seat }
  | { type: 'stanceReveal'; stances: [Stance | null, Stance | null] }
  | { type: 'struggleEnd'; outcome: StruggleOutcome }
  | { type: 'flip'; player: Seat; fee: number }
  | { type: 'reset'; lostAll: boolean }
  | { type: 'okan'; player: Seat; fine: number }
  | { type: 'pinpon' }
  | { type: 'kabedon' }
  | { type: 'catWake' }
  | { type: 'mikanFace'; player: Seat }
  | { type: 'gikkuri'; player: Seat }
  | { type: 'spill'; kind: PropKind }
  | { type: 'fall'; kinds: PropKind[] }
  | { type: 'halfTilt'; side: 1 | -1 }
  /** おとんの返し返し：局をはじめからやり直す */
  | { type: 'kaeshiKaeshi'; player: Seat }
  /** ばあちゃんに叱られて、返した人が相手に払う */
  | { type: 'scold'; player: Seat; fine: number }
  | { type: 'family'; visitor: VisitorKind }
  | { type: 'judge'; result: JudgeResult }
  | { type: 'matchEnd'; winner: Seat | 'draw' };

export interface Legal {
  stake: boolean;
  throw: boolean;
  /** ちゃぶ台返し（残り回数がある） */
  flip: boolean;
  /** 返しを使い切った後の4回目（おかんに見つかる） */
  okan: boolean;
  stance: boolean;
  mash: boolean;
}

export interface SeatView {
  coins: number;
  flips: number;
  gikkuri: number;
  vessel: VesselKind;
}

export interface PropView {
  id: number;
  kind: PropKind;
  t: Transform;
  gone: boolean;
  walking: boolean;
  state: number;
}

export interface ChinchiroView {
  /** 持ち時間があるか */
  timed: boolean;
  seat: Seat;
  tick: number;
  tickRate: number;
  phase: Phase;
  phaseTicks: number;
  phaseTicksMax: number;
  stage: StageKind;
  round: number;
  rounds: number;
  oya: Seat;
  stake: number;
  stakes: [number, number, number];
  roller: Seat;
  attempts: number;
  results: [Yaku | null, Yaku | null];
  lastThrow: Yaku | null;
  rollTicks: number;
  /** 投げてから返しを宣言できる残りtick（0なら受付終了） */
  flipWindowTicks: number;
  flipWindowMax: number;
  flipLocked: boolean;
  visitor: { kind: VisitorKind; roller: Seat; fired: boolean } | null;
  me: SeatView;
  opp: SeatView;
  vessel: VesselKind;
  vessels: Record<VesselKind, VesselSpec>;
  tableRadius: number;
  dice: Transform[];
  /** 今の上の目（転がっている途中でも見える：公開情報） */
  diceFaces: number[];
  diceSpeed: number[];
  props: PropView[];
  zones: Zone[];
  /** 半返しで傾いている側（0なら水平）と、残りの割合 */
  tilt: { side: 1 | -1; left: number } | null;
  /** この局で振るサイコロの数（弟が来ると2個） */
  diceCount: number;
  struggle: {
    returner: Seat;
    stage: 'stance' | 'mash';
    ticks: number;
    ticksMax: number;
    myStance: Stance | null;
    /** 相手の型は、型を出し合う時間が終わるまで見えない */
    oppStance: Stance | null;
    myTaps: number;
    oppTaps: number;
  } | null;
  lastStruggle: StruggleOutcome | null;
  /** 押さえ込みの型の相性の倍率（UIでの見込み表示用） */
  readWin: number;
  readLose: number;
  legal: Legal;
  lastJudge: JudgeResult | null;
  matchWinner: Seat | 'draw' | null;
}
