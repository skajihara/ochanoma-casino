// 札と地元ルールの定義、出せるかどうかの判定。

import { JOKER, type CardId, type Field, type RuleId } from './types';

export const rankOf = (id: CardId): number => (id === JOKER ? 0 : (id % 13) + 1);
export const suitOf = (id: CardId): number => (id === JOKER ? -1 : Math.floor(id / 13));
export const SUITS = ['♠', '♥', '♦', '♣'];
export const RANK_LABEL = ['JK', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const SPADE3: CardId = 2;

/** ふつうの強さ（3が一番弱く、2が一番強い）。ジョーカーは別扱い */
export function power(rank: number): number {
  if (rank === 0) return 13;
  return rank >= 3 ? rank - 3 : rank + 10;
}

export interface RuleInfo {
  id: RuleId;
  name: string;
  /** 宣言できる出し方 */
  when: string;
  /** 効き目 */
  does: string;
  /** よく聞く言い方 */
  claim: string;
}

export const RULES: RuleInfo[] = [
  { id: 'eight', name: '8切り', when: '8を出したとき', does: '場が流れて、もう一度自分から出せる', claim: 'うちの地元じゃ8切りやから' },
  { id: 'jback', name: '11バック', when: 'Jを出したとき', does: '場が流れるまで、強さが逆になる', claim: 'Jバックやろ、普通' },
  { id: 'five', name: '5スキップ', when: '5を出したとき', does: '相手の番を飛ばして、続けて出せる', claim: '5スキって知らん？' },
  { id: 'seven', name: '7渡し', when: '7を出したとき', does: '出した枚数だけ、いらない札を相手に渡す', claim: '7渡しな。はい、これあげる' },
  { id: 'ten', name: '10捨て', when: '10を出したとき', does: '出した枚数だけ、いらない札を捨てる', claim: '10捨てで、これ捨てるわ' },
  { id: 'sandstorm', name: '砂嵐', when: '3を3枚出したとき', does: 'どんな3枚出しにも勝ち、場が流れる', claim: '砂嵐！3が3枚は最強やろ' },
  { id: 'ambulance', name: '救急車', when: '9を2枚出したとき', does: 'どんな2枚出しにも勝ち、場が流れる（きゅうきゅう）', claim: '救急車！99は最強' },
  { id: 'spade3', name: 'スペ3返し', when: 'ジョーカー1枚に♠3を出したとき', does: 'ジョーカーに勝ち、場が流れる', claim: 'スペ3返し、常識やで' },
  { id: 'rev3', name: '3枚革命', when: '同じ数字を3枚出したとき', does: '革命が起きる（4枚でなくても）', claim: 'うちは3枚で革命やねん' },
];
export const RULE: Record<RuleId, RuleInfo> = Object.fromEntries(RULES.map((r) => [r.id, r])) as Record<RuleId, RuleInfo>;
export const RULE_IDS = RULES.map((r) => r.id);

/** 出し方の形。同じ数字だけ（ジョーカーは何にでもなる）。ばらばらなら null */
export function shapeOf(cards: CardId[]): { rank: number; count: number } | null {
  if (cards.length === 0 || cards.length > 4) return null;
  const ranks = new Set(cards.filter((c) => c !== JOKER).map(rankOf));
  if (ranks.size > 1) return null;
  const rank = ranks.size === 1 ? [...ranks][0] : 0;
  return { rank, count: cards.length };
}

/** その出し方で宣言できる地元ルールか */
export function triggers(rule: RuleId, cards: CardId[], field: Field | null): boolean {
  const s = shapeOf(cards);
  if (!s) return false;
  switch (rule) {
    case 'eight':
      return s.rank === 8;
    case 'jback':
      return s.rank === 11;
    case 'five':
      return s.rank === 5;
    case 'seven':
      return s.rank === 7;
    case 'ten':
      return s.rank === 10;
    case 'sandstorm':
      return s.rank === 3 && s.count === 3;
    case 'ambulance':
      return s.rank === 9 && s.count === 2;
    case 'spade3':
      return cards.length === 1 && cards[0] === SPADE3 && !!field && field.count === 1 && field.rank === 0;
    case 'rev3':
      return s.count === 3 && s.rank !== 0;
  }
}

/** 地元ルールなしで、場に出せるか */
export function beatsPlain(cards: CardId[], field: Field | null, reversed: boolean): boolean {
  const s = shapeOf(cards);
  if (!s) return false;
  if (!field) return true;
  if (s.count !== field.count) return false;
  // ジョーカー1枚はいつでも一番強い
  if (field.count === 1 && field.rank === 0) return false;
  if (s.count === 1 && s.rank === 0) return true;
  const a = power(s.rank);
  const b = power(field.rank);
  return reversed ? a < b : a > b;
}

/** 地元ルールを使えば出せるか（砂嵐・救急車・スペ3返しは強さを無視して出せる） */
export function beatsWithRule(rule: RuleId, cards: CardId[], field: Field | null): boolean {
  if (!field) return false;
  const s = shapeOf(cards);
  if (!s || s.count !== field.count) return false;
  if (rule === 'sandstorm') return s.rank === 3 && s.count === 3;
  if (rule === 'ambulance') return s.rank === 9 && s.count === 2;
  if (rule === 'spade3') return triggers('spade3', cards, field);
  return false;
}

/** いまの強さの向きで、弱い順に並べる（ジョーカーは最後） */
export function sortHand(hand: CardId[], reversed: boolean): CardId[] {
  return [...hand].sort((a, b) => {
    if (a === JOKER) return 1;
    if (b === JOKER) return -1;
    const d = power(rankOf(a)) - power(rankOf(b));
    return (reversed ? -d : d) || suitOf(a) - suitOf(b);
  });
}
