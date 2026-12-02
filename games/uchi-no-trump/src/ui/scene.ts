// 3D描画。入力は TrumpView（自分の席から見えるもの）だけ。通信対戦の相手側でもそのまま使える。
// 自分は手前（+z）、相手は奥（-z）。相手は札を扇に持ち、こちらには裏（傷）が見える。

import * as THREE from 'three';
import { Card3D, CARD_H, CoinPile, Mover, TexCache } from '@ochanoma/kit/three/cards';
import { Figure3D, type FigureMood } from '@ochanoma/kit/three/figure';
import { Overlay } from '@ochanoma/kit/three/overlay';
import { Room3D, TABLE_Y } from '@ochanoma/kit/three/room';
import type { Mark, OwnCard, TrumpView } from '../core/types';
import { backPainter, facePainter, markKey } from './cardart';

const T = TABLE_Y;
const OPP_SCALE = 2.1;
const MY_SCALE = 1.25;
const DISCARD = new THREE.Vector3(-0.24, T + 0.001, 0.03);
const POT = new THREE.Vector3(0.12, T, -0.05);

export interface SceneUi {
  /** 自分が指を置いている相手の札 */
  myHover: number | null;
  tool: 'fold' | 'stain' | 'pop' | null;
  myCursor: { index: number; u: number; v: number } | null;
  /** 押せる札を光らせるか */
  hintDraw: boolean;
}

const q = (x: number, y: number, z: number) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'ZXY'));

export class TrumpScene {
  readonly room: Room3D;
  readonly overlay: Overlay;
  private mover = new Mover();
  private tex = new TexCache();
  fig: Figure3D;
  private opp: Card3D[] = [];
  private mine: Card3D[] = [];
  private discards: Card3D[] = [];
  private loose: { card: Card3D; until: number }[] = [];
  private myCoins = new CoinPile();
  private oppCoins = new CoinPile();
  private pot = new CoinPile(6);
  private t = 0;
  private pip: THREE.PerspectiveCamera;
  private pipLabel: HTMLDivElement;
  private cursor: THREE.Mesh;
  showPip = true;
  private flipMine = false;
  private bigPip = false;
  private pipNow = { x: 0, y: 0, w: 0, h: 0 };

  constructor(private host: HTMLElement) {
    this.room = new Room3D(host);
    this.overlay = new Overlay(host);
    this.fig = new Figure3D('tome');
    this.fig.group.position.set(0, 0, -0.68);
    this.room.scene.add(this.fig.group);
    const s = this.room.scene;
    this.myCoins.position.set(0.27, T, 0.22);
    this.oppCoins.position.set(0.3, T, -0.2);
    this.pot.position.copy(POT);
    for (const p of [this.myCoins, this.oppCoins, this.pot]) p.scale.setScalar(1.7);
    s.add(this.myCoins, this.oppCoins, this.pot);
    this.addSnacks();
    // 相手の目（自分の手が相手からどう見えているか）
    this.pip = new THREE.PerspectiveCamera(11, 16 / 9, 0.05, 10);
    this.pip.position.set(0, 0.88, -0.72);
    this.pip.lookAt(0, T + 0.17, 0.56);
    this.pipLabel = document.createElement('div');
    this.pipLabel.className = 'pip-label';
    this.pipLabel.innerHTML = '<b>相手から見たあなたの手</b><span class="small">裏の傷は相手に丸見え</span><span class="bigtext">ここをクリックして細工（左右は相手から見た向き）</span>';
    host.appendChild(this.pipLabel);
    // 道具を当てる場所の目印
    this.cursor = new THREE.Mesh(new THREE.RingGeometry(0.006, 0.009, 24), new THREE.MeshBasicMaterial({ color: '#ffe08a', depthTest: false, transparent: true }));
    this.cursor.renderOrder = 5;
    this.cursor.visible = false;
    s.add(this.cursor);
  }

  setOpponent(id: 'tome' | 'kenji' | 'shigeru'): void {
    if (this.fig.id === id) return;
    this.room.scene.remove(this.fig.group);
    this.fig = new Figure3D(id);
    this.fig.group.position.set(0, 0, -0.68);
    this.room.scene.add(this.fig.group);
  }

  mood(m: FigureMood, sec = 1.8): void {
    this.fig.setMood(m, sec);
  }

  say(text: string): void {
    this.overlay.speech(text, () => this.fig.headSide(), 3.2, true);
  }

  /** 卓の上の小物（せんべい・みかん・湯呑み） */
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
    for (const [x, z] of [[0.33, -0.08], [0.36, -0.03], [0.31, -0.02]]) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.028, 20, 14), mikanMat);
      m.scale.y = 0.82;
      m.position.set(x, T + 0.023, z);
      m.castShadow = true;
      s.add(m);
    }
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.026, 0.07, 24), new THREE.MeshStandardMaterial({ color: '#4d6b5f', roughness: 0.35 }));
    cup.position.set(-0.36, T + 0.035, 0.16);
    cup.castShadow = true;
    s.add(cup);
    const tea = new THREE.Mesh(new THREE.CircleGeometry(0.026, 24), new THREE.MeshStandardMaterial({ color: '#8a9a3a', roughness: 0.1 }));
    tea.rotation.x = -Math.PI / 2;
    tea.position.set(-0.36, T + 0.066, 0.16);
    s.add(tea);
  }

  // ───────── 置き場所 ─────────
  /** 相手の扇の i 枚目（裏をこちらに向ける） */
  private oppPose(n: number, i: number, lift: number, shuffle: boolean): { pos: THREE.Vector3; rot: THREE.Quaternion } {
    if (shuffle) {
      const j = Math.sin(this.t * 25 + i * 2) * 0.03;
      return { pos: new THREE.Vector3(j, T + 0.2 + Math.cos(this.t * 21 + i) * 0.01, -0.3 + i * 0.002), rot: q(-0.1, Math.PI, j * 3) };
    }
    const spread = Math.min(1.15, 0.14 * Math.max(1, n - 1));
    const a = n <= 1 ? 0 : -spread / 2 + (spread * i) / (n - 1);
    const r = 0.12;
    const pos = new THREE.Vector3(Math.sin(a) * r * 1.3, T + 0.07 + Math.cos(a) * r * 1.3, -0.3 + i * 0.003);
    const up = new THREE.Vector3(Math.sin(a), Math.cos(a), 0);
    pos.addScaledVector(up, lift);
    pos.z += lift * 0.6;
    return { pos, rot: q(-0.12, Math.PI, -a) };
  }

  /** 自分の手の i 枚目（表をこちらに向ける。flip なら裏を向ける） */
  private myPose(n: number, i: number, lift: number, shuffle: boolean, flip: boolean): { pos: THREE.Vector3; rot: THREE.Quaternion } {
    if (shuffle) {
      const j = Math.sin(this.t * 25 + i * 2) * 0.03;
      return { pos: new THREE.Vector3(j, T + 0.17, 0.56 - i * 0.002), rot: q(-0.42, flip ? Math.PI : 0, j * 3) };
    }
    const spread = Math.min(1.0, 0.13 * Math.max(1, n - 1));
    const a = n <= 1 ? 0 : -spread / 2 + (spread * i) / (n - 1);
    const r = 0.15;
    const pos = new THREE.Vector3(Math.sin(a) * r, T + 0.02 + Math.cos(a) * r, 0.56 + i * 0.0025);
    const up = new THREE.Vector3(Math.sin(a), Math.cos(a), 0);
    pos.addScaledVector(up, lift);
    return { pos, rot: q(-0.42, flip ? Math.PI : 0, -a) };
  }

  /** 札の世界座標（相手の手が伸びる先など） */
  myCardPoint(n: number, i: number): THREE.Vector3 {
    return this.myPose(n, i, 0.03, false, false).pos;
  }

  oppCardPoint(n: number, i: number): THREE.Vector3 {
    const p = this.oppPose(n, i, 0, false).pos;
    return p.add(new THREE.Vector3(0, CARD_H * 0.4, 0.02));
  }

  // ───────── 札の作成 ─────────
  private card(): Card3D {
    const c = new Card3D();
    this.room.scene.add(c);
    return c;
  }

  private dress(c: Card3D, marks: Mark[], face: OwnCard | null): void {
    const mk = markKey(marks);
    c.setBack(this.tex.get(`b:${mk}`, backPainter(marks)));
    c.setFront(face ? this.tex.get(`f:${face.rank}:${face.suit}:${face.joker ? 1 : 0}:${mk}`, facePainter(face, marks)) : null);
  }

  private fit(list: Card3D[], n: number): void {
    while (list.length < n) list.push(this.card());
    while (list.length > n) {
      const c = list.pop()!;
      this.room.scene.remove(c);
      this.mover.forget(c);
    }
  }

  // ───────── 出来事に合わせた動き ─────────
  /** 自分が引いた。揃ったら2枚を捨て札へ、ジョーカーなら手に入る */
  myDraw(v: TrumpView, index: number, paired: boolean, rank: number | undefined, insertAt: number | undefined, mateIndex: number | undefined): void {
    const nBefore = v.opp.hand.length + 1;
    const from = this.oppPose(nBefore, index, 0, false);
    if (paired) {
      const a = this.card();
      this.dress(a, [], { id: 0, rank: rank ?? 1, suit: 1, joker: false, marks: [] });
      this.mover.snap(a, { ...from, scale: OPP_SCALE });
      this.toDiscard(a, 0.55);
      const mate = this.card();
      this.dress(mate, [], { id: 0, rank: rank ?? 1, suit: 0, joker: false, marks: [] });
      const myBefore = v.me.hand.length + 1;
      const mp = this.myPose(myBefore, mateIndex ?? 0, 0, false, false);
      this.mover.snap(mate, { ...mp, scale: MY_SCALE });
      this.toDiscard(mate, 0.5);
    } else {
      // ジョーカーが来た：自分の手の insertAt に飛んでくる
      const at = insertAt ?? 0;
      this.sync(v, { myHover: null, tool: null, myCursor: null, hintDraw: false });
      const c = this.mine[at];
      if (c) this.mover.fly(c, 0.6, 0.12, { ...from });
    }
  }

  /** 相手が引いた */
  oppDraw(v: TrumpView, index: number, paired: boolean, rank: number | undefined, insertAt: number | undefined): void {
    const myBefore = v.me.hand.length + 1;
    const from = this.myPose(myBefore, index, 0, false, false);
    if (paired) {
      const a = this.card();
      this.dress(a, [], { id: 0, rank: rank ?? 1, suit: 2, joker: false, marks: [] });
      this.mover.snap(a, { ...from, scale: MY_SCALE });
      this.toDiscard(a, 0.55);
      const b = this.card();
      this.dress(b, [], { id: 0, rank: rank ?? 1, suit: 3, joker: false, marks: [] });
      this.mover.snap(b, { ...this.oppPose(v.opp.hand.length + 1, Math.min(v.opp.hand.length, index), 0, false), scale: OPP_SCALE });
      this.toDiscard(b, 0.6);
    } else {
      const at = insertAt ?? 0;
      this.sync(v, { myHover: null, tool: null, myCursor: null, hintDraw: false });
      const c = this.opp[at];
      if (c) this.mover.fly(c, 0.6, 0.1, { ...from });
    }
  }

  private toDiscard(c: Card3D, dur: number): void {
    const k = this.discards.length + this.loose.length;
    const ang = ((k * 47) % 100) / 100;
    const pos = this.discardSpot(k);
    this.mover.set(c, { pos, rot: q(-Math.PI / 2, 0, ang * 2 - 1), scale: 1 }, 12);
    this.mover.fly(c, dur, 0.12);
    this.loose.push({ card: c, until: this.t + dur + 0.1 });
  }

  private discardSpot(k: number): THREE.Vector3 {
    return DISCARD.clone().add(new THREE.Vector3(Math.cos(k * 2.3) * 0.035, 0.0006 * (k % 16) + 0.001, Math.sin(k * 1.7) * 0.03));
  }

  /** 勝負が変わったら捨て札を片付ける */
  clearTable(): void {
    for (const c of [...this.discards, ...this.loose.map((l) => l.card)]) {
      this.room.scene.remove(c);
      this.mover.forget(c);
    }
    this.discards = [];
    this.loose = [];
  }

  // ───────── 毎フレーム ─────────
  sync(v: TrumpView, ui: SceneUi): void {
    const t = this.t;
    // 相手の手
    this.fit(this.opp, v.opp.hand.length);
    const oppShuffle = v.opp.shuffling > 0;
    const myTurn = v.phase === 'play' && v.toAct === v.seat;
    this.opp.forEach((c, i) => {
      const hovered = myTurn && ui.myHover === i;
      const lift = (v.opp.popped === i && !oppShuffle ? 0.04 : 0) + (hovered ? 0.03 : 0);
      this.dress(c, v.opp.hand[i].marks, null);
      const p = this.oppPose(v.opp.hand.length, i, lift, oppShuffle);
      if (hovered) p.pos.z += 0.06;
      if (!this.mover.flying(c)) this.mover.set(c, { ...p, scale: hovered ? OPP_SCALE * 1.25 : OPP_SCALE }, oppShuffle ? 30 : 12);
      const pulse = 0.08 + 0.07 * Math.sin(t * 4 + i * 0.6);
      c.setGlow(hovered ? 1 : ui.hintDraw && myTurn ? pulse : 0);
      c.data.index = i;
    });
    // 自分の手
    this.bigPip = ui.tool === 'fold' || ui.tool === 'stain';
    this.flipMine = false;
    this.fit(this.mine, v.me.hand.length);
    const myShuffle = v.me.shuffling > 0;
    const oppTurn = v.phase === 'play' && v.toAct !== v.seat;
    this.mine.forEach((c, i) => {
      const own = v.me.hand[i];
      this.dress(c, own.marks, own);
      const theirHover = oppTurn && v.hover === i;
      const lift = (v.me.popped === i && !myShuffle ? 0.035 : 0) + (theirHover ? 0.02 : 0);
      const p = this.myPose(v.me.hand.length, i, lift, myShuffle, this.flipMine);
      if (!this.mover.flying(c)) this.mover.set(c, { ...p, scale: MY_SCALE }, myShuffle ? 30 : 12);
      const cur = ui.myCursor?.index === i && ui.tool !== null;
      c.setGlow(cur ? 0.9 : theirHover ? 0.6 : 0, theirHover ? '#9fc4ff' : '#ffd27a');
      c.data.index = i;
    });
    // 道具の目印
    const cur = ui.myCursor;
    if (cur && (ui.tool === 'fold' || ui.tool === 'stain') && this.mine[cur.index]) {
      const card = this.mine[cur.index];
      const u = ui.tool === 'fold' ? (cur.u < 0.5 ? 0.08 : 0.92) : cur.u;
      const vv = ui.tool === 'fold' ? (cur.v < 0.5 ? 0.06 : 0.94) : cur.v;
      // 裏の面の左右（相手から見て左が u=0）は、札の向きでは +x 側
      const local = new THREE.Vector3((0.5 - u) * 0.063, (0.5 - vv) * CARD_H, -0.002);
      this.cursor.position.copy(card.localToWorld(local));
      this.cursor.quaternion.copy(card.getWorldQuaternion(new THREE.Quaternion())).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI));
      this.cursor.visible = true;
    } else this.cursor.visible = false;
    // 捨て札（数に合わせて山にする。飛んでいる札も数える）
    this.loose = this.loose.filter((l) => {
      if (t < l.until) return true;
      this.discards.push(l.card);
      return false;
    });
    const want = Math.min(16, v.discards.length);
    while (this.discards.length + this.loose.length < want) {
      const k = this.discards.length;
      const c = this.card();
      const rank = v.discards[k] ?? 1;
      this.dress(c, [], { id: 0, rank, suit: (k * 3) % 4, joker: false, marks: [] });
      this.mover.snap(c, { pos: this.discardSpot(k), rot: q(-Math.PI / 2, 0, (((k * 47) % 100) / 100) * 2 - 1) });
      this.discards.push(c);
    }
    while (this.discards.length + this.loose.length > Math.max(want, this.loose.length) && this.discards.length) {
      const c = this.discards.shift()!;
      this.room.scene.remove(c);
      this.mover.forget(c);
    }
    // 十円玉
    this.myCoins.setCount(v.me.coins);
    this.oppCoins.setCount(v.opp.coins);
    this.pot.setCount(v.phase === 'matchEnd' ? 0 : v.stake);
    // 相手の手：扇を持つ／こちらの札に手を伸ばす
    const fanL = new THREE.Vector3(-0.06, T + 0.08, -0.31);
    const fanR = new THREE.Vector3(0.06, T + 0.08, -0.31);
    if (oppTurn && v.hover !== null && v.hover < v.me.hand.length) {
      this.fig.setHand('right', this.myPose(v.me.hand.length, v.hover, 0.03, false, false).pos.add(new THREE.Vector3(0, 0.07, -0.02)));
      this.fig.setLean(1);
      this.fig.lookAt(this.myCardPoint(v.me.hand.length, v.hover));
    } else if (oppTurn) {
      this.fig.setHand('right', new THREE.Vector3(0.03, T + 0.16, 0.12));
      this.fig.setLean(0.6);
      this.fig.lookAt(new THREE.Vector3(0, T + 0.1, 0.36));
    } else {
      this.fig.setHand('right', v.opp.hand.length ? fanR : null);
      this.fig.setLean(0);
      this.fig.lookAt(myTurn && ui.myHover !== null ? this.room.camera.position.clone() : null);
    }
    this.fig.setHand('left', v.opp.hand.length ? fanL : null);
    // 自分が引く番は、相手の札に顔を近づける
    if (myTurn && v.opp.shuffling === 0) this.room.setView({ x: 0, y: 0.9, z: 0.72 }, { x: 0, y: 0.6, z: -0.32 });
    else this.room.setView();
    // 卓の上の札
    this.overlay.tag('myCoins', `あなた ${v.me.coins}枚`, () => this.myCoins.position.clone().add(new THREE.Vector3(0.02, -0.01, 0.06)));
    this.overlay.tag('oppCoins', `${this.oppName} ${v.opp.coins}枚`, () => this.oppCoins.position.clone().add(new THREE.Vector3(0.02, 0.06, 0)));
    this.overlay.tag('pot', v.phase === 'matchEnd' ? null : `賭け金 ${v.stake}枚`, () => POT.clone().add(new THREE.Vector3(0.01, 0.05, 0)), v.stake > 1);
    this.overlay.tag('discard', v.discards.length ? `捨て札 ${v.discards.length}枚` : null, () => DISCARD.clone().add(new THREE.Vector3(0, 0.03, 0.08)));
  }

  oppName = 'ばあちゃん';

  /** 画面の点の下の相手の札 */
  pickOpp(x: number, y: number): number | null {
    const hit = this.room.pick(x, y, this.opp);
    const c = hit?.object.userData.card as Card3D | undefined;
    return c ? (c.data.index as number) : null;
  }

  /** 画面の点の下の自分の札。u,v は裏から見た位置（左上が 0,0） */
  pickMine(x: number, y: number): { index: number; u: number; v: number; face: boolean } | null {
    const r = this.room.renderer.domElement.getBoundingClientRect();
    const p = this.pipNow;
    const inPip = this.pipLabel.hidden === false && x >= r.left + p.x && x <= r.left + p.x + p.w && y >= r.top + p.y && y <= r.top + p.y + p.h;
    const hit = inPip ? this.room.pick(x, y, this.mine, this.pip, new DOMRect(r.left + p.x, r.top + p.y, p.w, p.h)) : this.room.pick(x, y, this.mine);
    const c = hit?.object.userData.card as Card3D | undefined;
    if (!c || !hit?.uv) return null;
    const isBack = hit.object === c.back;
    return { index: c.data.index as number, u: hit.uv.x, v: 1 - hit.uv.y, face: !isBack };
  }

  render(dt: number): void {
    this.t += dt;
    this.mover.update(dt);
    this.fig.update(dt);
    this.myCoins.update(dt);
    this.oppCoins.update(dt);
    this.pot.update(dt);
    this.room.render(dt);
    this.overlay.update(dt, this.room);
    // 相手の目（小窓）
    const r = this.room.renderer;
    const W = this.host.clientWidth;
    const H = this.host.clientHeight;
    // 道具を選んでいる間は大きくして、そこを直接クリックできるようにする
    const goal = this.bigPip ? { x: W * 0.03, y: H * 0.2, w: W * 0.44, h: W * 0.44 * 0.62 } : { x: W * 0.012, y: H * 0.15, w: W * 0.2, h: W * 0.2 * 0.6 };
    const k = this.pipNow.w === 0 ? 1 : 1 - Math.exp(-dt * 10);
    for (const key of ['x', 'y', 'w', 'h'] as const) this.pipNow[key] += (goal[key] - this.pipNow[key]) * k;
    const px = Math.round(this.pipNow.x);
    const top = Math.round(this.pipNow.y);
    const pw = Math.round(this.pipNow.w);
    const ph = Math.round(this.pipNow.h);
    const show = this.showPip && this.mine.length > 0;
    this.pipLabel.hidden = !show;
    this.pipLabel.classList.toggle('big', this.bigPip);
    if (show) {
      this.pip.aspect = pw / ph;
      this.pip.updateProjectionMatrix();
      r.setScissorTest(true);
      r.setScissor(px, H - top - ph, pw, ph);
      r.setViewport(px, H - top - ph, pw, ph);
      this.fig.group.visible = false;
      r.render(this.room.scene, this.pip);
      this.fig.group.visible = true;
      r.setScissorTest(false);
      r.setViewport(0, 0, W, H);
      this.pipLabel.style.left = `${px}px`;
      this.pipLabel.style.top = `${top}px`;
      this.pipLabel.style.width = `${pw}px`;
      this.pipLabel.style.height = `${ph}px`;
    }
  }

  resize(): void {
    this.room.resize();
  }
}
