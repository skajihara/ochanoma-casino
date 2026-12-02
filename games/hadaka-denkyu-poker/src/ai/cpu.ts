// CPUプレイヤー。PlayerView（自分の席から見えるもの）だけで判断する。
//
// キャラ（Personality）が打ち方の個性を、難易度（Skill）が腕前を決める。
// - やさしい：キャラの癖（考える時間など）が素直に出る。相手のことは覚えない。電球の読みも雑
// - ふつう：相手の癖（ハッタリの多さ、降りやすさ、考える時間）を局をまたいで覚えて突く
// - つよい：相手の読みも読み返す。自分の癖を見せておいて大きな場で裏切る。
//          落書きをしたときはわざと札を透けさせて偽の数字を見せる。ハッタリとコールは場の大きさに釣り合う頻度で混ぜる

import type { DifficultyId } from '@ochanoma/kit/difficulty';
import { exposureAt, predict, sideSign, stepPendulum } from '../core/pendulum';
import { rand, randInt, randRange, type RngHolder } from '@ochanoma/kit/rng';
import type { ActionInput, BetKind, GameEvent, PlayerView, Seat } from '../core/types';
import type { Controller } from '../match/host';
import { bucketOf, DEFAULT_AGGR, OpponentModel } from './model';
import type { LineKey, Personality } from './personalities';

interface Skill {
  /** 電球の弾き方の上手さ（0〜1） */
  flick: number;
  /** 電球を弾く頻度の倍率（キャラの好みに掛ける） */
  flickRate: number;
  /** 弾いた電球が相手の手番中に自分側へ戻ってくることまで読む */
  guard: boolean;
  /** 相手の癖をどれだけ判断に使うか（0なら覚えない） */
  exploit: number;
  /** 場の大きさに釣り合うハッタリ・コールの頻度にどれだけ寄せるか */
  balance: number;
  /** 判断のゆらぎ（大きいほど雑） */
  temperature: number;
  /** 自分の癖が素直に出る確率 */
  tellHonesty: number;
  /** 大きな場で、わざと逆の癖を見せる確率 */
  reverseTell: number;
  /** この透け具合から数字を読める */
  readThreshold: number;
  /** 自分が透ける前に決め切る */
  dodge: boolean;
  /** 落書きをしたら、わざと透けさせて偽の数字を見せる */
  showFake: boolean;
  /** うっかりミスの確率 */
  mistake: number;
  /** マジックのテカりに気づいて、偽の数字を除ける */
  markerRead: boolean;
}

export const SKILLS: Record<DifficultyId, Skill> = {
  easy: { flick: 0.15, flickRate: 0.5, exploit: 0, balance: 0, temperature: 0.14, tellHonesty: 0.92, reverseTell: 0, readThreshold: 0.7, dodge: false, showFake: false, guard: false, mistake: 0.2, markerRead: false },
  normal: { flick: 0.7, flickRate: 1, exploit: 0.5, balance: 0.45, temperature: 0.06, tellHonesty: 0.75, reverseTell: 0.1, readThreshold: 0.5, dodge: false, showFake: false, guard: false, mistake: 0.04, markerRead: false },
  hard: { flick: 1, flickRate: 2.5, exploit: 0.9, balance: 0.85, temperature: 0.025, tellHonesty: 0.6, reverseTell: 0.45, readThreshold: 0.45, dodge: true, showFake: true, guard: true, mistake: 0, markerRead: true },
};

interface HandMemory {
  handNo: number;
  seen: number[] | null;
  /** 相手のこの局の行動（強気か、考えた時間） */
  oppActs: { aggressive: boolean; thinkTicks: number; sawMine: boolean }[];
  saidSawYou: boolean;
  saidGotSeen: boolean;
  bluffing: boolean;
  saidBigPot: boolean;
}

interface TurnPlan {
  turnKey: string;
  flickAt: number | null;
  flickPower: 1 | 2 | 3;
  decideAt: number;
  /** 弾いた後、相手の札が実際に透けるまで待つ（この tick まで） */
  waitReadUntil: number;
  latest: number;
}

export class CpuController implements Controller {
  private submitFn: ((a: ActionInput) => void) | null = null;
  private rng: RngHolder;
  private mem: HandMemory = this.freshMemory(0);
  private plan: TurnPlan | null = null;
  private scribbleAt: number | null = null;
  private scribbleHand = -1;
  private greeted = false;
  model = new OpponentModel();
  readonly skill: Skill;
  /** 相手の手番が始まったtick（考えた時間を測る） */
  private oppTurnStart: number | null = null;
  private oppTurnKey = '';
  private lastView: PlayerView | null = null;
  private oppFlickCounted = false;
  onSpeak: ((text: string, key: LineKey) => void) | null = null;

  constructor(
    readonly seat: Seat,
    readonly personality: Personality,
    seed: number,
    readonly difficulty: DifficultyId = 'normal',
  ) {
    this.rng = { rng: seed | 0 };
    this.skill = SKILLS[difficulty];
  }

  /** 同じ相手との再戦で、前の試合で覚えたことを引き継ぐ（やさしいは覚えない） */
  inherit(prev: CpuController): void {
    if (this.difficulty !== 'easy') this.model = prev.model;
  }

  connect(submit: (a: ActionInput) => void): void {
    this.submitFn = submit;
  }

  private send(a: ActionInput): void {
    this.submitFn?.(a);
  }

  private freshMemory(handNo: number): HandMemory {
    return { handNo, seen: null, oppActs: [], saidSawYou: false, saidGotSeen: false, bluffing: false, saidBigPot: false };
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
    this.watchOpponentTurn(v);
    this.handleEvents(v, events);
    this.lastView = v;
    if (v.phase === 'matchEnd') return;
    if (v.handNo !== this.mem.handNo) this.mem = this.freshMemory(v.handNo);
    this.observe(v);
    if (v.phase === 'scribble') this.thinkScribble(v);
    if (v.phase === 'betting' && v.toAct === this.seat && !v.dark) this.thinkTurn(v);
    if (v.phase === 'betting' && v.toAct === this.seat && v.dark) this.thinkInDark(v);
  }

  /** 相手の手番の始まりを覚えておき、考えた時間を測る */
  private watchOpponentTurn(v: PlayerView): void {
    const opp = this.seat === 0 ? 1 : 0;
    if (v.phase === 'betting' && v.toAct === opp) {
      const key = `${v.handNo}:${v.raises}:${v.me.committed}:${v.opp.committed}`;
      if (key !== this.oppTurnKey) {
        this.oppTurnKey = key;
        this.oppTurnStart = v.tick;
        this.oppFlickCounted = false;
      }
    }
  }

  private handleEvents(v: PlayerView, events: readonly GameEvent[]): void {
    const opp: Seat = this.seat === 0 ? 1 : 0;
    for (const e of events) {
      if (e.type === 'flick' && e.player === opp && this.oppTurnStart !== null && !this.oppFlickCounted) {
        this.oppFlickCounted = true;
        const early = v.tick - this.oppTurnStart <= Math.round(0.6 * v.tickRate);
        this.model.flickEarly.add(early);
        if (early) this.model.flickPower.add(e.power);
      }
      if (e.type === 'bet' && e.player === opp && !e.auto) {
        if (!this.oppFlickCounted) this.model.flickEarly.add(false);
        this.oppFlickCounted = false;
        const think = this.oppTurnStart !== null ? v.tick - this.oppTurnStart : 0;
        const prev = this.lastView;
        const facingBet = prev ? prev.me.committed > prev.opp.committed : false;
        const aggressive = e.kind === 'bet' || e.kind === 'raise';
        const sawMine = v.me.peakExposure >= 0.5 && v.me.scribble === null;
        this.mem.oppActs.push({ aggressive, thinkTicks: think, sawMine });
        this.model.record({ aggressive, facingBet, folded: e.kind === 'fold', thinkTicks: think, sawMine });
      }
      if (e.type === 'blackout') this.say('blackout', 0.7);
      if (e.type === 'relight') this.say('relight', 0.35);
      if (e.type === 'bet' && e.kind === 'raise' && v.pot >= 10 && !this.mem.saidBigPot) {
        this.mem.saidBigPot = true;
        this.say('bigPot', 0.6);
      }
      if (e.type === 'handEnd') {
        const r = e.result;
        this.model.settle(r.cards[opp], r.scribbles[opp], r.cards[this.seat], v.me.peakExposure >= 0.5 && v.me.scribble === null);
        if (r.winner === this.seat) {
          if (r.outcome === 'fold' && r.cards[this.seat] <= 5) this.say('bluffWin');
          else this.say('win', 0.6);
        } else if (r.winner !== null) {
          if (r.outcome === 'showdown' && this.mem.bluffing) this.say('caught', 0.9);
          else this.say('lose', 0.6);
        }
      }
      if (e.type === 'matchEnd') {
        if (e.winner === this.seat) this.say('matchWin');
        else if (e.winner !== 'draw') this.say('matchLose');
      }
    }
  }

  private observe(v: PlayerView): void {
    if (v.opp.exposure >= this.skill.readThreshold && v.opp.glyphs.length > 0) {
      let values = v.opp.glyphs.map((g) => g.value);
      // マジックの字がテカって見えたら、それは偽物
      if (this.skill.markerRead && v.opp.glyphs.some((g) => g.marker)) {
        values = v.opp.glyphs.filter((g) => !g.marker).map((g) => g.value);
        if (this.mem.seen?.length !== 1) this.say('markerSeen', 0.85);
      }
      if (!this.mem.seen || values.length < this.mem.seen.length) this.mem.seen = values;
      if (!this.mem.saidSawYou) {
        this.mem.saidSawYou = true;
        this.say('sawYou', 0.8);
      }
    }
    if (v.me.exposure >= 0.5 && !this.mem.saidGotSeen) {
      this.mem.saidGotSeen = true;
      this.say('gotSeen', 0.5);
    }
  }

  // ───────── 落書き ─────────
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
    const r = this.rng;
    const hard = this.difficulty === 'hard';
    // つよいは、キャラの好みより「インクの使いどころ」を優先する（弱い札ほど嘘の価値が高い）
    const ink = hard ? Math.max(p.inkUse, c <= 4 ? 0.95 : 0.6) : p.inkUse;
    let value: number | null = null;
    if (c <= 5 && rand(r) < ink * (hard ? 1 : 0.9)) value = randInt(r, 10, 13);
    else if (c >= 10 && rand(r) < ink * (hard ? 0.5 : 0.55)) value = randInt(r, 1, 4);
    // つよい：中くらいの札にも、強い弱いどちらにも見える数字を混ぜて、読みを絞らせない
    else if (rand(r) < ink * (hard ? 0.25 : 0.2)) value = rand(r) < 0.5 ? randInt(r, 1, 4) : randInt(r, 10, 13);
    if (value === c) value = null;
    if (value !== null) this.say('scribble', 0.4);
    this.send({ type: 'scribble', value });
  }

  // ───────── 読み ─────────
  /** 相手の札の数字ごとの確率 */
  belief(v: PlayerView): number[] {
    const w = new Array(14).fill(0);
    const mine = v.me.card ?? 0;
    const seen = this.mem.seen;
    const ex = this.skill.exploit;
    if (seen && seen.length === 1) {
      w[seen[0]] = 1;
      return w;
    }
    for (let x = 1; x <= 13; x++) w[x] = x === mine ? 3 : 4;
    if (seen && seen.length === 2) {
      const [a, b] = seen[0] <= seen[1] ? [seen[0], seen[1]] : [seen[1], seen[0]];
      // 相手が「大きい数字を書き足す人」なら、小さい方が本物
      const pLow = (1 - ex) * this.personality.suspectLow + ex * this.model.fakeHigh.value;
      w.fill(0);
      w[a] = pLow;
      w[b] = 1 - pLow;
      return normalize(w);
    }
    // 相手のこの局の行動から絞る（強気に出たか、考えた時間）
    const tell = this.model.timingTell();
    for (const act of this.mem.oppActs) {
      for (let x = 1; x <= 13; x++) {
        const b = bucketOf(x);
        if (act.sawMine && ex > 0) {
          // こちらの札を見たうえでの行動：強気なら「こちらより上」、弱気なら「下」の可能性が高い
          const q = act.aggressive ? this.model.informedAggr.value : this.model.informedPassive.value;
          const agrees = act.aggressive ? x > mine : x < mine;
          w[x] *= Math.pow(agrees ? q : 1 - q, ex);
          continue;
        }
        const pa = (1 - ex) * DEFAULT_AGGR[b] + ex * this.model.aggr[b].value;
        w[x] *= act.aggressive ? pa : 1 - pa;
        if (ex > 0 && Math.abs(tell.strength) > 0.6 && b !== 1) {
          const st = b === 0 ? tell.weak : tell.strong;
          const sd = Math.max(10, st.sd);
          const z = (act.thinkTicks - st.mean) / sd;
          w[x] *= Math.exp(-0.5 * z * z * ex);
        }
      }
    }
    return normalize(w);
  }

  winProb(v: PlayerView): number {
    const mine = v.me.card ?? 0;
    const b = this.belief(v);
    let p = 0;
    for (let x = 1; x <= 13; x++) p += b[x] * (mine > x ? 1 : mine === x ? 0.5 : 0);
    return p;
  }

  // ───────── 電球 ─────────
  /**
   * 弾く強さごとに、相手がどれだけ透けて自分がどれだけ透けるかを読む。
   * 落書きをしていて「見せたい」ときは、自分が透けることを良しとする。
   */
  private chooseFlick(v: PlayerView, horizon: number, wantShow: boolean): { power: 1 | 2 | 3; score: number; peakAt: number } {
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
      // つよい：決めた後（相手の手番）に戻ってくる揺れまで見る
      const until = this.skill.guard ? path.length - 1 : Math.min(path.length - 1, peakAt + 20);
      for (let i = 0; i <= until; i++) {
        selfMax = Math.max(selfMax, exposureAt(path[i].angle, this.seat, v.pendulum));
      }
      const read = oppMax >= this.skill.readThreshold ? 1 : oppMax * 0.6;
      // つよい：まず読むことを優先する（透け返されるのは、決める瞬間の工夫でかわす）
      const selfWeight = wantShow ? -0.4 : v.me.scribble !== null ? 0.25 : this.skill.guard ? 0.2 : 0.7;
      const score = read - selfMax * selfWeight;
      if (score > best.score) best = { power, score, peakAt };
    }
    // 腕が未熟なほど、強さを外す
    if (rand(this.rng) > this.skill.flick) best.power = randInt(this.rng, 1, 3) as 1 | 2 | 3;
    return best;
  }

  /** 今から ticks 後の電球の状態（自分の弾きは考えない） */
  private bulbAfter(v: PlayerView, ticks: number): PlayerView['bulb'] {
    if (ticks <= 0) return v.bulb;
    const path = predict(v.bulb, v.pendulum, ticks / v.tickRate, 1 / v.tickRate);
    return path[path.length - 1] ?? v.bulb;
  }

  /** この先、自分の札が透け始めるまでのtick（透けないなら Infinity） */
  private ticksUntilExposed(v: PlayerView, seconds: number): number {
    const path = predict(v.bulb, v.pendulum, seconds, 1 / v.tickRate);
    const i = path.findIndex((b) => exposureAt(b.angle, this.seat, v.pendulum) >= 0.35);
    return i < 0 ? Infinity : i;
  }

  /**
   * つよい：いつ決めれば、相手の手番に自分の札が透けにくいか。
   * 相手がいつも手番の始めに電球を弾くなら、その癖も織り込んで先を読む。
   */
  private safestDelay(v: PlayerView, maxDelay: number): number {
    const dt = 1 / v.tickRate;
    const cfg = v.pendulum;
    const opp: Seat = this.seat === 0 ? 1 : 0;
    const pf = this.model.flickEarly.value;
    const power = Math.min(3, Math.max(1, Math.round(this.model.flickPower.n ? this.model.flickPower.mean : 2))) as 1 | 2 | 3;
    const watch = Math.round(1.6 * v.tickRate);
    let best = 0;
    let bestScore = Infinity;
    for (let d = 0; d <= maxDelay; d += 6) {
      let score = 0;
      for (const flicked of [true, false]) {
        const b = { angle: v.bulb.angle, vel: v.bulb.vel };
        let worst = 0;
        for (let t = 0; t < d + watch; t++) {
          if (flicked && t === d + 12) b.vel += -sideSign(opp) * cfg.flick[power - 1];
          stepPendulum(b, cfg, dt);
          if (t >= d) worst = Math.max(worst, exposureAt(b.angle, this.seat, cfg));
        }
        score += (flicked ? pf : 1 - pf) * worst;
      }
      if (score < bestScore - 0.02) {
        bestScore = score;
        best = d;
      }
    }
    return best;
  }

  // ───────── 手番 ─────────
  private thinkTurn(v: PlayerView): void {
    const turnKey = `${v.handNo}:${v.raises}:${v.me.committed}:${v.opp.committed}:${v.toAct}`;
    const r = this.rng;
    const p = this.personality;
    const S = this.skill;
    if (!this.plan || this.plan.turnKey !== turnKey) {
      // 持ち時間なしの勝負でも、10秒の持ち時間があるつもりで同じ速さで打つ
      const left = v.timed ? v.turnTicks : Math.round(10 * v.tickRate);
      const latest = v.tick + Math.max(10, left - Math.round(1.2 * v.tickRate));
      const win = this.winProb(v);
      const think = this.thinkTime(v, win);
      const plan: TurnPlan = { turnKey, flickAt: null, flickPower: 1, decideAt: Math.min(v.tick + think, latest), waitReadUntil: 0, latest };
      const certain = this.mem.seen?.length === 1;
      // 落書きした偽の数字を見せたい（つよいだけ）
      const wantShow = S.showFake && v.me.scribble !== null && v.me.peakExposure < 0.5;
      // つよい：相手の札が読めていないなら必ず読みにいく
      const flickChance = S.guard && !certain ? 1 : Math.min(0.97, p.flickiness * S.flickRate);
      if (v.legal.flick && (!certain || wantShow) && rand(r) < flickChance) {
        const horizonSec = Math.max(0.5, (latest - v.tick) / v.tickRate - 0.5);
        // 弾くのは少し後なので、その時点の電球の状態から読む
        const delay = Math.round(randRange(r, 0.25, 0.7) * v.tickRate);
        const later = { ...v, bulb: this.bulbAfter(v, delay) };
        const f = this.chooseFlick(later, S.guard ? 3.2 : Math.min(3, horizonSec), wantShow);
        if (f.score > (S.guard ? 0.1 : 0.25)) {
          plan.flickAt = v.tick + delay;
          plan.flickPower = f.power;
          plan.decideAt = Math.min(latest, Math.max(plan.decideAt, plan.flickAt + f.peakAt + 6));
          // ふつう以上：読めるまで待つ（読めないまま決めない）
          if (S.flick >= 0.9) plan.waitReadUntil = latest;
        }
      }
      // つよい：相手が電球を弾く癖まで読んで、自分の札が透けにくい瞬間に決める
      if (S.guard && !wantShow && v.me.scribble === null) {
        const from = plan.decideAt - v.tick;
        const room = Math.max(0, latest - plan.decideAt);
        plan.decideAt += this.safestDelay({ ...v, bulb: this.bulbAfter(v, from) }, Math.min(room, Math.round(2.5 * v.tickRate)));
      }
      // つよい：自分の素の札が透ける前に決め切る
      if (S.dodge && !wantShow && v.me.scribble === null && plan.flickAt === null && certain) {
        const until = this.ticksUntilExposed(v, (plan.decideAt - v.tick) / v.tickRate + 0.2);
        if (until < plan.decideAt - v.tick) plan.decideAt = v.tick + Math.max(6, until - 8);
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
    if (v.tick < plan.decideAt) {
      if (plan.waitReadUntil > 0 && this.mem.seen && v.tick >= plan.decideAt - 30) plan.decideAt = v.tick;
      else return;
    }
    // 弾いたのにまだ読めていない：揺れが相手側へ向かっている間は待つ
    if (plan.waitReadUntil > 0 && !this.mem.seen && v.tick < plan.waitReadUntil) {
      const towardOpp = v.bulb.vel * sideSign(this.seat) < 0;
      const oppSide = v.bulb.angle * sideSign(this.seat) < 0;
      if (towardOpp || (oppSide && v.opp.exposure > 0)) return;
      // まだ届きそうにないなら、もう一度弾ける機会はないので決める
    }
    this.decide(v);
    plan.decideAt = Infinity;
  }

  /**
   * 考える時間。キャラの癖（強い札だと即決、など）がどの程度素直に出るかは難易度で変わる。
   * つよいは、場が大きいときほど、わざと逆の癖を見せる。
   */
  private thinkTime(v: PlayerView, win: number): number {
    const p = this.personality;
    const S = this.skill;
    const r = this.rng;
    const base = randRange(r, p.think[0], p.think[1]);
    const bluffy = win < 0.4;
    let honest: number;
    switch (p.tell) {
      case 'fastWhenStrong':
        honest = 1.5 - win;
        break;
      case 'slowWhenStrong':
        honest = 0.5 + win;
        break;
      case 'chattyWhenBluff':
        honest = bluffy ? 0.55 : 1.05;
        break;
    }
    const bigPot = v.pot >= 8;
    let factor = honest;
    const roll = rand(r);
    if (bigPot && roll < S.reverseTell) factor = 2 - honest;
    else if (roll > S.tellHonesty) factor = randRange(r, 0.5, 1.5);
    return Math.round(base * factor * v.tickRate);
  }

  private thinkInDark(v: PlayerView): void {
    // 持ち時間がなければ、明かりが戻るのを待つ
    if (!v.timed) return;
    if (v.turnTicks > Math.round(1.5 * v.tickRate) && rand(this.rng) > 0.02) return;
    const turnKey = `dark:${v.handNo}:${v.raises}:${v.me.committed}:${v.opp.committed}`;
    if (this.plan?.turnKey === turnKey) return;
    this.plan = { turnKey, flickAt: null, flickPower: 1, decideAt: Infinity, waitReadUntil: 0, latest: Infinity };
    this.decide(v);
  }

  /** なめらかな判断：x が 0 を超えるほど「はい」になりやすい */
  private soft(x: number): boolean {
    const T = this.skill.temperature;
    return rand(this.rng) < 1 / (1 + Math.exp(-x / T));
  }

  private decide(v: PlayerView): void {
    const p = this.personality;
    const S = this.skill;
    const r = this.rng;
    const L = v.legal;
    const win = this.winProb(v);
    const exposedPlain = v.me.peakExposure >= 0.5 && v.me.scribble === null;

    if (S.mistake > 0 && rand(r) < S.mistake) {
      const kinds = (['check', 'bet', 'call', 'raise', 'fold'] as BetKind[]).filter((k) => L[k] && k !== 'fold');
      if (kinds.length) return this.act(kinds[Math.floor(rand(r) * kinds.length)]);
    }

    // ハッタリの頻度：キャラの好み と 場の大きさに釣り合う頻度 の間。相手が降りやすいほど増やす
    const betSize = Math.max(1, L.raiseAmount);
    const balancedBluff = betSize / (v.pot + 2 * betSize);
    const foldAdj = Math.pow(this.model.foldToBet.value / 0.4, S.exploit);
    let bluff = ((1 - S.balance) * p.bluff + S.balance * balancedBluff * 1.6) * foldAdj;
    if (exposedPlain) bluff = 0;
    // 札をよく読まれる相手には、落書きなしの素のハッタリは通らない
    else if (v.me.scribble === null) bluff *= Math.pow(1 - this.model.seesMine.value, 2 * S.exploit);
    // 落書きで大きな数字を見せている（見せられそうな）ときは、それを使ってハッタリをかける
    const myCard = v.me.card ?? 0;
    const fake = v.me.scribble;
    const fakeHigh = fake !== null && fake >= myCard + 4;
    const fakeLow = fake !== null && fake <= myCard - 4;
    const willBeSeen = v.me.peakExposure >= 0.5 || this.model.seesMine.value > 0.45;
    if (fakeHigh && willBeSeen) bluff = Math.max(bluff, (0.45 + 0.4 * S.balance) * (0.5 + 0.5 * S.exploit));
    bluff = Math.min(0.85, bluff);
    // 強い札に小さい数字を書き足して見せた：様子見して相手に打たせる（罠）
    const trap = fakeLow && willBeSeen && win > 0.6 ? 0.6 * S.balance : 0.18 * S.balance;

    if (L.toCall === 0) {
      const valueThr = 0.66 - 0.18 * p.aggression;
      if (L.bet && this.soft(win - valueThr)) {
        // 素で見られた強い札：ベットすると降りられるので、様子見も混ぜる
        if (exposedPlain && rand(r) < 0.5) return this.act('check');
        // 強い札でも、ときどき様子見して罠を張る（つよいほど混ぜる）
        if (rand(r) < trap) return this.act('check');
        return this.act('bet');
      }
      if (L.bet && win < 0.4 && rand(r) < bluff && this.bluffPays(v, betSize)) {
        this.mem.bluffing = true;
        return this.act('bet');
      }
      return this.act('check');
    }
    const odds = L.toCall / (v.pot + L.toCall);
    // 相手が弱い札でもよく攻めてくる人なら、コールの基準を下げる
    const oppBluffy = this.model.aggr[0].value - DEFAULT_AGGR[0];
    const callThr = odds + p.caution * 0.22 * (1 - S.balance) - p.aggression * 0.06 - oppBluffy * S.exploit * 0.5;
    if (L.raise && this.soft(win - (0.84 - 0.12 * p.aggression))) return this.act('raise');
    // ハッタリにレイズで返されたら、基本は引く（たまに押し返して読ませない）
    if (L.raise && this.mem.bluffing && rand(r) < bluff * 0.6 * (1 - S.balance) + 0.04 * S.balance) return this.act('raise');
    if (this.soft(win - callThr)) return this.act('call');
    if (L.raise && rand(r) < bluff * 0.25 && this.bluffPays(v, L.toCall + L.raiseAmount)) {
      this.mem.bluffing = true;
      return this.act('raise');
    }
    return this.act('fold');
  }

  /**
   * 相手の札が読めているとき、その強さの札で相手が降りる割合からハッタリの損得を見る。
   * 読めていなければ（または腕が足りなければ）止めない。
   */
  private bluffPays(v: PlayerView, risk: number): boolean {
    const seen = this.mem.seen;
    if (this.skill.exploit < 0.8 || !seen || seen.length !== 1) return true;
    const q = this.model.foldBy[bucketOf(seen[0])].value;
    return q * v.pot - (1 - q) * risk > 0;
  }

  private act(kind: BetKind): void {
    // 兄ちゃんはハッタリのとき口数が増える（やさしいほど素直に出る）
    const chatty = this.personality.tell === 'chattyWhenBluff' && this.mem.bluffing && rand(this.rng) < this.skill.tellHonesty;
    this.say(kind, chatty ? 1 : kind === 'check' ? 0.3 : 0.45);
    this.send({ type: 'bet', kind });
  }
}

function normalize(w: number[]): number[] {
  const sum = w.reduce((a, b) => a + b, 0);
  return sum > 0 ? w.map((x) => x / sum) : w.map(() => 1 / 13);
}
