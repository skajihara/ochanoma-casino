// 難易度の測定：CPUと相手を、席を入れ替えながら何試合も戦わせて勝率を出す。テストと評価スクリプトで使う。

import type { DifficultyId } from '@ochanoma/kit/difficulty';
import { cloneConfig, DEFAULT_CONFIG } from '../core/config';
import type { Seat } from '../core/types';
import { MatchHost, type Controller } from '../match/host';
import { CpuController } from './cpu';
import { PERSONALITIES } from './personalities';

export function cpuWinRate(diff: DifficultyId, opponent: (seat: Seat, seed: number) => Controller, matches: number, baseSeed: number): number {
  let wins = 0;
  for (let i = 0; i < matches; i++) {
    const seed = baseSeed + i * 97;
    const cpuSeat = (i % 2) as Seat;
    const ch = PERSONALITIES[i % 3];
    const make = (s: Seat): Controller => (s === cpuSeat ? new CpuController(s, ch, seed + 1, diff) : opponent(s, seed + 2));
    const host = new MatchHost({ config: cloneConfig(DEFAULT_CONFIG), seed }, [make(0), make(1)]);
    let n = 0;
    while (!host.finished && n < 60 * 3600) {
      host.tick();
      n++;
    }
    if (host.state.matchWinner === cpuSeat) wins++;
  }
  return wins / matches;
}
