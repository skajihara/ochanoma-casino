// うちのトランプ（ボロボロのトランプでババ抜き）の設定値。

export interface TrumpConfig {
  tickRate: number;
  /** 持ち時間があるか（CPU戦では無し。通信対戦だけ有り） */
  timed: boolean;
  /** 1試合の勝負数（毎回ババ抜きを1回） */
  games: number;
  startingCoins: number;
  /** 1回の勝負の最初の賭け金 */
  ante: number;
  /** 上乗せの上限 */
  maxStake: number;
  /** 引く番の持ち時間 [s] */
  drawSeconds: number;
  /** 上乗せへの返事の時間 [s] */
  answerSeconds: number;
  /** 配る演出の時間 [s] */
  dealSeconds: number;
  /** 勝負が付いてから次までの間 [s] */
  gameEndSeconds: number;
  /** 手札を混ぜている時間 [s]（この間は引けない） */
  shuffleSeconds: number;
  /** 1回の勝負で使える細工の回数 */
  folds: number;
  stains: number;
  /** 引かれた札が自然に傷む確率 */
  wearFold: number;
  wearTear: number;
  /** 勝負の合間に切り混ぜるとき、札が傷む確率 */
  wearShuffle: number;
}

export const DEFAULT_CONFIG: TrumpConfig = {
  tickRate: 60,
  timed: true,
  games: 10,
  startingCoins: 20,
  ante: 1,
  maxStake: 5,
  drawSeconds: 25,
  answerSeconds: 15,
  dealSeconds: 1.6,
  gameEndSeconds: 2.6,
  shuffleSeconds: 0.7,
  folds: 3,
  stains: 2,
  wearFold: 0.2,
  wearTear: 0.05,
  wearShuffle: 0.03,
};

export function cloneConfig(c: TrumpConfig): TrumpConfig {
  return { ...c };
}
