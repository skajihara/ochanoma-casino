// 難易度の評価：基準ボットとの対戦、難易度どうしの対戦（SIM=1 N=12 npx vitest run scripts/eval.test.ts）
import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import type { DifficultyId } from '@ochanoma/kit/difficulty';
import { cloneConfig, DEFAULT_CONFIG } from '../src/core/config';
import { Bot, BOT_NAMES, type BotStyle } from '../src/ai/bots';
import { CpuController } from '../src/ai/cpu';
import { PERSONALITIES } from '../src/ai/personalities';
import { MatchHost, type Controller } from '../src/match/host';
import type { Seat } from '../src/core/types';

const OUT = process.env.OUT ?? '/tmp/eval-poker.txt';
const DIFFS: DifficultyId[] = ['easy', 'normal', 'hard'];

function cfg() {
  const c = cloneConfig(DEFAULT_CONFIG);
  if (process.env.TUNE) Object.assign(c.pendulum, JSON.parse(process.env.TUNE));
  return c;
}

function play(seed: number, a: (s: Seat) => Controller, b: (s: Seat) => Controller): Seat | 'draw' | null {
  const host = new MatchHost({ config: cfg(), seed }, [a(0), b(1)]);
  let n = 0;
  while (!host.finished && n < 60 * 3600) { host.tick(); n++; }
  return host.state.matchWinner;
}

/** CPU（席を入れ替えながら）の勝率 */
export function cpuWinRate(diff: DifficultyId, opp: (s: Seat, seed: number) => Controller, N: number, base: number): number {
  let w = 0;
  for (let i = 0; i < N; i++) {
    const seed = base + i * 97;
    const ch = PERSONALITIES[i % 3];
    const cpuSeat: Seat = (i % 2) as Seat;
    const mk = (s: Seat) => (s === cpuSeat ? new CpuController(s, ch, seed + 1, diff) : opp(s, seed + 2));
    if (play(seed, mk, mk) === cpuSeat) w++;
  }
  return w / N;
}

it.runIf(process.env.SIM)('eval', () => {
  const N = Number(process.env.N ?? 12);
  const styles = (process.env.BOTS ?? 'random,maniac,station,solid,reader').split(',') as BotStyle[];
  for (const style of styles) {
    const row = DIFFS.map((d) => `${d} ${Math.round(cpuWinRate(d, (s, sd) => new Bot(s, style, sd), N, 1000) * 100)}%`);
    appendFileSync(OUT, `相手=${BOT_NAMES[style]}: ${row.join(' / ')}\n`);
  }
  if (!process.env.BOTS) {
    for (const [a, b] of [['normal', 'easy'], ['hard', 'normal'], ['hard', 'easy']] as [DifficultyId, DifficultyId][]) {
      const rate = cpuWinRate(a, (s, sd) => new CpuController(s, PERSONALITIES[sd % 3], sd, b), N * 2, 5000);
      appendFileSync(OUT, `${a} 対 ${b}: ${a}の勝率 ${Math.round(rate * 100)}%\n`);
    }
  }
}, 3600000);
