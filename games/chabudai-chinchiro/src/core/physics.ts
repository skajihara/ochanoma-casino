// 物理の世界（cannon-es）。ちゃぶ台・器・サイコロ・卓上の小物を作り、動かす。
// 物理はホストだけが計算し、各席には位置と向きだけをビューで渡す（通信対戦でも同じ）。

import * as CANNON from 'cannon-es';
import { rand, randRange, type RngHolder } from '@ochanoma/kit/rng';
import type { ChinchiroConfig, StageKind, VesselKind, VesselSpec } from './config';

export type PropKind =
  | 'mikan'
  | 'yunomi'
  | 'shoyu'
  | 'donabe'
  | 'hashi'
  | 'misoshiru'
  | 'neko'
  | 'tamago'
  | 'biidama'
  | 'yoji'
  | 'yojiStick'
  | 'kingyo'
  | 'jubako'
  | 'kagami'
  | 'suika'
  | 'kakigori'
  | 'keki'
  | 'ireba'
  | 'biiru';

export interface Prop {
  id: number;
  kind: PropKind;
  body: CANNON.Body;
  /** 猫：起きて歩いている残りtick */
  walkTicks: number;
  gone: boolean;
  /** 小物ごとの状態（湯呑み・醤油差し・爪楊枝入れ：倒れたら1／かき氷：溶け具合） */
  state: number;
}

/** 卓の上の水たまり。お茶はサイコロを滑らせ、醤油は止める */
export interface Zone {
  kind: 'tea' | 'soy' | 'water';
  x: number;
  z: number;
  r: number;
}

export interface Clack {
  /** 'bowl' | 'table' | 'prop' | 'dice' */
  surface: string;
  strength: number;
}

export interface PhysEvent {
  type: 'spill';
  kind: PropKind;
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
  zones: Zone[];
  clacks: Clack[];
  events: PhysEvent[];
  /** 猫が起きたらそのprop id */
  wokeCat: number | null;
  matDice: CANNON.Material;
  matBowl: CANNON.Material;
  matTable: CANNON.Material;
  matGlass: CANNON.Material;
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
  const matGlass = new CANNON.Material('glass');
  const bowlContact = new CANNON.ContactMaterial(matDice, matBowl, { friction: 0.28, restitution: 0.42 });
  world.addContactMaterial(bowlContact);
  world.addContactMaterial(new CANNON.ContactMaterial(matDice, matTable, { friction: 0.42, restitution: 0.3 }));
  world.addContactMaterial(new CANNON.ContactMaterial(matDice, matDice, { friction: 0.3, restitution: 0.35 }));
  // ビー玉はよく転がる
  world.addContactMaterial(new CANNON.ContactMaterial(matGlass, matTable, { friction: 0.02, restitution: 0.5 }));
  world.addContactMaterial(new CANNON.ContactMaterial(matGlass, matDice, { friction: 0.05, restitution: 0.6 }));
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
    zones: [],
    clacks: [],
    events: [],
    wokeCat: null,
    matDice,
    matBowl,
    matTable,
    matGlass,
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

/** 器（静的な複合ボディ：底＋傾いた壁） */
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
  const p: Prop = { id: phys.nextPropId++, kind, body, walkTicks: 0, gone: false, state: 0 };
  phys.props.push(p);
  return p;
}

/** 配置のときに確保する半径 */
const PROP_RADIUS: Record<PropKind, number> = {
  mikan: 0.55,
  yunomi: 0.5,
  shoyu: 0.4,
  donabe: 1.7,
  hashi: 1.6,
  misoshiru: 1.05,
  neko: 1.1,
  tamago: 0.5,
  biidama: 0.7,
  yoji: 0.35,
  yojiStick: 0.4,
  kingyo: 1.3,
  jubako: 1.1,
  kagami: 0.9,
  suika: 1.1,
  kakigori: 0.65,
  keki: 1.35,
  ireba: 0.6,
  biiru: 0.35,
};

/** 献立（ステージ）ごとの卓の上の物 */
export const STAGE_PROPS: Record<StageKind, PropKind[]> = {
  asagohan: ['misoshiru', 'hashi', 'yunomi', 'shoyu', 'tamago', 'yoji'],
  kotatsu: ['mikan', 'mikan', 'mikan', 'yunomi', 'neko', 'kingyo'],
  nabe: ['donabe', 'hashi', 'hashi', 'shoyu', 'mikan', 'yoji'],
  shogatsu: ['jubako', 'kagami', 'hashi', 'mikan', 'yunomi'],
  natsu: ['suika', 'kakigori', 'biidama', 'yunomi', 'kingyo'],
  christmas: ['keki', 'mikan', 'mikan', 'yunomi', 'tamago', 'yoji'],
};

/** 片付けたら次の局に天井から降ってくるもの（返しの余波）にできる小物 */
export const FALLABLE: PropKind[] = ['mikan', 'tamago', 'yunomi', 'shoyu', 'biidama'];

export function clearProps(phys: Phys): void {
  for (const p of phys.props) if (!p.gone) phys.world.removeBody(p.body);
  phys.props = [];
  phys.zones = [];
  phys.wokeCat = null;
}

/**
 * 卓上に小物を並べ直す（器のまわりの輪の中に、重ならないように）。
 * extra は登場人物が持ち込む物、skip は「天井に飛んでいった」ので今は卓にない物
 */
export function layoutProps(phys: Phys, stage: StageKind, cfg: ChinchiroConfig, rng: RngHolder, extra: PropKind[] = [], skip: PropKind[] = []): void {
  clearProps(phys);
  const inner = outerRadius(cfg.vessels.nabe) + 0.9;
  const outer = cfg.tableRadius - 1.0;
  const placed: { x: number; z: number; r: number }[] = [];
  const kinds = [...STAGE_PROPS[stage], ...extra];
  for (const s of skip) {
    const i = kinds.indexOf(s);
    if (i >= 0) kinds.splice(i, 1);
  }
  for (const kind of kinds) {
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
    makeProp(phys, kind, x, z, rand(rng) * Math.PI * 2, rng);
  }
}

/** 天井から小物を落とす（返しの余波） */
export function dropFromCeiling(phys: Phys, kinds: PropKind[], rng: RngHolder): void {
  for (const kind of kinds) {
    const ang = rand(rng) * Math.PI * 2;
    const d = randRange(rng, 0.5, 3.5);
    makeProp(phys, kind, Math.cos(ang) * d, Math.sin(ang) * d, rand(rng) * 6.28, rng, 12);
  }
}

/** 静的な小さい器（汁椀・金魚鉢） */
function bowlBody(radius: number, height: number, segments: number): CANNON.Body {
  const b = new CANNON.Body({ mass: 0 });
  b.addShape(new CANNON.Cylinder(radius - 0.1, radius - 0.1, 0.2, 16), new CANNON.Vec3(0, 0.1, 0));
  for (let i = 0; i < segments; i++) {
    const th = (i / segments) * Math.PI * 2;
    const qy = new CANNON.Quaternion().setFromAxisAngle(new CANNON.Vec3(0, 1, 0), Math.PI / 2 - th);
    const w = ((2 * Math.PI * radius) / segments) * 0.62;
    b.addShape(new CANNON.Box(new CANNON.Vec3(w, height / 2, 0.08)), new CANNON.Vec3(Math.cos(th) * (radius + 0.1), height / 2, Math.sin(th) * (radius + 0.1)), qy);
  }
  return b;
}

function makeProp(phys: Phys, kind: PropKind, x: number, z: number, yaw: number, rng: RngHolder, lift = 0): void {
  const q = new CANNON.Quaternion().setFromAxisAngle(new CANNON.Vec3(0, 1, 0), yaw);
  const place = (b: CANNON.Body, y: number, rotate = true) => {
    b.position.set(x, y + lift, z);
    if (rotate) b.quaternion.copy(q);
    return addProp(phys, kind, b);
  };
  switch (kind) {
    case 'mikan':
      place(new CANNON.Body({ mass: 0.35, shape: new CANNON.Sphere(0.55), linearDamping: 0.3, angularDamping: 0.3 }), 0.55, false);
      return;
    case 'yunomi':
      place(new CANNON.Body({ mass: 0.6, shape: new CANNON.Cylinder(0.5, 0.42, 1.1, 12) }), 0.55);
      return;
    case 'shoyu':
      place(new CANNON.Body({ mass: 0.45, shape: new CANNON.Cylinder(0.32, 0.4, 1.5, 12) }), 0.75, false);
      return;
    case 'donabe':
      place(new CANNON.Body({ mass: 12, shape: new CANNON.Cylinder(1.7, 1.5, 1.4, 20), linearDamping: 0.5 }), 0.7, false);
      return;
    case 'hashi': {
      // 2本並べる
      for (const off of [-0.12, 0.12]) {
        const b = new CANNON.Body({ mass: 0.06, shape: new CANNON.Box(new CANNON.Vec3(0.07, 0.07, 1.6)) });
        b.position.set(x + Math.cos(yaw) * off, 0.07 + lift, z - Math.sin(yaw) * off);
        b.quaternion.copy(q);
        addProp(phys, kind, b);
      }
      return;
    }
    case 'misoshiru': {
      // 汁椀：静的な小さい器（入ったら「みそ」）
      const b = bowlBody(0.85, 0.9, 12);
      b.position.set(x, 0, z);
      addProp(phys, kind, b);
      return;
    }
    case 'kingyo': {
      // 金魚鉢：入ったら「金魚すくい」
      const b = bowlBody(1.1, 1.2, 14);
      b.position.set(x, 0, z);
      addProp(phys, kind, b);
      return;
    }
    case 'neko': {
      const b = new CANNON.Body({ mass: 5, shape: new CANNON.Sphere(0.95), linearDamping: 0.9, angularDamping: 0.99 });
      b.fixedRotation = true;
      place(b, 0.95);
      return;
    }
    case 'tamago': {
      // ゆで卵：球を2つつなげた、いびつに転がる形
      const b = new CANNON.Body({ mass: 0.3, linearDamping: 0.2, angularDamping: 0.2 });
      b.addShape(new CANNON.Sphere(0.36), new CANNON.Vec3(0, 0, -0.12));
      b.addShape(new CANNON.Sphere(0.28), new CANNON.Vec3(0, 0, 0.2));
      place(b, 0.36);
      return;
    }
    case 'biidama': {
      for (let i = 0; i < 3; i++) {
        const b = new CANNON.Body({ mass: 0.08, shape: new CANNON.Sphere(0.22), material: phys.matGlass, linearDamping: 0.05, angularDamping: 0.05 });
        b.position.set(x + randRange(rng, -0.5, 0.5), 0.22 + lift, z + randRange(rng, -0.5, 0.5));
        addProp(phys, kind, b);
      }
      return;
    }
    case 'yoji':
      place(new CANNON.Body({ mass: 0.15, shape: new CANNON.Cylinder(0.28, 0.32, 0.9, 10) }), 0.45, false);
      return;
    case 'yojiStick':
      place(new CANNON.Body({ mass: 0.01, shape: new CANNON.Box(new CANNON.Vec3(0.03, 0.03, 0.4)) }), 0.03 + randRange(rng, 0, 0.2));
      return;
    case 'jubako': {
      const b = new CANNON.Body({ mass: 6, shape: new CANNON.Box(new CANNON.Vec3(0.8, 0.6, 0.8)), linearDamping: 0.4 });
      place(b, 0.6);
      return;
    }
    case 'kagami': {
      // 鏡餅：下の餅・上の餅・みかん。上に乗ったら「鏡」
      const b = new CANNON.Body({ mass: 1.5, linearDamping: 0.5, angularDamping: 0.8 });
      b.addShape(new CANNON.Cylinder(0.85, 0.8, 0.5, 16), new CANNON.Vec3(0, 0.25, 0));
      b.addShape(new CANNON.Cylinder(0.65, 0.6, 0.45, 16), new CANNON.Vec3(0, 0.72, 0));
      b.addShape(new CANNON.Sphere(0.25), new CANNON.Vec3(0, 1.15, 0));
      place(b, 0, false);
      return;
    }
    case 'suika':
      place(new CANNON.Body({ mass: 3, shape: new CANNON.Sphere(1.05), linearDamping: 0.25, angularDamping: 0.25 }), 1.05, false);
      return;
    case 'kakigori':
      place(new CANNON.Body({ mass: 0.5, shape: new CANNON.Cylinder(0.6, 0.45, 1.0, 12) }), 0.5, false);
      return;
    case 'keki': {
      // ホールケーキ：動かない。上にめり込んだら「デコレーション」
      const b = new CANNON.Body({ mass: 0, shape: new CANNON.Cylinder(1.25, 1.25, 1.0, 20) });
      place(b, 0.5, false);
      return;
    }
    case 'ireba': {
      // じいちゃんの入れ歯：挟まったら「噛み」
      const b = new CANNON.Body({ mass: 0.2, shape: new CANNON.Box(new CANNON.Vec3(0.45, 0.16, 0.35)) });
      place(b, 0.16);
      return;
    }
    case 'biiru':
      place(new CANNON.Body({ mass: 0.8, shape: new CANNON.Cylinder(0.3, 0.32, 1.6, 12) }), 0.8, false);
      return;
  }
}

export function clearDice(phys: Phys): void {
  for (const d of phys.dice) phys.world.removeBody(d);
  phys.dice = [];
}

/**
 * サイコロを投げる。side は投げる人の側（+1 = 席0 = 手前, -1 = 席1 = 奥）。
 * power(0〜1) が大きいほど勢いがあり、縁で跳ねて外へ出やすい。count は個数（弟が1個持っていくと2個）
 */
export function throwDice(phys: Phys, cfg: ChinchiroConfig, side: 1 | -1, power: number, rng: RngHolder, count = 3): void {
  clearDice(phys);
  const v = cfg.vessels[phys.vessel];
  const speed = cfg.throwSpeed[0] + (cfg.throwSpeed[1] - cfg.throwSpeed[0]) * power;
  // 回転した立方体どうしが重ならない間隔（外接球の直径 1.73 以上）で並べる
  const slots = count === 2 ? [[-0.9, 0], [0.9, 0]] : [[-0.9, 0], [0.9, 0], [0, 1.8]];
  for (let i = 0; i < count; i++) {
    const b = new CANNON.Body({
      mass: 1,
      shape: new CANNON.Box(new CANNON.Vec3(DIE_HALF, DIE_HALF, DIE_HALF)),
      material: phys.matDice,
      linearDamping: 0.05 + v.diceDamping * 0.5,
      angularDamping: 0.05 + v.diceDamping,
      sleepSpeedLimit: 0.05,
      sleepTimeLimit: 0.6,
    });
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
  const bodies = [...phys.dice, ...(diceOnly ? [] : phys.props.filter((p) => p.body.mass > 0 && !p.gone && p.walkTicks === 0).map((p) => p.body))];
  for (const b of bodies) {
    b.velocity.x += randRange(rng, -side, side);
    b.velocity.y += up * randRange(rng, 0.8, 1.2);
    b.velocity.z += randRange(rng, -side, side);
    b.angularVelocity.set(randRange(rng, -spin, spin), randRange(rng, -spin, spin), randRange(rng, -spin, spin));
    b.wakeUp();
  }
}

/** 卓を傾ける（半返し）。tilt=0で水平に戻す。side は下がる側（+1 = 手前） */
export function tiltTable(phys: Phys, cfg: ChinchiroConfig, tilt: number, side: 1 | -1): void {
  phys.world.gravity.set(0, -cfg.gravity * Math.cos(tilt), side * cfg.gravity * Math.sin(tilt));
  if (tilt > 0) for (const b of [...phys.dice, ...phys.props.filter((p) => p.body.mass > 0 && !p.gone).map((p) => p.body)]) b.wakeUp();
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

/** 上向きの軸がどれだけ傾いたか（0=立っている、1=横倒し） */
function tipped(b: CANNON.Body): boolean {
  const up = b.quaternion.vmult(new CANNON.Vec3(0, 1, 0));
  return up.y < 0.5;
}

/** かき氷を溶かす（献立「夏」で、振るたびに進む） */
export function meltIce(phys: Phys): void {
  for (const p of phys.props) {
    if (p.kind !== 'kakigori' || p.gone) continue;
    p.state = Math.min(4, p.state + 1);
    if (p.state >= 2) {
      const r = 0.6 + 0.4 * p.state;
      const z = phys.zones.find((x) => x.kind === 'water');
      if (z) z.r = r;
      else phys.zones.push({ kind: 'water', x: p.body.position.x, z: p.body.position.z, r });
    }
  }
}

export function stepPhys(phys: Phys, dt: number, rng: RngHolder): void {
  phys.world.step(dt);
  for (const p of phys.props) {
    if (p.gone) continue;
    if (p.kind === 'neko' && p.walkTicks > 0) {
      p.walkTicks -= 1;
      // 卓の端まで来たら降りていく
      const r = Math.hypot(p.body.position.x, p.body.position.z);
      if (p.walkTicks === 0 || r > 9.5) {
        phys.world.removeBody(p.body);
        p.gone = true;
      }
      continue;
    }
    // 倒れたら、こぼれる
    if (p.state === 0 && (p.kind === 'yunomi' || p.kind === 'shoyu' || p.kind === 'yoji' || p.kind === 'biiru') && tipped(p.body)) {
      p.state = 1;
      const { x, z } = p.body.position;
      if (p.kind === 'yunomi' || p.kind === 'biiru') phys.zones.push({ kind: 'tea', x, z, r: 1.7 });
      if (p.kind === 'shoyu') phys.zones.push({ kind: 'soy', x, z, r: 1.5 });
      if (p.kind === 'yoji') {
        // 爪楊枝が散らばる（箸と同じく、立てかかったら「箸立ち」）
        for (let i = 0; i < 6; i++) makeProp(phys, 'yojiStick', x + randRange(rng, -1, 1), z + randRange(rng, -1, 1), rand(rng) * 6.28, rng);
      }
      phys.events.push({ type: 'spill', kind: p.kind });
    }
  }
  // 水たまりの上のサイコロ：お茶と水は滑り、醤油は止まる
  if (phys.zones.length) {
    for (const d of phys.dice) {
      if (d.position.y > 0.8) continue;
      for (const zn of phys.zones) {
        if (Math.hypot(d.position.x - zn.x, d.position.z - zn.z) > zn.r) continue;
        const f = zn.kind === 'soy' ? 0.85 : 1.015;
        d.velocity.x *= f;
        d.velocity.z *= f;
        if (zn.kind === 'soy') d.angularVelocity.scale(0.85, d.angularVelocity);
      }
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

export type DieSpot = 'bowl' | 'table' | 'miso' | 'jogai' | 'hashi' | 'kingyo' | 'kagami' | 'deco' | 'kami';

function touching(phys: Phys, b: CANNON.Body, pred: (p: Prop) => boolean): boolean {
  return phys.world.contacts.some((c) => {
    const other = c.bi === b ? c.bj : c.bj === b ? c.bi : null;
    return other !== null && phys.props.some((pr) => pr.body === other && pred(pr));
  });
}

/** サイコロがどこに止まったか */
export function dieSpot(phys: Phys, cfg: ChinchiroConfig, b: CANNON.Body): DieSpot {
  const p = b.position;
  if (p.y < -1.2 || Math.hypot(p.x, p.z) > cfg.tableRadius + 0.2) return 'jogai';
  const v = cfg.vessels[phys.vessel];
  if (Math.hypot(p.x, p.z) < outerRadius(v) - 0.2 && p.y < v.height + 0.8) return 'bowl';
  for (const pr of phys.props) {
    if (pr.gone) continue;
    const d = Math.hypot(p.x - pr.body.position.x, p.z - pr.body.position.z);
    if (pr.kind === 'misoshiru' && d < 0.95 && p.y < 1.4) return 'miso';
    if (pr.kind === 'kingyo' && d < 1.15 && p.y < 1.6) return 'kingyo';
    if (pr.kind === 'kagami' && d < 0.9 && p.y > pr.body.position.y + 1.0) return 'kagami';
    if (pr.kind === 'keki' && d < 1.25 && p.y > 0.85) return 'deco';
  }
  if (touching(phys, b, (pr) => pr.kind === 'ireba')) return 'kami';
  const flat = topFace(b).flatness;
  if (flat < 0.9 && touching(phys, b, (pr) => pr.kind === 'hashi' || pr.kind === 'yojiStick')) return 'hashi';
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
