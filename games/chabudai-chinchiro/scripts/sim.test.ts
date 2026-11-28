// CPU同士の総当たり（SIM=1 N=10 npx vitest run scripts/sim.test.ts --silent=false）
import { it } from 'vitest';
import { ChinchiroCpu } from '../src/ai/cpu';
import { CHINCHIRO_CPUS } from '../src/ai/personalities';
import { cloneConfig, DEFAULT_CONFIG } from '../src/core/config';
import { MatchHost } from '../src/core/module';

it.runIf(process.env.SIM)('sim', () => {
  const N = Number(process.env.N ?? 8);
  for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) {
    if (a === b) continue;
    let wins = 0, secs = 0;
    const c: Record<string, number> = {};
    const res: Record<string, number> = {};
    for (let i = 0; i < N; i++) {
      const seed = 500 + i * 13 + a * 7 + b * 101;
      const cfg = { ...cloneConfig(DEFAULT_CONFIG), stage: (['asagohan', 'kotatsu', 'nabe'] as const)[i % 3] };
      const host = new MatchHost({ config: cfg, seed }, [new ChinchiroCpu(0, CHINCHIRO_CPUS[a], seed + 1), new ChinchiroCpu(1, CHINCHIRO_CPUS[b], seed + 2)]);
      host.onEvents = (ev) => { for (const e of ev) {
        c[e.type] = (c[e.type] ?? 0) + 1;
        if (e.type === 'struggleEnd') res[e.outcome.result] = (res[e.outcome.result] ?? 0) + 1;
        if (e.type === 'settled') res['y:' + e.yaku.kind] = (res['y:' + e.yaku.kind] ?? 0) + 1;
      } };
      let n = 0; while (!host.finished && n < 60 * 60 * 15) { host.tick(); n++; }
      secs += n / 60;
      if (host.state.matchWinner === 0) wins++;
    }
    console.log(`${CHINCHIRO_CPUS[a].name} vs ${CHINCHIRO_CPUS[b].name}: 勝率${(wins / N * 100).toFixed(0)}% 分/試合${(secs / N / 60).toFixed(1)} 返し宣言/試合${((c.flipCall ?? 0) / N).toFixed(1)} おかん${c.okan ?? 0} 宅配${c.pinpon ?? 0} 壁ドン${c.kabedon ?? 0} 猫${c.catWake ?? 0} ${JSON.stringify(res)}`);
  }
}, 1200000);
