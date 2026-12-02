// 席ごとのビュー。相手の札は裏（傷）しか見えない。
import { rankOf, suitOf } from './cards';
import { legalActions, other } from './rules';
import { JOKER, type GameState, type Seat, type TrumpView } from './types';

const copyMarks = (s: GameState, id: number) => s.marks[id].map((m) => ({ ...m }));

export function viewFor(s: GameState, seat: Seat): TrumpView {
  const me = s.players[seat];
  const op = s.players[other(seat)];
  return {
    seat,
    tick: s.tick,
    tickRate: s.config.tickRate,
    phase: s.phase,
    phaseTicks: s.phaseTicks,
    gameNo: s.gameNo,
    games: s.config.games,
    toAct: s.toAct,
    turnTicks: s.turnTicks,
    timed: s.config.timed,
    turnTicksMax: Math.round(s.config.drawSeconds * s.config.tickRate),
    stake: s.stake,
    maxStake: s.config.maxStake,
    raisedThisTurn: s.raisedThisTurn,
    hover: s.hover,
    me: {
      coins: me.coins,
      hand: me.hand.map((id) => ({ id, rank: rankOf(id), suit: suitOf(id), joker: id === JOKER, marks: copyMarks(s, id) })),
      popped: me.popped,
      shuffling: me.shuffling,
      folds: me.folds,
      stains: me.stains,
      busy: me.busy,
    },
    opp: {
      coins: op.coins,
      hand: op.hand.map((id) => ({ marks: copyMarks(s, id) })),
      popped: op.popped,
      shuffling: op.shuffling,
      folds: op.folds,
      stains: op.stains,
      busy: op.busy,
    },
    discards: s.discards.map(rankOf),
    lastResult: s.lastResult,
    results: s.results,
    matchWinner: s.matchWinner,
    legal: legalActions(s, seat),
  };
}
