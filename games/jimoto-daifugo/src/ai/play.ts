// 札の出し方（CPUと基準ボットで共通）。どの札をどう出すかの候補と、その良し悪し。

import { beatsPlain, beatsWithRule, power, rankOf, RULE_IDS, triggers } from '../core/cards';
import { JOKER, type CardId, type DaifugoView, type RuleId } from '../core/types';

export interface Move {
  cards: CardId[];
  /** ルールなしでは出せない（砂嵐・救急車・スペ3返し） */
  needs: RuleId | null;
}

/** いまの向きでの強さ（大きいほど強い）。ジョーカーは常に最強 */
export function strength(rank: number, rev: boolean): number {
  if (rank === 0) return 99;
  const p = power(rank);
  return rev ? 12 - p : p;
}

export function groups(hand: CardId[]): Map<number, CardId[]> {
  const g = new Map<number, CardId[]>();
  for (const c of hand) {
    if (c === JOKER) continue;
    const r = rankOf(c);
    g.set(r, [...(g.get(r) ?? []), c]);
  }
  return g;
}

/** 出せる手の候補（同じ数字のまとまり単位。ジョーカーで1枚足すのもあり） */
export function legalMoves(v: DaifugoView): Move[] {
  const rev = v.revolution !== v.jback;
  const hand = v.me.hand;
  const hasJoker = hand.includes(JOKER);
  const out: Move[] = [];
  const f = v.field;
  const counts = f ? [f.count] : [1, 2, 3, 4];
  for (const [, cs] of groups(hand)) {
    for (const n of counts) {
      const sets: CardId[][] = [];
      if (cs.length >= n) sets.push(cs.slice(0, n));
      else if (hasJoker && cs.length === n - 1) sets.push([...cs, JOKER]);
      for (const set of sets) {
        if (beatsPlain(set, f, rev)) out.push({ cards: set, needs: null });
        else
          for (const r of ['sandstorm', 'ambulance'] as RuleId[]) if (beatsWithRule(r, set, f)) out.push({ cards: set, needs: r });
      }
    }
  }
  if (hasJoker && (!f || f.count === 1) && beatsPlain([JOKER], f, rev)) out.push({ cards: [JOKER], needs: null });
  if (f && f.count === 1 && f.rank === 0 && hand.includes(2)) out.push({ cards: [2], needs: 'spade3' });
  return out;
}

/** その手を出したあとの手の「重さ」（小さいほど上がりやすい）。強い札を残すほど、まとまりが少ないほど良い */
export function handWeight(hand: CardId[], rev: boolean): number {
  let w = 0;
  for (const [r, cs] of groups(hand)) w += 1 + Math.max(0, 6 - strength(r, rev)) * 0.15 - (cs.length - 1) * 0.1;
  return w;
}

/** ふつうの打ち方：場が空なら弱いまとまりから、場があれば一番安く勝てる手。強い札は温存 */
export function basicChoice(v: DaifugoView, moves: Move[], opts: { allowRule: (r: RuleId) => boolean; save: number; smart?: boolean }): Move | null {
  const rev = v.revolution !== v.jback;
  const usable = moves.filter((m) => !m.needs || opts.allowRule(m.needs));
  if (!usable.length) return null;
  const left = v.me.hand.length;
  const scored = usable.map((m) => {
    const rank = m.cards.find((c) => c !== JOKER) !== undefined ? rankOf(m.cards.find((c) => c !== JOKER)!) : 0;
    const st = strength(rank, rev);
    const rest = v.me.hand.filter((c) => !m.cards.includes(c));
    let score = -handWeight(rest, rev) * 3 - st * 0.6;
    if (m.cards.includes(JOKER) && m.cards.length > 1) score -= 3; // ジョーカーを混ぜるのはもったいない
    if (!v.field) score += m.cards.length * 0.8; // 場が空なら、まとめて出す
    // 強い札は終盤まで取っておく（相手の手が少ないときは別）
    if (st >= 10 && left > 3 && v.opp.handCount > 3) score -= opts.save;
    // ばらすのはもったいない
    const g = groups(v.me.hand).get(rank);
    if (g && g.length > m.cards.length) score -= 1.5;
    if (rest.length === 0) score += 100;
    if (opts.smart) {
      const restGroups = groups(rest).size + (rest.includes(JOKER) ? 1 : 0);
      // 終盤：残りが1まとまりになるなら、強い方から出して場を取り、最後に弱い方で上がる
      if (!v.field && restGroups <= 1) score += st * 1.5;
      // 相手が残り少ないなら、出し惜しみしない
      if (v.opp.handCount <= 2) score += st * 0.8;
      // 場を流せる手（8切りなど）は、まとまりが多いうちに使うと得
      if (m.needs) score += 1;
    }
    return { m, score };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored[0].m;
}

/** その出し方で宣言できるルール */
export function triggered(cards: CardId[], v: DaifugoView): RuleId[] {
  return RULE_IDS.filter((r) => triggers(r, cards, v.field));
}
