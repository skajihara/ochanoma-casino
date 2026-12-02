// ゲーム全体の調整値。すべて1か所に集約し、調整パネルから変更できるようにする。
// 通信対戦では、ホストの設定が正（クライアントにはビュー経由で公開分だけ渡る）。

export interface PendulumConfig {
  /** 角振動数 [rad/s]。周期 = 2π/omega */
  omega: number;
  /** 減衰係数 [1/s]（振幅は e^(-damping*t/2) で減る） */
  damping: number;
  /** 弾く強さ（弱・中・強）ごとに加える角速度 [rad/s] */
  flick: [number, number, number];
  /** この角度を超えると、その側のプレイヤーの札が透け始める [rad] */
  exposeStart: number;
  /** この角度で完全に透ける [rad] */
  exposeFull: number;
  /** すきま風の発生頻度 [回/s] */
  draftPerSec: number;
  /** すきま風の強さ（角速度の最大値）[rad/s] */
  draftImpulse: number;
  /** 札を配るとき、配り手が電球に触れて揺らす強さの範囲 [rad/s] */
  dealBump: [number, number];
  /** 振れ角の上限 [rad] */
  maxAngle: number;
  /** この角度まで深く照らすと、マジックの文字だけがテカって見分けられる [rad] */
  markerAngle: number;
}

export interface GameConfig {
  tickRate: number;
  /** 持ち時間があるか（CPU戦では無し。通信対戦だけ有り） */
  timed: boolean;
  startingChips: number;
  ante: number;
  betSize: number;
  maxRaises: number;
  turnSeconds: number;
  scribbleSeconds: number;
  dealSeconds: number;
  showdownSeconds: number;
  inkPerMatch: number;
  /** 1手ごとに電球が切れる確率 */
  blackoutChance: number;
  blackoutSeconds: number;
  /** この手数に達したらチップの多い方が勝ち */
  maxHands: number;
  pendulum: PendulumConfig;
}

export const DEFAULT_CONFIG: GameConfig = {
  tickRate: 60,
  timed: true,
  startingChips: 20,
  ante: 1,
  betSize: 2,
  maxRaises: 3,
  turnSeconds: 25,
  scribbleSeconds: 20,
  dealSeconds: 1.0,
  showdownSeconds: 3.2,
  inkPerMatch: 3,
  blackoutChance: 0.1,
  blackoutSeconds: 4,
  maxHands: 20,
  pendulum: {
    omega: 2.6,
    damping: 0.22,
    flick: [0.9, 1.45, 2.1],
    exposeStart: 0.3,
    exposeFull: 0.5,
    draftPerSec: 0.12,
    draftImpulse: 0.3,
    dealBump: [0.5, 1.1],
    maxAngle: 1.2,
    markerAngle: 0.7,
  },
};

export function cloneConfig(c: GameConfig): GameConfig {
  return JSON.parse(JSON.stringify(c)) as GameConfig;
}
