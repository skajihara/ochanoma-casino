// 真の状態から「その席のプレイヤーに見えているもの」を切り出す。
// チンチロはほぼ全部が公開情報。隠すのは、押さえ込みで相手が出した型（出し合う時間が終わるまで）だけ。

import { speedOf, topFace, transformOf } from './physics';
import { diceCount, flipWindowTicks, legalActions, other, roller } from './rules';
import type { ChinchiroView, GameState, PlayerState, Seat, SeatView } from './types';

const seatView = (p: PlayerState): SeatView => ({ coins: p.coins, flips: p.flips, gikkuri: p.gikkuri, vessel: p.vessel });

export function viewFor(s: GameState, seat: Seat): ChinchiroView {
  const cfg = s.config;
  const st = s.struggle;
  const opp = other(seat);
  const phaseMax: Record<string, number> = {
    stake: cfg.stakeSeconds,
    aim: cfg.aimSeconds,
    flipping: cfg.flipAnimSeconds,
    result: cfg.resultSeconds,
    judge: cfg.judgeSeconds,
  };
  return {
    seat,
    tick: s.tick,
    tickRate: cfg.tickRate,
    phase: s.phase,
    phaseTicks: s.phaseTicks,
    timed: cfg.timed,
    phaseTicksMax: Math.round((phaseMax[s.phase] ?? 1) * cfg.tickRate * (s.phase === 'aim' && s.visitor?.kind === 'jiichan' ? cfg.mukashiAim : 1)),
    stage: s.stage,
    round: s.round,
    rounds: cfg.rounds,
    oya: s.oya,
    stake: s.stake,
    stakes: cfg.stakes,
    roller: roller(s),
    attempts: s.attempts,
    results: [s.results[0], s.results[1]],
    lastThrow: s.lastThrow,
    rollTicks: s.rollTicks,
    flipWindowTicks: s.phase === 'rolling' ? Math.max(0, flipWindowTicks(s) - s.rollTicks) : 0,
    flipWindowMax: flipWindowTicks(s),
    flipLocked: s.flipLocked,
    visitor: s.visitor ? { kind: s.visitor.kind, roller: s.visitor.roller, fired: s.visitor.fired } : null,
    me: seatView(s.players[seat]),
    opp: seatView(s.players[opp]),
    vessel: s.phys.vessel,
    vessels: cfg.vessels,
    tableRadius: cfg.tableRadius,
    dice: s.phys.dice.map(transformOf),
    diceFaces: s.phys.dice.map((d) => topFace(d).value),
    diceSpeed: s.phys.dice.map(speedOf),
    props: s.phys.props.map((p) => ({ id: p.id, kind: p.kind, t: transformOf(p.body), gone: p.gone, walking: p.walkTicks > 0, state: p.state })),
    zones: s.phys.zones.map((z) => ({ ...z })),
    tilt: s.tilt ? { side: s.tilt.side, left: s.tilt.ticks / Math.max(1, Math.round(cfg.halfTiltSeconds * cfg.tickRate)) } : null,
    diceCount: diceCount(s),
    struggle: st
      ? {
          returner: st.returner,
          stage: st.stage,
          ticks: st.ticks,
          ticksMax: Math.round((st.stage === 'stance' ? cfg.stanceSeconds : cfg.mashSeconds) * cfg.tickRate),
          myStance: st.stances[seat],
          oppStance: st.stage === 'mash' ? st.stances[opp] : null,
          myTaps: st.taps[seat],
          oppTaps: st.taps[opp],
        }
      : null,
    lastStruggle: s.lastStruggle,
    readWin: cfg.readWin,
    readLose: cfg.readLose,
    legal: legalActions(s, seat),
    lastJudge: s.lastJudge,
    matchWinner: s.matchWinner,
  };
}
