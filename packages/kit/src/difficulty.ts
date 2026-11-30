// 難易度。キャラ（打ち方の個性）とは別の軸で、CPUの「腕」を決める。
// どの難易度でも、CPUが見られるのは自分の席から見える情報（ビュー）だけ。ズルで強くはしない。

export type DifficultyId = 'easy' | 'normal' | 'hard';

export interface DifficultyInfo {
  id: DifficultyId;
  name: string;
  blurb: string;
}

export const DIFFICULTIES: DifficultyInfo[] = [
  { id: 'easy', name: 'やさしい', blurb: '癖がはっきり出る。こちらのことは覚えない。読めば勝てる' },
  { id: 'normal', name: 'ふつう', blurb: 'こちらの癖を少しずつ覚えて、突いてくる' },
  { id: 'hard', name: 'つよい', blurb: '読まれることも読んで打つ。癖を見せては裏切る。本気' },
];

/** 事前分布つきの割合（ベータ分布の平均）。少ない観測で極端に振れないようにする */
export class Rate {
  constructor(
    public hits: number,
    public total: number,
  ) {}
  static prior(p: number, weight: number): Rate {
    return new Rate(p * weight, weight);
  }
  add(hit: boolean, w = 1): void {
    this.hits += hit ? w : 0;
    this.total += w;
  }
  get value(): number {
    return this.total > 0 ? this.hits / this.total : 0.5;
  }
}

/** 平均と分散を逐次で持つ */
export class RunningStat {
  n = 0;
  mean = 0;
  private m2 = 0;
  add(x: number): void {
    this.n += 1;
    const d = x - this.mean;
    this.mean += d / this.n;
    this.m2 += d * (x - this.mean);
  }
  get variance(): number {
    return this.n > 1 ? this.m2 / (this.n - 1) : 0;
  }
  get sd(): number {
    return Math.sqrt(this.variance);
  }
}

/**
 * 「読み筋」を複数持ち、当たった読み筋の重みを上げていく（乗算型重み更新）。
 * 相手がこちらの読みに合わせて変えてきても、別の読み筋に重みが移るので、単純な対策では崩れにくい。
 */
export class ExpertMix {
  readonly weights: number[];
  constructor(
    count: number,
    private readonly eta: number,
  ) {
    this.weights = new Array(count).fill(1);
  }
  /** 重みに比例して読み筋を選ぶ */
  pick(r: number): number {
    const total = this.weights.reduce((a, b) => a + b, 0);
    let x = r * total;
    for (let i = 0; i < this.weights.length; i++) {
      x -= this.weights[i];
      if (x <= 0) return i;
    }
    return this.weights.length - 1;
  }
  /** scores[i]：読み筋 i の推した手が勝ちなら +1、負けなら -1、引き分けなら 0 */
  update(scores: number[]): void {
    for (let i = 0; i < this.weights.length; i++) this.weights[i] *= Math.exp(this.eta * scores[i]);
    const max = Math.max(...this.weights);
    for (let i = 0; i < this.weights.length; i++) this.weights[i] = Math.max(1e-3, this.weights[i] / max);
  }
}
