// 基準ボット（人のよくある遊び方をまねたもの）。CPUの強さを測るのに使う。
import { rand, type RngHolder } from '@ochanoma/kit/rng';
import type { Controller } from '../core/module';
import type { ActionInput, DaifugoView, GameEvent, Seat } from '../core/types';
import { basicChoice, legalMoves, triggered } from './play';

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
  /** 持っていないルールを言い張る確率 */
  protected abstract lie: number;
  /** 突っ込む確率（確実な嘘は必ず） */
  protected abstract doubt: number;
  update(v: DaifugoView, _e: readonly GameEvent[]): void {
    const key = `${v.phase}:${v.toAct}:${v.me.hand.length}:${v.opp.handCount}:${v.field?.cards.join(',') ?? '-'}`;
    if (key !== this.key) {
      this.key = key;
      this.due = v.tick + 20 + Math.floor(rand(this.rng) * 60);
    }
    if (v.tick < this.due) return;
    this.due = Infinity;
    if (v.canChallenge && v.pending) {
      const sure = v.me.rules.includes(v.pending.rule);
      this.submit({ type: 'challenge', doubt: sure || rand(this.rng) < this.doubt });
      return;
    }
    if (!v.canPlay) return;
    const held = new Set(v.me.rules);
    const m = basicChoice(v, legalMoves(v), { allowRule: (r) => held.has(r) || rand(this.rng) < this.lie, save: 2 });
    if (!m) {
      this.submit(v.canPass ? { type: 'pass' } : { type: 'play', cards: [v.me.hand[0]], rule: null });
      return;
    }
    let rule = m.needs;
    if (!rule) for (const r of triggered(m.cards, v)) if (r !== 'jback' && r !== 'rev3' && (held.has(r) || rand(this.rng) < this.lie)) rule = r;
    this.submit({ type: 'play', cards: m.cards, rule });
  }
}

/** 正直者：持っているルールだけ言う。突っ込まない */
export class HonestBot extends Bot {
  protected lie = 0;
  protected doubt = 0;
}
/** 疑り深い：持っているルールだけ言い、相手の宣言にはいつも突っ込む */
export class DoubterBot extends Bot {
  protected lie = 0;
  protected doubt = 1;
}
/** ほら吹き：出せる地元ルールは全部言い張る。たまに突っ込む */
export class LiarBot extends Bot {
  protected lie = 1;
  protected doubt = 0.3;
}
/** ふつうの人：持っているルールを使い、たまにハッタリ、ときどき突っ込む */
export class SensibleBot extends Bot {
  protected lie = 0.25;
  protected doubt = 0.35;
}

export const BOTS = { honest: HonestBot, doubter: DoubterBot, liar: LiarBot, sensible: SensibleBot };
export type BotId = keyof typeof BOTS;
