// CPUの強さを、基準ボットとの対戦で測る。
import type { DifficultyId } from '@ochanoma/kit/difficulty';
import { cloneConfig, DEFAULT_CONFIG } from '../core/config';
import { MatchHost, type Controller } from '../core/module';
import { BOTS, type BotId } from './bots';
import { DaifugoCpu } from './cpu';
import { PERSONALITIES } from './personalities';

export function playMatch(a: Controller, b: Controller, seed: number, games = DEFAULT_CONFIG.games): 0 | 1 | 'draw' {
  const cfg = { ...cloneConfig(DEFAULT_CONFIG), games };
  const host = new MatchHost({ config: cfg, seed }, [a, b]);
  for (let i = 0; i < 60 * 60 * 30 && !host.finished; i++) host.tick();
  return host.state.matchWinner ?? 'draw';
}

/** CPU（席を入れ替えながら）の勝率。引き分けは半分 */
export function cpuWinRate(diff: DifficultyId, opp: BotId | DifficultyId, matches: number, seed = 1): number {
  let w = 0;
  let prev: DaifugoCpu | null = null;
  for (let m = 0; m < matches; m++) {
    const cpuSeat = (m % 2) as 0 | 1;
    const persona = PERSONALITIES[m % 3];
    const cpu = new DaifugoCpu(cpuSeat, persona, seed * 1000 + m, diff).inherit(prev);
    prev = cpu;
    const oppSeat = (1 - cpuSeat) as 0 | 1;
    const other: Controller = opp in BOTS ? new BOTS[opp as BotId](oppSeat, seed * 7000 + m) : new DaifugoCpu(oppSeat, PERSONALITIES[(m + 1) % 3], seed * 9000 + m, opp as DifficultyId);
    const r = playMatch(cpuSeat === 0 ? cpu : other, cpuSeat === 0 ? other : cpu, seed * 31 + m);
    w += r === cpuSeat ? 1 : r === 'draw' ? 0.5 : 0;
  }
  return w / matches;
}
