// 難易度の検証：基準ボットとの勝率で、難易度の並びと強さの範囲を確かめる
import { describe, expect, it } from 'vitest';
import { cpuWinRate } from '../src/ai/benchmark';
import { Bot, type BotStyle } from '../src/ai/bots';
import { CpuController } from '../src/ai/cpu';
import { PERSONALITIES } from '../src/ai/personalities';

const N = 60;
const vs = (style: BotStyle) => (s: 0 | 1, seed: number) => new Bot(s, style, seed);

describe('難易度', () => {
  it('堅実な相手に対して やさしい < ふつう < つよい、つよいは大きく勝ち越す', () => {
    const e = cpuWinRate('easy', vs('solid'), N, 101);
    const n = cpuWinRate('normal', vs('solid'), N, 101);
    const h = cpuWinRate('hard', vs('solid'), N, 101);
    expect(e).toBeLessThan(n);
    expect(n).toBeLessThan(h);
    expect(e).toBeLessThanOrEqual(0.5);
    expect(h).toBeGreaterThanOrEqual(0.72);
  }, 120000);

  it('電球で札を読む上級者に対して、つよいは五分以上、やさしいは大きく負け越す', () => {
    expect(cpuWinRate('hard', vs('reader'), N, 202)).toBeGreaterThanOrEqual(0.45);
    expect(cpuWinRate('easy', vs('reader'), N, 202)).toBeLessThanOrEqual(0.3);
  }, 120000);

  it('単純な打ち方や学習崩しでは、つよいは崩れない', () => {
    for (const style of ['maniac', 'station', 'switcher'] as BotStyle[]) {
      expect(cpuWinRate('hard', vs(style), 30, 303)).toBeGreaterThanOrEqual(0.8);
    }
  }, 120000);

  it('上の難易度が下の難易度に勝ち越す', () => {
    const cpu = (d: 'easy' | 'normal') => (s: 0 | 1, seed: number) => new CpuController(s, PERSONALITIES[seed % 3], seed, d);
    expect(cpuWinRate('normal', cpu('easy'), N, 404)).toBeGreaterThan(0.55);
    expect(cpuWinRate('hard', cpu('normal'), N, 505)).toBeGreaterThan(0.5);
  }, 120000);
});
