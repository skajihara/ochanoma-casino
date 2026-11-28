// CPUプレイヤー。PlayerView（自分の席から見えるもの）だけで判断する。
// 相手の札は「透けて見えた数字」以外は知らないので、人間と同じ条件で戦う。

import { exposureAt, predict, sideSign } from '../core/pendulum';
import { rand, randInt, randRange, type RngHolder } from '@ochanoma/kit/rng';
import type { ActionInput, GameEvent, PlayerView, Seat } from '../core/types';
import type { Controller } from '../match/host';
import type { LineKey, Personality } from './personalities';

/** この透け具合以上なら、数字が読めたものとする */
export const READ_THRESHOLD = 0.5;

interface HandMemory {
  handNo: number;
  /** 読めた数字の組（1つなら確定、2つならどちらかが本物） */
  seen: number[] | null;
  oppAggression: number;
  saidSawYou: boolean;
  saidGotSeen: boolean;
  bluffing: boolean;
}

interface TurnPlan {
  turnKey: string;
  flickAt: number | null;
  flickPower: 1 | 2 | 3;
  decideAt: number;
}

export class CpuController implements Controller {
  private submitFn: ((a: ActionInput) => void) | null = null;
  private rng: RngHolder;
  private mem: HandMemory = this.freshMemory(0);
  private plan: TurnPlan | null = null;
  private scribbleAt: number | null = null;
  private scribbleHand = -1;
  private greeted = false;
  /** セリフを喋ったときに呼ばれる（UIで吹き出しを出す） */
  onSpeak: ((text: string, key: LineKey) => void) | null = null;

  constructor(
    readonly seat: Seat,
    readonly personality: Personality,
    seed: number,
  ) {
    this.rng = { rng: seed | 0 };
  }

  connect(submit: (a: ActionInput) => void): void {
    this.submitFn = submit;
  }

  private send(a: ActionInput): void {
    this.submitFn?.(a);
  }

  private freshMemory(handNo: number): HandMemory {
    return { handNo, seen: null, oppAggression: 0, saidSawYou: false, saidGotSeen: false, bluffing: false };
  }

  private say(key: LineKey, chance = 1): void {
    if (rand(this.rng) > chance) return;
    const list = this.personality.lines[key];
    if (!list.length) return;
    this.onSpeak?.(list[Math.floor(rand(this.rng) * list.length)], key);
  }

  update(v: PlayerView, events: readonly GameEvent[]): void {
    if (!this.greeted) {
      this.greeted = true;
      this.say('greet');
    }
    this.handleEvents(v, events);
    if (v.phase === 'matchEnd') return;
    if (v.handNo !== this.mem.handNo) this.mem = this.freshMemory(v.handNo);
    this.observe(v);
    if (v.phase === 'scribble') this.thinkScribble(v);
    if (v.phase === 'betting' && v.toAct === this.seat && !v.dark) this.thinkTurn(v);
    if (v.phase === 'betting' && v.toAct === this.seat && v.dark) this.thinkInDark(v);
  }

  private handleEvents(v: PlayerView, events: readonly GameEvent[]): void {
    for (const e of events) {
      if (e.type === 'bet' && e.player !== this.seat && (e.kind === 'bet' || e.kind === 'raise')) {
        this.mem.oppAggression += 1;
      }
      if (e.type === 'blackout') this.say('blackout', 0.7);
      if (e.type === 'handEnd') {
        const r = e.result;
        if (r.winner === this.seat) {
          const myCard = r.cards[this.seat];
          if (r.outcome === 'fold' && myCard <= 5) this.say('bluffWin');
          else this.say('win', 0.6);
        } else if (r.winner !== null) this.say('lose', 0.6);
      }
      if (e.type === 'matchEnd') {
        if (e.winner === this.seat) this.say('matchWin');
        else if (e.winner !== 'draw') this.say('matchLose');
      }
    }
    void v;
  }

  /** 透けて見えたものを覚える */
  private observe(v: PlayerView): void {
    if (v.opp.exposure >= READ_THRESHOLD && v.opp.glyphs.length > 0) {
      const values = v.opp.glyphs.map((g) => g.value);
      if (!this.mem.seen || values.length < this.mem.seen.length) this.mem.seen = values;
      if (!this.mem.saidSawYou) {
        this.mem.saidSawYou = true;
        this.say('sawYou', 0.8);
      }
    }
    if (v.me.exposure >= READ_THRESHOLD && !this.mem.saidGotSeen) {
      this.mem.saidGotSeen = true;
      this.say('gotSeen', 0.5);
    }
  }

  private thinkScribble(v: PlayerView): void {
    if (!v.legal.scribble || v.me.scribbleDone || v.me.card === null) return;
    if (this.scribbleHand !== v.handNo) {
      this.scribbleHand = v.handNo;
      const [lo, hi] = this.personality.think;
      this.scribbleAt = v.tick + Math.round(randRange(this.rng, lo * 0.6, hi * 0.8) * v.tickRate);
    }
    if (this.scribbleAt === null || v.tick < this.scribbleAt) return;
    this.scribbleAt = null;
    const c = v.me.card;
    const p = this.personality;
    let value: number | null = null;
    // 弱い札には強そうな数字を、強い札には弱そうな数字を書き足す
    if (c <= 5 && rand(this.rng) < p.inkUse * 0.9) value = randInt(this.rng, 10, 13);
    else if (c >= 10 && rand(this.rng) < p.inkUse * 0.55) value = randInt(this.rng, 1, 4);
    else if (rand(this.rng) < p.inkUse * 0.2) value = randInt(this.rng, 1, 13);
    if (value === c) value = null;
    if (value !== null) this.say('scribble', 0.4);
    this.send({ type: 'scribble', value });
  }

  /** 相手の札の数字ごとの確率 */
  private belief(v: PlayerView): number[] {
    const w = new Array(14).fill(0);
    const mine = v.me.card ?? 0;
    const seen = this.mem.seen;
    if (seen && seen.length === 1) {
      w[seen[0]] = 1;
    } else if (seen && seen.length === 2) {
      const [a, b] = seen[0] <= seen[1] ? [seen[0], seen[1]] : [seen[1], seen[0]];
      w[a] += this.personality.suspectLow;
      w[b] += 1 - this.personality.suspectLow;
    } else {
      for (let x = 1; x <= 13; x++) w[x] = x === mine ? 3 : 4;
    }
    // 相手が強気に出ているほど、高い札寄りに見積もる（ハッタリもあるので控えめに）
    if (!seen || seen.length > 1) {
      for (let x = 1; x <= 13; x++) w[x] *= Math.pow(0.7 + (0.6 * (x - 1)) / 12, this.mem.oppAggression);
    }
    const sum = w.reduce((a, b) => a + b, 0);
    return w.map((x) => x / sum);
  }

  private winProb(v: PlayerView): number {
    const mine = v.me.card ?? 0;
    const b = this.belief(v);
    let p = 0;
    for (let x = 1; x <= 13; x++) p += b[x] * (mine > x ? 1 : mine === x ? 0.5 : 0);
    return p;
  }

  /** 弾く強さごとに、相手がどれだけ透けて自分がどれだけ透けるかを読む */
  private chooseFlick(v: PlayerView, horizon: number): { power: 1 | 2 | 3; score: number; peakAt: number } {
    let best = { power: 1 as 1 | 2 | 3, score: -Infinity, peakAt: 0 };
    const dt = 1 / v.tickRate;
    const opp: Seat = this.seat === 0 ? 1 : 0;
    for (const power of [1, 2, 3] as const) {
      const extra = -sideSign(this.seat) * v.pendulum.flick[power - 1];
      const path = predict(v.bulb, v.pendulum, horizon, dt, extra);
      let oppMax = 0;
      let peakAt = 0;
      let selfMax = 0;
      path.forEach((b, i) => {
        const eo = exposureAt(b.angle, opp, v.pendulum);
        if (eo > oppMax) {
          oppMax = eo;
          peakAt = i;
        }
      });
      // 相手の札を読むまでの間に自分がどれだけ透けるか
      for (let i = 0; i <= Math.min(path.length - 1, peakAt + 20); i++) {
        selfMax = Math.max(selfMax, exposureAt(path[i].angle, this.seat, v.pendulum));
      }
      const read = oppMax >= READ_THRESHOLD ? 1 : oppMax * 0.6;
      const score = read - selfMax * (v.me.scribble !== null ? 0.25 : 0.7);
      if (score > best.score) best = { power, score, peakAt };
    }
    return best;
  }

  private thinkTurn(v: PlayerView): void {
    const turnKey = `${v.handNo}:${v.raises}:${v.me.committed}:${v.opp.committed}:${v.toAct}`;
    const r = this.rng;
    const p = this.personality;
    if (!this.plan || this.plan.turnKey !== turnKey) {
      const think = Math.round(randRange(r, p.think[0], p.think[1]) * v.tickRate);
      const latest = v.tick + Math.max(10, v.turnTicks - Math.round(1.2 * v.tickRate));
      const plan: TurnPlan = { turnKey, flickAt: null, flickPower: 1, decideAt: Math.min(v.tick + think, latest) };
      const certain = this.mem.seen?.length === 1;
      if (v.legal.flick && !certain && rand(r) < p.flickiness) {
        const horizonSec = Math.max(0.5, (latest - v.tick) / v.tickRate - 0.5);
        const f = this.chooseFlick(v, Math.min(3, horizonSec));
        if (f.score > 0.25) {
          plan.flickAt = v.tick + Math.round(randRange(r, 0.25, 0.7) * v.tickRate);
          plan.flickPower = f.power;
          // 相手が一番透ける瞬間まで待ってから決める
          plan.decideAt = Math.min(latest, Math.max(plan.decideAt, plan.flickAt + f.peakAt + 6));
        }
      }
      this.plan = plan;
    }
    const plan = this.plan;
    if (plan.flickAt !== null && v.tick >= plan.flickAt) {
      plan.flickAt = null;
      if (v.legal.flick) {
        this.say('flick', 0.35);
        this.send({ type: 'flick', power: plan.flickPower });
      }
      return;
    }
    if (v.tick < plan.decideAt) return;
    this.decide(v);
    plan.decideAt = Infinity;
  }

  /** 真っ暗な間は、残り時間ぎりぎりまで粘ってから決める */
  private thinkInDark(v: PlayerView): void {
    if (v.turnTicks > Math.round(1.5 * v.tickRate) && rand(this.rng) > 0.02) return;
    const turnKey = `dark:${v.handNo}:${v.raises}:${v.me.committed}:${v.opp.committed}`;
    if (this.plan?.turnKey === turnKey) return;
    this.plan = { turnKey, flickAt: null, flickPower: 1, decideAt: Infinity };
    this.decide(v);
  }

  private decide(v: PlayerView): void {
    const p = this.personality;
    const r = this.rng;
    const L = v.legal;
    const win = this.winProb(v);
    // 自分の札が素で見られていたら、ハッタリは通らない
    const exposedPlain = v.me.peakExposure >= READ_THRESHOLD && v.me.scribble === null;
    const bluff = exposedPlain ? 0 : p.bluff;

    if (L.toCall === 0) {
      if (L.bet && win > 0.66 - 0.18 * p.aggression) {
        // 素で見られた強い札は、ベットすると降りられるので様子見も混ぜる
        if (exposedPlain && rand(r) < 0.5) return this.act('check');
        return this.act('bet');
      }
      if (L.bet && win < 0.4 && rand(r) < bluff) {
        this.mem.bluffing = true;
        return this.act('bet');
      }
      return this.act('check');
    }
    const potAfter = v.pot + L.toCall;
    const odds = L.toCall / potAfter;
    if (L.raise && win > 0.84 - 0.12 * p.aggression) return this.act('raise');
    if (L.raise && this.mem.bluffing && rand(r) < bluff * 0.6) return this.act('raise');
    if (win >= odds + p.caution * 0.22 - p.aggression * 0.08) return this.act('call');
    if (L.raise && rand(r) < bluff * 0.25) {
      this.mem.bluffing = true;
      return this.act('raise');
    }
    return this.act('fold');
  }

  private act(kind: 'check' | 'bet' | 'call' | 'raise' | 'fold'): void {
    this.say(kind, kind === 'check' ? 0.3 : 0.55);
    this.send({ type: 'bet', kind });
  }
}
