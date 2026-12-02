// 難易度の並び（固定シード）。配られる札の運の比重が大きいので、差は大きくは開かない
import { describe, expect, it } from 'vitest';
import { cpuWinRate } from '../src/ai/benchmark';

describe('CPUの強さ', () => {
  it('ふつうの人（持っているルールを使い、たまにハッタリ、ときどき突っ込む）に、やさしいは負け越し、ふつう・つよいは勝ち越す', () => {
    expect(cpuWinRate('easy', 'sensible', 60, 3)).toBeLessThan(0.5);
    expect(cpuWinRate('normal', 'sensible', 60, 9)).toBeGreaterThan(0.5);
    expect(cpuWinRate('hard', 'sensible', 60, 9)).toBeGreaterThan(0.5);
  }, 300000);

  it('ほら吹き（何でも言い張る）は、ふつう以上なら突っ込んで潰す', () => {
    expect(cpuWinRate('normal', 'liar', 30, 5)).toBeGreaterThan(0.8);
    expect(cpuWinRate('hard', 'liar', 30, 5)).toBeGreaterThan(0.8);
  }, 300000);

  it('つよいはふつうに、ふつうはやさしいに勝ち越す', () => {
    expect((cpuWinRate('hard', 'normal', 100, 1) + cpuWinRate('hard', 'normal', 100, 11)) / 2).toBeGreaterThan(0.53);
    expect(cpuWinRate('normal', 'easy', 100, 1)).toBeGreaterThan(0.52);
  }, 600000);
});
