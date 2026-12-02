// トランプ系ゲームの3Dの卓。部屋・相手・十円玉・札の置き場所（扇・場）をまとめる。
// ゲームはこれを持って、ビューに合わせて札を並べるだけにする。

import * as THREE from 'three';
import { Card3D, CoinPile, Mover, TexCache, type Painter } from './cards';
import { Figure3D, type FigureId, type FigureMood } from './figure';
import { Overlay } from './overlay';
import { Room3D, TABLE_Y, type RoomOptions } from './room';

export const T = TABLE_Y;
export const q = (x: number, y: number, z: number) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'ZXY'));

export interface Pose {
  pos: THREE.Vector3;
  rot: THREE.Quaternion;
}

export class CardTable {
  readonly room: Room3D;
  readonly overlay: Overlay;
  readonly mover = new Mover();
  readonly tex = new TexCache();
  fig: Figure3D;
  t = 0;
  readonly myCoins = new CoinPile();
  readonly oppCoins = new CoinPile();
  oppScale = 2.0;
  myScale = 1.25;

  constructor(
    readonly host: HTMLElement,
    opts: RoomOptions & { snacks?: boolean } = {},
  ) {
    this.room = new Room3D(host, opts);
    this.overlay = new Overlay(host);
    this.fig = new Figure3D('tome');
    this.fig.group.position.set(0, 0, -0.68);
    this.room.scene.add(this.fig.group);
    for (const p of [this.myCoins, this.oppCoins]) p.scale.setScalar(1.7);
    this.myCoins.position.set(0.27, T, 0.22);
    this.oppCoins.position.set(0.3, T, -0.2);
    this.room.scene.add(this.myCoins, this.oppCoins);
    if (opts.snacks !== false) this.addSnacks();
  }

  setOpponent(id: FigureId): void {
    if (this.fig.id === id) return;
    this.room.scene.remove(this.fig.group);
    this.fig = new Figure3D(id);
    this.fig.group.position.set(0, 0, -0.68);
    this.room.scene.add(this.fig.group);
  }

  mood(m: FigureMood, sec = 1.8): void {
    this.fig.setMood(m, sec);
  }

  say(text: string, sec = 3.2): void {
    this.overlay.speech(text, () => this.fig.headSide(), sec, true);
  }

  /** 卓の上の小物 */
  private addSnacks(): void {
    const s = this.room.scene;
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.06, 0.012, 32), new THREE.MeshStandardMaterial({ color: '#e9e2d2', roughness: 0.3 }));
    plate.position.set(-0.3, T + 0.006, -0.2);
    plate.receiveShadow = true;
    s.add(plate);
    const senbeiMat = new THREE.MeshStandardMaterial({ color: '#7a4416', roughness: 0.55 });
    for (const [x, z, r] of [[-0.32, -0.21, 0.2], [-0.28, -0.18, -0.4], [-0.3, -0.23, 1.2]] as const) {
      const sb = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.007, 24), senbeiMat);
      sb.position.set(x, T + 0.016 + Math.abs(r) * 0.004, z);
      sb.rotation.set(r * 0.1, r, r * 0.08);
      sb.castShadow = true;
      s.add(sb);
    }
    const mikanMat = new THREE.MeshStandardMaterial({ color: '#f08a1c', roughness: 0.75 });
    for (const [x, z] of [[0.36, -0.06], [0.39, -0.01], [0.34, 0.0]]) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.028, 20, 14), mikanMat);
      m.scale.y = 0.82;
      m.position.set(x, T + 0.023, z);
      m.castShadow = true;
      s.add(m);
    }
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.026, 0.07, 24), new THREE.MeshStandardMaterial({ color: '#4d6b5f', roughness: 0.35 }));
    cup.position.set(0.41, T + 0.035, 0.1);
    cup.castShadow = true;
    s.add(cup);
    const tea = new THREE.Mesh(new THREE.CircleGeometry(0.026, 24), new THREE.MeshStandardMaterial({ color: '#8a9a3a', roughness: 0.1 }));
    tea.rotation.x = -Math.PI / 2;
    tea.position.set(0.41, T + 0.066, 0.1);
    s.add(tea);
  }

  // ───────── 置き場所 ─────────
  /** 相手の扇の i 枚目（裏をこちらに向ける） */
  oppFan(n: number, i: number, lift = 0, shuffle = false): Pose {
    if (shuffle) {
      const j = Math.sin(this.t * 25 + i * 2) * 0.03;
      return { pos: new THREE.Vector3(j, T + 0.2 + Math.cos(this.t * 21 + i) * 0.01, -0.3 + i * 0.002), rot: q(-0.1, Math.PI, j * 3) };
    }
    const spread = Math.min(1.15, 0.12 * Math.max(1, n - 1));
    const a = n <= 1 ? 0 : -spread / 2 + (spread * i) / (n - 1);
    const r = 0.156;
    const pos = new THREE.Vector3(Math.sin(a) * r, T + 0.07 + Math.cos(a) * r, -0.3 + i * 0.003);
    pos.addScaledVector(new THREE.Vector3(Math.sin(a), Math.cos(a), 0), lift);
    pos.z += lift * 0.6;
    return { pos, rot: q(-0.12, Math.PI, -a) };
  }

  /** 自分の手の i 枚目（表をこちらに向ける） */
  myFan(n: number, i: number, lift = 0): Pose {
    const spread = Math.min(1.2, 0.1 * Math.max(1, n - 1));
    const a = n <= 1 ? 0 : -spread / 2 + (spread * i) / (n - 1);
    const r = 0.17;
    const pos = new THREE.Vector3(Math.sin(a) * r, T + 0.0 + Math.cos(a) * r, 0.56 + i * 0.0025);
    pos.addScaledVector(new THREE.Vector3(Math.sin(a), Math.cos(a), 0), lift);
    return { pos, rot: q(-0.42, 0, -a) };
  }

  /** 卓の上に表向きに置く（rot は卓の上での回転） */
  onTable(x: number, z: number, rot = 0, layer = 0, faceUp = true): Pose {
    return { pos: new THREE.Vector3(x, T + 0.0008 + layer * 0.0007, z), rot: q(faceUp ? -Math.PI / 2 : Math.PI / 2, 0, rot) };
  }

  /** 相手の手を扇の下に。reach を渡すとそこへ片手を伸ばす */
  holdFan(has: boolean, reach: THREE.Vector3 | null = null): void {
    const fanL = new THREE.Vector3(-0.06, T + 0.08, -0.31);
    const fanR = new THREE.Vector3(0.06, T + 0.08, -0.31);
    this.fig.setHand('left', has ? fanL : null);
    this.fig.setHand('right', reach ?? (has ? fanR : null));
  }

  // ───────── 札 ─────────
  card(): Card3D {
    const c = new Card3D();
    this.room.scene.add(c);
    return c;
  }

  remove(c: Card3D): void {
    this.room.scene.remove(c);
    this.mover.forget(c);
  }

  /** 札の並びを n 枚に合わせる */
  fit(list: Card3D[], n: number): void {
    while (list.length < n) list.push(this.card());
    while (list.length > n) this.remove(list.pop()!);
  }

  paint(c: Card3D, front: { key: string; art: Painter } | null, back: { key: string; art: Painter } | null): void {
    c.setFront(front ? this.tex.get(front.key, front.art) : null);
    c.setBack(back ? this.tex.get(back.key, back.art) : null);
  }

  pick(x: number, y: number, list: Card3D[]): Card3D | null {
    const hit = this.room.pick(x, y, list);
    return (hit?.object.userData.card as Card3D | undefined) ?? null;
  }

  render(dt: number): void {
    this.t += dt;
    this.mover.update(dt);
    this.fig.update(dt);
    this.myCoins.update(dt);
    this.oppCoins.update(dt);
    this.room.render(dt);
    this.overlay.update(dt, this.room);
  }

  resize(): void {
    this.room.resize();
  }
}
