// CPU。見られるのは自分の席のビュー（相手の札は裏の傷だけ）とイベントだけ。
//
// 引く番：ジョーカーの「裏の見た目」の記憶と、相手の手の中の位置の追跡から、どれがジョーカーかを見積もる。
// 持つ番：相手が覚えているジョーカーの見た目を、ほかの札にも付けて（おとり）、混ぜて位置を消す。
// 難易度ごとに、覚えていられることの量と、細工のうまさが違う。

import { Rate, type DifficultyId } from '@ochanoma/kit/difficulty';
import { rand, type RngHolder } from '@ochanoma/kit/rng';
import { couldBe, STAIN_SAME } from '../core/cards';
import type { Controller } from '../core/module';
import type { ActionInput, GameEvent, Mark, Seat, TrumpView } from '../core/types';
import { winProb, type JokerPickModel } from './odds';
import type { LineKey, Personality } from './personalities';

export interface TrumpSkill {
  /** ジョーカーの見た目を、全部の傷まで覚えているか（false なら有名な「左上の折れ」だけ） */
  fullLook: boolean;
  /** 相手の手の中のジョーカーの位置を追うか */
  track: boolean;
  /** 相手が細工した札（おとり）の見た目を覚えて差し引くか */
  decoyMemory: boolean;
  /** 位置の追跡を、相手の番のあいだに忘れる確率 */
  forget: number;
  /** 選ぶときのゆらぎ */
  noise: number;
  /** でたらめに引いてしまう確率 */
  mistake: number;
  /** 持つ番：狙ったおとりを作るか */
  targetedDecoys: boolean;
  /** 位置がばれたと思ったら混ぜる確率 */
  shuffleWhenSeen: number;
  /** 上乗せする勝ち目の目安 */
  raiseAt: number;
  /** 相手のクセ（飛び出させた札・引き方）を覚えるか */
  learn: boolean;
}

export const TRUMP_SKILLS: Record<DifficultyId, TrumpSkill> = {
  easy: { fullLook: false, track: false, decoyMemory: false, forget: 0.6, noise: 0.5, mistake: 0.25, targetedDecoys: false, shuffleWhenSeen: 0.45, raiseAt: 0.72, learn: false },
  normal: { fullLook: true, track: true, decoyMemory: false, forget: 0.15, noise: 0.25, mistake: 0.06, targetedDecoys: true, shuffleWhenSeen: 0.75, raiseAt: 0.64, learn: true },
  hard: { fullLook: true, track: true, decoyMemory: true, forget: 0, noise: 0.08, mistake: 0, targetedDecoys: true, shuffleWhenSeen: 1, raiseAt: 0.58, learn: true },
};

/** 試合をまたいで覚えておく、相手のクセ */
export interface TrumpModel {
  /** 相手が飛び出させた札がジョーカーだった割合 */
  popIsJoker: Rate;
  /** こちらがジョーカーを持つとき、相手がそれを引いた割合（でたらめなら 1/枚数 の平均） */
  oppPick: Rate;
  /** 上乗せされて降りた割合 */
  oppFolds: Rate;
}

const newModel = (): TrumpModel => ({ popIsJoker: Rate.prior(0.35, 3), oppPick: Rate.prior(1, 4), oppFolds: Rate.prior(0.15, 4) });

interface Plan {
  at: number;
  input: ActionInput;
  /** 実行する瞬間のビューで中身を決める操作 */
  lazy?: (v: TrumpView) => ActionInput;
  say?: LineKey;
}

export class TrumpCpu implements Controller {
  private submit: (a: ActionInput) => void = () => {};
  private rng: RngHolder;
  readonly skill: TrumpSkill;
  model: TrumpModel = newModel();
  onSpeak?: (text: string, key: LineKey) => void;

  // ── 記憶 ──
  /** ジョーカーの裏の見た目（覚えている分） */
  private jokerLook: Mark[] = [{ k: 'fold', c: 0, d: 2 }];
  /** 相手の手の中のジョーカーの位置 */
  private jokerPos: number | null = null;
  /** 相手の手の中で、ジョーカーではないと分かっている位置 */
  private knownNot = new Set<number>();
  /** 相手が作ったおとりの見た目 */
  private decoyLooks: Mark[][] = [];
  /** 相手が覚えているはずのジョーカーの見た目（こちらが持っているとき） */
  private oppKnowsLook: Mark[] = [{ k: 'fold', c: 0, d: 2 }];
  /** 相手がジョーカーの位置を知っていそうか（こちらが持っているとき） */
  private seenPos = false;

  // ── 番ごとの段取り ──
  private turnKey = '';
  private plans: Plan[] = [];
  private greeted = false;
  private answered = '';
  private pickProbSum = 0;
  private pickN = 0;

  constructor(
    readonly seat: Seat,
    readonly personality: Personality,
    seed: number,
    readonly difficulty: DifficultyId = 'normal',
  ) {
    this.rng = { rng: seed | 0 };
    this.skill = TRUMP_SKILLS[difficulty];
  }

  /** 同じ相手と続けて遊ぶとき、前の試合で覚えたクセを引き継ぐ（やさしいは覚えない） */
  inherit(prev: TrumpCpu | null): this {
    if (prev && this.skill.learn && prev.personality.id === this.personality.id && prev.difficulty === this.difficulty) this.model = prev.model;
    return this;
  }

  connect(submit: (a: ActionInput) => void): void {
    this.submit = submit;
  }

  private r(): number {
    return rand(this.rng);
  }

  private say(key: LineKey, chance = 1): void {
    if (this.r() > chance) return;
    const list = this.personality.lines[key];
    if (list.length) this.onSpeak?.(list[Math.floor(this.r() * list.length)], key);
  }

  private secs(v: TrumpView, s: number): number {
    return Math.round(s * v.tickRate);
  }

  update(v: TrumpView, events: readonly GameEvent[]): void {
    if (!this.greeted) {
      this.greeted = true;
      this.say('greet');
    }
    for (const e of events) this.observe(v, e);
    // 自分がジョーカーを持っていれば、その見た目は正確に分かる
    const mine = v.me.hand.find((c) => c.joker);
    if (mine) this.jokerLook = this.skill.fullLook ? mine.marks.map((m) => ({ ...m })) : mine.marks.filter((m) => m.k === 'fold' && m.c === 0);

    if (v.phase === 'answer' && v.legal.answer) {
      const key = `${v.gameNo}:${v.stake}:${v.discards.length}`;
      if (this.answered !== key) {
        this.answered = key;
        this.plans = [{ at: v.tick + this.secs(v, 0.8 + this.r() * 1.4), input: { type: 'answer', accept: this.wantAccept(v) } }];
      }
    }
    if (v.phase === 'play') {
      const key = `${v.gameNo}:${v.toAct}:${v.discards.length}:${v.me.hand.length}:${v.opp.hand.length}`;
      if (key !== this.turnKey) {
        this.turnKey = key;
        this.plans = v.toAct === this.seat ? this.planDraw(v) : this.planHold(v);
      }
    }
    // 持ち時間なしの勝負で、相手が細工している間は引くのを待つ（細工が終わってから少し考える）
    if (!v.timed && v.phase === 'play' && v.toAct === this.seat) {
      const fiddled = events.some((e) => (e.type === 'mark' && e.owner !== this.seat && !e.natural) || ((e.type === 'shuffle' || e.type === 'pop') && e.player !== this.seat));
      const wait = v.opp.busy || fiddled ? v.tick + this.secs(v, 1.4) : 0;
      if (wait) for (const p of this.plans) if (p.input.type === 'draw' && p.at < wait) p.at = wait;
    }
    // 予定の時刻が来たものを実行する（引く操作は、その瞬間の見積もりでやり直す）
    while (this.plans.length && this.plans[0].at <= v.tick) {
      const p0 = this.plans.shift()!;
      const p = p0.lazy ? { ...p0, input: p0.lazy(v) } : p0;
      if (p.say) this.say(p.say, 0.5);
      if (p.input.type === 'draw') {
        if (!v.legal.draw) {
          this.plans.unshift({ ...p, at: v.tick + 6 });
          break;
        }
        this.submit({ type: 'draw', index: this.choose(v) });
        continue;
      }
      if (p.input.type === 'raise' && !v.legal.raise) continue;
      if ((p.input.type === 'fold' || p.input.type === 'stain' || p.input.type === 'pop') && !v.legal.tools) continue;
      if (p.input.type === 'shuffle' && !v.legal.shuffle) continue;
      this.submit(p.input);
    }
  }

  // ───────── 観察 ─────────
  private shiftRemove(r: number): void {
    if (this.jokerPos !== null) this.jokerPos = this.jokerPos === r ? null : this.jokerPos > r ? this.jokerPos - 1 : this.jokerPos;
    const n = new Set<number>();
    for (const k of this.knownNot) if (k !== r) n.add(k > r ? k - 1 : k);
    this.knownNot = n;
  }

  private observe(v: TrumpView, e: GameEvent): void {
    const me = this.seat;
    switch (e.type) {
      case 'gameStart':
        this.jokerPos = null;
        this.knownNot.clear();
        this.seenPos = false;
        this.plans = [];
        this.turnKey = '';
        // 古いおとりの記憶は薄れていく
        this.decoyLooks = this.decoyLooks.slice(-4);
        return;
      case 'draw':
        if (e.drawer !== me) {
          // 相手がこちらから引いた
          const iHadJoker = !e.paired;
          if (this.holdsJokerBefore !== null) this.model.oppPick.add(iHadJoker, 1);
          if (this.holdsJokerBefore !== null) {
            this.pickProbSum += 1 / Math.max(1, this.holdsJokerBefore);
            this.pickN += 1;
          }
          if (e.paired) {
            if (e.mateIndex !== undefined) this.shiftRemove(e.mateIndex);
          } else {
            // 相手の手に入ったジョーカーの位置は丸見え。ほかの札は全部ジョーカーではない
            this.say('passedJoker', 0.7);
            this.knownNot.clear();
            for (let i = 0; i < v.opp.hand.length; i++) if (i !== e.insertAt) this.knownNot.add(i);
            this.jokerPos = this.skill.track ? (e.insertAt ?? null) : null;
            this.seenPos = false;
          }
        } else {
          // こちらが相手から引いた
          if (this.poppedAtDraw !== null && this.skill.learn) this.model.popIsJoker.add(!e.paired && this.poppedAtDraw === e.index);
          this.shiftRemove(e.index);
          if (!e.paired) {
            this.say('gotJoker', 0.8);
            this.jokerPos = null;
            this.knownNot.clear();
            const mine = v.me.hand.find((c) => c.joker);
            if (mine) this.oppKnowsLook = mine.marks.map((m) => ({ ...m }));
            this.seenPos = true;
          }
        }
        this.holdsJokerBefore = null;
        return;
      case 'mark':
        if (e.owner !== me) {
          const marks = v.opp.hand[e.index]?.marks;
          if (!marks) return;
          if (this.jokerPos === e.index) {
            if (this.skill.fullLook) this.jokerLook = marks.map((m) => ({ ...m }));
          } else if (!e.natural && this.knownNot.has(e.index) && this.skill.decoyMemory) {
            this.decoyLooks.push(marks.map((m) => ({ ...m })));
          }
          if (!e.natural) this.say('sawFold', 0.15);
        } else {
          // こちらのジョーカーに付いた傷は、相手も見ている
          const c = v.me.hand[e.index];
          if (c?.joker) {
            this.seenPos = true;
            if (e.natural) this.oppKnowsLook = c.marks.map((m) => ({ ...m }));
          }
        }
        return;
      case 'shuffle':
        if (e.player !== me) {
          this.jokerPos = null;
          this.knownNot.clear();
        } else this.seenPos = false;
        return;
      case 'pop':
        if (e.player !== me && e.index !== null && this.skill.learn) {
          if (this.jokerPos !== null) this.model.popIsJoker.add(e.index === this.jokerPos);
          else if (this.knownNot.has(e.index)) this.model.popIsJoker.add(false);
        }
        return;
      case 'answer':
        if (e.player !== me && this.skill.learn) this.model.oppFolds.add(!e.accept);
        if (e.player !== me) this.say(e.accept ? 'accept' : 'foldBet', 0);
        return;
      case 'gameEnd': {
        const won = e.result.winner === me;
        this.say(won ? 'win' : 'lose', 0.7);
        return;
      }
      case 'matchEnd':
        this.say(e.winner === me ? 'matchWin' : 'matchLose');
        return;
      case 'timeout':
        if (e.player === me) this.say('timeout', 0.5);
        return;
      default:
        return;
    }
  }

  private holdsJokerBefore: number | null = null;
  private poppedAtDraw: number | null = null;

  // ───────── 引く番 ─────────
  /** 相手の手の各札がジョーカーである見込み（相手がジョーカーを持っていないなら全部0） */
  belief(v: TrumpView): number[] {
    const n = v.opp.hand.length;
    if (v.me.hand.some((c) => c.joker) || n === 0) return new Array(n).fill(0);
    const s = this.skill;
    const w: number[] = [];
    for (let i = 0; i < n; i++) {
      const marks = v.opp.hand[i].marks;
      let x = 1;
      if (s.track && this.jokerPos !== null) x *= i === this.jokerPos ? 1 : 0.01;
      else if (s.track && this.knownNot.has(i)) x *= 0.03;
      x *= couldBe(this.jokerLook, marks) ? 1 : 0.04;
      if (s.decoyMemory && this.decoyLooks.some((d) => couldBe(d, marks) && !couldBe(d, this.jokerLook))) x *= 0.4;
      if (v.opp.popped === i) {
        if (s.learn) x *= Math.max(0.3, Math.min(3, this.model.popIsJoker.value * n));
        else x *= 1.4; // やさしいは「飛び出してる札はジョーカー」と思い込んで避ける
      }
      w.push(x);
    }
    const sum = w.reduce((a, b) => a + b, 0);
    return w.map((x) => x / sum);
  }

  private choose(v: TrumpView): number {
    const n = v.opp.hand.length;
    this.poppedAtDraw = v.opp.popped;
    if (this.r() < this.skill.mistake) return Math.floor(this.r() * n);
    const b = this.belief(v);
    let best = 0;
    let bestScore = Infinity;
    for (let i = 0; i < n; i++) {
      const score = b[i] + this.r() * this.skill.noise * (1 / n);
      if (score < bestScore) {
        bestScore = score;
        best = i;
      }
    }
    return best;
  }

  private planDraw(v: TrumpView): Plan[] {
    const t = v.tick;
    const plans: Plan[] = [];
    const n = v.opp.hand.length;
    if (n === 0) return plans;
    // 上乗せ：勝ち目が高ければ（つよいは、たまにハッタリでも）
    const p = this.myWinProb(v);
    const bold = (this.personality.bold - 0.5) * 0.1;
    const bluff = this.difficulty === 'hard' && p > 0.42 && this.r() < 0.1;
    if (v.legal.raise && (p > this.skill.raiseAt - bold || bluff)) plans.push({ at: t + this.secs(v, 0.6 + this.r() * 0.8), input: { type: 'raise' }, say: 'raise' });
    // 迷うふり：何枚かの上で指を止めてから引く
    const think = this.difficulty === 'hard' ? 1.6 + this.r() * 2.2 : 0.9 + this.r() * 2.4;
    const hovers = 1 + Math.floor(this.r() * 3);
    for (let k = 0; k < hovers; k++) {
      plans.push({ at: t + this.secs(v, 0.5 + (think * (k + 1)) / (hovers + 1)), input: { type: 'hover', index: Math.floor(this.r() * n) }, say: k === 0 ? 'think' : undefined });
    }
    plans.push({ at: t + this.secs(v, 0.6 + think), input: { type: 'draw', index: 0 } });
    return plans.sort((a, b) => a.at - b.at);
  }

  // ───────── 持つ番 ─────────
  private planHold(v: TrumpView): Plan[] {
    const t = v.tick;
    const plans: Plan[] = [];
    const hand = v.me.hand;
    const jokerIdx = hand.findIndex((c) => c.joker);
    this.holdsJokerBefore = jokerIdx >= 0 ? hand.length : null;
    if (jokerIdx < 0 || hand.length < 2) return plans;
    const p = this.personality;
    const s = this.skill;
    let at = t + this.secs(v, 0.3 + this.r() * 0.3);
    const step = () => (at += this.secs(v, 0.35 + this.r() * 0.3));
    // おとり：相手が覚えているジョーカーの見た目を、ほかの札に写す
    let folds = v.me.folds;
    let stains = v.me.stains;
    const costOf = (look: Mark[]) =>
      hand
        .map((c, i) => ({ i, c, cost: this.decoyCost(look, c.marks) }))
        .filter((x) => !x.c.joker && !x.cost.impossible)
        .map((x) => ({ ...x, n: x.cost.folds.length + x.cost.stains.length }))
        .sort((a, b) => a.n - b.n || this.r() - 0.5);
    const apply = (list: ReturnType<typeof costOf>) => {
      for (const c of list) {
        if (c.cost.folds.length > folds || c.cost.stains.length > stains) continue;
        for (const corner of c.cost.folds) {
          plans.push({ at: step(), input: { type: 'fold', index: c.i, corner }, say: 'decoy' });
          folds -= 1;
        }
        for (const st of c.cost.stains) {
          plans.push({ at: step(), input: { type: 'stain', index: c.i, x: st.x, y: st.y }, say: 'decoy' });
          stains -= 1;
        }
      }
    };
    if (this.difficulty === 'hard') {
      // つよい：全部の札をジョーカーと同じ見た目にできるなら、そうする（完全に見分けがつかなくなる）。
      // できないうちは道具を温存し、手が少なくなった終盤に使う
      const full = hand.find((c) => c.joker)!.marks;
      for (const look of [full, this.oppKnowsLook]) {
        const list = costOf(look);
        const needF = list.reduce((a, x) => a + x.cost.folds.length, 0);
        const needS = list.reduce((a, x) => a + x.cost.stains.length, 0);
        const others = hand.length - 1;
        if (list.length === others && needF <= folds && needS <= stains) {
          apply(list);
          break;
        }
        if (look === this.oppKnowsLook && (hand.length <= 3 || this.r() < 0.25)) apply(list.filter((x) => x.n > 0).slice(0, hand.length <= 3 ? others : 1));
      }
    } else {
      const look = this.oppKnowsLook;
      const lookalikes = hand.filter((c) => !c.joker && couldBe(look, c.marks)).length;
      const want = s.targetedDecoys ? (this.r() < p.folder + 0.2 ? 1 : 0) : this.r() < p.folder * 0.5 ? 1 : 0;
      if (lookalikes < want) apply(costOf(look).filter((x) => x.n > 0).slice(0, want - lookalikes));
      else if (!s.targetedDecoys && folds > 0 && this.r() < p.folder * 0.4) {
        // やさしい：なんとなく折る（ジョーカーを折ってしまうこともある）
        plans.push({ at: step(), input: { type: 'fold', index: Math.floor(this.r() * hand.length), corner: Math.floor(this.r() * 4) as 0 | 1 | 2 | 3 } });
      }
    }
    if (!s.targetedDecoys && stains > 0 && this.r() < p.stainer * 0.3) {
      plans.push({ at: step(), input: { type: 'stain', index: Math.floor(this.r() * hand.length), x: this.r(), y: this.r() }, say: 'decoy' });
    }
    // 混ぜる：位置がばれていそうなとき（細工のあとに混ぜれば、どれに細工したかも消える）
    const marked = plans.length > 0;
    const doShuffle = (this.seenPos || marked) && this.r() < s.shuffleWhenSeen ? true : this.r() < p.shuffler * 0.4;
    if (doShuffle) plans.push({ at: step(), input: { type: 'shuffle' }, say: 'shuffle' });
    // 飛び出し：クセ（ジョーカーをつい出してしまう）か、つよいならハッタリ
    if (this.difficulty === 'hard') {
      if (this.r() < 0.35) plans.push({ at: step() + this.secs(v, 0.75), input: { type: 'pop', index: Math.floor(this.r() * hand.length) } });
    } else if (this.r() < p.popsJoker) {
      // 混ぜたあとはジョーカーの位置が変わるので、混ぜ終わってからそのときの位置で出す
      plans.push({
        at: step() + this.secs(v, 0.75),
        input: { type: 'pop', index: null },
        lazy: (now) => {
          const i = now.me.hand.findIndex((c) => c.joker);
          return { type: 'pop', index: i >= 0 ? i : null };
        },
      });
    }
    return plans;
  }

  /** 見た目を写すのに必要な細工 */
  private decoyCost(look: Mark[], marks: Mark[]): { folds: (0 | 1 | 2 | 3)[]; stains: { x: number; y: number }[]; impossible: boolean } {
    const folds: (0 | 1 | 2 | 3)[] = [];
    const stains: { x: number; y: number }[] = [];
    let impossible = false;
    for (const m of look) {
      if (m.k === 'fold') {
        const have = marks.find((n) => n.k === 'fold' && n.c === m.c);
        const d = have && have.k === 'fold' ? have.d : 0;
        for (let k = d; k < m.d; k++) folds.push(m.c);
      } else if (m.k === 'stain') {
        if (!marks.some((n) => n.k === 'stain' && Math.hypot(n.x - m.x, n.y - m.y) < STAIN_SAME)) stains.push({ x: m.x, y: m.y });
      } else if (!marks.some((n) => n.k === 'tear' && n.e === m.e && Math.abs(n.p - m.p) < 0.12)) {
        // 破れは写せない
        impossible = true;
      }
    }
    return { folds, stains, impossible };
  }

  // ───────── 賭け ─────────
  private pickModel(): JokerPickModel {
    const typicalMe = this.difficulty === 'hard' ? 0.55 : this.difficulty === 'normal' ? 0.75 : 0.95;
    const ratio = this.pickN > 2 ? this.model.oppPick.value / Math.max(0.05, this.pickProbSum / this.pickN) : 1;
    const oppRatio = Math.max(0.3, Math.min(1.6, this.skill.learn ? ratio : 1));
    return (drawer, h) => Math.min(1, (drawer === this.seat ? typicalMe : oppRatio) / h);
  }

  private myWinProb(v: TrumpView): number {
    const sizes: [number, number] = this.seat === 0 ? [v.me.hand.length, v.opp.hand.length] : [v.opp.hand.length, v.me.hand.length];
    const jokerAt: Seat = v.me.hand.some((c) => c.joker) ? this.seat : ((1 - this.seat) as Seat);
    const q = this.pickModel();
    if (v.toAct === this.seat && jokerAt !== this.seat) {
      // この番に限っては、いまの見積もりで引ける
      const b = this.belief(v);
      const pj = Math.min(...b);
      const base = q;
      return winProb(this.seat, sizes, jokerAt, v.toAct, (d, h) => (d === this.seat && h === v.opp.hand.length ? pj : base(d, h)));
    }
    return winProb(this.seat, sizes, jokerAt, v.toAct, q);
  }

  private wantAccept(v: TrumpView): boolean {
    const p = this.myWinProb(v);
    const s = v.stake;
    const ev = (2 * p - 1) * s + (s - 1); // 受けたときの期待値 − 降りたとき（-(s-1)）
    if (this.difficulty === 'easy' && p < 0.35 && this.r() < 0.5) return false;
    return ev > -0.15 + (this.personality.bold - 0.5) * -0.3;
  }
}
