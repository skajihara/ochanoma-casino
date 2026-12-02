// ローカルルール大富豪の設定値。

export interface DaifugoConfig {
  tickRate: number;
  /** 持ち時間があるか（CPU戦では無し。通信対戦だけ有り） */
  timed: boolean;
  games: number;
  startingCoins: number;
  /** 配る枚数（残りは山にして、罰で引く） */
  handSize: number;
  /** 1人に配る地元ルールの数 */
  rulesEach: number;
  /** 手番の持ち時間 [s] */
  turnSeconds: number;
  /** 「そんなルールねえよ」と言える時間 [s] */
  challengeSeconds: number;
  /** 突っ込みの結果を見せる時間 [s] */
  revealSeconds: number;
  dealSeconds: number;
  gameEndSeconds: number;
  /** 突っ込みで負けた側の罰：山から引く枚数と、相手に払う枚数 */
  penaltyCards: number;
  penaltyCoins: number;
}

export const DEFAULT_CONFIG: DaifugoConfig = {
  tickRate: 60,
  timed: true,
  games: 6,
  startingCoins: 15,
  handSize: 11,
  rulesEach: 2,
  turnSeconds: 30,
  challengeSeconds: 10,
  revealSeconds: 2.2,
  dealSeconds: 1.4,
  gameEndSeconds: 2.8,
  penaltyCards: 2,
  penaltyCoins: 1,
};

export const cloneConfig = (c: DaifugoConfig): DaifugoConfig => ({ ...c });
