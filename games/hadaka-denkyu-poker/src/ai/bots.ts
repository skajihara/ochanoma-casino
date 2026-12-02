// 難易度を測るための基準ボット。人間のよくある打ち方を真似る（ゲーム本体では使わない）。

import type { ActionInput, BetKind, PlayerView, Seat } from '../core/types';
import type { Controller } from '../match/host';

export type BotStyle = 'random' | 'maniac' | 'station' | 'solid' | 'reader' | 'switcher';

export const BOT_NAMES: Record<BotStyle, string> = {
  random: 'でたらめ',
  maniac: '強気一辺倒',
  station: 'コールし続ける',
  solid: '堅実（強い札だけ勝負）',
  reader: '電球で札を読む上級者',
  switcher: '5局ごとに堅実と強気を切り替える（学習崩し）',
};

const pick = (v: PlayerView, order: BetKind[]) => order.find((k) => v.legal[k]) ?? null;

export class Bot implements Controller {
  private send: (a: ActionInput) => void = () => {};
  private at = -1;
  private key = '';
  private flicked = '';

  constructor(
    readonly seat: Seat,
    private readonly style: BotStyle,
    private seed: number,
  ) {}

  connect(s: (a: ActionInput) => void): void {
    this.send = s;
  }

  private r(): number {
    let t = (this.seed = (this.seed + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  update(v: PlayerView): void {
    // 透けて見えた相手の数字を覚えておく（1つなら確定、2つなら平均で見積もる）
    if (v.handNo !== this.seenHand) {
      this.seenHand = v.handNo;
      this.seenOpp = null;
    }
    if (v.opp.exposure >= 0.5 && v.opp.glyphs.length > 0) {
      const vals = v.opp.glyphs.map((g) => g.value);
      this.seenOpp = vals.length === 1 ? vals[0] : (vals[0] + vals[1]) / 2;
    }
    if (v.phase === 'scribble' && v.legal.scribble) {
      // 上級者は弱い札に強い数字を書き足す
      const c = v.me.card ?? 7;
      this.send({ type: 'scribble', value: this.style === 'reader' && c <= 5 && this.r() < 0.6 ? 12 : null });
    }
    if (v.phase !== 'betting' || v.toAct !== this.seat || v.dark) return;
    const k = `${v.handNo}:${v.raises}:${v.me.committed}:${v.opp.committed}`;
    if (k !== this.key) {
      this.key = k;
      this.at = v.tick + Math.round((0.8 + this.r() * 1.6) * v.tickRate);
    }
    if (this.style === 'reader' && v.legal.flick && this.flicked !== k) {
      this.flicked = k;
      this.send({ type: 'flick', power: 2 });
      this.at = Math.max(this.at, v.tick + Math.round(1.0 * v.tickRate));
      return;
    }
    if (v.tick < this.at) return;
    this.at = Infinity;
    const kind = this.choose(v);
    if (kind) this.send({ type: 'bet', kind });
  }

  private seenOpp: number | null = null;
  private seenHand = -1;

  private choose(v: PlayerView): BetKind | null {
    const c = v.me.card ?? 7;
    switch (this.style) {
      case 'random': {
        const ks = (['check', 'bet', 'call', 'raise', 'fold'] as BetKind[]).filter((x) => v.legal[x]);
        return ks[Math.floor(this.r() * ks.length)];
      }
      case 'maniac':
        return pick(v, ['raise', 'bet', 'call', 'check']);
      case 'station':
        return pick(v, ['check', 'call']);
      case 'switcher':
        return Math.floor((v.handNo - 1) / 5) % 2 === 0 ? solid(v, c) : pick(v, ['raise', 'bet', 'call', 'check']);
      case 'solid':
        return solid(v, c);
      case 'reader': {
        if (this.seenOpp !== null) {
          if (c > this.seenOpp) return pick(v, ['raise', 'bet', 'call']);
          if (c < this.seenOpp) return pick(v, ['check', 'fold']);
        }
        return solid(v, c);
      }
    }
  }
}

function solid(v: PlayerView, c: number): BetKind | null {
  if (c >= 10) return pick(v, ['raise', 'bet', 'call']);
  if (c >= 6) return pick(v, ['check', 'call']);
  return pick(v, ['check', 'fold']);
}
