// チンチロのCPU。ポーカーと同じ家族が、チンチロではこう打つ。

import type { VesselKind } from '../core/config';

export type LineKey =
  | 'greet'
  | 'stake'
  | 'throw'
  | 'flip'
  | 'okanSelf'
  | 'okanOpp'
  | 'pressWin'
  | 'flipWin'
  | 'flipLose'
  | 'gotFlipped'
  | 'gikkuri'
  | 'half'
  | 'pinpon'
  | 'kabedon'
  | 'catWake'
  | 'mikanFace'
  | 'good'
  | 'bad'
  | 'win'
  | 'lose'
  | 'matchWin'
  | 'matchLose';

export interface ChinchiroPersonality {
  id: 'tome' | 'kenji' | 'shigeru';
  name: string;
  title: string;
  blurb: string;
  think: [number, number];
  /** 返す気の強さ（0〜1） */
  flipAggro: number;
  /** 目が見えてから返すまでの反応時間 [s] */
  reaction: [number, number];
  /** 押さえ込みの連打の速さ（難易度の基準からの差）[回/s] */
  mashOffset: number;
  /** 型の癖：返すときの得意な型／押さえるときの得意な型（0〜2） */
  habit: { returner: 0 | 1 | 2; defender: 0 | 1 | 2 };
  vesselPref: Record<VesselKind, number>;
  /** 賭け金を上げる度合い */
  stakeAggro: number;
  /** 返しを使い切っても返そうとしておかんに見つかる確率 */
  okanRisk: number;
  lines: Record<LineKey, string[]>;
}

export const CHINCHIRO_CPUS: ChinchiroPersonality[] = [
  {
    id: 'tome',
    name: 'トメ',
    title: 'ばあちゃん',
    blurb: 'ちゃぶ台はめったに返さない。鍋でじっくり振る。押さえるときは両手でしっかり。',
    think: [1.2, 2.4],
    flipAggro: 0.35,
    reaction: [0.35, 0.6],
    mashOffset: -0.7,
    habit: { returner: 0, defender: 0 },
    vesselPref: { chawan: 0.15, donburi: 0.35, nabe: 0.5 },
    stakeAggro: 0.1,
    okanRisk: 0,
    lines: {
      greet: ['ちゃぶ台は大事に使うんよ', 'お手柔らかにねえ'],
      stake: ['ちょっとだけね', 'これくらいでええかね'],
      throw: ['ほれ', 'ころころ〜'],
      flip: ['えいっ！', 'ばあちゃんもやるときはやるよ'],
      okanSelf: ['あらやだ、見つかった'],
      okanOpp: ['ほら、怒られた'],
      pressWin: ['ばあちゃん、まだまだ力あるよ'],
      flipWin: ['あらあら、返っちゃった'],
      flipLose: ['腰が……'],
      gotFlipped: ['あらあら、お味噌汁が'],
      gikkuri: ['あいたたた……腰が'],
      half: ['あら、半分だけ'],
      pinpon: ['はいはい、今出ますよ'],
      kabedon: ['お隣さん、元気ねえ'],
      catWake: ['タマ、だめよ'],
      mikanFace: ['みかんが……'],
      good: ['あら、ええ目'],
      bad: ['あらまあ'],
      win: ['ありがとねえ'],
      lose: ['お小遣いね'],
      matchWin: ['また遊びにおいで'],
      matchLose: ['強いねえ。羊羹お食べ'],
    },
  },
  {
    id: 'kenji',
    name: 'ケンジ',
    title: '兄ちゃん',
    blurb: '返し魔。いい目が見えたら即返す。自分は茶碗で素早く振る。傾けるのが好き。',
    think: [0.6, 1.6],
    flipAggro: 0.9,
    reaction: [0.12, 0.3],
    mashOffset: 0,
    habit: { returner: 1, defender: 1 },
    vesselPref: { chawan: 0.6, donburi: 0.3, nabe: 0.1 },
    stakeAggro: 0.6,
    okanRisk: 0.05,
    lines: {
      greet: ['ちゃぶ台、何回返せるか勝負っすね', 'よろしくっす'],
      stake: ['いっとこ', '乗せときます'],
      throw: ['ほいっ', 'いけっ'],
      flip: ['返しまーす！', 'はいダメー！'],
      okanSelf: ['げっ、母ちゃん！'],
      okanOpp: ['母ちゃん来たー！'],
      pressWin: ['ガッチリ押さえたっす'],
      flipWin: ['ちゃぶ台返し成功！'],
      flipLose: ['ちょ、重っ'],
      gotFlipped: ['ちょ、今のいい目だったのに！'],
      gikkuri: ['腰いった……'],
      half: ['半分っすか'],
      pinpon: ['宅配っす！今いいとこなのに'],
      kabedon: ['隣、うるさいっす'],
      catWake: ['猫！そこどいて！'],
      mikanFace: ['みかんが顔に！'],
      good: ['きたきた！', 'ほらね'],
      bad: ['今のなし！'],
      win: ['いただきっす'],
      lose: ['は？'],
      matchWin: ['ちゃぶ台の扱いが違うんすよ'],
      matchLose: ['……ちゃぶ台、拭いときます'],
    },
  },
  {
    id: 'shigeru',
    name: 'シゲル',
    title: 'おとん',
    blurb: '腕っぷしが強い。膝で蹴り上げ、顔面で押さえる豪快派。母さんの目を盗んで4回目も返す。',
    think: [0.3, 0.9],
    flipAggro: 0.65,
    reaction: [0.1, 0.25],
    mashOffset: 0.7,
    habit: { returner: 2, defender: 2 },
    vesselPref: { chawan: 0.3, donburi: 0.5, nabe: 0.2 },
    stakeAggro: 0.9,
    okanRisk: 0.3,
    lines: {
      greet: ['ちゃぶ台返しの本家を見せたる', 'よっしゃ来い！'],
      stake: ['全部いったる', 'どや！'],
      throw: ['おりゃ！', 'そいっ'],
      flip: ['なんじゃこらあ！', 'ふんっ！'],
      okanSelf: ['か、母さん……違うんや'],
      okanOpp: ['わはは、母さんに見つかったな'],
      pressWin: ['おとんの腕をなめたらあかん'],
      flipWin: ['これが本家のちゃぶ台返しや'],
      flipLose: ['ぐぬぬ'],
      gotFlipped: ['ワシの味噌汁がー！'],
      gikkuri: ['あかん、腰が……'],
      half: ['中途半端やな'],
      pinpon: ['誰や、こんな時に'],
      kabedon: ['なんやと！'],
      catWake: ['こら、タマ！'],
      mikanFace: ['みかんが目にー！'],
      good: ['よっしゃあ！'],
      bad: ['なんでや！'],
      win: ['どや！'],
      lose: ['ちっ'],
      matchWin: ['まだまだ若いもんには負けへん'],
      matchLose: ['……風呂入ってくる'],
    },
  },
];
