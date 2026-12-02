// 真の状態から「その席のプレイヤーに見えているもの」だけを切り出す。
// 人間のUIもCPUも、将来の通信相手も、このビュー以外は受け取らない。
// 隠し情報（相手の札・落書きの中身）は、札が透けているとき／勝負の後にしか入らない。

import { sideSign } from './pendulum';
import { legalActions, other, exposure, pot } from './rules';
import type { GameState, Glyph, PlayerView, Seat } from './types';

/** 透けていると判定する最小値。これ未満では数字の情報を一切渡さない */
export const GLYPH_MIN_EXPOSURE = 0.04;

export function viewFor(s: GameState, seat: Seat): PlayerView {
  const me = s.players[seat];
  const oppSeat = other(seat);
  const op = s.players[oppSeat];
  const oppExposure = exposure(s, oppSeat);

  const glyphs: Glyph[] = [];
  if (oppExposure >= GLYPH_MIN_EXPOSURE && op.card !== null) {
    glyphs.push({ slot: op.realSlot, value: op.card });
    if (op.scribble !== null) {
      const deep = s.bulb.angle * sideSign(oppSeat) >= s.config.pendulum.markerAngle;
      glyphs.push({ slot: op.realSlot === 0 ? 1 : 0, value: op.scribble, ...(deep ? { marker: true } : {}) });
    }
    glyphs.sort((a, b) => a.slot - b.slot);
  }

  const revealed = s.phase === 'showdown' || s.phase === 'matchEnd' ? s.lastResult : null;

  return {
    seat,
    tick: s.tick,
    tickRate: s.config.tickRate,
    phase: s.phase,
    phaseTicks: s.phaseTicks,
    handNo: s.handNo,
    maxHands: s.config.maxHands,
    dealer: s.dealer,
    pot: revealed ? revealed.pot : pot(s),
    toAct: s.toAct,
    turnTicks: s.turnTicks,
    timed: s.config.timed,
    turnTicksMax: Math.round(s.config.turnSeconds * s.config.tickRate),
    raises: s.raises,
    bulb: { angle: s.bulb.angle, vel: s.bulb.vel },
    pendulum: s.config.pendulum,
    dark: s.darkTicks > 0,
    me: {
      chips: me.chips,
      ink: me.ink,
      committed: me.committed,
      folded: me.folded,
      scribbleDone: me.scribbleDone,
      exposure: exposure(s, seat),
      peakExposure: me.peakExposure,
      card: me.card,
      scribble: me.scribble,
      realSlot: me.realSlot,
    },
    opp: {
      chips: op.chips,
      ink: op.ink,
      committed: op.committed,
      folded: op.folded,
      scribbleDone: op.scribbleDone,
      exposure: oppExposure,
      peakExposure: op.peakExposure,
      glyphs,
      revealedCard: revealed ? revealed.cards[oppSeat] : null,
      revealedScribble: revealed ? revealed.scribbles[oppSeat] : null,
    },
    legal: legalActions(s, seat),
    lastResult: s.lastResult,
    matchWinner: s.matchWinner,
  };
}
