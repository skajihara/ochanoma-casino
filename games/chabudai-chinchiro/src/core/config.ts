// 調整値はすべてここに集約する（調整パネルから変更できる）。

export type VesselKind = 'chawan' | 'donburi' | 'nabe';
export type StageKind = 'asagohan' | 'kotatsu' | 'nabe';

export interface VesselSpec {
  name: string;
  /** 内側の半径（底） */
  radius: number;
  /** 縁の高さ */
  height: number;
  /** 縁の外への開き（ラジアン） */
  flare: number;
  /** サイコロとの摩擦（小さいほど長く転がる） */
  friction: number;
  /** サイコロとの跳ね返り */
  restitution: number;
  /** 器の中でサイコロの勢いが落ちる速さ（小さい器ほどぶつかって早く止まる） */
  diceDamping: number;
  /** 投げてから、相手がちゃぶ台返しを宣言できる時間 [s] */
  flipWindow: number;
}

export interface ChinchiroConfig {
  tickRate: number;
  startingCoins: number;
  rounds: number;
  stakes: [number, number, number];
  flipsPerMatch: number;
  /** おかんに見つかったときの没収額 */
  okanFine: number;
  /** ちゃぶ台返しが成功したとき、返した人が相手に払う片付け代 */
  cleanupFee: number;
  /** 押さえ込みで型を読み勝ったとき／読まれたときの力の倍率 */
  readWin: number;
  readLose: number;
  stakeSeconds: number;
  aimSeconds: number;
  resultSeconds: number;
  judgeSeconds: number;
  /** サイコロが止まったとみなす速さ */
  settleSpeed: number;
  settleSeconds: number;
  maxRollSeconds: number;
  /** 返しを宣言できるのは、投げてからこの秒数が経ってから */
  flipMinSeconds: number;
  stanceSeconds: number;
  mashSeconds: number;
  flipAnimSeconds: number;
  /** 押さえ込みで返しが成功する、返す側の力の割合 */
  flipWinRatio: number;
  /** これ未満なら返し失敗（その間は半返し） */
  flipFailRatio: number;
  gravity: number;
  throwSpeed: [number, number];
  throwPower: [number, number];
  vessels: Record<VesselKind, VesselSpec>;
  /** 1局ごとに来訪者イベントが起きる確率 */
  eventChance: number;
  tableRadius: number;
}

export const DEFAULT_CONFIG: ChinchiroConfig = {
  tickRate: 60,
  startingCoins: 20,
  rounds: 10,
  stakes: [1, 2, 3],
  flipsPerMatch: 3,
  okanFine: 2,
  cleanupFee: 1,
  readWin: 1.6,
  readLose: 0.6,
  stakeSeconds: 6,
  aimSeconds: 9,
  resultSeconds: 1.6,
  judgeSeconds: 3.2,
  settleSpeed: 0.35,
  settleSeconds: 0.35,
  maxRollSeconds: 7,
  flipMinSeconds: 0.12,
  stanceSeconds: 1.6,
  mashSeconds: 1.6,
  flipAnimSeconds: 1.8,
  flipWinRatio: 0.56,
  flipFailRatio: 0.44,
  gravity: 40,
  throwSpeed: [2, 12],
  /** 投げる勢いのばらつき（0〜1の範囲） */
  throwPower: [0.5, 1.0],
  vessels: {
    chawan: { name: '茶碗', radius: 2.2, height: 1.4, flare: 0.14, friction: 0.6, restitution: 0.3, diceDamping: 0.55, flipWindow: 0.8 },
    donburi: { name: '丼', radius: 2.6, height: 1.6, flare: 0.14, friction: 0.3, restitution: 0.4, diceDamping: 0.12, flipWindow: 1.3 },
    nabe: { name: '鍋', radius: 3.4, height: 1.8, flare: 0.06, friction: 0.05, restitution: 0.45, diceDamping: 0.0, flipWindow: 2.0 },
  },
  eventChance: 0.45,
  tableRadius: 10,
};

export const STAGES: Record<StageKind, { name: string; blurb: string }> = {
  asagohan: { name: '朝ごはん', blurb: '味噌汁・箸・湯呑み・醤油差し。サイコロが味噌汁に落ちたら没収' },
  kotatsu: { name: 'こたつ', blurb: 'みかんがごろごろ、猫が寝ている。猫に当てると起きて卓を歩き回る' },
  nabe: { name: '鍋の夜', blurb: '動かない土鍋の壁と、散らばる箸。箸の上にサイコロが立てば最強' },
};

export function cloneConfig(c: ChinchiroConfig): ChinchiroConfig {
  return JSON.parse(JSON.stringify(c)) as ChinchiroConfig;
}
