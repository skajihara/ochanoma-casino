// 札と、札の裏の傷。

import { rand, randInt, type RngHolder } from '@ochanoma/kit/rng';
import { JOKER, type CardId, type Mark } from './types';

export const DECK_SIZE = 53;
/** このくらい近いシミは、見た目で区別がつかない（裏の幅・高さに対する割合） */
export const STAIN_SAME = 0.1;

export const rankOf = (id: CardId): number => (id === JOKER ? 0 : (id % 13) + 1);
export const suitOf = (id: CardId): number => (id === JOKER ? -1 : Math.floor(id / 13));

export const SUITS = ['♠', '♥', '♦', '♣'];
export const RANK_LABEL = ['JK', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

/** 角を折る。同じ角ならもっと深く折れる */
export function addFold(marks: Mark[], c: 0 | 1 | 2 | 3): Mark {
  const f = marks.find((m) => m.k === 'fold' && m.c === c) as Extract<Mark, { k: 'fold' }> | undefined;
  if (f) {
    f.d = Math.min(3, f.d + 1) as 1 | 2 | 3;
    return { ...f };
  }
  const m: Mark = { k: 'fold', c, d: 1 };
  marks.push(m);
  return { ...m };
}

/** 油（せんべい）や醤油のシミ */
export function addStain(marks: Mark[], rng: RngHolder, t: 'oil' | 'soy' = 'oil', at?: { x: number; y: number }): Mark {
  const clamp = (v: number) => Math.max(0.15, Math.min(0.85, v));
  const x = at ? clamp(at.x) : 0.25 + rand(rng) * 0.5;
  const y = at ? clamp(at.y) : 0.2 + rand(rng) * 0.6;
  const m: Mark = { k: 'stain', x, y, r: 0.1 + rand(rng) * 0.05, t };
  marks.push(m);
  return { ...m };
}

export function addTear(marks: Mark[], rng: RngHolder): Mark {
  const m: Mark = { k: 'tear', e: randInt(rng, 0, 3) as 0 | 1 | 2 | 3, p: 0.2 + rand(rng) * 0.6 };
  marks.push(m);
  return { ...m };
}

/**
 * 「うちのトランプ」の初期状態。ジョーカーだけ左上が折れている（家族みんな知っている）。
 * ほかにも何枚か、昔からの傷やシミがある
 */
export function initialMarks(rng: RngHolder): Mark[][] {
  const marks: Mark[][] = Array.from({ length: DECK_SIZE }, () => []);
  marks[JOKER].push({ k: 'fold', c: 0, d: 2 });
  for (let i = 0; i < 7; i++) {
    const id = randInt(rng, 0, 51);
    const r = rand(rng);
    if (r < 0.45) addFold(marks[id], randInt(rng, 1, 3) as 1 | 2 | 3);
    else if (r < 0.8) addStain(marks[id], rng, rand(rng) < 0.5 ? 'oil' : 'soy');
    else addTear(marks[id], rng);
  }
  return marks;
}

/** 傷の指紋（同じ見た目かどうかの比較用） */
export function markKey(m: Mark): string {
  if (m.k === 'fold') return `f${m.c}:${m.d}`;
  if (m.k === 'stain') return `s${m.t}:${m.x.toFixed(2)}:${m.y.toFixed(2)}`;
  return `t${m.e}:${m.p.toFixed(2)}`;
}

/**
 * 見覚えのある裏（remembered）と、いま見えている裏（now）が同じ札でありうるか。
 * 傷は増える一方なので、覚えている傷が全部残っていれば「ありうる」。折れは深くなっていてもよい
 */
export function couldBe(remembered: Mark[], now: Mark[]): boolean {
  return remembered.every((r) => {
    if (r.k === 'fold') return now.some((n) => n.k === 'fold' && n.c === r.c && n.d >= r.d);
    // シミは指で押した場所なので、だいたい同じ場所なら同じに見える
    if (r.k === 'stain') return now.some((n) => n.k === 'stain' && Math.hypot(n.x - r.x, n.y - r.y) < STAIN_SAME);
    return now.some((n) => n.k === 'tear' && n.e === r.e && Math.abs(n.p - r.p) < 0.12);
  });
}

/** 見た目の似ている度合い（折れの位置・シミの位置が近いほど高い）。CPUの「なんとなく」に使う */
export function resemblance(a: Mark[], b: Mark[]): number {
  let s = 0;
  for (const m of a) {
    if (m.k === 'fold') {
      if (b.some((n) => n.k === 'fold' && n.c === m.c)) s += 1;
    } else if (m.k === 'stain') {
      if (b.some((n) => n.k === 'stain' && Math.hypot(n.x - m.x, n.y - m.y) < 0.2)) s += 0.8;
    } else if (b.some((n) => n.k === 'tear' && n.e === m.e)) s += 0.6;
  }
  return s;
}
