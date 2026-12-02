// ルール本体。描画にも通信にも依存しない。ホストは「操作を適用 → 1tick進める」を繰り返すだけ。

import { rand, randRange } from '@ochanoma/kit/rng';
import type { ChinchiroConfig, StageKind, VesselKind } from './config';
import {
  clearDice,
  createPhys,
  dieSpot,
  dropFromCeiling,
  FALLABLE,
  jolt,
  layoutProps,
  meltIce,
  tiltTable,
  type PropKind,
  setVessel,
  speedOf,
  stepPhys,
  throwDice,
  topFace,
  wakeCat,
} from './physics';
import { FAMILY, type Action, type GameEvent, type GameState, type JudgeResult, type Legal, type PlayerState, type Seat, type Stance, type StruggleOutcome, type VisitorKind } from './types';
import { evalFaces, menashiFinal, payout, specialYaku, type Yaku } from './yaku';

export const other = (s: Seat): Seat => (s === 0 ? 1 : 0);
export const sideOf = (s: Seat): 1 | -1 => (s === 0 ? 1 : -1);
const secs = (s: GameState, sec: number) => Math.round(sec * s.config.tickRate);

export type ChinchiroSetup = ChinchiroConfig & { stage?: StageKind };

export function createGame(config: ChinchiroSetup, seed: number): GameState {
  const newPlayer = (): PlayerState => ({ coins: config.startingCoins, flips: config.flipsPerMatch, gikkuri: 0, vessel: 'donburi' });
  const s: GameState = {
    config,
    rng: seed | 0,
    tick: 0,
    phase: 'stake',
    phaseTicks: 0,
    stage: config.stage ?? 'asagohan',
    round: 0,
    oya: 0,
    stake: config.stakes[0],
    rollerIdx: 0,
    attempts: 0,
    results: [null, null],
    lastThrow: null,
    rollTicks: 0,
    settleTicks: 0,
    flipLocked: false,
    visitor: null,
    tilt: null,
    pendingFall: [],
    fallAt: 0,
    struggle: null,
    lastStruggle: null,
    players: [newPlayer(), newPlayer()],
    phys: createPhys(config),
    lastJudge: null,
    matchWinner: null,
  };
  s.oya = rand(s) < 0.5 ? 0 : 1;
  setVessel(s.phys, 'donburi', config);
  return s;
}

/** この局で振るサイコロの数（弟が1個持っていくと2個） */
export function diceCount(s: GameState): number {
  return s.visitor?.kind === 'ototo' ? 2 : 3;
}

/** 家族が卓に持ち込む物 */
function extrasFor(s: GameState): PropKind[] {
  if (s.visitor?.kind === 'jiichan') return ['ireba'];
  if (s.visitor?.kind === 'baachan') return ['tamago', 'yunomi', 'mikan'];
  return [];
}

function relayout(s: GameState): void {
  layoutProps(s.phys, s.stage, s.config, s, extrasFor(s), s.pendingFall);
}

function setTilt(s: GameState, on: { side: 1 | -1 } | null): void {
  s.tilt = on ? { side: on.side, ticks: secs(s, s.config.halfTiltSeconds) } : null;
  tiltTable(s.phys, s.config, on ? s.config.halfTilt : 0, on ? on.side : 1);
}

const VISITORS: VisitorKind[] = ['takuhai', 'kabedon', 'oton', 'jiichan', 'baachan', 'ototo'];

export function roller(s: GameState): Seat {
  return s.rollerIdx === 0 ? s.oya : other(s.oya);
}

function startRound(s: GameState, ev: GameEvent[]): void {
  const [a, b] = s.players;
  if (s.round >= s.config.rounds || a.coins <= 0 || b.coins <= 0) {
    s.phase = 'matchEnd';
    s.matchWinner = a.coins > b.coins ? 0 : a.coins < b.coins ? 1 : 'draw';
    ev.push({ type: 'matchEnd', winner: s.matchWinner });
    return;
  }
  if (s.round > 0) s.oya = other(s.oya);
  s.round += 1;
  s.results = [null, null];
  s.lastThrow = null;
  s.rollerIdx = 0;
  s.attempts = 0;
  s.struggle = null;
  for (const p of s.players) if (p.gikkuri > 0) p.gikkuri -= 1;
  clearDice(s.phys);
  if (s.tilt) setTilt(s, null);
  s.visitor = null;
  if (rand(s) < s.config.eventChance) {
    const kind = VISITORS[Math.floor(rand(s) * VISITORS.length)];
    const family = FAMILY.includes(kind);
    s.visitor = { kind, roller: rand(s) < 0.5 ? 0 : 1, fired: family, kabedonAt: 0 };
  }
  relayout(s);
  s.fallAt = 0;
  ev.push({ type: 'roundStart', round: s.round, oya: s.oya });
  if (s.visitor) ev.push(s.visitor.fired ? { type: 'family', visitor: s.visitor.kind } : { type: 'tell', visitor: s.visitor.kind });
  s.phase = 'stake';
  s.phaseTicks = secs(s, s.config.stakeSeconds);
}

function enterAim(s: GameState): void {
  clearDice(s.phys);
  s.phase = 'aim';
  // じいちゃんの昔話が始まると、早く振らないと聞かされ続ける
  s.phaseTicks = secs(s, s.config.aimSeconds * (s.visitor?.kind === 'jiichan' ? s.config.mukashiAim : 1));
}

/** 器ごとの、返しを宣言できる時間（tick） */
export function flipWindowTicks(s: GameState): number {
  return secs(s, s.config.vessels[s.phys.vessel].flipWindow);
}

export function legalActions(s: GameState, seat: Seat): Legal {
  if (s.round === 0) return { stake: false, throw: false, flip: false, okan: false, stance: false, mash: false };
  const p = s.players[seat];
  const r = roller(s);
  const struggling = s.phase === 'struggle' && s.struggle !== null;
  const canFlipNow =
    s.phase === 'rolling' &&
    seat !== r &&
    s.rollTicks >= secs(s, s.config.flipMinSeconds) &&
    s.rollTicks <= flipWindowTicks(s) &&
    !s.flipLocked &&
    p.gikkuri === 0;
  return {
    stake: s.phase === 'stake' && seat !== s.oya,
    throw: s.phase === 'aim' && seat === r,
    flip: canFlipNow && p.flips > 0,
    okan: canFlipNow && p.flips <= 0,
    stance: struggling && s.struggle!.stage === 'stance' && s.struggle!.stances[seat] === null,
    mash: struggling && s.struggle!.stage === 'mash',
  };
}

export function applyAction(s: GameState, a: Action, ev: GameEvent[]): boolean {
  const L = legalActions(s, a.player);
  const cfg = s.config;
  switch (a.type) {
    case 'stake': {
      if (!L.stake || !cfg.stakes.includes(a.amount)) return false;
      s.stake = a.amount;
      ev.push({ type: 'stake', player: a.player, amount: a.amount, auto: false });
      enterAim(s);
      return true;
    }
    case 'throw': {
      if (!L.throw || !(a.vessel in cfg.vessels)) return false;
      doThrow(s, a.player, a.vessel, ev);
      return true;
    }
    case 'flip': {
      if (L.okan) {
        // 4回目：おかんに見つかって没収
        const me = s.players[a.player];
        const fine = Math.min(cfg.okanFine, me.coins);
        me.coins -= fine;
        s.players[roller(s)].coins += fine;
        s.flipLocked = true;
        ev.push({ type: 'okan', player: a.player, fine });
        return true;
      }
      if (!L.flip) return false;
      s.struggle = { returner: a.player, stage: 'stance', ticks: secs(s, cfg.stanceSeconds), stances: [null, null], taps: [0, 0], lastTapTick: [-1, -1] };
      s.phase = 'struggle';
      ev.push({ type: 'flipCall', player: a.player });
      return true;
    }
    case 'stance': {
      if (!L.stance || ![0, 1, 2].includes(a.stance)) return false;
      s.struggle!.stances[a.player] = a.stance;
      return true;
    }
    case 'mash': {
      if (!L.mash) return false;
      // 1tickに数えるのは1回まで（連打ツールで無限に増やせないように）
      const st = s.struggle!;
      if (st.lastTapTick[a.player] === s.tick) return false;
      st.lastTapTick[a.player] = s.tick;
      st.taps[a.player] += 1;
      return true;
    }
  }
}

function doThrow(s: GameState, seat: Seat, vessel: VesselKind, ev: GameEvent[]): void {
  s.players[seat].vessel = vessel;
  setVessel(s.phys, vessel, s.config);
  const power = randRange(s, s.config.throwPower[0], s.config.throwPower[1]);
  throwDice(s.phys, s.config, sideOf(seat), power, s, diceCount(s));
  if (s.stage === 'natsu') meltIce(s.phys);
  if (s.pendingFall.length && s.fallAt === 0) s.fallAt = secs(s, randRange(s, 0.3, 0.7));
  s.attempts += 1;
  s.phase = 'rolling';
  s.rollTicks = 0;
  s.settleTicks = 0;
  s.flipLocked = false;
  ev.push({ type: 'throw', player: seat, vessel, attempt: s.attempts });
  const v = s.visitor;
  if (v && !v.fired && v.roller === seat) {
    v.fired = true;
    if (v.kind === 'takuhai') {
      s.flipLocked = true;
      ev.push({ type: 'pinpon' });
    } else {
      v.kabedonAt = secs(s, randRange(s, 0.25, 0.8));
    }
  }
}

/** 返す側の力の倍率（型の相性） */
export function stanceMultipliers(
  st: [Stance | null, Stance | null],
  returner: Seat,
  mikanOnTable: boolean,
  readWin = 1.6,
  readLose = 0.6,
): { r: number; d: number; mikanFace: boolean } {
  const rs = st[returner];
  const ds = st[other(returner)];
  let r = rs === null ? 0.85 : 1;
  let d = ds === null ? 0.85 : 1;
  let mikanFace = false;
  if (rs !== null && ds !== null) {
    if (ds === rs) r *= readLose; // 読まれた
    else if (ds === (rs + 1) % 3) r *= readWin; // 読み勝ち
  }
  if (ds === 2) {
    // 顔面で覆いかぶさる：強いが、みかんがあると顔に当たる
    if (mikanOnTable) {
      d *= 0.82;
      mikanFace = true;
    } else d *= 1.15;
  }
  return { r, d, mikanFace };
}

function resolveStruggle(s: GameState, ev: GameEvent[]): void {
  const st = s.struggle!;
  const cfg = s.config;
  const mikanOnTable = s.phys.props.some((p) => p.kind === 'mikan' && !p.gone);
  const m = stanceMultipliers(st.stances, st.returner, mikanOnTable, cfg.readWin, cfg.readLose);
  const R = st.taps[st.returner] * m.r;
  const D = st.taps[other(st.returner)] * m.d;
  const ratio = R + D === 0 ? 0.5 : R / (R + D);
  const result = ratio >= cfg.flipWinRatio ? 'flip' : ratio < cfg.flipFailRatio ? 'fail' : 'half';
  const outcome: StruggleOutcome = { returner: st.returner, result, ratio, stances: [...st.stances], taps: [...st.taps] };
  s.lastStruggle = outcome;
  s.players[st.returner].flips -= 1;
  if (m.mikanFace) ev.push({ type: 'mikanFace', player: other(st.returner) });
  ev.push({ type: 'struggleEnd', outcome });
  s.struggle = null;
  if (result === 'flip') {
    // 散らかした片付け代を、返された人に払う
    const fee = Math.min(cfg.cleanupFee, s.players[st.returner].coins);
    s.players[st.returner].coins -= fee;
    s.players[other(st.returner)].coins += fee;
    ev.push({ type: 'flip', player: st.returner, fee });
    if (s.visitor?.kind === 'baachan') {
      // 食べ物を粗末にして、ばあちゃんに叱られる
      const fine = Math.min(cfg.baachanFine, s.players[st.returner].coins);
      s.players[st.returner].coins -= fine;
      s.players[other(st.returner)].coins += fine;
      ev.push({ type: 'scold', player: st.returner, fine });
    }
    // 返しの余波：軽い物がいくつか天井まで飛んで、次の局に落ちてくる
    const flyable = s.phys.props.filter((p) => !p.gone && FALLABLE.includes(p.kind) && !s.pendingFall.includes(p.kind));
    const n = Math.min(flyable.length, 1 + Math.floor(rand(s) * 2));
    for (let i = 0; i < n; i++) {
      const j = Math.floor(rand(s) * flyable.length);
      s.pendingFall.push(flyable.splice(j, 1)[0].kind);
    }
    jolt(s.phys, s, 16, 7, 18);
    // ちゃぶ台が返れば、寝ていた猫も飛び起きる
    const cat = s.phys.props.find((p) => p.kind === 'neko' && !p.gone && p.walkTicks === 0);
    if (cat) s.phys.wokeCat = cat.id;
    s.phase = 'flipping';
    s.phaseTicks = secs(s, cfg.flipAnimSeconds);
  } else if (result === 'fail') {
    s.players[st.returner].gikkuri = 2;
    ev.push({ type: 'gikkuri', player: st.returner });
    s.phase = 'rolling';
  } else {
    // 半返し：卓が振る人の側へ傾いて、サイコロが器の縁へ寄っていく
    const side = sideOf(roller(s));
    setTilt(s, { side });
    jolt(s.phys, s, 5, 2, 10, true);
    ev.push({ type: 'halfTilt', side });
    s.settleTicks = 0;
    s.phase = 'rolling';
  }
}

function evaluateThrow(s: GameState): Yaku {
  const spots = s.phys.dice.map((d) => dieSpot(s.phys, s.config, d));
  const faces = s.phys.dice.map((d) => topFace(d).value);
  // 悪いものが優先（ひとつでも場外なら場外）。次に卓の物の役、どれでもなく器の外ならションベン
  if (spots.includes('jogai')) return specialYaku('jogai', faces);
  if (spots.includes('miso')) return specialYaku('miso', faces);
  if (spots.includes('kami')) return specialYaku('kami', faces);
  if (spots.includes('kagami')) return specialYaku('kagami', faces);
  if (spots.includes('hashi')) return specialYaku('hashidachi', faces);
  if (spots.includes('deco')) return specialYaku('deco', faces);
  if (spots.includes('kingyo')) return specialYaku('kingyo', faces);
  if (spots.includes('table')) return specialYaku('shonben', faces);
  return evalFaces(faces);
}

function judge(s: GameState, ev: GameEvent[]): void {
  const oya = s.oya;
  const ko = other(oya);
  const yo = s.results[oya]!;
  const yk = s.results[ko];
  let winner: Seat | null;
  let amount: number;
  if (!yk) {
    // 親が即決の役（ピンゾロ・箸立ち／ヒフミ・ションベン等）
    if (yo.rank >= 90) {
      winner = oya;
      amount = s.stake * yo.winMult;
    } else {
      winner = ko;
      amount = s.stake * yo.losePenalty;
    }
  } else if (yo.rank === yk.rank) {
    winner = null;
    amount = 0;
  } else {
    winner = yo.rank > yk.rank ? oya : ko;
    const w = winner === oya ? yo : yk;
    const l = winner === oya ? yk : yo;
    amount = payout(w, l, s.stake);
  }
  if (winner !== null) {
    const loser = s.players[other(winner)];
    amount = Math.min(amount, loser.coins);
    loser.coins -= amount;
    s.players[winner].coins += amount;
  }
  const result: JudgeResult = { round: s.round, yaku: [s.results[0], s.results[1]], winner, amount, stake: s.stake };
  s.lastJudge = result;
  s.phase = 'judge';
  s.phaseTicks = secs(s, s.config.judgeSeconds);
  ev.push({ type: 'judge', result });
}

export function step(s: GameState, ev: GameEvent[]): void {
  const cfg = s.config;
  const dt = 1 / cfg.tickRate;
  s.tick += 1;
  if (s.round === 0) {
    startRound(s, ev);
    return;
  }
  if (s.phase === 'matchEnd') return;
  if (s.phase !== 'struggle') stepPhys(s.phys, dt, s);
  drainPhysEvents(s, ev);

  switch (s.phase) {
    case 'stake':
      if (!cfg.timed) return;
      if (--s.phaseTicks <= 0) {
        s.stake = cfg.stakes[0];
        ev.push({ type: 'stake', player: other(s.oya), amount: s.stake, auto: true });
        enterAim(s);
      }
      return;
    case 'aim':
      if (!cfg.timed) return;
      if (--s.phaseTicks <= 0) doThrow(s, roller(s), s.players[roller(s)].vessel, ev);
      return;
    case 'rolling': {
      s.rollTicks += 1;
      const v = s.visitor;
      if (v && v.kind === 'kabedon' && v.fired && v.kabedonAt > 0 && s.rollTicks === v.kabedonAt) {
        v.kabedonAt = -1;
        jolt(s.phys, s, 6, 2.5, 10);
        ev.push({ type: 'kabedon' });
      }
      if (s.fallAt > 0 && s.rollTicks === s.fallAt) {
        dropFromCeiling(s.phys, s.pendingFall, s);
        ev.push({ type: 'fall', kinds: [...s.pendingFall] });
        s.pendingFall = [];
        s.fallAt = 0;
      }
      if (s.tilt && --s.tilt.ticks <= 0) setTilt(s, null);
      const still = s.phys.dice.every((d) => d.position.y < -1.2 || (speedOf(d) < cfg.settleSpeed && d.angularVelocity.length() < 1.5));
      s.settleTicks = still && !s.tilt ? s.settleTicks + 1 : 0;
      if (s.settleTicks >= secs(s, cfg.settleSeconds) || s.rollTicks >= secs(s, cfg.maxRollSeconds)) {
        const y = evaluateThrow(s);
        s.lastThrow = y;
        ev.push({ type: 'settled', player: roller(s), yaku: y, attempt: s.attempts });
        s.phase = 'result';
        s.phaseTicks = secs(s, cfg.resultSeconds);
      }
      return;
    }
    case 'struggle': {
      const st = s.struggle!;
      // 持ち時間なし：型は2人とも出したら見せ合う（それまで待つ）
      if (!cfg.timed && st.stage === 'stance') {
        if (st.stances[0] === null || st.stances[1] === null) return;
        st.ticks = 0;
      } else if (--st.ticks > 0) return;
      if (st.stage === 'stance') {
        st.stage = 'mash';
        st.ticks = secs(s, cfg.mashSeconds);
        ev.push({ type: 'stanceReveal', stances: [...st.stances] });
      } else resolveStruggle(s, ev);
      return;
    }
    case 'flipping':
      if (--s.phaseTicks <= 0) {
        relayout(s);
        if (s.visitor?.kind === 'oton') {
          // おとんが黙って卓を返し返す。局ははじめから（親の結果も消える）
          ev.push({ type: 'kaeshiKaeshi', player: s.lastStruggle?.returner ?? roller(s) });
          s.results = [null, null];
          s.lastThrow = null;
          s.rollerIdx = 0;
          s.attempts = 0;
          enterAim(s);
          return;
        }
        // ひっくり返った卓を片付ける。返された回は「使った」ことになる（3回目なら目なし確定）
        const lostAll = s.attempts >= 3;
        ev.push({ type: 'reset', lostAll });
        if (lostAll) {
          clearDice(s.phys);
          const y = menashiFinal();
          s.lastThrow = y;
          ev.push({ type: 'settled', player: roller(s), yaku: y, attempt: s.attempts });
          s.phase = 'result';
          s.phaseTicks = secs(s, cfg.resultSeconds);
        } else enterAim(s);
      }
      return;
    case 'result':
      if (--s.phaseTicks > 0) return;
      afterResult(s, ev);
      return;
    case 'judge':
      if (--s.phaseTicks <= 0) startRound(s, ev);
      return;
  }
}

function afterResult(s: GameState, ev: GameEvent[]): void {
  const y = s.lastThrow!;
  const r = roller(s);
  if (y.kind === 'menashi' && s.attempts < 3) {
    enterAim(s);
    return;
  }
  s.results[r] = y;
  if (s.rollerIdx === 0 && !y.instant) {
    s.rollerIdx = 1;
    s.attempts = 0;
    s.lastThrow = null;
    enterAim(s);
    return;
  }
  judge(s, ev);
}

function drainPhysEvents(s: GameState, ev: GameEvent[]): void {
  const ph = s.phys;
  if (ph.clacks.length) {
    ph.clacks.sort((a, b) => b.strength - a.strength);
    for (const c of ph.clacks.slice(0, 3)) ev.push({ type: 'clack', surface: c.surface, strength: c.strength });
    ph.clacks = [];
  }
  if (ph.wokeCat !== null) {
    wakeCat(ph, ph.wokeCat, 2.6, s.config.tickRate, s);
    ph.wokeCat = null;
    ev.push({ type: 'catWake' });
  }
  for (const e of ph.events) ev.push({ type: 'spill', kind: e.kind });
  ph.events = [];
}
