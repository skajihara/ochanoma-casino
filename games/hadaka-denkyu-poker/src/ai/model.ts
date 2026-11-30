// 相手（人間）の打ち方の記録。局をまたいで覚える。
// 局が終わると両者の札が公開されるので、その局の行動に「どの強さの札でやったか」を後から書き込める。

import { Rate, RunningStat } from '@ochanoma/kit/difficulty';

/** 札の強さの区分：0=弱い(1〜5) 1=中くらい(6〜8) 2=強い(9〜13) */
export const bucketOf = (v: number): 0 | 1 | 2 => (v <= 5 ? 0 : v <= 8 ? 1 : 2);

/** 何も知らないときの「強気に出る確率」 */
export const DEFAULT_AGGR = [0.25, 0.4, 0.65];

interface PendingAction {
  aggressive: boolean;
  facingBet: boolean;
  folded: boolean;
  thinkTicks: number;
  /** この行動の時点で、こちらの札が素で透けて見られていたか */
  sawMine: boolean;
}

export class OpponentModel {
  /** 札の強さ別：強気（ベット・レイズ）に出た割合 */
  readonly aggr = DEFAULT_AGGR.map((p) => Rate.prior(p, 4));
  /** ベットされたときに降りた割合 */
  readonly foldToBet = Rate.prior(0.4, 4);
  /** 札の強さ別：ベットされたときに降りた割合（ハッタリが通るかの見積もり） */
  readonly foldBy = [0.6, 0.35, 0.1].map((p) => Rate.prior(p, 3));
  /** 札の強さ別：考えた時間（tick） */
  readonly think = [new RunningStat(), new RunningStat(), new RunningStat()];
  /** 落書きが本物より大きい数字だった割合 */
  readonly fakeHigh = Rate.prior(0.6, 3);
  /**
   * こちらの札を見たうえで強気に出たとき、本当にこちらより強かった割合。
   * 高い相手は「透けた札を読んで勝負する人」なので、その強気は本物として扱う
   */
  readonly informedAggr = Rate.prior(0.6, 3);
  /** こちらの札が（落書きなしで）透けて見られた局の割合。高い相手には素のハッタリが通らない */
  readonly seesMine = Rate.prior(0.3, 4);
  /** こちらの札を見たうえで引いた（チェック・降りる）とき、本当にこちらより弱かった割合 */
  readonly informedPassive = Rate.prior(0.6, 3);
  /** 相手が手番の始めに電球を弾く割合と、その強さ */
  readonly flickEarly = Rate.prior(0.3, 4);
  readonly flickPower = new RunningStat();
  hands = 0;
  private pending: PendingAction[] = [];

  record(a: PendingAction): void {
    this.pending.push(a);
  }

  /** 局の終わりに、公開された札で今局の行動を仕分ける */
  settle(card: number, scribble: number | null, myCard: number, mineSeen: boolean): void {
    this.seesMine.add(mineSeen);
    const b = bucketOf(card);
    for (const a of this.pending) {
      if (a.sawMine && card !== myCard) {
        if (a.aggressive) this.informedAggr.add(card > myCard);
        else this.informedPassive.add(card < myCard);
      }
      if (!a.folded) this.aggr[b].add(a.aggressive);
      if (a.facingBet) {
        this.foldToBet.add(a.folded);
        this.foldBy[b].add(a.folded);
      }
      this.think[b].add(a.thinkTicks);
    }
    if (scribble !== null) this.fakeHigh.add(scribble > card);
    this.pending = [];
    this.hands += 1;
  }

  /** 考えた時間が札の強さで違うか（弱い札と強い札の差を標準偏差で割ったもの）。データ不足なら 0 */
  timingTell(): { weak: RunningStat; strong: RunningStat; strength: number } {
    const weak = this.think[0];
    const strong = this.think[2];
    if (weak.n < 3 || strong.n < 3) return { weak, strong, strength: 0 };
    const sd = Math.max(8, Math.sqrt((weak.variance + strong.variance) / 2));
    return { weak, strong, strength: (weak.mean - strong.mean) / sd };
  }
}
