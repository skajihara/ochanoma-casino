// 調整値はすべてここに集約する（調整パネルから変更できる）。

export type VesselKind = 'chawan' | 'donburi' | 'nabe';
export type StageKind = 'asagohan' | 'kotatsu' | 'nabe' | 'shogatsu' | 'natsu' | 'christmas';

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
  /** 持ち時間があるか（CPU戦では無し。通信対戦だけ有り）。押さえ込みの連打は別 */
  timed: boolean;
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
  /** 半返し：卓が傾く角度 [rad] と時間 [s] */
  halfTilt: number;
  halfTiltSeconds: number;
  /** ばあちゃんに叱られたとき、返した人が相手に払う枚数 */
  baachanFine: number;
  /** じいちゃんの昔話で狙う時間が縮む割合 */
  mukashiAim: number;
  tableRadius: number;
}

export const DEFAULT_CONFIG: ChinchiroConfig = {
  tickRate: 60,
  timed: true,
  startingCoins: 20,
  rounds: 10,
  stakes: [1, 2, 3],
  flipsPerMatch: 3,
  okanFine: 2,
  cleanupFee: 1,
  readWin: 1.6,
  readLose: 0.6,
  stakeSeconds: 15,
  aimSeconds: 20,
  resultSeconds: 1.6,
  judgeSeconds: 3.2,
  settleSpeed: 0.35,
  settleSeconds: 0.35,
  maxRollSeconds: 7,
  flipMinSeconds: 0.12,
  stanceSeconds: 3,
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
  eventChance: 0.5,
  halfTilt: 0.44,
  halfTiltSeconds: 1.2,
  baachanFine: 1,
  mukashiAim: 0.5,
  tableRadius: 10,
};

export const STAGES: Record<StageKind, { name: string; blurb: string }> = {
  asagohan: { name: '朝ごはん', blurb: '味噌汁に落ちたら倍払い。湯呑みや醤油差しが倒れると、卓がお茶で滑り、醤油でべたつく' },
  kotatsu: { name: 'こたつ', blurb: 'みかんと寝ている猫。猫に当てると起きて歩き回る。金魚鉢に入れば「金魚すくい」' },
  nabe: { name: '鍋の夜', blurb: '動かない土鍋の壁。箸や散らばった爪楊枝にサイコロが立てかかれば最強の「箸立ち」' },
  shogatsu: { name: 'お正月', blurb: '重箱と鏡餅。鏡餅のてっぺんにサイコロが乗れば「鏡」で大儲け' },
  natsu: { name: '夏の縁側', blurb: 'スイカとビー玉がよく転がる。かき氷は振るたびに溶けて、卓が水浸しになる' },
  christmas: { name: 'クリスマス', blurb: 'ホールケーキにサイコロが刺されば「デコレーション」。ゆで卵はいびつに転がる' },
};

export function cloneConfig(c: ChinchiroConfig): ChinchiroConfig {
  return JSON.parse(JSON.stringify(c)) as ChinchiroConfig;
}
