// 物理の世界（cannon-es）。ちゃぶ台・器・サイコロ・卓上の小物を作り、動かす。
// 物理はホストだけが計算し、各席には位置と向きだけをビューで渡す（通信対戦でも同じ）。

import * as CANNON from 'cannon-es';
import { rand, randRange, type RngHolder } from '@ochanoma/kit/rng';
import type { ChinchiroConfig, StageKind, VesselKind, VesselSpec } from './config';

export type PropKind = 'mikan' | 'yunomi' | 'shoyu' | 'donabe' | 'hashi' | 'misoshiru' | 'neko';

export interface Prop {
  id: number;
  kind: PropKind;
  body: CANNON.Body;
  /** 猫：起きて歩いている残りtick */
  walkTicks: number;
  gone: boolean;
}

export interface Clack {
  /** 'bowl' | 'table' | 'prop' | 'dice' */
  surface: string;
  strength: number;
}

export interface Phys {
  /** サイコロと器の接触の性質（器ごとに変える） */
  bowlContact: CANNON.ContactMaterial;
  world: CANNON.World;
  table: CANNON.Body;
  bowl: CANNON.Body | null;
  vessel: VesselKind;
  dice: CANNON.Body[];
  props: Prop[];
  clacks: Clack[];
  /** 猫が起きたらそのprop id */
  wokeCat: number | null;
  matDice: CANNON.Material;
  matBowl: CANNON.Material;
  matTable: CANNON.Material;
  nextPropId: number;
}

const DIE_HALF = 0.5;
/** サイコロの各面の法線（ローカル）と目。1の裏は6、2の裏は5、3の裏は4 */
const FACE_AXES: { n: CANNON.Vec3; v: number }[] = [
  { n: new CANNON.Vec3(0, 1, 0), v: 1 },
  { n: new CANNON.Vec3(0, -1, 0), v: 6 },
  { n: new CANNON.Vec3(1, 0, 0), v: 2 },
  { n: new CANNON.Vec3(-1, 0, 0), v: 5 },
  { n: new CANNON.Vec3(0, 0, 1), v: 3 },
  { n: new CANNON.Vec3(0, 0, -1), v: 4 },
];

export function createPhys(cfg: ChinchiroConfig): Phys {
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -cfg.gravity, 0) });
  // 止まっている物は眠らせて計算を省く（投げる・揺らすときに起こす）
  world.allowSleep = true;
  (world.solver as CANNON.GSSolver).iterations = 12;
  const matDice = new CANNON.Material('dice');
  const matBowl = new CANNON.Material('bowl');
  const matTable = new CANNON.Material('table');
  const bowlContact = new CANNON.ContactMaterial(matDice, matBowl, { friction: 0.28, restitution: 0.42 });
  world.addContactMaterial(bowlContact);
  world.addContactMaterial(new CANNON.ContactMaterial(matDice, matTable, { friction: 0.42, restitution: 0.3 }));
  world.addContactMaterial(new CANNON.ContactMaterial(matDice, matDice, { friction: 0.3, restitution: 0.35 }));
  world.defaultContactMaterial.friction = 0.4;
  world.defaultContactMaterial.restitution = 0.25;

  const table = new CANNON.Body({ mass: 0, material: matTable });
  // 当たり判定は軽い箱で近似する（卓の外かどうかは半径で判定するので、角は効かない）
  table.addShape(new CANNON.Box(new CANNON.Vec3(cfg.tableRadius, 0.5, cfg.tableRadius)), new CANNON.Vec3(0, -0.5, 0));
  world.addBody(table);
  const floor = new CANNON.Body({ mass: 0, material: matTable });
  floor.addShape(new CANNON.Plane());
  floor.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  floor.position.set(0, -7, 0);
  world.addBody(floor);

  const phys: Phys = {
    bowlContact,
    world,
    table,
    bowl: null,
    vessel: 'donburi',
    dice: [],
    props: [],
    clacks: [],
    wokeCat: null,
    matDice,
    matBowl,
    matTable,
    nextPropId: 1,
  };

  world.addEventListener('beginContact', (e: { bodyA?: CANNON.Body; bodyB?: CANNON.Body }) => {
    const a = e.bodyA;
    const b = e.bodyB;
    // 取り除いた直後の物体（卓を降りた猫、片付けた小物）との接触が届くことがある
    if (!a || !b) return;
    const aDie = phys.dice.includes(a);
    const bDie = phys.dice.includes(b);
    if (!aDie && !bDie) return;
    const die = aDie ? a : b;
    const other = aDie ? b : a;
    const rel = die.velocity.vsub(other.velocity).length();
    if (rel < 1.2) return;
    let surface = 'prop';
    if (other === phys.bowl) surface = 'bowl';
    else if (other === phys.table) surface = 'table';
    else if (phys.dice.includes(other)) surface = 'dice';
    phys.clacks.push({ surface, strength: Math.min(1, rel / 14) });
    const cat = phys.props.find((p) => p.body === other && p.kind === 'neko' && p.walkTicks === 0 && !p.gone);
    if (cat) phys.wokeCat = cat.id;
  });
  return phys;
}

export function outerRadius(v: VesselSpec): number {
  return v.radius + Math.sin(v.flare) * v.height + 0.3;
}

/** 器（静的な複合ボディ：底＋傾いた壁20枚） */
export function setVessel(phys: Phys, kind: VesselKind, cfg: ChinchiroConfig): void {
  if (phys.bowl && phys.vessel === kind) return;
  if (phys.bowl) phys.world.removeBody(phys.bowl);
  const v = cfg.vessels[kind];
  phys.bowlContact.friction = v.friction;
  phys.bowlContact.restitution = v.restitution;
  const body = new CANNON.Body({ mass: 0, material: phys.matBowl });
  // 底は箱で近似する（円の外側の部分は壁の下に隠れる）
  body.addShape(new CANNON.Box(new CANNON.Vec3(v.radius + 0.1, 0.12, v.radius + 0.1)), new CANNON.Vec3(0, 0.12, 0));
  const N = 22;
  const thick = 0.24;
  const segW = ((2 * Math.PI * (v.radius + 0.2)) / N) * 1.25;
  for (let i = 0; i < N; i++) {
    const th = (i / N) * Math.PI * 2;
    const R = v.radius + Math.sin(v.flare) * (v.height / 2) + thick / 2;
    const pos = new CANNON.Vec3(Math.cos(th) * R, v.height / 2 + 0.12, Math.sin(th) * R);
    const qy = new CANNON.Quaternion().setFromAxisAngle(new CANNON.Vec3(0, 1, 0), Math.PI / 2 - th);
    const qx = new CANNON.Quaternion().setFromAxisAngle(new CANNON.Vec3(1, 0, 0), v.flare);
    body.addShape(new CANNON.Box(new CANNON.Vec3(segW / 2, v.height / 2 + 0.06, thick / 2)), pos, qy.mult(qx));
  }
  phys.world.addBody(body);
  phys.bowl = body;
  phys.vessel = kind;
}

function addProp(phys: Phys, kind: PropKind, body: CANNON.Body): Prop {
  body.sleepSpeedLimit = 0.15;
  body.sleepTimeLimit = 0.3;
  phys.world.addBody(body);
  const p: Prop = { id: phys.nextPropId++, kind, body, walkTicks: 0, gone: false };
  phys.props.push(p);
  return p;
}

const PROP_RADIUS: Record<PropKind, number> = {
  mikan: 0.55,
  yunomi: 0.5,
  shoyu: 0.4,
  donabe: 1.7,
  hashi: 1.6,
  misoshiru: 1.05,
  neko: 1.1,
};

const STAGE_PROPS: Record<StageKind, PropKind[]> = {
  asagohan: ['misoshiru', 'hashi', 'yunomi', 'shoyu', 'mikan'],
  kotatsu: ['mikan', 'mikan', 'mikan', 'yunomi', 'neko'],
  nabe: ['donabe', 'hashi', 'hashi', 'shoyu', 'mikan'],
};

export function clearProps(phys: Phys): void {
  for (const p of phys.props) phys.world.removeBody(p.body);
  phys.props = [];
  phys.wokeCat = null;
}

/** 卓上に小物を並べ直す（器のまわりの輪の中に、重ならないように） */
export function layoutProps(phys: Phys, stage: StageKind, cfg: ChinchiroConfig, rng: RngHolder): void {
  clearProps(phys);
  const inner = outerRadius(cfg.vessels.nabe) + 0.9;
  const outer = cfg.tableRadius - 1.0;
  const placed: { x: number; z: number; r: number }[] = [];
  for (const kind of STAGE_PROPS[stage]) {
    const r = PROP_RADIUS[kind];
    let x = 0;
    let z = 0;
    for (let tries = 0; tries < 60; tries++) {
      const ang = rand(rng) * Math.PI * 2;
      const d = randRange(rng, inner + r, outer - r);
      x = Math.cos(ang) * d;
      z = Math.sin(ang) * d;
      // 手前（自分の手元）と奥（相手の手元）の真ん中は少し空ける
      if (Math.abs(x) < 1.6 && Math.abs(z) > 5) continue;
      if (placed.every((p) => Math.hypot(p.x - x, p.z - z) > p.r + r + 0.35)) break;
    }
    placed.push({ x, z, r });
    makeProp(phys, kind, x, z, rand(rng) * Math.PI * 2);
  }
}

function makeProp(phys: Phys, kind: PropKind, x: number, z: number, yaw: number): void {
  const q = new CANNON.Quaternion().setFromAxisAngle(new CANNON.Vec3(0, 1, 0), yaw);
  switch (kind) {
    case 'mikan': {
      const b = new CANNON.Body({ mass: 0.35, shape: new CANNON.Sphere(0.55), linearDamping: 0.3, angularDamping: 0.3 });
      b.position.set(x, 0.55, z);
      addProp(phys, kind, b);
      return;
    }
    case 'yunomi': {
      const b = new CANNON.Body({ mass: 0.6, shape: new CANNON.Cylinder(0.5, 0.42, 1.1, 12) });
      b.position.set(x, 0.55, z);
      b.quaternion.copy(q);
      addProp(phys, kind, b);
      return;
    }
    case 'shoyu': {
      const b = new CANNON.Body({ mass: 0.45, shape: new CANNON.Cylinder(0.32, 0.4, 1.5, 12) });
      b.position.set(x, 0.75, z);
      addProp(phys, kind, b);
      return;
    }
    case 'donabe': {
      const b = new CANNON.Body({ mass: 12, shape: new CANNON.Cylinder(1.7, 1.5, 1.4, 20), linearDamping: 0.5 });
      b.position.set(x, 0.7, z);
      addProp(phys, kind, b);
      return;
    }
    case 'hashi': {
      // 2本並べる
      for (const off of [-0.12, 0.12]) {
        const b = new CANNON.Body({ mass: 0.06, shape: new CANNON.Box(new CANNON.Vec3(0.07, 0.07, 1.6)) });
        const ox = Math.cos(yaw) * off;
        const oz = -Math.sin(yaw) * off;
        b.position.set(x + ox, 0.07, z + oz);
        b.quaternion.copy(q);
        addProp(phys, kind, b);
      }
      return;
    }
    case 'misoshiru': {
      // 汁椀：静的な小さい器（入ったら「みそ」）
      const b = new CANNON.Body({ mass: 0 });
      b.addShape(new CANNON.Cylinder(0.8, 0.8, 0.2, 16), new CANNON.Vec3(0, 0.1, 0));
      const N = 12;
      for (let i = 0; i < N; i++) {
        const th = (i / N) * Math.PI * 2;
        const qy = new CANNON.Quaternion().setFromAxisAngle(new CANNON.Vec3(0, 1, 0), Math.PI / 2 - th);
        b.addShape(new CANNON.Box(new CANNON.Vec3(0.3, 0.45, 0.08)), new CANNON.Vec3(Math.cos(th) * 0.95, 0.45, Math.sin(th) * 0.95), qy);
      }
      b.position.set(x, 0, z);
      addProp(phys, kind, b);
      return;
    }
    case 'neko': {
      const b = new CANNON.Body({ mass: 5, shape: new CANNON.Sphere(0.95), linearDamping: 0.9, angularDamping: 0.99 });
      b.position.set(x, 0.95, z);
      b.quaternion.copy(q);
      b.fixedRotation = true;
      addProp(phys, kind, b);
      return;
    }
  }
}

export function clearDice(phys: Phys): void {
  for (const d of phys.dice) phys.world.removeBody(d);
  phys.dice = [];
}

/**
 * サイコロを投げる。side は投げる人の側（+1 = 席0 = 手前, -1 = 席1 = 奥）。
 * power(0〜1) が大きいほど勢いがあり、縁で跳ねて外へ出やすく、止まるまでも長い。
 */
export function throwDice(phys: Phys, cfg: ChinchiroConfig, side: 1 | -1, power: number, rng: RngHolder): void {
  clearDice(phys);
  const v = cfg.vessels[phys.vessel];
  const speed = cfg.throwSpeed[0] + (cfg.throwSpeed[1] - cfg.throwSpeed[0]) * power;
  for (let i = 0; i < 3; i++) {
    const b = new CANNON.Body({
      mass: 1,
      shape: new CANNON.Box(new CANNON.Vec3(DIE_HALF, DIE_HALF, DIE_HALF)),
      material: phys.matDice,
      linearDamping: 0.05 + v.diceDamping * 0.5,
      angularDamping: 0.05 + v.diceDamping,
      sleepSpeedLimit: 0.05,
      sleepTimeLimit: 0.6,
    });
    // 回転した立方体どうしが重ならない間隔（外接球の直径 1.73 以上）で並べる
    const slots = [
      [-0.9, 0],
      [0.9, 0],
      [0, 1.8],
    ];
    const [ox, oy] = slots[i];
    b.position.set(ox + randRange(rng, -0.05, 0.05), v.height + 1.2 + oy, side * (v.radius * 0.45));
    b.quaternion.setFromEuler(rand(rng) * 6.28, rand(rng) * 6.28, rand(rng) * 6.28);
    b.velocity.set(randRange(rng, -1, 1) * (0.5 + power), -1 - power * 6, -side * speed * randRange(rng, 0.85, 1.1));
    b.angularVelocity.set(randRange(rng, -25, 25), randRange(rng, -25, 25), randRange(rng, -25, 25));
    phys.world.addBody(b);
    phys.dice.push(b);
  }
}

/** 全部の動くもの（サイコロと小物）に勢いを加える */
export function jolt(phys: Phys, rng: RngHolder, up: number, side: number, spin: number, diceOnly = false): void {
  const bodies = [...phys.dice, ...(diceOnly ? [] : phys.props.filter((p) => p.body.mass > 0 && !p.gone).map((p) => p.body))];
  for (const b of bodies) {
    b.velocity.x += randRange(rng, -side, side);
    b.velocity.y += up * randRange(rng, 0.8, 1.2);
    b.velocity.z += randRange(rng, -side, side);
    b.angularVelocity.set(randRange(rng, -spin, spin), randRange(rng, -spin, spin), randRange(rng, -spin, spin));
    b.wakeUp();
  }
}

/** 起きた猫を歩かせる */
export function wakeCat(phys: Phys, id: number, seconds: number, tickRate: number, rng: RngHolder): void {
  const p = phys.props.find((x) => x.id === id);
  if (!p || p.gone || p.walkTicks > 0) return;
  p.walkTicks = Math.round(seconds * tickRate);
  p.body.type = CANNON.Body.KINEMATIC;
  p.body.wakeUp();
  const ang = Math.atan2(p.body.position.z, p.body.position.x) + randRange(rng, 1.2, 2.0) * (rand(rng) < 0.5 ? -1 : 1);
  p.body.velocity.set(Math.cos(ang) * 3.2, 0, Math.sin(ang) * 3.2);
}

export function stepPhys(phys: Phys, dt: number): void {
  phys.world.step(dt);
  for (const p of phys.props) {
    if (p.kind !== 'neko' || p.walkTicks <= 0 || p.gone) continue;
    p.walkTicks -= 1;
    // 卓の端まで来たら降りていく
    const r = Math.hypot(p.body.position.x, p.body.position.z);
    if (p.walkTicks === 0 || r > 9.5) {
      phys.world.removeBody(p.body);
      p.gone = true;
    }
  }
}

export function speedOf(b: CANNON.Body): number {
  return b.velocity.length();
}

/** 上を向いている面の目と、どれだけまっすぐ上を向いているか（1なら平らに止まっている） */
export function topFace(b: CANNON.Body): { value: number; flatness: number } {
  let best = { value: 1, flatness: -2 };
  const w = new CANNON.Vec3();
  for (const f of FACE_AXES) {
    b.quaternion.vmult(f.n, w);
    if (w.y > best.flatness) best = { value: f.v, flatness: w.y };
  }
  return best;
}

export type DieSpot = 'bowl' | 'table' | 'miso' | 'jogai' | 'hashi';

/** サイコロがどこに止まったか */
export function dieSpot(phys: Phys, cfg: ChinchiroConfig, b: CANNON.Body): DieSpot {
  const p = b.position;
  if (p.y < -1.2 || Math.hypot(p.x, p.z) > cfg.tableRadius + 0.2) return 'jogai';
  const v = cfg.vessels[phys.vessel];
  if (Math.hypot(p.x, p.z) < outerRadius(v) - 0.2 && p.y < v.height + 0.8) return 'bowl';
  for (const pr of phys.props) {
    if (pr.kind !== 'misoshiru') continue;
    const d = Math.hypot(p.x - pr.body.position.x, p.z - pr.body.position.z);
    if (d < 0.95 && p.y < 1.4) return 'miso';
  }
  const flat = topFace(b).flatness;
  if (flat < 0.9) {
    const touchingHashi = phys.world.contacts.some((c) => {
      const other = c.bi === b ? c.bj : c.bj === b ? c.bi : null;
      return other !== null && phys.props.some((pr) => pr.kind === 'hashi' && pr.body === other);
    });
    if (touchingHashi) return 'hashi';
  }
  return 'table';
}

export interface Transform {
  p: [number, number, number];
  q: [number, number, number, number];
}

export function transformOf(b: CANNON.Body): Transform {
  return {
    p: [b.position.x, b.position.y, b.position.z],
    q: [b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w],
  };
}
