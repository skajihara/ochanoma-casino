// CPU同士の総当たりで、勝率・手数・弾いた回数などを測る（SIM=1 npx vitest run scripts）
import { it } from 'vitest';
import { cloneConfig, DEFAULT_CONFIG } from '../src/core/config';
import { CpuController } from '../src/ai/cpu';
import { PERSONALITIES } from '../src/ai/personalities';
import { MatchHost } from '../src/match/host';

it.runIf(process.env.SIM)('sim', () => {
  const N = Number(process.env.N ?? 40);
  for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) {
    if (a === b) continue;
    let wins = 0, hands = 0, flicks = 0, folds = 0, showdowns = 0, scribbles = 0, autos = 0, blackouts = 0, secs = 0;
    for (let i = 0; i < N; i++) {
      const seed = 1000 + i * 7 + a * 100 + b * 1000;
      const host = new MatchHost({ config: cloneConfig(DEFAULT_CONFIG), seed }, [
        new CpuController(0, PERSONALITIES[a], seed + 1), new CpuController(1, PERSONALITIES[b], seed + 2)]);
      host.onEvents = (ev) => { for (const e of ev) {
        if (e.type === 'flick') flicks++;
        if (e.type === 'scribbled' && e.wrote) scribbles++;
        if (e.type === 'bet' && e.auto) autos++;
        if (e.type === 'blackout') blackouts++;
        if (e.type === 'handEnd') { hands++; e.result.outcome === 'fold' ? folds++ : showdowns++; }
      } };
      let n = 0; while (!host.finished && n < 60 * 3600) { host.tick(); n++; }
      secs += n / 60;
      if (host.state.matchWinner === 0) wins++;
    }
    console.log(`${PERSONALITIES[a].name} vs ${PERSONALITIES[b].name}: 勝率 ${(wins / N * 100).toFixed(0)}%  手/試合 ${(hands / N).toFixed(1)}  分/試合 ${(secs / N / 60).toFixed(1)}  降り率 ${(folds / hands * 100).toFixed(0)}%  弾き/手 ${(flicks / hands).toFixed(2)}  落書き/手 ${(scribbles / hands).toFixed(2)}  時間切れ/手 ${(autos / hands).toFixed(2)}`);
  }
}, 600000);
