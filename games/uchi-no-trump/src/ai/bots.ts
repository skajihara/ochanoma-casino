// 基準ボット（人間のよくある遊び方をまねたもの）。CPUの強さを測るのに使う。
import { rand, type RngHolder } from '@ochanoma/kit/rng';
import { couldBe } from '../core/cards';
import type { Controller } from '../core/module';
import type { ActionInput, GameEvent, Mark, Seat, TrumpView } from '../core/types';

abstract class Bot implements Controller {
  protected submit: (a: ActionInput) => void = () => {};
  protected rng: RngHolder;
  private key = '';
  private due = -1;
  constructor(
    readonly seat: Seat,
    seed: number,
  ) {
    this.rng = { rng: seed | 0 };
  }
  connect(s: (a: ActionInput) => void): void {
    this.submit = s;
  }
  protected observe(_v: TrumpView, _e: GameEvent): void {}
  protected abstract pick(v: TrumpView): number;
  protected hold(_v: TrumpView): void {}
  protected accept(_v: TrumpView): boolean {
    return true;
  }
  update(v: TrumpView, events: readonly GameEvent[]): void {
    for (const e of events) this.observe(v, e);
    if (v.legal.answer) this.submit({ type: 'answer', accept: this.accept(v) });
    if (v.phase !== 'play') return;
    const key = `${v.gameNo}:${v.toAct}:${v.discards.length}:${v.me.hand.length}:${v.opp.hand.length}`;
    if (key !== this.key) {
      this.key = key;
      this.due = v.tick + 30 + Math.floor(rand(this.rng) * 90);
      if (v.toAct !== this.seat) this.hold(v);
    }
    if (v.toAct === this.seat && v.legal.draw && v.tick >= this.due) {
      this.due = Infinity;
      this.submit({ type: 'draw', index: this.pick(v) });
    }
  }
}

/** でたらめに引く。細工もしない */
export class RandomBot extends Bot {
  protected pick(v: TrumpView): number {
    return Math.floor(rand(this.rng) * v.opp.hand.length);
  }
}

/** 記憶の良い人：ジョーカーの見た目と位置を完璧に追う。ただし細工も混ぜもしない */
export class TrackerBot extends Bot {
  private look: Mark[] = [{ k: 'fold', c: 0, d: 2 }];
  private pos: number | null = null;
  protected observe(v: TrumpView, e: GameEvent): void {
    const j = v.me.hand.find((c) => c.joker);
    if (j) this.look = j.marks.map((m) => ({ ...m }));
    if (e.type === 'gameStart' || (e.type === 'shuffle' && e.player !== this.seat)) this.pos = null;
    if (e.type === 'draw') {
      if (e.drawer !== this.seat && !e.paired) this.pos = e.insertAt ?? null;
      else if (e.drawer !== this.seat && e.mateIndex !== undefined && this.pos !== null && this.pos > e.mateIndex) this.pos -= 1;
      else if (e.drawer === this.seat && this.pos !== null && this.pos > e.index) this.pos -= 1;
    }
  }
  protected pick(v: TrumpView): number {
    const n = v.opp.hand.length;
    const ok = [...Array(n).keys()].filter((i) => i !== this.pos && !couldBe(this.look, v.opp.hand[i].marks));
    const pool = ok.length ? ok : [...Array(n).keys()].filter((i) => i !== this.pos);
    const from = pool.length ? pool : [...Array(n).keys()];
    return from[Math.floor(rand(this.rng) * from.length)];
  }
}

/** 細工好き：ジョーカーを持つと、ほかの札の左上を折り、毎回混ぜる。引くのはでたらめ */
export class TricksterBot extends Bot {
  protected pick(v: TrumpView): number {
    return Math.floor(rand(this.rng) * v.opp.hand.length);
  }
  protected hold(v: TrumpView): void {
    if (!v.me.hand.some((c) => c.joker)) return;
    for (let k = 0; k < Math.min(2, v.me.folds); k++) {
      const i = v.me.hand.findIndex((c) => !c.joker && !c.marks.some((m) => m.k === 'fold' && m.c === 0 && m.d >= 2));
      if (i >= 0) this.submit({ type: 'fold', index: i, corner: 0 });
    }
    this.submit({ type: 'shuffle' });
  }
}

/** 正直者：ジョーカーを持つと、ついそれを飛び出させる（覚えれば突ける） */
export class HonestBot extends TrackerBot {
  protected hold(v: TrumpView): void {
    const i = v.me.hand.findIndex((c) => c.joker);
    if (i >= 0) this.submit({ type: 'pop', index: i });
  }
}

/** 慣れた人：ジョーカーの見た目と位置を追い、持てば左上を折ったおとりを作って混ぜる。賭けは素直 */
export class SavvyBot extends TrackerBot {
  protected hold(v: TrumpView): void {
    if (!v.me.hand.some((c) => c.joker)) return;
    const joker = v.me.hand.find((c) => c.joker)!;
    const fold = joker.marks.find((m) => m.k === 'fold' && m.c === 0);
    const depth = fold && fold.k === 'fold' ? fold.d : 2;
    let left = v.me.folds;
    for (const [i, c] of v.me.hand.entries()) {
      if (c.joker || left <= 0) continue;
      const have = c.marks.find((m) => m.k === 'fold' && m.c === 0);
      let d = have && have.k === 'fold' ? have.d : 0;
      while (d < depth && left > 0) {
        this.submit({ type: 'fold', index: i, corner: 0 });
        d++;
        left--;
      }
      break;
    }
    if (rand(this.rng) < 0.8) this.submit({ type: 'shuffle' });
  }
}

export const BOTS = {
  savvy: SavvyBot,
  random: RandomBot,
  tracker: TrackerBot,
  trickster: TricksterBot,
  honest: HonestBot,
};
export type BotId = keyof typeof BOTS;
