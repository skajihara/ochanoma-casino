// チンチロのCPU。ChinchiroView（自分の席から見えるもの）だけで判断する。
//
// キャラ（性格）が打ち方の個性と型の癖を、難易度（腕前）が強さを決める。
// - やさしい：見えた目が良さそうなら返す。型は得意な型に偏る。相手のことは覚えない
// - ふつう：返したときの損得（残り回数・片付け代）を計算する。相手がよく出す型を読み返す
// - つよい：損得に加えて、返しの残り回数と残り局数の釣り合い、押さえ込みの勝ち目まで読む。
//          型は「複数の読み筋」を当たり具合で使い分ける。癖を見せておいて裏をかき、
//          こちらの読みを読み返してくる相手にも、別の読み筋へ移って対応する

import { ExpertMix, Rate, RunningStat, type DifficultyId } from '@ochanoma/kit/difficulty';
import { rand, randInt, randRange, type RngHolder } from '@ochanoma/kit/rng';
import type { VesselKind } from '../core/config';
import type { Controller } from '../core/module';
import type { ActionInput, ChinchiroView, GameEvent, Seat, Stance } from '../core/types';
import { evalFaces, menashiFinal, specialYaku, type Yaku } from '../core/yaku';
import { expectedValue, finalDist, oneThrow, SHONBEN_RATE, valueOf } from './odds';
import type { ChinchiroPersonality, LineKey } from './personalities';

interface Skill {
  /** 連打の速さの基準 [回/s]（人間の範囲：5〜9） */
  mash: number;
  /** 目が見えてから返すまでの反応時間 [s] */
  reaction: [number, number];
  /** この速さまでサイコロが落ち着いたら目を読む（小さいほど、止まりかけまで待って正確に読む） */
  readSpeed: number;
  /** 返す判断：threat=見た目で／ev=損得で */
  flipMode: 'threat' | 'ev';
  /** 損得の見積もりのぶれ（枚） */
  evNoise: number;
  /** 返しの残り回数を、残りの局と釣り合うように温存する */
  budget: boolean;
  /** 型：得意な型に寄る割合 */
  habit: number;
  /** 型：やさしい=癖のみ／ふつう=相手の多い型を読む／つよい=読み筋の重み付け */
  stance: 'habit' | 'counter' | 'experts';
  /** 器と賭け金を状況で選ぶ */
  smart: boolean;
}

export const CHINCHIRO_SKILLS: Record<DifficultyId, Skill> = {
  easy: { mash: 5.6, reaction: [0.45, 0.8], readSpeed: 3.2, flipMode: 'threat', evNoise: 0, budget: false, habit: 0.65, stance: 'habit', smart: false },
  normal: { mash: 7.0, reaction: [0.25, 0.45], readSpeed: 2.6, flipMode: 'ev', evNoise: 0.6, budget: false, habit: 0.3, stance: 'counter', smart: true },
  hard: { mash: 8.5, reaction: [0.12, 0.25], readSpeed: 1.0, flipMode: 'ev', evNoise: 0.15, budget: true, habit: 0.2, stance: 'experts', smart: true },
};

type Role = 'returner' | 'defender';
/** 自分の型 m が相手の型 h に対して：+1 勝ち／−1 負け／0 五分 */
function duel(role: Role, m: Stance, h: Stance): number {
  if (role === 'returner') return h === (m + 1) % 3 ? 1 : h === m ? -1 : 0;
  return m === h ? 1 : m === (h + 1) % 3 ? -1 : 0;
}
/** 相手の型 h に勝つ自分の型 */
function beat(role: Role, h: Stance): Stance {
  return (role === 'returner' ? (h + 2) % 3 : h) as Stance;
}
const otherRole = (r: Role): Role => (r === 'returner' ? 'defender' : 'returner');

/**
 * 読み筋の初期の重み。人は「よく出す型をまた出す」「こちらの癖に勝つ型を出す」ことが多いので、
 * 1試合の少ない押さえ込みでも効くように、その2つを少し重くしておく
 */
function makeExperts(): ExpertMix {
  const m = new ExpertMix(6, 0.7);
  [0.8, 0.5, 1.3, 1.0, 1.0, 1.4].forEach((w, i) => (m.weights[i] = w));
  return m;
}

export class ChinchiroCpu implements Controller {
  private submitFn: ((a: ActionInput) => void) | null = null;
  private rng: RngHolder;
  private actAt: number | null = null;
  private actKey = '';
  private flipSeenAt: number | null = null;
  private flipDoneKey = '';
  private greeted = false;
  readonly skill: Skill;
  /** 相手の型の記録（相手の役割ごと。新しいものほど重い） */
  private oppFreq: Record<Role, number[]> = { returner: [1, 1, 1], defender: [1, 1, 1] };
  private oppLast: Record<Role, Stance | null> = { returner: null, defender: null };
  private oppSeen: Record<Role, number> = { returner: 0, defender: 0 };
  private oppRaw: Record<Role, number[]> = { returner: [0, 0, 0], defender: [0, 0, 0] };
  private myLast: Record<Role, Stance | null> = { returner: null, defender: null };
  private myFreq: Record<Role, number[]> = { returner: [0, 0, 0], defender: [0, 0, 0] };
  private experts: Record<Role, ExpertMix> = { returner: makeExperts(), defender: makeExperts() };
  /** 相手の連打の速さ、返しを宣言する頻度 */
  readonly oppMash = new RunningStat();
  readonly oppFlips = Rate.prior(0.3, 4);
  private oppWindowSeen = '';
  private stanceChosen = '';
  onSpeak: ((text: string, key: LineKey) => void) | null = null;

  constructor(
    readonly seat: Seat,
    readonly p: ChinchiroPersonality,
    seed: number,
    readonly difficulty: DifficultyId = 'normal',
  ) {
    this.rng = { rng: seed | 0 };
    this.skill = CHINCHIRO_SKILLS[difficulty];
  }

  /** 同じ相手との再戦で、前の試合で覚えたことを引き継ぐ（やさしいは覚えない） */
  inherit(prev: ChinchiroCpu): void {
    if (this.difficulty === 'easy') return;
    this.oppFreq = structuredClone(prev.oppFreq);
    this.oppLast = { ...prev.oppLast };
    this.oppSeen = { ...prev.oppSeen };
    this.oppRaw = structuredClone(prev.oppRaw);
    this.myLast = { ...prev.myLast };
    this.myFreq = structuredClone(prev.myFreq);
    for (const r of ['returner', 'defender'] as Role[]) this.experts[r].weights.splice(0, 6, ...prev.experts[r].weights);
    Object.assign(this.oppMash, prev.oppMash);
    this.oppFlips.hits = prev.oppFlips.hits;
    this.oppFlips.total = prev.oppFlips.total;
  }

  connect(submit: (a: ActionInput) => void): void {
    this.submitFn = submit;
  }

  private send(a: ActionInput): void {
    this.submitFn?.(a);
  }

  private say(key: LineKey, chance = 1): void {
    if (rand(this.rng) > chance) return;
    const list = this.p.lines[key];
    this.onSpeak?.(list[Math.floor(rand(this.rng) * list.length)], key);
  }

  get mashRate(): number {
    return Math.max(4, this.skill.mash + this.p.mashOffset);
  }

  update(v: ChinchiroView, events: readonly GameEvent[]): void {
    if (!this.greeted) {
      this.greeted = true;
      this.say('greet');
    }
    this.react(v, events);
    this.watchOpponent(v);
    if (v.phase === 'matchEnd') return;
    const L = v.legal;
    if (L.stake) this.later(v, `stake:${v.round}`, () => this.send({ type: 'stake', amount: this.chooseStake(v) }), 0.6);
    if (L.throw) this.later(v, `throw:${v.round}:${v.roller}:${v.attempts}:${v.tick + v.phaseTicks}`, () => this.doThrow(v), 0.7);
    if (L.flip || L.okan) this.considerFlip(v);
    if (L.stance) this.chooseStance(v);
    if (L.mash && rand(this.rng) < (this.mashRate / v.tickRate) * randRange(this.rng, 0.75, 1.25)) this.send({ type: 'mash' });
  }

  private later(v: ChinchiroView, key: string, fn: () => void, scale: number): void {
    if (this.actKey !== key) {
      this.actKey = key;
      this.actAt = v.tick + Math.round(randRange(this.rng, this.p.think[0], this.p.think[1]) * scale * v.tickRate);
    }
    if (this.actAt !== null && v.tick >= this.actAt) {
      this.actAt = null;
      fn();
    }
  }

  /** 相手が返せる場面で、返してこなかったことを数える */
  private watchOpponent(v: ChinchiroView): void {
    if (v.phase !== 'rolling' || v.roller !== this.seat) return;
    const key = `${v.round}:${v.attempts}`;
    if (this.oppWindowSeen === key) return;
    if (v.opp.flips > 0 && v.opp.gikkuri === 0 && !v.flipLocked && v.flipWindowTicks === 0) {
      this.oppWindowSeen = key;
      this.oppFlips.add(false);
    }
  }

  // ───────── 賭け金・器 ─────────
  private chooseStake(v: ChinchiroView): number {
    const r = this.rng;
    const lead = v.me.coins - v.opp.coins;
    const roundsLeft = v.rounds - v.round;
    let idx: number;
    if (this.skill.smart && roundsLeft <= 3) idx = lead > 4 ? 0 : lead < -4 ? 2 : randInt(r, 0, 2);
    else idx = rand(r) < this.p.stakeAggro ? 2 : rand(r) < 0.5 ? 1 : 0;
    if (lead < -6) idx = 2;
    this.say('stake', 0.4);
    return v.stakes[idx];
  }

  private doThrow(v: ChinchiroView): void {
    const r = this.rng;
    const w = { ...this.p.vesselPref };
    const oppCanFlip = v.opp.flips > 0 && v.opp.gikkuri === 0;
    if (this.skill.smart) {
      // 器ごとの損：外に出る損 と 返される損（相手がどれだけ返す人か、最後の1回か）を比べる
      const lastTry = v.attempts >= 2;
      const flipThreat = oppCanFlip ? Math.min(1, this.oppFlips.value / 0.3) * 0.3 * v.stake * (lastTry ? 1.6 : 0.8) : 0;
      const reach: Record<VesselKind, number> = { chawan: 0.25, donburi: 0.7, nabe: 1 };
      const cost = (k: VesselKind) => SHONBEN_RATE[k] * v.stake * 1.5 + flipThreat * reach[k];
      const noise = this.difficulty === 'hard' ? 0.08 : 0.35;
      let best: VesselKind = 'donburi';
      let bestCost = Infinity;
      for (const k of ['chawan', 'donburi', 'nabe'] as VesselKind[]) {
        const c = cost(k) + randRange(r, 0, noise * v.stake) - this.p.vesselPref[k] * 0.1;
        if (c < bestCost) {
          bestCost = c;
          best = k;
        }
      }
      this.say('throw', 0.25);
      this.send({ type: 'throw', vessel: best });
      return;
    } else if (oppCanFlip) w.chawan += 0.2;
    const total = w.chawan + w.donburi + w.nabe;
    let x = rand(r) * total;
    let vessel: VesselKind = 'nabe';
    for (const k of ['chawan', 'donburi', 'nabe'] as VesselKind[]) {
      x -= w[k];
      if (x <= 0) {
        vessel = k;
        break;
      }
    }
    this.say('throw', 0.25);
    this.send({ type: 'throw', vessel });
  }

  // ───────── ちゃぶ台返し ─────────
  /** いま見えている役（外に出たサイコロがあればションベン） */
  private visibleYaku(v: ChinchiroView): Yaku {
    const spec = v.vessels[v.vessel];
    const outer = spec.radius + Math.sin(spec.flare) * spec.height + 0.1;
    const out = v.dice.some((d) => Math.hypot(d.p[0], d.p[2]) > outer || d.p[1] < -1);
    return out ? specialYaku('shonben', v.diceFaces) : evalFaces(v.diceFaces);
  }

  private considerFlip(v: ChinchiroView): void {
    const key = `${v.round}:${v.roller}:${v.attempts}`;
    if (this.flipDoneKey === key) return;
    const readable = v.diceSpeed.length === v.diceCount && v.diceSpeed.every((s) => s < this.skill.readSpeed);
    // 受付が終わりそうなら、見えているもので決める（反応が速いほどぎりぎりまで粘れる）
    const ending = v.flipWindowTicks < Math.round((this.skill.reaction[1] + 0.05) * v.tickRate);
    if (!readable && !ending) {
      this.flipSeenAt = null;
      return;
    }
    if (this.flipSeenAt === null) this.flipSeenAt = v.tick + Math.round(randRange(this.rng, this.skill.reaction[0], this.skill.reaction[1]) * v.tickRate);
    if (v.tick < this.flipSeenAt && !ending) return;
    this.flipDoneKey = key;
    const want = this.skill.flipMode === 'ev' ? this.flipGain(v) > 0 : rand(this.rng) < this.threat(v) * this.p.flipAggro;
    if (!want) return;
    if (v.legal.okan) {
      // おかんに見つかるだけなので、つよいはやらない
      if (this.difficulty !== 'hard' && rand(this.rng) < this.p.okanRisk) this.send({ type: 'flip' });
      return;
    }
    this.say('flip', 0.8);
    this.send({ type: 'flip' });
  }

  /** やさしい：見えている目がどれだけまずいか（0〜1） */
  private threat(v: ChinchiroView): number {
    const y = this.visibleYaku(v);
    if (y.rank <= 5) return 0;
    const mine = v.results[this.seat];
    if (mine) return y.rank <= mine.rank ? 0 : y.rank >= 70 ? 1 : 0.85;
    if (y.rank >= 80) return 1;
    if (y.rank >= 70) return 0.9;
    if (y.kind === 'me') return y.n >= 5 ? 0.55 : y.n >= 4 ? 0.3 : 0.1;
    return 0;
  }

  /** 押さえ込みの見込み：成功・失敗・半返しの確率 */
  private struggleOdds(): { ok: number; fail: number; half: number } {
    const opp = this.oppMash.n > 0 ? Math.max(3, this.oppMash.mean) : 7;
    const r0 = this.mashRate / (this.mashRate + opp);
    const ok = Math.min(0.85, Math.max(0.1, 0.5 + (r0 - 0.5) * 2.5)) * 0.75;
    const half = 0.2;
    return { ok, fail: Math.max(0, 1 - ok - half), half };
  }

  /** ふつう・つよい：返したときに得をする枚数（0より大きければ返す） */
  private flipGain(v: ChinchiroView): number {
    const y = this.visibleYaku(v);
    const mine = v.results[this.seat];
    const stake = v.stake;
    const myVessel: VesselKind = this.p.vesselPref.nabe > this.p.vesselPref.chawan ? 'nabe' : 'donburi';
    const keep = valueOf(y, mine, stake, myVessel);
    // 返された回は使ったことになる：残りの回数で振り直し
    const left = 3 - v.attempts;
    // おとんがいる局は、返すと局ごとやり直し（自分の結果も消える）
    const oton = v.visitor?.kind === 'oton';
    const after = oton ? (mine ? 0 : expectedValue(finalDist(3, v.vessel), null, stake, myVessel)) : expectedValue(finalDist(left, v.vessel), mine, stake, myVessel);
    // 半返し：サイコロがもう一度跳ねる（だいたい1回振り直したのと同じ）
    const rejig = expectedValue(
      oneThrow(v.vessel).map((o) => (o.y.kind === 'menashi' ? { ...o, y: menashiFinal() } : o)),
      mine,
      stake,
      myVessel,
    );
    const s = this.struggleOdds();
    // ばあちゃんがいると、片付け代に加えて叱られ代
    const fee = Math.min(v.visitor?.kind === 'baachan' ? 2 : 1, v.me.coins);
    const flipEv = s.ok * (after - fee) + s.half * (0.5 * keep + 0.5 * rejig) + s.fail * (keep - 0.4 * stake);
    let margin = 0.15;
    if (this.skill.budget) {
      // 返しは貴重。残り局数のわりに残りが少ないほど、ここ一番まで取っておく
      const oppTurnsLeft = Math.max(1, (v.rounds - v.round) * 1.3 + 1);
      const scarcity = Math.max(0, 1 - (v.me.flips * 3) / oppTurnsLeft);
      margin += stake * 0.35 * scarcity;
      // 終盤に余らせても意味がない。残りの機会より返しが多ければ、積極的に使う
      if (v.me.flips * 1.5 >= oppTurnsLeft) margin -= stake * 0.3;
    }
    const noise = this.skill.evNoise > 0 ? randRange(this.rng, -this.skill.evNoise, this.skill.evNoise) : 0;
    return (flipEv - keep) * (0.6 + 0.6 * this.p.flipAggro) - margin + noise;
  }

  // ───────── 押さえ込みの型 ─────────
  private chooseStance(v: ChinchiroView): void {
    const st = v.struggle!;
    const key = `${v.round}:${v.attempts}:${st.returner}:${v.tick + st.ticks}`;
    if (this.stanceChosen === key) return;
    this.later(
      v,
      `stance:${key}`,
      () => {
        this.stanceChosen = key;
        const role: Role = st.returner === this.seat ? 'returner' : 'defender';
        const s = this.pickStance(role);
        this.myLast[role] = s;
        this.myFreq[role][s] += 1;
        this.send({ type: 'stance', stance: s });
      },
      0.3,
    );
  }

  /** 読み筋ごとの推し手 */
  private recommendations(role: Role): Stance[] {
    const hr = otherRole(role);
    const freq = this.oppFreq[hr];
    const mostOpp = freq.indexOf(Math.max(...freq)) as Stance;
    const lastOpp = this.oppLast[hr] ?? mostOpp;
    const habit = this.p.habit[role];
    // 相手は「こちらの前回の型」を読んで、それに勝つ型を出してくる、と読む
    const myLast = this.myLast[role] ?? habit;
    const oppCountersMyLast = beat(hr, myLast);
    const myMost = this.myFreq[role].indexOf(Math.max(...this.myFreq[role])) as Stance;
    const oppCountersMyMost = beat(hr, myMost);
    return [
      habit as Stance,
      randInt(this.rng, 0, 2) as Stance,
      beat(role, mostOpp),
      beat(role, lastOpp),
      beat(role, oppCountersMyLast),
      beat(role, oppCountersMyMost),
    ];
  }

  private pickStance(role: Role): Stance {
    const r = this.rng;
    const S = this.skill;
    const habit = this.p.habit[role] as Stance;
    if (S.stance === 'habit') return rand(r) < S.habit ? habit : (randInt(r, 0, 2) as Stance);
    const recs = this.recommendations(role);
    if (S.stance === 'counter') {
      if (rand(r) < S.habit) return habit;
      return rand(r) < 0.6 ? recs[2] : (randInt(r, 0, 2) as Stance);
    }
    // つよい：手がかりが少ないうちは読まれないよう完全にでたらめに出し、
    // 相手の型を見るほど、当たっている読み筋に寄せていく（それでも1割はでたらめ）
    const hr = otherRole(role);
    const seen = this.oppSeen[hr] + this.oppSeen[role] * 0.5;
    // 同じ型が続いている（癖がはっきりしている）なら、すぐ読みに切り替える
    const raw = this.oppRaw[hr];
    const total = raw[0] + raw[1] + raw[2];
    const habitual = total >= 2 && Math.max(...raw) / total >= 0.75;
    const trust = habitual ? 0.9 : Math.min(0.9, seen * 0.22);
    if (rand(r) > trust) return randInt(r, 0, 2) as Stance;
    return recs[this.experts[role].pick(rand(r))];
  }

  private learnStances(o: { returner: Seat; stances: [Stance | null, Stance | null] }): void {
    const me = this.seat;
    const opp: Seat = me === 0 ? 1 : 0;
    const myRole: Role = o.returner === me ? 'returner' : 'defender';
    const hr = otherRole(myRole);
    const h = o.stances[opp];
    if (h === null) return;
    if (this.skill.stance === 'experts') {
      const recs = this.recommendations(myRole);
      this.experts[myRole].update(recs.map((m) => duel(myRole, m, h)));
    }
    // 新しい記録ほど重く（古い癖は薄れていく）
    const f = this.oppFreq[hr];
    for (let i = 0; i < 3; i++) f[i] *= 0.8;
    f[h] += 1;
    this.oppLast[hr] = h;
    this.oppSeen[hr] += 1;
    this.oppRaw[hr][h] += 1;
  }

  private react(v: ChinchiroView, events: readonly GameEvent[]): void {
    const me = this.seat;
    for (const e of events) {
      switch (e.type) {
        case 'flipCall':
          if (e.player !== me) this.oppFlips.add(true);
          break;
        case 'struggleEnd': {
          const o = e.outcome;
          const opp: Seat = me === 0 ? 1 : 0;
          this.learnStances(o);
          this.oppMash.add(o.taps[opp] / 1.6);
          if (o.returner === me) this.say(o.result === 'flip' ? 'flipWin' : o.result === 'half' ? 'half' : 'flipLose', 0.9);
          else this.say(o.result === 'flip' ? 'gotFlipped' : o.result === 'half' ? 'half' : 'pressWin', 0.9);
          break;
        }
        case 'okan':
          this.say(e.player === me ? 'okanSelf' : 'okanOpp');
          break;
        case 'gikkuri':
          if (e.player === me) this.say('gikkuri');
          break;
        case 'pinpon':
          this.say('pinpon', 0.6);
          break;
        case 'kabedon':
          this.say('kabedon', 0.6);
          break;
        case 'catWake':
          this.say('catWake', 0.7);
          break;
        case 'mikanFace':
          if (e.player === me) this.say('mikanFace');
          break;
        case 'settled':
          if (e.player === me) {
            if (e.yaku.rank >= 70) this.say('good');
            else if (e.yaku.rank <= 3) this.say('bad');
          }
          break;
        case 'judge':
          if (e.result.winner === me) this.say('win', 0.5);
          else if (e.result.winner !== null) this.say('lose', 0.5);
          break;
        case 'matchEnd':
          if (e.winner === me) this.say('matchWin');
          else if (e.winner !== 'draw') this.say('matchLose');
          break;
      }
    }
    void v;
  }
}
