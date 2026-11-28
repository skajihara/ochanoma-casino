// 器と勢いごとに、止まるまでの時間・ションベン率・役の分布を測る（SIM=1 npx vitest run scripts/physics.test.ts）
import { it } from 'vitest';
import { cloneConfig, DEFAULT_CONFIG, type VesselKind } from '../src/core/config';
import { createPhys, dieSpot, layoutProps, setVessel, speedOf, stepPhys, throwDice, topFace } from '../src/core/physics';
import { evalFaces } from '../src/core/yaku';

it.runIf(process.env.SIM)('physics', () => {
  const cfg = cloneConfig(DEFAULT_CONFIG);
  const N = Number(process.env.N ?? 60);
  for (const vessel of ['chawan', 'donburi', 'nabe'] as VesselKind[]) {
    for (const power of [0.5, 0.75, 1.0]) {
      let t = 0, out = 0, yakuCount: Record<string, number> = {}, settleSum = 0, cocked = 0;
      for (let i = 0; i < N; i++) {
        const rng = { rng: 1000 + i * 31 };
        const ph = createPhys(cfg);
        setVessel(ph, vessel, cfg);
        layoutProps(ph, 'asagohan', cfg, rng);
        throwDice(ph, cfg, 1, power, rng);
        let still = 0, ticks = 0;
        while (ticks < 60 * 7) {
          stepPhys(ph, 1 / 60); ticks++;
          const ok = ph.dice.every((d) => d.position.y < -1.2 || (speedOf(d) < cfg.settleSpeed && d.angularVelocity.length() < 1.5));
          still = ok ? still + 1 : 0;
          if (still >= 21) break;
        }
        settleSum += ticks / 60;
        const spots = ph.dice.map((d) => dieSpot(ph, cfg, d));
        if (spots.some((s) => s !== 'bowl')) out++;
        else {
          const y = evalFaces(ph.dice.map((d) => topFace(d).value));
          yakuCount[y.kind] = (yakuCount[y.kind] ?? 0) + 1;
          if (ph.dice.some((d) => topFace(d).flatness < 0.95)) cocked++;
        }
      }
      console.log(`${vessel} power=${power}: 止まるまで ${(settleSum / N).toFixed(2)}s  外れ ${(out / N * 100).toFixed(0)}%  斜め ${cocked}  役 ${JSON.stringify(yakuCount)}`);
    }
  }
}, 600000);
