// CPU。見られるのは自分の席のビュー（相手の手は枚数だけ、相手の地元ルールは見せたものだけ）。
//
// 宣言：持っているルールは、効き目が得なら使う。持っていないルールも、相手の突っ込み癖を見てハッタリで言い張る。
// 突っ込み：「そのルールは自分が持っている」「同じ勝負で2回目」なら確実に嘘。
// それ以外は、相手がそれを持っている見込みと、相手の嘘の多さから、突っ込んだときの損得で決める。

import { Rate, type DifficultyId } from '@ochanoma/kit/difficulty';
import { rand, type RngHolder } from '@ochanoma/kit/rng';
import { rankOf, RULE_IDS } from '../core/cards';
import type { Controller } from '../core/module';
import { JOKER, type ActionInput, type CardId, type DaifugoView, type GameEvent, type RuleId, type Seat } from '../core/types';
import type { LineKey, Personality } from './personalities';
import { basicChoice, legalMoves, strength, triggered, type Move } from './play';

export interface DaifugoSkill {
  /** 確実な嘘（自分が持っているルール・2回目）に気づく確率 */
  notice: number;
  /** 損得で突っ込むか（false ならキャラの癖まかせ） */
  reasonDoubt: boolean;
  /** 相手の嘘の多さを覚えるか */
  learn: boolean;
  /** ハッタリを損得で打つか */
  reasonBluff: boolean;
  /** 強い札を温存する度合い */
  save: number;
  /** 打ち方のうっかり */
  mistake: number;
}

export const DAIFUGO_SKILLS: Record<DifficultyId, DaifugoSkill> = {
  easy: { notice: 0.55, reasonDoubt: false, learn: false, reasonBluff: false, save: 1, mistake: 0.2 },
  normal: { notice: 0.95, reasonDoubt: true, learn: true, reasonBluff: false, save: 3, mistake: 0.05 },
  hard: { notice: 1, reasonDoubt: true, learn: true, reasonBluff: true, save: 4, mistake: 0 },
};

export interface DaifugoModel {
  /** 相手が宣言したとき、それが嘘だった割合（突っ込んで分かった分） */
  lies: Rate;
  /** こちらの宣言に相手が突っ込んだ割合 */
  doubts: Rate;
}

const newModel = (weight: number): DaifugoModel => ({ lies: Rate.prior(0.15, weight), doubts: Rate.prior(0.4, 4) });

/** 効き目の大きさ（札何枚ぶん得か、くらいの目安） */
function effectGain(rule: RuleId, cards: CardId[], v: DaifugoView): number {
  const n = cards.length;
  const rev = v.revolution !== v.jback;
  const hand = v.me.hand.filter((c) => !cards.includes(c));
  const avg = hand.length ? hand.reduce((a, c) => a + (c === JOKER ? 12 : strength(rankOf(c), rev)), 0) / hand.length : 6;
  switch (rule) {
    case 'eight':
    case 'five':
      return 1.2;
    case 'sandstorm':
    case 'ambulance':
    case 'spade3':
      return 2;
    case 'seven':
    case 'ten':
      return n * 0.9;
    case 'jback':
      // 弱い札が多いなら得
      return (6 - avg) * 0.35;
    case 'rev3':
      return (6 - avg) * 0.6;
  }
}

const PENALTY = 2.6;

export class DaifugoCpu implements Controller {
  private submit: (a: ActionInput) => void = () => {};
  private rng: RngHolder;
  readonly skill: DaifugoSkill;
  model: DaifugoModel;
  onSpeak?: (text: string, key: LineKey) => void;

  private key = '';
  private due = -1;
  private planned: ActionInput | null = null;
  private oppDeclared = new Map<RuleId, number>();
  private myDeclared = new Set<RuleId>();
  private greeted = false;

  constructor(
    readonly seat: Seat,
    readonly personality: Personality,
    seed: number,
    readonly difficulty: DifficultyId = 'normal',
  ) {
    this.rng = { rng: seed | 0 };
    this.skill = DAIFUGO_SKILLS[difficulty];
    // ふつうは相手の嘘の多さをゆっくり覚え、つよいはすぐ覚える
    this.model = newModel(difficulty === 'hard' ? 4 : 14);
  }

  inherit(prev: DaifugoCpu | null): this {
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
    const l = this.personality.lines[key];
    if (l.length) this.onSpeak?.(l[Math.floor(this.r() * l.length)], key);
  }

  update(v: DaifugoView, events: readonly GameEvent[]): void {
    if (!this.greeted) {
      this.greeted = true;
      this.say('greet');
    }
    for (const e of events) this.observe(v, e);
    const key = `${v.phase}:${v.toAct}:${v.gameNo}:${v.me.hand.length}:${v.opp.handCount}:${v.field?.cards.join(',') ?? '-'}:${v.pending?.rule ?? ''}`;
    if (key !== this.key) {
      this.key = key;
      this.planned = null;
      this.due = -1;
      if (v.canPlay) {
        this.planned = this.decidePlay(v);
        this.due = v.tick + Math.round((0.7 + this.r() * (this.difficulty === 'hard' ? 2.2 : 1.6)) * v.tickRate);
      } else if (v.canChallenge && v.pending) {
        this.planned = { type: 'challenge', doubt: this.decideDoubt(v) };
        this.due = v.tick + Math.round((0.6 + this.r() * 2) * v.tickRate);
      }
    }
    if (this.planned && v.tick >= this.due) {
      const a = this.planned;
      this.planned = null;
      if (a.type === 'challenge') {
        if (!v.canChallenge) return;
        this.say(a.doubt ? 'doubt' : 'accept', a.doubt ? 0.9 : 0.3);
      } else if (!v.canPlay) return;
      if (a.type === 'play' && a.rule) this.myDeclared.add(a.rule);
      if (a.type === 'pass') this.say('pass', 0.3);
      this.submit(a);
    }
  }

  private observe(v: DaifugoView, e: GameEvent): void {
    const me = this.seat;
    switch (e.type) {
      case 'gameStart':
        this.oppDeclared.clear();
        this.myDeclared.clear();
        return;
      case 'play':
        if (e.player !== me && e.rule) this.oppDeclared.set(e.rule, (this.oppDeclared.get(e.rule) ?? 0) + 1);
        if (e.player === me && e.rule) this.say('claim', 0.8);
        return;
      case 'challenge':
        if (e.player !== me && this.skill.learn) this.model.doubts.add(e.doubt);
        return;
      case 'reveal':
        if (e.by !== me) {
          if (this.skill.learn) this.model.lies.add(!e.truth);
          this.say(e.truth ? 'wrongDoubt' : 'rightDoubt', 0.9);
        } else this.say(e.truth ? 'proved' : 'caught', 0.95);
        return;
      case 'gameEnd':
        this.say(e.result.winner === me ? 'win' : 'lose', 0.7);
        return;
      case 'matchEnd':
        this.say(e.winner === me ? 'matchWin' : 'matchLose');
        return;
      default:
        return;
    }
  }

  // ───────── 出す ─────────
  private decidePlay(v: DaifugoView): ActionInput {
    const s = this.skill;
    const p = this.personality;
    const held = new Set(v.me.rules);
    const moves = legalMoves(v);
    // ルールが要る手：持っていれば使える。持っていなければハッタリ
    const allowRule = (r: RuleId) => held.has(r) || this.willBluff(r, v, null);
    let m: Move | null = basicChoice(v, moves, { allowRule, save: s.save, smart: this.difficulty === 'hard' });
    if (this.r() < s.mistake && moves.length) m = moves[Math.floor(this.r() * moves.length)];
    if (!m) return v.canPass ? { type: 'pass' } : { type: 'play', cards: [v.me.hand[0]], rule: null };
    // 宣言
    let rule: RuleId | null = m.needs;
    if (!rule) {
      const cands = triggered(m.cards, v).filter((r) => !this.myDeclared.has(r) && !v.opp.shown.includes(r));
      let best: { r: RuleId; g: number } | null = null;
      for (const r of cands) {
        const g = effectGain(r, m.cards, v);
        if (g <= 0.2) continue;
        if (held.has(r)) {
          if (this.r() < p.shy * 0.5) continue;
        } else if (!this.willBluff(r, v, m.cards)) continue;
        if (!best || g > best.g) best = { r, g };
      }
      rule = best?.r ?? null;
    }
    return { type: 'play', cards: m.cards, rule };
  }

  /** 相手がそのルールを持っている見込み（持っていれば、こちらの嘘は確実にばれる） */
  private oppHolds(r: RuleId, v: DaifugoView): number {
    if (v.opp.shown.includes(r)) return 1;
    const unknown = RULE_IDS.filter((x) => !v.me.rules.includes(x) && !v.me.shown.includes(x) && !v.opp.shown.includes(x));
    const left = Math.max(0, v.opp.shownMax - v.opp.shown.length);
    return unknown.length ? Math.min(1, left / unknown.length) : 0;
  }

  /** 持っていないルールを言い張るか */
  private willBluff(r: RuleId, v: DaifugoView, cards: CardId[] | null): boolean {
    if (this.myDeclared.has(r) || v.opp.shown.includes(r)) return false;
    const p = this.personality;
    const gain = cards ? effectGain(r, cards, v) : 2;
    if (this.skill.reasonBluff) {
      // ばれるのは「相手がそのルールを持っている」か「相手が突っ込んできた」とき
      const hold = this.oppHolds(r, v);
      const pd = this.model.doubts.value;
      const caught = hold + (1 - hold) * pd;
      const ev = (1 - caught) * gain - caught * PENALTY;
      return ev > 0 && this.r() < 0.5 + p.liar;
    }
    const base = this.difficulty === 'easy' ? p.liar * 0.8 : p.liar * 0.5;
    return gain > 1 && this.r() < base;
  }

  // ───────── 突っ込む ─────────
  /** 相手の宣言が本当である見込み */
  truthChance(v: DaifugoView): number {
    const r = v.pending!.rule;
    if (v.me.rules.includes(r) || v.me.shown.includes(r)) return 0;
    const unknown = RULE_IDS.filter((x) => !v.me.rules.includes(x) && !v.me.shown.includes(x) && !v.opp.shown.includes(x) && !this.myDeclared.has(x));
    if (!unknown.includes(r)) return 0;
    const declaredBefore = [...this.oppDeclared.keys()].filter((x) => x !== r).length;
    const left = Math.max(0.15, v.opp.shownMax - v.opp.shown.length - declaredBefore * 0.8);
    const hold = Math.min(1, left / Math.max(1, unknown.length));
    const lie = this.skill.learn ? this.model.lies.value : 0.15;
    // 相手が嘘をつくのは「持っていないとき」だけ。宣言された＝持っている or 嘘をついた
    return hold / (hold + (1 - hold) * lie * 1.4);
  }

  private decideDoubt(v: DaifugoView): boolean {
    const pend = v.pending!;
    const s = this.skill;
    const p = this.personality;
    const certainLie = v.me.rules.includes(pend.rule) || v.me.shown.includes(pend.rule) || this.myDeclared.has(pend.rule);
    // 同じ勝負で同じルールを2回（1つしかないので、2回目は確実に嘘）
    const twice = (this.oppDeclared.get(pend.rule) ?? 0) >= 2;
    if (certainLie || twice) return this.r() < s.notice;
    if (!s.reasonDoubt) return this.r() < p.doubter * 0.55;
    const t = this.truthChance(v);
    const gainIfLie = PENALTY + Math.max(0, effectGain(pend.rule, pend.cards, { ...v, me: { ...v.me, hand: [] } }));
    const ev = (1 - t) * gainIfLie - t * PENALTY;
    // つよい：相手の嘘の多さが分からないうちは、ときどき確かめに行く
    if (this.difficulty === 'hard' && this.model.lies.total < 9 && this.r() < 0.2) return true;
    // キャラの突っ込み癖を少し混ぜる
    return ev + (p.doubter - 0.5) * 0.8 + (this.r() - 0.5) * (this.difficulty === 'hard' ? 0.3 : 1) > 0;
  }
}

