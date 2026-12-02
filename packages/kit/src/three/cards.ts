// 3Dの札・十円玉と、物をなめらかに動かす仕組み。
// 札の絵（表・裏）は各ゲームが Canvas に描いて渡す（傷やシミもゲーム側が描く）。

import * as THREE from 'three';
import { coinFace } from './tex';

/** 札の実寸（メートル）。トランプは 63×88mm */
export const CARD_W = 0.063;
export const CARD_H = 0.088;
export const CARD_PX_W = 256;
export const CARD_PX_H = Math.round((256 * CARD_H) / CARD_W);

export type Painter = (g: CanvasRenderingContext2D, w: number, h: number) => void;

/** 絵をキーで使い回す（同じ傷の札は同じ絵） */
export class TexCache {
  private map = new Map<string, THREE.CanvasTexture>();
  get(key: string, paint: Painter, w = CARD_PX_W, h = CARD_PX_H): THREE.CanvasTexture {
    let t = this.map.get(key);
    if (t) return t;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    paint(c.getContext('2d')!, w, h);
    t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    this.map.set(key, t);
    if (this.map.size > 400) {
      const first = this.map.keys().next().value as string;
      this.map.get(first)?.dispose();
      this.map.delete(first);
    }
    return t;
  }
}

/** 角の丸い札の輪郭を描く（透明にした所は札が欠けて見える） */
export function cardShape(g: CanvasRenderingContext2D, w: number, h: number, r = w * 0.06): void {
  g.beginPath();
  g.moveTo(r, 0);
  g.arcTo(w, 0, w, h, r);
  g.arcTo(w, h, 0, h, r);
  g.arcTo(0, h, 0, 0, r);
  g.arcTo(0, 0, w, 0, r);
  g.closePath();
}

const planeGeo = new THREE.PlaneGeometry(CARD_W, CARD_H);
const glowTex = (() => {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 160;
  const g = c.getContext('2d')!;
  g.filter = 'blur(10px)';
  g.strokeStyle = '#fff';
  g.lineWidth = 14;
  g.strokeRect(18, 18, 92, 124);
  const t = new THREE.CanvasTexture(c);
  return t;
})();

/** 1枚の札。表は +z を向く */
export class Card3D extends THREE.Group {
  readonly front: THREE.Mesh;
  readonly back: THREE.Mesh;
  private glow: THREE.Mesh;
  private glowMat: THREE.MeshBasicMaterial;
  /** ゲーム側の目印（どの札か） */
  data: Record<string, unknown> = {};

  constructor() {
    super();
    const mk = () => new THREE.MeshStandardMaterial({ roughness: 0.55, alphaTest: 0.5, side: THREE.FrontSide });
    this.front = new THREE.Mesh(planeGeo, mk());
    this.back = new THREE.Mesh(planeGeo, mk());
    this.back.rotation.y = Math.PI;
    this.front.position.z = 0.00025;
    this.back.position.z = -0.00025;
    for (const m of [this.front, this.back]) {
      m.castShadow = true;
      m.receiveShadow = true;
      m.userData.card = this;
      this.add(m);
    }
    this.glowMat = new THREE.MeshBasicMaterial({ map: glowTex, color: '#ffd27a', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    this.glow = new THREE.Mesh(new THREE.PlaneGeometry(CARD_W * 1.45, CARD_H * 1.33), this.glowMat);
    this.glow.renderOrder = 2;
    this.add(this.glow);
  }

  setFront(t: THREE.Texture | null): void {
    const m = this.front.material as THREE.MeshStandardMaterial;
    if (m.map !== t) {
      m.map = t;
      m.color.set(t ? '#ffffff' : '#f4efe2');
      m.needsUpdate = true;
    }
  }

  setBack(t: THREE.Texture | null): void {
    const m = this.back.material as THREE.MeshStandardMaterial;
    if (m.map !== t) {
      m.map = t;
      m.needsUpdate = true;
    }
  }

  /** 縁の光（0〜1）。押せる札・選んだ札の目印 */
  setGlow(v: number, color = '#ffd27a'): void {
    this.glowMat.opacity = v;
    this.glowMat.color.set(color);
    this.glow.visible = v > 0.01;
  }
}

// ───────── 動き ─────────

export interface Pose {
  pos: THREE.Vector3;
  rot: THREE.Euler | THREE.Quaternion;
  scale?: number;
}

interface Track {
  target: { pos: THREE.Vector3; quat: THREE.Quaternion; scale: number };
  speed: number;
  flight: { from: THREE.Vector3; fromQ: THREE.Quaternion; t: number; dur: number; arc: number } | null;
}

const toQuat = (r: THREE.Euler | THREE.Quaternion) => (r instanceof THREE.Quaternion ? r.clone() : new THREE.Quaternion().setFromEuler(r));

/** 物を目標の位置へなめらかに寄せる。fly で放物線を描いて飛ばす */
export class Mover {
  private tracks = new Map<THREE.Object3D, Track>();

  /** 目標を決める（毎フレーム呼んでよい） */
  set(obj: THREE.Object3D, pose: Pose, speed = 10): void {
    const q = toQuat(pose.rot);
    const tr = this.tracks.get(obj);
    if (tr) {
      tr.target.pos.copy(pose.pos);
      tr.target.quat.copy(q);
      tr.target.scale = pose.scale ?? 1;
      tr.speed = speed;
      return;
    }
    this.tracks.set(obj, { target: { pos: pose.pos.clone(), quat: q, scale: pose.scale ?? 1 }, speed, flight: null });
  }

  /** いきなりその位置に置く */
  snap(obj: THREE.Object3D, pose: Pose): void {
    this.set(obj, pose);
    obj.position.copy(pose.pos);
    obj.quaternion.copy(toQuat(pose.rot));
    obj.scale.setScalar(pose.scale ?? 1);
  }

  /** 今の位置から目標まで、dur 秒で弧を描いて飛ぶ（目標は set で更新され続けてよい） */
  fly(obj: THREE.Object3D, dur = 0.5, arc = 0.08, from?: Pose): void {
    if (from) {
      obj.position.copy(from.pos);
      obj.quaternion.copy(toQuat(from.rot));
    }
    const tr = this.tracks.get(obj);
    if (!tr) return;
    tr.flight = { from: obj.position.clone(), fromQ: obj.quaternion.clone(), t: 0, dur, arc };
  }

  flying(obj: THREE.Object3D): boolean {
    return !!this.tracks.get(obj)?.flight;
  }

  forget(obj: THREE.Object3D): void {
    this.tracks.delete(obj);
  }

  update(dt: number): void {
    for (const [obj, tr] of this.tracks) {
      const f = tr.flight;
      if (f) {
        f.t += dt;
        const k = Math.min(1, f.t / f.dur);
        const e = k * k * k * (k * (k * 6 - 15) + 10);
        obj.position.lerpVectors(f.from, tr.target.pos, e);
        obj.position.y += Math.sin(Math.PI * e) * f.arc;
        obj.quaternion.slerpQuaternions(f.fromQ, tr.target.quat, e);
        if (k >= 1) tr.flight = null;
      } else {
        const k = 1 - Math.exp(-dt * tr.speed);
        obj.position.lerp(tr.target.pos, k);
        obj.quaternion.slerp(tr.target.quat, k);
      }
      const s = obj.scale.x + (tr.target.scale - obj.scale.x) * (1 - Math.exp(-dt * 10));
      obj.scale.setScalar(s);
    }
  }
}

// ───────── 十円玉 ─────────
const COIN_R = 0.0118;
const COIN_T = 0.0015;
let coinMats: THREE.Material[] | null = null;
function coinMaterials(): THREE.Material[] {
  if (coinMats) return coinMats;
  const f = coinFace();
  const face = new THREE.MeshStandardMaterial({ map: f.map, normalMap: f.normal, metalness: 0.85, roughness: 0.38, color: '#ffffff' });
  const edge = new THREE.MeshStandardMaterial({ color: '#a8592c', metalness: 0.85, roughness: 0.45 });
  coinMats = [edge, face, face];
  return coinMats;
}
const coinGeo = new THREE.CylinderGeometry(COIN_R, COIN_R, COIN_T, 28);

/** 十円玉の山。10枚ずつの塔に分けて並べる */
export class CoinPile extends THREE.Group {
  private coins: THREE.Mesh[] = [];
  private shown = 0;
  constructor(private perTower = 10) {
    super();
  }

  /** 枚数を変える（増えた分は上から降ってくる） */
  setCount(n: number): void {
    n = Math.max(0, Math.min(200, Math.round(n)));
    while (this.coins.length < n) {
      const m = new THREE.Mesh(coinGeo, coinMaterials());
      m.castShadow = true;
      m.receiveShadow = true;
      const i = this.coins.length;
      const tower = Math.floor(i / this.perTower);
      const k = i % this.perTower;
      const tx = (tower % 3) * COIN_R * 2.15 + (tower >= 3 ? COIN_R : 0);
      const tz = Math.floor(tower / 3) * COIN_R * 1.9;
      m.position.set(tx + (Math.random() - 0.5) * 0.0012, COIN_T / 2 + k * COIN_T, tz + (Math.random() - 0.5) * 0.0012);
      m.rotation.y = Math.random() * Math.PI * 2;
      m.userData.baseY = m.position.y;
      m.userData.drop = 0;
      this.add(m);
      this.coins.push(m);
    }
    for (let i = 0; i < this.coins.length; i++) {
      const vis = i < n;
      if (vis && !this.coins[i].visible) this.coins[i].userData.drop = i >= this.shown ? 0.05 + (i - this.shown) * 0.006 : 0;
      this.coins[i].visible = vis;
    }
    this.shown = n;
  }

  update(dt: number): void {
    for (const c of this.coins) {
      if (c.userData.drop > 0) {
        c.userData.drop = Math.max(0, c.userData.drop - dt * 0.35);
        c.position.y = c.userData.baseY + c.userData.drop;
      }
    }
  }
}
