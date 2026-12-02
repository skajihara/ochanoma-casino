// 役の出やすさと、勝負の損得の計算（CPUの「期待値」の土台）。
// サイコロ3個の216通りから正確に数え、器ごとのションベン（外に出る）確率を加える。

import type { VesselKind } from '../core/config';
import { evalFaces, menashiFinal, payout, specialYaku, type Yaku } from '../core/yaku';

export interface Outcome {
  y: Yaku;
  p: number;
}

/** 器ごとの、サイコロが外に出る確率（物理シミュレーションでの実測に近い値） */
export const SHONBEN_RATE: Record<VesselKind, number> = { chawan: 0.12, donburi: 0.03, nabe: 0.02 };

const ONE_THROW: Outcome[] = (() => {
  const map = new Map<string, Outcome>();
  for (let a = 1; a <= 6; a++)
    for (let b = 1; b <= 6; b++)
      for (let c = 1; c <= 6; c++) {
        const y = evalFaces([a, b, c]);
        const key = `${y.kind}:${y.n}`;
        const o = map.get(key);
        if (o) o.p += 1 / 216;
        else map.set(key, { y, p: 1 / 216 });
      }
  return [...map.values()];
})();

/** 1回振ったときの結果の分布（目なしは「目なし」として残す） */
export function oneThrow(vessel: VesselKind): Outcome[] {
  const sh = SHONBEN_RATE[vessel];
  return [...ONE_THROW.map((o) => ({ y: o.y, p: o.p * (1 - sh) })), { y: specialYaku('shonben', []), p: sh }];
}

/** 残り k 回振れるときの、最終的な役の分布（目なしなら振り直し、最後の目なしはそのまま） */
export function finalDist(k: number, vessel: VesselKind): Outcome[] {
  if (k <= 0) return [{ y: menashiFinal(), p: 1 }];
  const once = oneThrow(vessel);
  const out: Outcome[] = [];
  let pMenashi = 0;
  for (const o of once) {
    if (o.y.kind === 'menashi') pMenashi += o.p;
    else out.push(o);
  }
  const rest = k === 1 ? [{ y: menashiFinal(), p: 1 }] : finalDist(k - 1, vessel);
  for (const r of rest) out.push({ y: r.y, p: r.p * pMenashi });
  return out;
}

/** a の視点での損得（勝てば +、負ければ −） */
export function swing(a: Yaku, b: Yaku, stake: number): number {
  if (a.rank === b.rank) return 0;
  return a.rank > b.rank ? payout(a, b, stake) : -payout(b, a, stake);
}

/** 親の役が出た時点で子が振らずに決まる場合の、子の視点での損得 */
export function instantForKo(oya: Yaku, stake: number): number {
  return oya.rank >= 90 ? -stake * oya.winMult : stake * oya.losePenalty;
}

/**
 * 「相手（振っている人）の役が y になったら、自分は何枚得をするか」
 * - 自分がもう振り終わっている（mine がある）：そのまま比べる
 * - 自分がこれから振る（子）：自分の3回分の分布と比べた期待値
 */
export function valueOf(y: Yaku, mine: Yaku | null, stake: number, myVessel: VesselKind): number {
  if (mine) return swing(mine, y, stake);
  if (y.instant) return instantForKo(y, stake);
  let ev = 0;
  for (const o of finalDist(3, myVessel)) ev += o.p * swing(o.y, y, stake);
  return ev;
}

export function expectedValue(dist: Outcome[], mine: Yaku | null, stake: number, myVessel: VesselKind): number {
  let ev = 0;
  for (const o of dist) ev += o.p * valueOf(o.y, mine, stake, myVessel);
  return ev;
}
