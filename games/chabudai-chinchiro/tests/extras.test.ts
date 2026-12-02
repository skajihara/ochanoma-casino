import * as CANNON from 'cannon-es';
import { describe, expect, it } from 'vitest';
import { ChinchiroCpu } from '../src/ai/cpu';
import { CHINCHIRO_CPUS } from '../src/ai/personalities';
import { cloneConfig, DEFAULT_CONFIG, STAGES, type StageKind } from '../src/core/config';
import { MatchHost } from '../src/core/module';
import { createPhys, layoutProps, setVessel, stepPhys } from '../src/core/physics';
import { applyAction, createGame, step } from '../src/core/rules';
import type { GameEvent, GameState, Seat, VisitorKind } from '../src/core/types';
import { compareYaku, evalFaces, specialYaku } from '../src/core/yaku';

function calm(stage: StageKind = 'asagohan') {
  const c = cloneConfig(DEFAULT_CONFIG);
  c.eventChance = 0;
  return { ...c, stage };
}

function runUntil(s: GameState, pred: (s: GameState) => boolean, max = 60 * 60): GameEvent[] {
  const all: GameEvent[] = [];
  for (let i = 0; i < max && !pred(s); i++) {
    const ev: GameEvent[] = [];
    step(s, ev);
    all.push(...ev);
  }
  return all;
}

/** 局を始めて、来訪者を差し込み、親に振らせる */
function startWith(visitor: VisitorKind | null, seed: number, stage: StageKind = 'asagohan'): { s: GameState; ko: Seat } {
  const s = createGame(calm(stage), seed);
  runUntil(s, (x) => x.round > 0 && x.phase === 'stake');
  if (visitor) s.visitor = { kind: visitor, roller: s.oya, fired: true, kabedonAt: 0 };
  const ko = (1 - s.oya) as Seat;
  applyAction(s, { type: 'stake', player: ko, amount: 1 }, []);
  return { s, ko };
}

/** 返しを宣言して、tapsの数だけ連打する（相手は連打しない） */
function struggle(s: GameState, ko: Seat, mine: number, theirs: number): GameEvent[] {
  runUntil(s, (x) => x.rollTicks >= 12);
  applyAction(s, { type: 'flip', player: ko }, []);
  runUntil(s, (x) => x.struggle?.stage === 'mash');
  s.struggle!.taps = [0, 0];
  s.struggle!.taps[ko] = mine;
  s.struggle!.taps[1 - ko] = theirs;
  s.struggle!.ticks = 1;
  const ev: GameEvent[] = [];
  step(s, ev);
  return ev;
}

describe('新しい役', () => {
  it('鏡はピンゾロより上で即決、噛みは倍払い', () => {
    expect(compareYaku(specialYaku('kagami', []), evalFaces([1, 1, 1]))).toBe(1);
    expect(compareYaku(specialYaku('hashidachi', []), specialYaku('kagami', []))).toBe(1);
    expect(specialYaku('kagami', []).instant).toBe(true);
    expect(compareYaku(specialYaku('deco', []), evalFaces([4, 5, 6]))).toBe(1);
    expect(compareYaku(specialYaku('kingyo', []), evalFaces([6, 6, 3]))).toBe(1);
    expect(specialYaku('kami', []).losePenalty).toBe(2);
  });
  it('2個で振ると、揃えばゾロ目（倍率控えめ）、揃わなければ大きいほうが目', () => {
    expect(evalFaces([3, 3]).kind).toBe('zorome');
    expect(evalFaces([3, 3]).winMult).toBe(2);
    expect(evalFaces([2, 5])).toMatchObject({ kind: 'me', n: 5, final: true });
    expect(evalFaces([1, 1]).kind).toBe('pinzoro');
  });
});

describe('家族', () => {
  it('弟がいる局はサイコロ2個', () => {
    const { s } = startWith('ototo', 11);
    applyAction(s, { type: 'throw', player: s.oya, vessel: 'donburi' }, []);
    expect(s.phys.dice.length).toBe(2);
    runUntil(s, (x) => x.phase === 'result');
    expect(s.lastThrow!.faces.length).toBe(2);
  });

  it('じいちゃんの昔話で、振るまでの時間が半分', () => {
    const { s } = startWith('jiichan', 12);
    expect(s.phaseTicks).toBe(Math.round(DEFAULT_CONFIG.aimSeconds * DEFAULT_CONFIG.mukashiAim * 60));
  });

  it('おとんがいる局で返すと、返し返しで局がはじめから', () => {
    const { s, ko } = startWith('oton', 13);
    s.results[s.oya] = evalFaces([6, 6, 6]);
    s.rollerIdx = 1;
    // 子が振るのを、親が返す
    s.attempts = 1;
    applyAction(s, { type: 'throw', player: ko, vessel: 'nabe' }, []);
    const ev = struggle(s, s.oya, 30, 0);
    expect(ev.some((e) => e.type === 'flip')).toBe(true);
    ev.push(...runUntil(s, (x) => x.phase === 'aim'));
    expect(ev.some((e) => e.type === 'kaeshiKaeshi')).toBe(true);
    expect(s.results).toEqual([null, null]);
    expect(s.rollerIdx).toBe(0);
    expect(s.attempts).toBe(0);
  });

  it('ばあちゃんがいる局で返すと、片付け代に加えて叱られ代', () => {
    const { s, ko } = startWith('baachan', 14);
    applyAction(s, { type: 'throw', player: s.oya, vessel: 'nabe' }, []);
    const ev = struggle(s, ko, 30, 0);
    expect(ev.some((e) => e.type === 'scold' && e.fine === 1)).toBe(true);
    expect(s.players[ko].coins).toBe(DEFAULT_CONFIG.startingCoins - 2);
  });
});

describe('半返しと返しの余波', () => {
  it('半返しは、振った人の側へ重力が傾き、時間が来たら戻る', () => {
    const { s, ko } = startWith(null, 15);
    applyAction(s, { type: 'throw', player: s.oya, vessel: 'nabe' }, []);
    const ev = struggle(s, ko, 10, 10);
    expect(ev.some((e) => e.type === 'halfTilt')).toBe(true);
    const side = s.oya === 0 ? 1 : -1;
    expect(Math.sign(s.phys.world.gravity.z)).toBe(side);
    expect(s.tilt).not.toBeNull();
    runUntil(s, (x) => x.tilt === null);
    expect(s.phys.world.gravity.z).toBeCloseTo(0);
    expect(s.phys.world.gravity.y).toBeCloseTo(-DEFAULT_CONFIG.gravity);
  });

  it('返すと軽い物が天井まで飛び、次に振ったときに落ちてくる', () => {
    const { s, ko } = startWith(null, 16);
    applyAction(s, { type: 'throw', player: s.oya, vessel: 'nabe' }, []);
    struggle(s, ko, 30, 0);
    expect(s.pendingFall.length).toBeGreaterThan(0);
    const flown = [...s.pendingFall];
    runUntil(s, (x) => x.phase === 'aim');
    // 天井にあるあいだは卓にない
    const count = (k: string) => s.phys.props.filter((p) => p.kind === k && !p.gone).length;
    const before = count(flown[0]);
    applyAction(s, { type: 'throw', player: s.oya, vessel: 'nabe' }, []);
    const ev = runUntil(s, (x) => x.phase !== 'rolling');
    expect(ev.some((e) => e.type === 'fall')).toBe(true);
    expect(count(flown[0])).toBeGreaterThan(before);
    expect(s.pendingFall).toEqual([]);
  });
});

describe('卓の物', () => {
  it('湯呑みが倒れるとお茶がこぼれ、醤油差しが倒れると醤油だまりになる', () => {
    const cfg = calm();
    const ph = createPhys(cfg);
    setVessel(ph, 'donburi', cfg);
    const rng = { rng: 5 };
    layoutProps(ph, 'asagohan', cfg, rng);
    for (const p of ph.props) {
      if (p.kind === 'yunomi' || p.kind === 'shoyu') p.body.quaternion.setFromAxisAngle(new CANNON.Vec3(1, 0, 0), Math.PI / 2);
    }
    stepPhys(ph, 1 / 60, rng);
    expect(ph.zones.map((z) => z.kind).sort()).toEqual(['soy', 'tea']);
    expect(ph.events.length).toBe(2);
  });

  it('爪楊枝入れが倒れると、楊枝が散らばる', () => {
    const cfg = calm();
    const ph = createPhys(cfg);
    const rng = { rng: 6 };
    layoutProps(ph, 'nabe', cfg, rng);
    const yoji = ph.props.find((p) => p.kind === 'yoji')!;
    yoji.body.quaternion.setFromAxisAngle(new CANNON.Vec3(0, 0, 1), Math.PI / 2);
    stepPhys(ph, 1 / 60, rng);
    expect(ph.props.filter((p) => p.kind === 'yojiStick').length).toBe(6);
  });

  it('家族が持ち込む物と、天井に行った物の除外', () => {
    const cfg = calm();
    const ph = createPhys(cfg);
    layoutProps(ph, 'kotatsu', cfg, { rng: 7 }, ['ireba'], ['mikan']);
    expect(ph.props.filter((p) => p.kind === 'ireba').length).toBe(1);
    expect(ph.props.filter((p) => p.kind === 'mikan').length).toBe(2);
  });
});

describe('全部の献立で通し対戦', () => {
  for (const stage of Object.keys(STAGES) as StageKind[]) {
    it(`${STAGES[stage].name}：CPU同士（来訪者あり）で最後まで進み、十円玉の総数が保たれる`, () => {
      const c = cloneConfig(DEFAULT_CONFIG);
      c.eventChance = 1;
      c.rounds = 4;
      const host = new MatchHost({ config: { ...c, stage }, seed: 100 + stage.length }, [
        new ChinchiroCpu(0, CHINCHIRO_CPUS[1], 1, 'hard'),
        new ChinchiroCpu(1, CHINCHIRO_CPUS[2], 2, 'normal'),
      ]);
      const seen = new Set<string>();
      host.onEvents = (ev) => {
        for (const e of ev) if (e.type === 'family' || e.type === 'tell') seen.add(e.visitor);
      };
      let n = 0;
      while (!host.finished && n < 60 * 60 * 10) {
        host.tick();
        n++;
      }
      expect(host.state.phase).toBe('matchEnd');
      expect(host.state.players[0].coins + host.state.players[1].coins).toBe(c.startingCoins * 2);
      expect(seen.size).toBeGreaterThan(0);
    }, 120000);
  }
});
