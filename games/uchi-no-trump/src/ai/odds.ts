// 2人のババ抜きの勝ち目。手札の枚数・ジョーカーの持ち主・手番だけで決まる（札の中身は関係ない）。
// q(引く人, 相手の枚数) は、その人が引くときにジョーカーをつかむ確率（でたらめなら 1/枚数）。
// ジョーカーが行き来すると枚数の合計が変わらないので状態が循環する。値の反復で解く。

import type { Seat } from '../core/types';

export type JokerPickModel = (drawer: Seat, holderSize: number) => number;

export const randomPicks: JokerPickModel = (_d, h) => 1 / h;

/** 席0が勝つ確率。n = [席0の枚数, 席1の枚数]（ジョーカー込み）、j = ジョーカーの持ち主、t = 次に引く人 */
export function winProb0(n: [number, number], j: Seat, t: Seat, q: JokerPickModel = randomPicks): number {
  if (n[0] === 0) return 1;
  if (n[1] === 0) return 0;
  // 到達できる状態を集める
  type St = { a: number; b: number; j: Seat; t: Seat };
  const key = (x: St) => `${x.a},${x.b},${x.j},${x.t}`;
  const states = new Map<string, St>();
  const stack: St[] = [{ a: n[0], b: n[1], j, t }];
  while (stack.length) {
    const s = stack.pop()!;
    const k = key(s);
    if (states.has(k) || s.a === 0 || s.b === 0) continue;
    states.set(k, s);
    for (const nx of next(s)) stack.push(nx.s);
  }
  const V = new Map<string, number>();
  for (const k of states.keys()) V.set(k, 0.5);
  const val = (s: St) => (s.a === 0 ? 1 : s.b === 0 ? 0 : V.get(key(s))!);
  for (let it = 0; it < 300; it++) {
    let delta = 0;
    for (const [k, s] of states) {
      let v = 0;
      for (const nx of next(s)) v += nx.p * val(nx.s);
      delta = Math.max(delta, Math.abs(v - V.get(k)!));
      V.set(k, v);
    }
    if (delta < 1e-7) break;
  }
  return val({ a: n[0], b: n[1], j, t });

  function next(s: St): { p: number; s: St }[] {
    const holder = (1 - s.t) as Seat;
    const sizes = [s.a, s.b];
    const h = sizes[holder];
    const mk = (dh: number, dd: number, nj: Seat): St => {
      const z = [...sizes];
      z[holder] += dh;
      z[s.t] += dd;
      return { a: z[0], b: z[1], j: nj, t: holder };
    };
    const pair = mk(-1, -1, s.j);
    if (s.j !== holder) return [{ p: 1, s: pair }];
    if (h === 1) return [{ p: 1, s: mk(-1, 1, s.t) }];
    const p = Math.max(0, Math.min(1, q(s.t, h)));
    return [
      { p, s: mk(-1, 1, s.t) },
      { p: 1 - p, s: pair },
    ];
  }
}

/** 自分（seat）の勝ち目 */
export function winProb(seat: Seat, sizes: [number, number], jokerAt: Seat, toAct: Seat, q?: JokerPickModel): number {
  const p0 = winProb0(sizes, jokerAt, toAct, q);
  return seat === 0 ? p0 : 1 - p0;
}
