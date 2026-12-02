// 卓の向こうに座る相手（3Dの人形）。頭・胴・腕を簡単な形で組み、顔は表情ごとに描いた絵を頭に貼る。
// 手の位置を指定すると腕が伸びる（2関節の簡単なIK）。

import * as THREE from 'three';
import { canvasTex, cloth, makeCanvas } from './tex';

export type FigureId = 'tome' | 'kenji' | 'shigeru' | 'okan' | 'oton' | 'jiichan' | 'baachan' | 'ototo';
export type FigureMood = 'calm' | 'smug' | 'sweat' | 'shock' | 'angry' | 'think' | 'happy' | 'sad';

type Hair = 'bun' | 'pompadour' | 'balding' | 'perm' | 'side' | 'bald' | 'buzz';

interface Look {
  skin: string;
  hair: Hair;
  hairColor: string;
  outfit: string;
  pattern: 'plain' | 'stripe' | 'check' | 'dots' | 'knit';
  accent: string;
  sleeve: 'long' | 'none';
  glasses?: boolean;
  mustache?: boolean;
  beard?: boolean;
  hachimaki?: boolean;
  apron?: string;
  scale?: number;
  cheeks?: boolean;
}

const LOOKS: Record<FigureId, Look> = {
  tome: { skin: '#efcfae', hair: 'bun', hairColor: '#c9c6c0', outfit: '#6d5a86', pattern: 'knit', accent: 'rgba(0,0,0,0.12)', sleeve: 'long', glasses: true, apron: '#f3efe3', cheeks: true },
  kenji: { skin: '#e7bf96', hair: 'pompadour', hairColor: '#1b1714', outfit: '#9b2f2a', pattern: 'plain', accent: 'rgba(255,220,120,0.5)', sleeve: 'long' },
  shigeru: { skin: '#e2b48a', hair: 'balding', hairColor: '#2a2420', outfit: '#efece4', pattern: 'plain', accent: 'rgba(0,0,0,0.05)', sleeve: 'none', mustache: true, hachimaki: true },
  okan: { skin: '#f1d0ae', hair: 'perm', hairColor: '#4a2f1e', outfit: '#c66a7a', pattern: 'dots', accent: 'rgba(255,255,255,0.6)', sleeve: 'long', apron: '#f6e6c8', cheeks: true },
  oton: { skin: '#e2b48a', hair: 'side', hairColor: '#2a2420', outfit: '#6b6a4a', pattern: 'knit', accent: 'rgba(0,0,0,0.1)', sleeve: 'long', glasses: true, mustache: true },
  jiichan: { skin: '#e8c29c', hair: 'bald', hairColor: '#e8e6e0', outfit: '#5c6670', pattern: 'stripe', accent: 'rgba(255,255,255,0.15)', sleeve: 'long', glasses: true, beard: true },
  baachan: { skin: '#efcfae', hair: 'perm', hairColor: '#d8d4cc', outfit: '#8a5a3a', pattern: 'check', accent: 'rgba(0,0,0,0.15)', sleeve: 'long', apron: '#efeadc', cheeks: true },
  ototo: { skin: '#f3d2b0', hair: 'buzz', hairColor: '#1b1714', outfit: '#3c6aa8', pattern: 'stripe', accent: 'rgba(255,255,255,0.75)', sleeve: 'long', scale: 0.82, cheeks: true },
};

const FACE_W = 1024;
const FACE_H = 512;

/** 顔の絵（頭の球に貼る。中心 (512,256) が正面） */
function drawFace(look: Look, mood: FigureMood, blink: boolean): THREE.CanvasTexture {
  const [c, g] = makeCanvas(FACE_W, FACE_H);
  g.fillStyle = look.skin;
  g.fillRect(0, 0, FACE_W, FACE_H);
  // ほんのりした陰影（頬・あご）
  const shade = g.createRadialGradient(512, 240, 40, 512, 260, 300);
  shade.addColorStop(0, 'rgba(255,240,220,0.25)');
  shade.addColorStop(1, 'rgba(120,60,30,0.12)');
  g.fillStyle = shade;
  g.fillRect(0, 0, FACE_W, FACE_H);
  const cx = 512;
  const ex = 64;
  const ey = 238;
  const ink = '#2a1a12';
  g.lineCap = 'round';
  g.lineJoin = 'round';
  if (look.cheeks || mood === 'happy' || mood === 'angry') {
    g.fillStyle = mood === 'angry' ? 'rgba(220,60,40,0.35)' : 'rgba(235,110,100,0.28)';
    for (const s of [-1, 1]) {
      g.beginPath();
      g.ellipse(cx + s * 98, 292, 34, 18, 0, 0, Math.PI * 2);
      g.fill();
    }
  }
  if (mood === 'sad' || mood === 'sweat') {
    g.fillStyle = 'rgba(80,110,160,0.18)';
    g.fillRect(cx - 120, 150, 240, 70);
  }
  // 眉
  g.strokeStyle = look.hair === 'bald' || look.hairColor === '#e8e6e0' || look.hairColor === '#c9c6c0' || look.hairColor === '#d8d4cc' ? '#8a8378' : ink;
  g.lineWidth = 9;
  for (const s of [-1, 1]) {
    const bx = cx + s * ex;
    let inner = 196;
    let outer = 196;
    if (mood === 'angry') [inner, outer] = [212, 180];
    if (mood === 'sweat' || mood === 'sad') [inner, outer] = [180, 204];
    if (mood === 'shock') [inner, outer] = [172, 176];
    if (mood === 'smug' && s === 1) [inner, outer] = [184, 178];
    if (mood === 'think') [inner, outer] = s === -1 ? [186, 196] : [200, 196];
    g.beginPath();
    g.moveTo(bx - s * 22, inner);
    g.quadraticCurveTo(bx, Math.min(inner, outer) - 8, bx + s * 26, outer);
    g.stroke();
  }
  // 目
  g.fillStyle = ink;
  g.strokeStyle = ink;
  for (const s of [-1, 1]) {
    const x = cx + s * ex;
    if (blink && mood !== 'shock') {
      g.lineWidth = 7;
      g.beginPath();
      g.moveTo(x - 16, ey + 2);
      g.quadraticCurveTo(x, ey + 10, x + 16, ey + 2);
      g.stroke();
      continue;
    }
    switch (mood) {
      case 'happy':
        g.lineWidth = 8;
        g.beginPath();
        g.moveTo(x - 17, ey + 6);
        g.quadraticCurveTo(x, ey - 14, x + 17, ey + 6);
        g.stroke();
        break;
      case 'smug':
        g.lineWidth = 7;
        g.beginPath();
        g.moveTo(x - 18, ey - 2);
        g.lineTo(x + 18, ey - 2);
        g.stroke();
        g.beginPath();
        g.ellipse(x + 4, ey + 3, 9, 6, 0, 0, Math.PI);
        g.fill();
        break;
      case 'shock':
        g.fillStyle = '#fbf8f2';
        g.beginPath();
        g.ellipse(x, ey, 19, 23, 0, 0, Math.PI * 2);
        g.fill();
        g.lineWidth = 4;
        g.stroke();
        g.fillStyle = ink;
        g.beginPath();
        g.arc(x, ey + 2, 6, 0, Math.PI * 2);
        g.fill();
        break;
      case 'think':
        g.beginPath();
        g.ellipse(x + 8, ey - 4, 8, 11, 0, 0, Math.PI * 2);
        g.fill();
        break;
      case 'angry':
        g.beginPath();
        g.ellipse(x, ey + 2, 10, 9, 0, 0, Math.PI * 2);
        g.fill();
        break;
      default:
        g.beginPath();
        g.ellipse(x, ey, 9, 12, 0, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = 'rgba(255,255,255,0.85)';
        g.beginPath();
        g.arc(x - 3, ey - 5, 3, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = ink;
    }
  }
  // 口
  const my = 322;
  g.lineWidth = 7;
  g.strokeStyle = '#6b2a1e';
  g.fillStyle = '#7a2a20';
  switch (mood) {
    case 'happy':
      g.beginPath();
      g.moveTo(cx - 34, my - 6);
      g.quadraticCurveTo(cx, my + 34, cx + 34, my - 6);
      g.closePath();
      g.fill();
      g.fillStyle = '#e07a6a';
      g.beginPath();
      g.ellipse(cx, my + 12, 14, 7, 0, 0, Math.PI * 2);
      g.fill();
      break;
    case 'smug':
      g.beginPath();
      g.moveTo(cx - 26, my + 4);
      g.quadraticCurveTo(cx + 6, my + 10, cx + 30, my - 10);
      g.stroke();
      break;
    case 'shock':
      g.beginPath();
      g.ellipse(cx, my + 6, 16, 22, 0, 0, Math.PI * 2);
      g.fill();
      break;
    case 'sweat':
      g.beginPath();
      g.moveTo(cx - 28, my);
      for (let i = 0; i <= 6; i++) g.lineTo(cx - 28 + i * 9.3, my + (i % 2 ? 6 : -4));
      g.stroke();
      break;
    case 'angry':
      g.beginPath();
      g.moveTo(cx - 26, my + 10);
      g.quadraticCurveTo(cx, my - 10, cx + 26, my + 10);
      g.stroke();
      break;
    case 'sad':
      g.beginPath();
      g.moveTo(cx - 22, my + 10);
      g.quadraticCurveTo(cx, my - 4, cx + 22, my + 10);
      g.stroke();
      break;
    case 'think':
      g.beginPath();
      g.moveTo(cx - 12, my + 4);
      g.lineTo(cx + 16, my);
      g.stroke();
      break;
    default:
      g.beginPath();
      g.moveTo(cx - 22, my);
      g.quadraticCurveTo(cx, my + 12, cx + 22, my);
      g.stroke();
  }
  if (look.mustache) {
    g.fillStyle = look.hairColor;
    for (const s of [-1, 1]) {
      g.beginPath();
      g.ellipse(cx + s * 22, my - 22, 26, 10, s * -0.25, 0, Math.PI * 2);
      g.fill();
    }
  }
  if (look.beard) {
    g.fillStyle = look.hairColor;
    g.beginPath();
    g.moveTo(cx - 70, my - 10);
    g.quadraticCurveTo(cx, my + 150, cx + 70, my - 10);
    g.quadraticCurveTo(cx, my + 50, cx - 70, my - 10);
    g.fill();
  }
  return canvasTex(c);
}

/** 2関節IK：肩→肘→手。曲がる向きは pole の方 */
function solveArm(shoulder: THREE.Vector3, hand: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3): { elbow: THREE.Vector3; hand: THREE.Vector3 } {
  const d = hand.clone().sub(shoulder);
  const dist = Math.min(d.length(), l1 + l2 - 0.001);
  const dir = d.normalize();
  const h = hand.clone().copy(shoulder).addScaledVector(dir, dist);
  const cosA = (l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist);
  const a = Math.acos(THREE.MathUtils.clamp(cosA, -1, 1));
  const perp = pole.clone().sub(dir.clone().multiplyScalar(pole.dot(dir))).normalize();
  const elbow = shoulder.clone().addScaledVector(dir, Math.cos(a) * l1).addScaledVector(perp, Math.sin(a) * l1);
  return { elbow, hand: h };
}

function place(mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3, len: number): void {
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  const dir = b.clone().sub(a);
  const l = dir.length();
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  mesh.scale.set(1, l / len, 1);
}

export class Figure3D {
  readonly group = new THREE.Group();
  private body = new THREE.Group();
  private headPivot = new THREE.Group();
  private faceMat: THREE.MeshStandardMaterial;
  private faces = new Map<string, THREE.CanvasTexture>();
  private look: Look;
  private mood: FigureMood = 'calm';
  private moodUntil = 0;
  private baseMood: FigureMood = 'calm';
  private blinkAt = 2;
  private blinkUntil = 0;
  private t = 0;
  private lookTarget: THREE.Vector3 | null = null;
  private arms: { upper: THREE.Mesh; fore: THREE.Mesh; hand: THREE.Mesh; shoulder: THREE.Vector3; side: 1 | -1; target: THREE.Vector3 | null; now: THREE.Vector3 }[] = [];
  private sweat: THREE.Mesh;
  private jump = 0;
  private nod = 0;
  private lean = 0;
  private leanTarget = 0;
  readonly scale: number;

  constructor(readonly id: FigureId) {
    this.look = LOOKS[id];
    this.scale = this.look.scale ?? 1;
    this.group.add(this.body);
    this.body.scale.setScalar(this.scale);
    const L = this.look;
    const skin = new THREE.MeshStandardMaterial({ color: L.skin, roughness: 0.65 });
    const cl = cloth(L.outfit, L.pattern, L.accent, id.length);
    const outfit = new THREE.MeshStandardMaterial({ map: cl.map, normalMap: cl.normal, normalScale: new THREE.Vector2(0.5, 0.5), roughness: 0.9 });

    // 胴（正座した上半身。前後を少し薄く）
    const prof = [
      [0.0, 0.0],
      [0.25, 0.0],
      [0.26, 0.08],
      [0.2, 0.2],
      [0.165, 0.33],
      [0.17, 0.46],
      [0.185, 0.56],
      [0.15, 0.62],
      [0.06, 0.66],
      [0.045, 0.7],
      [0.0, 0.7],
    ].map(([r, y]) => new THREE.Vector2(r, y));
    const torso = new THREE.Mesh(new THREE.LatheGeometry(prof, 40), outfit);
    torso.scale.z = 0.68;
    torso.castShadow = true;
    torso.receiveShadow = true;
    this.body.add(torso);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.048, 0.08, 16), skin);
    neck.position.y = 0.68;
    this.body.add(neck);
    if (L.apron) {
      const ap = new THREE.Mesh(
        new THREE.CylinderGeometry(0.17, 0.22, 0.42, 24, 1, true, -0.9, 1.8),
        new THREE.MeshStandardMaterial({ color: L.apron, roughness: 0.95, side: THREE.DoubleSide }),
      );
      ap.scale.z = 0.72;
      ap.position.y = 0.34;
      ap.rotation.y = Math.PI / 2 - Math.PI / 2;
      this.body.add(ap);
    }
    // 頭
    this.headPivot.position.y = 0.69;
    this.body.add(this.headPivot);
    const R = 0.108;
    this.faceMat = new THREE.MeshStandardMaterial({ roughness: 0.6 });
    const head = new THREE.Mesh(new THREE.SphereGeometry(R, 48, 32), this.faceMat);
    head.rotation.y = -Math.PI / 2;
    head.scale.set(1, 1.06, 0.98);
    head.position.y = R * 0.95;
    head.castShadow = true;
    this.headPivot.add(head);
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.016, 16, 12), skin);
    nose.position.set(0, R * 0.92, R * 0.98);
    nose.scale.set(1, 0.8, 0.9);
    this.headPivot.add(nose);
    for (const s of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.02, 12, 10), skin);
      ear.scale.set(0.45, 1, 0.75);
      ear.position.set(s * R * 0.95, R * 0.92, R * 0.05);
      this.headPivot.add(ear);
    }
    this.buildHair(R);
    if (L.glasses) {
      const gm = new THREE.MeshStandardMaterial({ color: '#2a1d14', roughness: 0.3, metalness: 0.4 });
      for (const s of [-1, 1]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.003, 8, 28), gm);
        ring.position.set(s * 0.038, R * 1.08, R * 0.93);
        ring.rotation.y = s * 0.25;
        this.headPivot.add(ring);
        const lens = new THREE.Mesh(new THREE.CircleGeometry(0.025, 24), new THREE.MeshPhysicalMaterial({ color: '#ffffff', transparent: true, opacity: 0.12, roughness: 0.05, clearcoat: 1 }));
        lens.position.copy(ring.position);
        lens.rotation.y = ring.rotation.y;
        this.headPivot.add(lens);
      }
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.003, 0.003), gm);
      bridge.position.set(0, R * 1.1, R * 1.0);
      this.headPivot.add(bridge);
    }
    if (L.hachimaki) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(R * 0.97, 0.012, 8, 40), new THREE.MeshStandardMaterial({ color: '#f4f0e8', roughness: 0.9 }));
      band.rotation.x = Math.PI / 2 - 0.18;
      band.position.y = R * 1.28;
      this.headPivot.add(band);
      const knot = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 8), band.material);
      knot.position.set(0, R * 1.32, -R * 1.02);
      this.headPivot.add(knot);
    }
    // 汗（表情が sweat のときだけ見える）
    this.sweat = new THREE.Mesh(new THREE.SphereGeometry(0.014, 12, 10), new THREE.MeshPhysicalMaterial({ color: '#9fd0ff', roughness: 0.05, transmission: 0.3, clearcoat: 1 }));
    this.sweat.scale.set(0.8, 1.4, 0.6);
    this.sweat.position.set(R * 0.75, R * 1.35, R * 0.6);
    this.sweat.visible = false;
    this.headPivot.add(this.sweat);

    // 腕
    const sleeveMat = L.sleeve === 'none' ? skin : outfit;
    for (const side of [-1, 1] as const) {
      const upper = new THREE.Mesh(new THREE.CapsuleGeometry(L.sleeve === 'none' ? 0.032 : 0.045, 0.2, 6, 12), sleeveMat);
      const fore = new THREE.Mesh(new THREE.CapsuleGeometry(L.sleeve === 'none' ? 0.028 : 0.038, 0.2, 6, 12), L.sleeve === 'none' ? skin : outfit);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.027, 16, 12), skin);
      hand.scale.set(1, 0.8, 1.15);
      for (const m of [upper, fore, hand]) {
        m.castShadow = true;
        this.body.add(m);
      }
      const shoulder = new THREE.Vector3(side * 0.17, 0.58, 0);
      const rest = new THREE.Vector3(side * 0.16, 0.3, 0.2);
      this.arms.push({ upper, fore, hand, shoulder, side, target: null, now: rest.clone() });
    }
    this.setMood('calm');
  }

  private buildHair(R: number): void {
    const L = this.look;
    const mat = new THREE.MeshStandardMaterial({ color: L.hairColor, roughness: L.hair === 'pompadour' ? 0.35 : 0.85 });
    const add = (m: THREE.Mesh) => {
      m.castShadow = true;
      this.headPivot.add(m);
      return m;
    };
    const cap = (thetaLen: number, back = 0) => {
      // 後ろ・上を覆う帽子形（前は額まで。後ろに傾けて、うしろ頭は深く覆う）
      const m = new THREE.Mesh(new THREE.SphereGeometry(R * 1.05, 40, 24, 0, Math.PI * 2, 0, thetaLen), mat);
      m.position.y = R * 0.95;
      m.rotation.x = -0.62 - back;
      return add(m);
    };
    switch (L.hair) {
      case 'bun': {
        cap(Math.PI * 0.46);
        const bun = add(new THREE.Mesh(new THREE.SphereGeometry(R * 0.45, 24, 16), mat));
        bun.position.set(0, R * 2.0, -R * 0.45);
        break;
      }
      case 'pompadour': {
        cap(Math.PI * 0.44);
        const pomp = add(new THREE.Mesh(new THREE.SphereGeometry(R * 0.7, 24, 16), mat));
        pomp.scale.set(1.05, 0.62, 1.55);
        pomp.position.set(0, R * 1.8, R * 0.62);
        pomp.rotation.x = -0.25;
        break;
      }
      case 'balding': {
        const ring = add(new THREE.Mesh(new THREE.TorusGeometry(R * 0.96, R * 0.16, 10, 32, Math.PI * 1.3), mat));
        ring.rotation.x = Math.PI / 2;
        ring.rotation.z = -Math.PI * 0.15 + Math.PI;
        ring.position.y = R * 0.9;
        // 1本だけ残った毛
        const strand = add(new THREE.Mesh(new THREE.TorusGeometry(R * 0.25, 0.002, 4, 16, Math.PI), mat));
        strand.position.set(0, R * 1.98, 0);
        strand.rotation.y = Math.PI / 2;
        break;
      }
      case 'side': {
        const ring = add(new THREE.Mesh(new THREE.TorusGeometry(R * 0.97, R * 0.14, 10, 32, Math.PI * 1.3), mat));
        ring.rotation.x = Math.PI / 2;
        ring.rotation.z = -Math.PI * 0.15 + Math.PI;
        ring.position.y = R * 1.0;
        const comb = add(new THREE.Mesh(new THREE.SphereGeometry(R * 1.02, 32, 12, 0, Math.PI * 2, 0, Math.PI * 0.32), mat));
        comb.position.y = R * 0.95;
        comb.rotation.z = 0.25;
        break;
      }
      case 'perm': {
        cap(Math.PI * 0.47, 0.05);
        const curl = new THREE.SphereGeometry(R * 0.26, 12, 10);
        const n = 34;
        for (let i = 0; i < n; i++) {
          const y = 1 - (i / (n - 1)) * 0.9;
          const r = Math.sqrt(1 - y * y);
          const a = i * 2.4;
          const p = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
          if (p.z > 0.35 && p.y < 0.55) continue; // 顔の前は空ける
          const m = add(new THREE.Mesh(curl, mat));
          m.position.set(p.x * R * 1.05, R * 0.95 + p.y * R * 1.05, p.z * R * 1.05);
        }
        break;
      }
      case 'buzz': {
        cap(Math.PI * 0.45);
        break;
      }
      case 'bald': {
        const ring = add(new THREE.Mesh(new THREE.TorusGeometry(R * 0.97, R * 0.1, 8, 32, Math.PI * 1.2), mat));
        ring.rotation.x = Math.PI / 2;
        ring.rotation.z = Math.PI * 0.9;
        ring.position.y = R * 0.85;
        break;
      }
    }
  }

  setMood(m: FigureMood, seconds = 0): void {
    if (seconds > 0) {
      this.mood = m;
      this.moodUntil = this.t + seconds;
      if (m === 'shock') this.jump = 1;
      if (m === 'happy' || m === 'smug') this.nod = 1;
    } else {
      this.baseMood = m;
      if (this.t >= this.moodUntil) this.mood = m;
    }
    this.applyFace();
  }

  private applyFace(): void {
    const blink = this.t < this.blinkUntil;
    const key = `${this.mood}:${blink ? 1 : 0}`;
    let tex = this.faces.get(key);
    if (!tex) {
      tex = drawFace(this.look, this.mood, blink);
      this.faces.set(key, tex);
    }
    if (this.faceMat.map !== tex) {
      this.faceMat.map = tex;
      this.faceMat.needsUpdate = true;
    }
    this.sweat.visible = this.mood === 'sweat';
  }

  /** 頭を向ける点（ワールド座標）。null で正面 */
  lookAt(p: THREE.Vector3 | null): void {
    this.lookTarget = p ? p.clone() : null;
  }

  /** 手を置く点（ワールド座標）。null で膝の上 */
  setHand(side: 'left' | 'right', p: THREE.Vector3 | null): void {
    const arm = this.arms[side === 'left' ? 0 : 1];
    arm.target = p ? this.body.worldToLocal(p.clone()) : null;
  }

  /** 前のめり（0〜1） */
  setLean(v: number): void {
    this.leanTarget = v;
  }

  /** 頭のてっぺんのワールド座標（吹き出しの位置） */
  headTop(): THREE.Vector3 {
    return this.headPivot.localToWorld(new THREE.Vector3(0, 0.25, 0));
  }

  /** 顔の横（吹き出しを出す所） */
  headSide(): THREE.Vector3 {
    return this.headPivot.localToWorld(new THREE.Vector3(0.15, 0.16, 0));
  }

  update(dt: number): void {
    this.t += dt;
    if (this.t >= this.moodUntil && this.mood !== this.baseMood) this.mood = this.baseMood;
    if (this.t > this.blinkAt) {
      this.blinkUntil = this.t + 0.12;
      this.blinkAt = this.t + 2 + Math.random() * 3.5;
    }
    this.applyFace();
    // 呼吸・跳ね・うなずき・前のめり
    this.jump = Math.max(0, this.jump - dt * 3);
    this.nod = Math.max(0, this.nod - dt * 2.2);
    this.lean += (this.leanTarget - this.lean) * (1 - Math.exp(-dt * 5));
    const breath = Math.sin(this.t * 1.7) * 0.004;
    this.body.position.y = breath + Math.sin(this.jump * Math.PI) * 0.05;
    this.body.rotation.x = this.lean * 0.18;
    // 頭の向き
    let yaw = Math.sin(this.t * 0.4) * 0.05;
    let pitch = Math.sin(this.nod * Math.PI * 2) * 0.18;
    if (this.lookTarget) {
      const local = this.headPivot.parent!.worldToLocal(this.lookTarget.clone()).sub(this.headPivot.position);
      yaw = THREE.MathUtils.clamp(Math.atan2(local.x, local.z), -0.7, 0.7);
      pitch += THREE.MathUtils.clamp(-Math.atan2(local.y - 0.1, Math.hypot(local.x, local.z)), -0.3, 0.55);
    }
    if (this.mood === 'think') pitch -= 0.12;
    const k = 1 - Math.exp(-dt * 6);
    this.headPivot.rotation.y += (yaw - this.headPivot.rotation.y) * k;
    this.headPivot.rotation.x += (pitch - this.headPivot.rotation.x) * k;
    this.headPivot.rotation.z = this.mood === 'think' ? 0.12 : Math.sin(this.t * 0.33) * 0.03;
    // 腕
    for (const a of this.arms) {
      const rest = new THREE.Vector3(a.side * 0.14, 0.3 + Math.sin(this.t * 1.7 + a.side) * 0.004, 0.22);
      const goal = a.target ?? rest;
      a.now.lerp(goal, 1 - Math.exp(-dt * 8));
      const pole = new THREE.Vector3(a.side * 1, -1.2, -0.4);
      const s = solveArm(a.shoulder, a.now, 0.22, 0.22, pole);
      place(a.upper, a.shoulder, s.elbow, 0.2 + (this.look.sleeve === 'none' ? 0.064 : 0.09));
      place(a.fore, s.elbow, s.hand, 0.2 + (this.look.sleeve === 'none' ? 0.056 : 0.076));
      a.hand.position.copy(s.hand);
    }
  }
}
