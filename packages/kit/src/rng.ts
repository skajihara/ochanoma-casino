// シード固定の乱数（mulberry32）。状態は呼び出し側のオブジェクトに保持するので、
// ゲーム状態をそのままシリアライズすれば乱数も含めて再現できる。

export interface RngHolder {
  rng: number;
}

export function rand(h: RngHolder): number {
  let t = (h.rng = (h.rng + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** lo以上hi以下の整数 */
export function randInt(h: RngHolder, lo: number, hi: number): number {
  return lo + Math.floor(rand(h) * (hi - lo + 1));
}

export function randRange(h: RngHolder, lo: number, hi: number): number {
  return lo + rand(h) * (hi - lo);
}

export function shuffle<T>(h: RngHolder, arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand(h) * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
