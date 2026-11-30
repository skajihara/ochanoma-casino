// 難易度を測るための基準ボット。人間のよくある打ち方を真似る（ゲーム本体では使わない）。

import type { Controller } from '../core/module';
import type { ActionInput, ChinchiroView, Seat, Stance } from '../core/types';
import { evalFaces } from '../core/yaku';

export type BotStyle = 'never' | 'reader' | 'habit' | 'counter';

export const BOT_NAMES: Record<BotStyle, string> = {
  never: '返さない',
  reader: 'いい目が見えたら返す',
  habit: 'いい目なら返す・型はいつも同じ',
  counter: 'いい目なら返す・CPUの多い型を読み返す',
};

export class Bot implements Controller {
  private send: (a: ActionInput) => void = () => {};
  private s: number;
  private wait = -1;
  private seenAt = -1;
  private cpuFreq: Record<string, number[]> = { returner: [0, 0, 0], defender: [0, 0, 0] };

  constructor(
    readonly seat: Seat,
    private readonly style: BotStyle,
    seed: number,
    private readonly mashRate = 7,
  ) {
    this.s = seed;
  }

  connect(f: (a: ActionInput) => void): void {
    this.send = f;
  }

  private r(): number {
    let t = (this.s = (this.s + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  update(v: ChinchiroView, events: readonly { type: string; outcome?: { returner: Seat; stances: [Stance | null, Stance | null] } }[]): void {
    for (const e of events) {
      if (e.type === 'struggleEnd' && e.outcome) {
        const cpu: Seat = this.seat === 0 ? 1 : 0;
        const cs = e.outcome.stances[cpu];
        if (cs !== null) this.cpuFreq[e.outcome.returner === cpu ? 'returner' : 'defender'][cs] += 1;
      }
    }
    const L = v.legal;
    if (L.stake && this.r() < 0.05) this.send({ type: 'stake', amount: 2 });
    if (L.throw && this.r() < 0.05) this.send({ type: 'throw', vessel: 'donburi' });
    if (L.flip && this.style !== 'never') {
      // 人間らしく、目が読めてから0.4秒ほどで反応する
      if (v.diceSpeed.every((x) => x < 3.2)) {
        if (this.seenAt < 0) this.seenAt = v.tick + 24;
        if (v.tick >= this.seenAt) {
          this.seenAt = -1;
          const y = evalFaces(v.diceFaces);
          const mine = v.results[this.seat];
          const good = mine ? y.rank > mine.rank && y.kind !== 'hifumi' : y.rank >= 70 || (y.kind === 'me' && y.n >= 5);
          if (good) this.send({ type: 'flip' });
        }
      } else this.seenAt = -1;
    }
    if (L.stance && v.struggle && this.wait < 0) this.wait = v.tick + 30;
    if (L.stance && this.wait >= 0 && v.tick >= this.wait) {
      this.wait = -1;
      this.send({ type: 'stance', stance: this.stance(v) });
    }
    if (L.mash && this.r() < this.mashRate / v.tickRate) this.send({ type: 'mash' });
  }

  private stance(v: ChinchiroView): Stance {
    const amReturner = v.struggle!.returner === this.seat;
    if (this.style === 'habit') return 0;
    if (this.style === 'counter') {
      const f = this.cpuFreq[amReturner ? 'defender' : 'returner'];
      if (f[0] + f[1] + f[2] > 0) {
        const h = f.indexOf(Math.max(...f));
        // CPUのよく出す型に勝つ型
        return (amReturner ? (h + 2) % 3 : h) as Stance;
      }
    }
    return Math.floor(this.r() * 3) as Stance;
  }
}
