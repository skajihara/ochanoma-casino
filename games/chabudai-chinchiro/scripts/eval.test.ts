// 難易度の評価（SIM=1 N=40 npx vitest run scripts/eval.test.ts）。結果は OUT のファイルに追記する
import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import type { DifficultyId } from '@ochanoma/kit/difficulty';
import { bench } from '../src/ai/benchmark';
import { Bot, BOT_NAMES, type BotStyle } from '../src/ai/bots';
import { ChinchiroCpu, CHINCHIRO_SKILLS } from '../src/ai/cpu';
import { CHINCHIRO_CPUS } from '../src/ai/personalities';

const OUT = process.env.OUT ?? '/tmp/eval-chin.txt';
const DIFFS: DifficultyId[] = ['easy', 'normal', 'hard'];
const fmt = (r: ReturnType<typeof bench>) => `勝率${Math.round(r.win * 100)}% 枚${r.coins >= 0 ? '+' : ''}${r.coins.toFixed(1)} 押さえ込み${Math.round(r.struggleWin * 100)}%(${r.struggles})`;

it.runIf(process.env.SIM)('eval', () => {
  if (process.env.NOBUDGET) CHINCHIRO_SKILLS.hard.budget = false;
  if (process.env.HARDPATCH) Object.assign(CHINCHIRO_SKILLS.hard, JSON.parse(process.env.HARDPATCH));
  const diffs = (process.env.DIFFS ?? 'easy,normal,hard').split(',') as DifficultyId[];
  const N = Number(process.env.N ?? 40);
  const styles = (process.env.BOTS ?? 'never,reader,habit,counter').split(',').filter(Boolean) as BotStyle[];
  for (const style of styles) {
    const row = diffs.map((d) => `${d} ${fmt(bench(d, (s, sd) => new Bot(s, style, sd), N, 1000, Number(process.env.SERIES ?? 1)))}`);
    appendFileSync(OUT, `相手=${BOT_NAMES[style]}: ${row.join(' / ')}\n`);
  }
  if (process.env.CROSS) {
    const pairs = (process.env.CROSS === '1' ? 'normal:easy,hard:normal,hard:easy' : process.env.CROSS).split(',').map((x) => x.split(':') as [DifficultyId, DifficultyId]);
    for (const [a, b] of pairs) {
      const r = bench(a, (s, sd) => new ChinchiroCpu(s, CHINCHIRO_CPUS[sd % 3], sd, b), N, 5000, Number(process.env.SERIES ?? 1));
      appendFileSync(OUT, `${a} 対 ${b}: ${fmt(r)}\n`);
    }
  }
}, 7200000);
