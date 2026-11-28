// 裸電球の振り子。角度は「+ が席0（手前）側、- が席1（奥）側」。
// 電球が自分の側に振れると、背後から光が当たって自分の札が相手から透けて見える。

import type { PendulumConfig } from './config';
import type { Seat } from './types';

export interface BulbState {
  angle: number;
  vel: number;
}

/** 席ごとの「自分側」の符号 */
export function sideSign(seat: Seat): 1 | -1 {
  return seat === 0 ? 1 : -1;
}

/** 1ステップ進める（半陰的オイラー法） */
export function stepPendulum(b: BulbState, cfg: PendulumConfig, dt: number): void {
  const acc = -cfg.omega * cfg.omega * Math.sin(b.angle) - cfg.damping * b.vel;
  b.vel += acc * dt;
  b.angle += b.vel * dt;
  if (b.angle > cfg.maxAngle) {
    b.angle = cfg.maxAngle;
    if (b.vel > 0) b.vel *= -0.3;
  } else if (b.angle < -cfg.maxAngle) {
    b.angle = -cfg.maxAngle;
    if (b.vel < 0) b.vel *= -0.3;
  }
}

/** 指定した席の札の透け具合（0〜1） */
export function exposureAt(angle: number, seat: Seat, cfg: PendulumConfig): number {
  const a = angle * sideSign(seat);
  const t = (a - cfg.exposeStart) / (cfg.exposeFull - cfg.exposeStart);
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t * t * (3 - 2 * t);
}

/**
 * 外乱（すきま風）なしで先の動きを予測する。CPUの読みとUIの軌跡表示に使う。
 * 振り子の状態は両者に公開されている情報なので、これを使ってもズルにはならない。
 */
export function predict(
  b: BulbState,
  cfg: PendulumConfig,
  seconds: number,
  dt: number,
  extraVel = 0,
): BulbState[] {
  const s: BulbState = { angle: b.angle, vel: b.vel + extraVel };
  const out: BulbState[] = [];
  const n = Math.round(seconds / dt);
  for (let i = 0; i < n; i++) {
    stepPendulum(s, cfg, dt);
    out.push({ angle: s.angle, vel: s.vel });
  }
  return out;
}
