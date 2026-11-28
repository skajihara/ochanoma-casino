// チンチロのCPU。ChinchiroView（自分の席から見えるもの）だけで判断する。
// 転がっているサイコロの「止まりそうな目」を読んで、ちゃぶ台を返すか決める。

import { rand, randInt, randRange, type RngHolder } from '@ochanoma/kit/rng';
import type { Controller } from '../core/module';
import type { VesselKind } from '../core/config';
import type { ActionInput, ChinchiroView, GameEvent, Seat, Stance } from '../core/types';
import { evalFaces } from '../core/yaku';
import type { ChinchiroPersonality, LineKey } from './personalities';

export class ChinchiroCpu implements Controller {
  private submitFn: ((a: ActionInput) => void) | null = null;
  private rng: RngHolder;
  private actAt: number | null = null;
  private actKey = '';
  private flipSeenAt: number | null = null;
  private flipDoneKey = '';
  /** 相手が過去に出した型（返す側として／押さえる側として） */
  private oppHistory: { asReturner: number[]; asDefender: number[] } = { asReturner: [0, 0, 0], asDefender: [0, 0, 0] };
  private greeted = false;
  onSpeak: ((text: string, key: LineKey) => void) | null = null;

  constructor(
    readonly seat: Seat,
    readonly p: ChinchiroPersonality,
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

  private say(key: LineKey, chance = 1): void {
    if (rand(this.rng) > chance) return;
    const list = this.p.lines[key];
    this.onSpeak?.(list[Math.floor(rand(this.rng) * list.length)], key);
  }

  update(v: ChinchiroView, events: readonly GameEvent[]): void {
    if (!this.greeted) {
      this.greeted = true;
      this.say('greet');
    }
    this.react(v, events);
    if (v.phase === 'matchEnd') return;
    const L = v.legal;
    if (L.stake) this.later(v, `stake:${v.round}`, () => this.send({ type: 'stake', amount: this.chooseStake(v) }), 0.6);
    if (L.throw) this.later(v, `throw:${v.round}:${v.roller}:${v.attempts}:${v.tick + v.phaseTicks}`, () => this.doThrow(v), 0.7);
    if (L.flip || L.okan) this.considerFlip(v);
    if (L.stance) this.chooseStance(v);
    if (L.mash && rand(this.rng) < this.p.mashRate / v.tickRate * randRange(this.rng, 0.7, 1.3)) this.send({ type: 'mash' });
  }

  /** 少し考えてから実行する */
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

  private chooseStake(v: ChinchiroView): number {
    const behind = v.opp.coins - v.me.coins;
    let idx = rand(this.rng) < this.p.stakeAggro ? 2 : rand(this.rng) < 0.5 ? 1 : 0;
    if (behind > 5) idx = 2;
    const amount = v.stakes[idx];
    this.say('stake', 0.4);
    return amount;
  }

  private doThrow(v: ChinchiroView): void {
    const oppCanFlip = v.opp.flips > 0 && v.opp.gikkuri === 0;
    const w = { ...this.p.vesselPref };
    // 相手がまだ返せるなら、返しにくい小さい器に寄せる
    if (oppCanFlip) w.chawan += 0.25;
    else {
      w.nabe += 0.4;
      w.chawan *= 0.3;
    }
    const total = w.chawan + w.donburi + w.nabe;
    let r = rand(this.rng) * total;
    let vessel: VesselKind = 'nabe';
    for (const k of ['chawan', 'donburi', 'nabe'] as VesselKind[]) {
      r -= w[k];
      if (r <= 0) {
        vessel = k;
        break;
      }
    }
    this.say('throw', 0.25);
    this.send({ type: 'throw', vessel });
  }

  /** 相手のサイコロが止まりかけたときの目を読んで、返すか決める */
  private considerFlip(v: ChinchiroView): void {
    const key = `${v.round}:${v.roller}:${v.attempts}`;
    if (this.flipDoneKey === key) return;
    const readable = v.diceSpeed.length === 3 && v.diceSpeed.every((s) => s < 3.2);
    const ending = v.flipWindowTicks < Math.round(0.18 * v.tickRate);
    if (!readable && !ending) {
      this.flipSeenAt = null;
      return;
    }
    if (this.flipSeenAt === null) this.flipSeenAt = v.tick + Math.round(randRange(this.rng, this.p.reaction[0], this.p.reaction[1]) * v.tickRate);
    if (v.tick < this.flipSeenAt && !ending) return;
    this.flipDoneKey = key;
    const threat = this.threat(v);
    let want = threat * this.p.flipAggro;
    // 返しは貴重。残りが少ないほど慎重に
    if (v.me.flips === 1) want *= 0.75;
    if (rand(this.rng) >= want) return;
    if (v.legal.okan) {
      if (threat > 0.8 && rand(this.rng) < this.p.okanRisk) this.send({ type: 'flip' });
      return;
    }
    this.say('flip', 0.8);
    this.send({ type: 'flip' });
  }

  /** 今見えている目が、自分にとってどれだけまずいか（0〜1） */
  private threat(v: ChinchiroView): number {
    const y = evalFaces(v.diceFaces);
    if (y.kind === 'hifumi') return 0;
    const mine = v.results[this.seat];
    if (mine) {
      // もう自分は振り終わっている：相手が自分を上回りそうなら返す
      if (y.rank <= mine.rank) return 0;
      return y.rank >= 70 ? 1 : 0.85;
    }
    // これから自分が振る：強い目は返したい
    if (y.rank >= 80) return 1;
    if (y.rank >= 70) return 0.9;
    if (y.kind === 'me') return y.n >= 5 ? 0.55 : y.n >= 4 ? 0.3 : 0.1;
    return 0;
  }

  private chooseStance(v: ChinchiroView): void {
    const st = v.struggle!;
    const key = `stance:${v.tick - (st.ticksMax - st.ticks)}`;
    this.later(v, key, () => {
      const amReturner = st.returner === this.seat;
      const hist = amReturner ? this.oppHistory.asDefender : this.oppHistory.asReturner;
      let s: Stance = randInt(this.rng, 0, 2) as Stance;
      const total = hist[0] + hist[1] + hist[2];
      if (total > 0 && rand(this.rng) < this.p.read) {
        const fav = hist.indexOf(Math.max(...hist)) as Stance;
        // 返す側：相手の得意な守りに対して読み勝つ型／押さえる側：相手の得意な返し方を封じる型
        s = (amReturner ? (fav + 2) % 3 : fav) as Stance;
      }
      this.send({ type: 'stance', stance: s });
    }, 0.25);
  }

  private react(v: ChinchiroView, events: readonly GameEvent[]): void {
    const me = this.seat;
    for (const e of events) {
      switch (e.type) {
        case 'struggleEnd': {
          const o = e.outcome;
          const opp: Seat = me === 0 ? 1 : 0;
          const os = o.stances[opp];
          if (os !== null) (o.returner === opp ? this.oppHistory.asReturner : this.oppHistory.asDefender)[os] += 1;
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
