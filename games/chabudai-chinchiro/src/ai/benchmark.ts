// 難易度の測定：CPUと相手を、席を入れ替えながら何試合も戦わせて勝率を出す。テストと評価スクリプトで使う。

import type { DifficultyId } from '@ochanoma/kit/difficulty';
import { cloneConfig, DEFAULT_CONFIG, type StageKind } from '../core/config';
import { MatchHost, type Controller } from '../core/module';
import type { Seat } from '../core/types';
import { ChinchiroCpu } from './cpu';
import { CHINCHIRO_CPUS } from './personalities';

export interface BenchResult {
  win: number;
  /** 押さえ込みでCPUが勝った割合（返し成功・押さえ込み成功を勝ちとする） */
  struggleWin: number;
  struggles: number;
  /** 1試合あたりの十円玉の増減 */
  coins: number;
}

const STAGES: StageKind[] = ['asagohan', 'kotatsu', 'nabe', 'shogatsu', 'natsu', 'christmas'];

/**
 * series：同じ相手と続けて何試合やるか（2以上なら、CPUは前の試合で覚えたことを引き継ぐ）
 */
export function bench(diff: DifficultyId, opponent: (seat: Seat, seed: number) => Controller, matches: number, baseSeed: number, series = 1): BenchResult {
  let wins = 0;
  let sw = 0;
  let sn = 0;
  let coins = 0;
  let prev: ChinchiroCpu | null = null;
  for (let i = 0; i < matches; i++) {
    const seed = baseSeed + i * 131;
    const cpuSeat = (i % 2) as Seat;
    const ch = CHINCHIRO_CPUS[Math.floor(i / series) % 3];
    const cpu = new ChinchiroCpu(cpuSeat, ch, seed + 1, diff);
    if (prev && i % series !== 0) cpu.inherit(prev);
    prev = cpu;
    const make = (s: Seat): Controller => (s === cpuSeat ? cpu : opponent(s, seed + 2));
    const cfg = { ...cloneConfig(DEFAULT_CONFIG), stage: STAGES[i % STAGES.length] };
    const host = new MatchHost({ config: cfg, seed }, [make(0), make(1)]);
    host.onEvents = (ev) => {
      for (const e of ev) {
        if (e.type !== 'struggleEnd') continue;
        sn++;
        const cpuReturned = e.outcome.returner === cpuSeat;
        if ((cpuReturned && e.outcome.result === 'flip') || (!cpuReturned && e.outcome.result === 'fail')) sw++;
      }
    };
    let n = 0;
    while (!host.finished && n < 60 * 60 * 15) {
      host.tick();
      n++;
    }
    if (host.state.matchWinner === cpuSeat) wins++;
    coins += host.state.players[cpuSeat].coins - cfg.startingCoins;
  }
  return { win: wins / matches, struggleWin: sn ? sw / sn : 0, struggles: sn, coins: coins / matches };
}
