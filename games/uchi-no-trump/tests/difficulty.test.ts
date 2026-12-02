// 難易度の並び（固定シード）。基準ボットとの対戦で、やさしい＜ふつう≦つよい、つよいはふつうに勝ち越す
import { describe, expect, it } from 'vitest';
import { cpuWinRate } from '../src/ai/benchmark';

const N = 24;

describe('CPUの強さ', () => {
  it('慣れた人（位置と見た目を追い、おとりも作る）に対して、やさしいは負け越し、ふつう・つよいは勝ち越す', () => {
    const e = cpuWinRate('easy', 'savvy', N, 3);
    const n = cpuWinRate('normal', 'savvy', N, 3);
    const h = cpuWinRate('hard', 'savvy', N, 3);
    expect(e).toBeLessThan(0.5);
    expect(n).toBeGreaterThan(0.55);
    expect(h).toBeGreaterThan(0.55);
    expect(e).toBeLessThan(n);
  }, 300000);

  it('つよいはふつうに勝ち越し、ふつうはやさしいに勝ち越す', () => {
    expect(cpuWinRate('hard', 'normal', N, 5)).toBeGreaterThan(0.55);
    expect(cpuWinRate('normal', 'easy', N, 5)).toBeGreaterThan(0.6);
  }, 300000);

  it('ジョーカーを持つと飛び出させるクセは、ふつう以上なら覚えて突く', () => {
    // 正直者ボットは位置と見た目を追う上手な引き手。持つ番のクセだけが弱点
    const n = cpuWinRate('normal', 'honest', N, 7);
    expect(n).toBeGreaterThan(0.6);
  }, 300000);
});
