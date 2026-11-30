// 難易度の検証：基準ボット・難易度どうしの対戦で、並びと強さの範囲を確かめる（シード固定なので結果は毎回同じ）
import { describe, expect, it } from 'vitest';
import { bench } from '../src/ai/benchmark';
import { Bot, type BotStyle } from '../src/ai/bots';
import { ChinchiroCpu } from '../src/ai/cpu';
import { CHINCHIRO_CPUS } from '../src/ai/personalities';

const N = 30;
const vs = (style: BotStyle) => (s: 0 | 1, seed: number) => new Bot(s, style, seed);

describe('難易度', () => {
  it('いい目なら返す相手に（続けて3試合）：やさしいは負け越し、つよいは勝ち越す', () => {
    const e = bench('easy', vs('reader'), N, 111, 3);
    const h = bench('hard', vs('reader'), N, 111, 3);
    expect(e.win).toBeLessThan(h.win);
    expect(e.win).toBeLessThanOrEqual(0.55);
    expect(h.win).toBeGreaterThanOrEqual(0.55);
  }, 300000);

  it('型がいつも同じ相手には（続けて3試合）、つよいは押さえ込みで大きく勝ち越す（癖を読む）', () => {
    const h = bench('hard', vs('habit'), N, 222, 3);
    expect(h.struggleWin).toBeGreaterThanOrEqual(0.55);
  }, 300000);

  it('つよいは、やさしいに勝ち越す', () => {
    const r = bench('hard', (s, sd) => new ChinchiroCpu(s, CHINCHIRO_CPUS[sd % 3], sd, 'easy'), N, 333);
    expect(r.win).toBeGreaterThanOrEqual(0.6);
  }, 300000);
});
