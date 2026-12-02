// 強さの評価（時間がかかるので SIM=1 のときだけ走る）
import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import { cpuWinRate } from '../src/ai/benchmark';
const N = Number(process.env.N ?? 40);
const BOTS = (process.env.BOTS ?? 'random,tracker,trickster,honest').split(',').filter(Boolean);
const DIFFS = (process.env.DIFFS ?? 'easy,normal,hard').split(',') as ('easy' | 'normal' | 'hard')[];
const CROSS = (process.env.CROSS ?? '').split(',').filter(Boolean);
it.runIf(process.env.SIM)('eval', () => {
  const rows: string[] = [];
  const out = (r: string) => {
    rows.push(r);
    if (process.env.OUT) appendFileSync(process.env.OUT, r + '\n');
  };
  for (const b of BOTS) out(`${b}: ` + DIFFS.map((d) => `${d} ${(cpuWinRate(d, b as never, N) * 100).toFixed(0)}%`).join(' / '));
  for (const c of CROSS) {
    const [a, b] = c.split(':');
    out(`${a} vs ${b}: ${(cpuWinRate(a as never, b as never, N) * 100).toFixed(0)}%`);
  }
  console.log(rows.join('\n'));
}, 3_600_000);
