// 3D描画。入力は DaifugoView（自分から見えるもの）だけ。
// 手前に自分の手（表）、奥に相手の手（裏）、卓の真ん中が場。地元ルールは卓の上の三角の名札。

import * as THREE from 'three';
import { Card3D } from '@ochanoma/kit/three/cards';
import { backArt, faceArt } from '@ochanoma/kit/three/cardface';
import { CardTable, q, T } from '@ochanoma/kit/three/table';
import { canvasTex, makeCanvas, SERIF } from '@ochanoma/kit/three/tex';
import { rankOf, RULE, suitOf } from '../core/cards';
import { JOKER, type CardId, type DaifugoView, type RuleId, type Seat } from '../core/types';

const BACK = { key: 'back:blue', art: backArt('#2f5b8a') };
const face = (id: CardId) => ({ key: `f:${id}`, art: faceArt({ rank: rankOf(id), suit: suitOf(id), joker: id === JOKER }) });
const FIELD = new THREE.Vector3(0.0, T, -0.02);
const STOCK = new THREE.Vector3(0.22, T, -0.07);
const SWEPT = new THREE.Vector3(-0.2, T, 0.0);

export interface SceneUi {
  selected: Set<CardId>;
  hoverCard: CardId | null;
  /** 選べる札を光らせる */
  hint: boolean;
}

/** 三角の名札（地元ルール） */
class Tent extends THREE.Group {
  private front: THREE.Mesh;
  private back: THREE.Mesh;
  rule: RuleId | null = null;
  open = false;
  constructor() {
    super();
    const geo = new THREE.PlaneGeometry(0.15, 0.068);
    const mat = () => new THREE.MeshStandardMaterial({ roughness: 0.7, side: THREE.FrontSide });
    this.front = new THREE.Mesh(geo, mat());
    this.back = new THREE.Mesh(geo, mat());
    // 2枚を山形に立てる
    this.front.position.set(0, 0.031, 0.012);
    this.front.rotation.x = -0.38;
    this.back.position.set(0, 0.031, -0.012);
    this.back.rotation.set(0.38, Math.PI, 0);
    for (const m of [this.front, this.back]) {
      m.castShadow = true;
      m.receiveShadow = true;
      this.add(m);
    }
  }
  set(rule: RuleId | null, frontOpen: boolean, backOpen: boolean): void {
    const key = `${rule}:${frontOpen}:${backOpen}`;
    if (this.userData.key === key) return;
    this.userData.key = key;
    this.rule = rule;
    (this.front.material as THREE.MeshStandardMaterial).map = tentTex(frontOpen ? rule : null);
    (this.back.material as THREE.MeshStandardMaterial).map = tentTex(backOpen ? rule : null);
    (this.front.material as THREE.MeshStandardMaterial).needsUpdate = true;
    (this.back.material as THREE.MeshStandardMaterial).needsUpdate = true;
  }
}

const tentCache = new Map<string, THREE.Texture>();
function tentTex(rule: RuleId | null): THREE.Texture {
  const key = rule ?? '?';
  const hit = tentCache.get(key);
  if (hit) return hit;
  const [c, g] = makeCanvas(512, 232);
  g.fillStyle = rule ? '#fbf3dc' : '#6b3d1f';
  g.fillRect(0, 0, 512, 232);
  g.strokeStyle = rule ? '#b8342a' : '#3d200c';
  g.lineWidth = 14;
  g.strokeRect(7, 7, 498, 218);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  if (rule) {
    g.fillStyle = '#8c1f17';
    g.font = `bold 84px ${SERIF}`;
    g.fillText(RULE[rule].name, 256, 92, 470);
    g.fillStyle = '#4a3d2a';
    g.font = `34px ${SERIF}`;
    g.fillText(RULE[rule].when, 256, 172, 470);
  } else {
    g.fillStyle = '#e9cf98';
    g.font = `bold 62px ${SERIF}`;
    g.fillText('地元ルール', 256, 100);
    g.font = `40px ${SERIF}`;
    g.fillText('？', 256, 170);
  }
  const t = canvasTex(c);
  tentCache.set(key, t);
  return t;
}

interface TrickCard {
  card: Card3D;
  id: CardId;
}

export class DaifugoScene {
  readonly table: CardTable;
  private opp: Card3D[] = [];
  private mine: Card3D[] = [];
  private trick: TrickCard[] = [];
  private swept: { card: Card3D; until: number }[] = [];
  private stock: Card3D[] = [];
  private myTents: Tent[] = [];
  private oppTents: Tent[] = [];
  private known = new Set<CardId>();
  oppName = 'ばあちゃん';

  constructor(host: HTMLElement) {
    this.table = new CardTable(host);
  }

  get overlay() {
    return this.table.overlay;
  }

  private tents(list: Tent[], n: number): void {
    while (list.length < n) {
      const t = new Tent();
      this.table.room.scene.add(t);
      list.push(t);
    }
    while (list.length > n) this.table.room.scene.remove(list.pop()!);
  }

  // ───────── 出来事 ─────────
  /** 札が出された（手から場へ飛ぶ） */
  played(v: DaifugoView, by: Seat, cards: CardId[]): void {
    const tb = this.table;
    const mine = by === v.seat;
    const layer = this.trick.length;
    cards.forEach((id, k) => {
      const c = tb.card();
      tb.paint(c, face(id), BACK);
      const n = mine ? v.me.hand.length + cards.length : v.opp.handCount + cards.length;
      const from = mine ? tb.myFan(n, Math.max(0, n - cards.length + k)) : tb.oppFan(n, Math.max(0, n - cards.length + k));
      tb.mover.snap(c, { ...from, scale: mine ? tb.myScale : tb.oppScale });
      const pose = this.fieldPose(cards.length, k, layer + k);
      tb.mover.set(c, { ...pose, scale: 1.7 });
      tb.mover.fly(c, 0.45 + k * 0.05, 0.1);
      this.trick.push({ card: c, id });
    });
  }

  private fieldPose(n: number, k: number, layer: number): { pos: THREE.Vector3; rot: THREE.Quaternion } {
    const jitter = Math.sin(layer * 12.9898) * 0.08;
    const x = FIELD.x + (k - (n - 1) / 2) * 0.06 + Math.sin(layer * 3.1) * 0.015;
    const z = FIELD.z + Math.cos(layer * 2.3) * 0.012;
    return this.table.onTable(x, z, jitter, layer);
  }

  /** 場が流れた：場の札を脇へよける */
  cleared(): void {
    const tb = this.table;
    this.trick.forEach((tc, k) => {
      const p = tb.onTable(SWEPT.x + Math.sin(k) * 0.01, SWEPT.z + Math.cos(k * 1.7) * 0.01, k * 0.4, 30 + this.swept.length + k, false);
      tb.mover.set(tc.card, { ...p, scale: 1.2 }, 8);
      tb.mover.fly(tc.card, 0.5, 0.05);
      this.swept.push({ card: tc.card, until: tb.t + 30 });
    });
    this.trick = [];
  }

  /** 新しい勝負：卓を片付ける */
  reset(): void {
    for (const tc of this.trick) this.table.remove(tc.card);
    for (const s of this.swept) this.table.remove(s.card);
    this.trick = [];
    this.swept = [];
    this.known.clear();
  }

  // ───────── 毎フレーム ─────────
  sync(v: DaifugoView, ui: SceneUi): void {
    const tb = this.table;
    const t = tb.t;
    // 相手の手
    tb.fit(this.opp, v.opp.handCount);
    this.opp.forEach((c, i) => {
      tb.paint(c, null, BACK);
      if (!tb.mover.flying(c)) tb.mover.set(c, { ...tb.oppFan(v.opp.handCount, i), scale: tb.oppScale });
      c.setGlow(0);
    });
    // 自分の手
    tb.fit(this.mine, v.me.hand.length);
    const myTurn = v.canPlay;
    this.mine.forEach((c, i) => {
      const id = v.me.hand[i];
      const fresh = c.data.id !== id;
      c.data.id = id;
      tb.paint(c, face(id), BACK);
      const sel = ui.selected.has(id);
      const hov = ui.hoverCard === id;
      const pose = tb.myFan(v.me.hand.length, i, (sel ? 0.045 : 0) + (hov ? 0.012 : 0));
      if (fresh && !this.known.has(id) && v.phase !== 'deal') {
        // 新しく来た札（罰で引いた・渡された）は山から飛んでくる
        tb.mover.set(c, { ...pose, scale: tb.myScale });
        tb.mover.fly(c, 0.5, 0.1, tb.onTable(STOCK.x, STOCK.z, 0, 2, false));
      } else if (!tb.mover.flying(c)) tb.mover.set(c, { ...pose, scale: tb.myScale });
      this.known.add(id);
      c.setGlow(sel ? 0.55 : hov && myTurn ? 0.25 : 0, sel ? '#ffd27a' : '#fff2c8');
    });
    // 場：ビューの場と合わなければ（嘘がばれて戻ったなど）作り直す
    const top = this.trick.slice(-(v.field?.cards.length ?? 0)).map((x) => x.id);
    const want = v.field?.cards ?? [];
    if (want.join(',') !== top.join(',') && !this.trick.some((x) => tb.mover.flying(x.card))) {
      for (const tc of this.trick) tb.remove(tc.card);
      this.trick = [];
      want.forEach((id, k) => {
        const c = tb.card();
        tb.paint(c, face(id), BACK);
        tb.mover.snap(c, { ...this.fieldPose(want.length, k, k), scale: 1.7 });
        this.trick.push({ card: c, id });
      });
    }
    // 流した札は少ししたら消す
    this.swept = this.swept.filter((s) => {
      if (t < s.until && this.swept.length < 40) return true;
      tb.remove(s.card);
      return false;
    });
    // 山（罰で引く札）
    const stockN = Math.min(12, Math.ceil(v.stockCount / 2));
    tb.fit(this.stock, stockN);
    this.stock.forEach((c, k) => {
      tb.paint(c, null, BACK);
      tb.mover.snap(c, { ...tb.onTable(STOCK.x + Math.sin(k) * 0.002, STOCK.z, 0.15 + Math.sin(k * 3) * 0.04, k, false), scale: 1.2 });
    });
    // 地元ルールの名札
    const mineRules = [...v.me.rules.map((r) => ({ r, shown: false })), ...v.me.shown.map((r) => ({ r, shown: true }))];
    this.tents(this.myTents, mineRules.length);
    this.myTents.forEach((tn, k) => {
      const { r, shown } = mineRules[k];
      tn.set(r, true, shown);
      tn.position.set(-0.31 + k * 0.05, T, 0.1 + k * 0.15);
      tn.rotation.set(0, 0.45, 0);
      tn.scale.setScalar(v.pending?.rule === r && v.pending.by === v.seat ? 1.2 : 1);
    });
    const oppTotal = Math.max(v.opp.shownMax, v.opp.shown.length);
    this.tents(this.oppTents, oppTotal);
    this.oppTents.forEach((tn, k) => {
      const r = v.opp.shown[k] ?? null;
      tn.set(r, !!r, false);
      tn.position.set(-0.12 + k * 0.17, T, -0.17);
      tn.rotation.set(0, 0, 0);
    });
    // 十円玉
    tb.myCoins.setCount(v.me.coins);
    tb.oppCoins.setCount(v.opp.coins);
    // 相手の手と視線
    tb.holdFan(v.opp.handCount > 0);
    tb.fig.setLean(v.toAct !== v.seat && v.phase === 'play' ? 0.4 : 0);
    tb.fig.lookAt(v.phase === 'challenge' ? tb.room.camera.position.clone() : v.field ? FIELD.clone() : null);
    // 札（文字）
    const ov = tb.overlay;
    ov.tag('myCoins', `あなた ${v.me.coins}枚`, () => tb.myCoins.position.clone().add(new THREE.Vector3(0.02, -0.01, 0.06)));
    ov.tag('oppCoins', `${this.oppName} ${v.opp.coins}枚`, () => tb.oppCoins.position.clone().add(new THREE.Vector3(0.02, 0.06, 0)));
    ov.tag('oppHand', v.opp.handCount ? `残り${v.opp.handCount}枚` : null, () => new THREE.Vector3(0.24, T + 0.2, -0.32));
    ov.tag('stock', `山 ${v.stockCount}枚`, () => STOCK.clone().add(new THREE.Vector3(0, 0.04, 0.05)));
    const pend = v.pending;
    ov.tag(
      'field',
      pend ? `宣言：${RULE[pend.rule].name}（${RULE[pend.rule].does}）` : v.field ? null : v.phase === 'play' ? '場は空（何を出してもいい）' : null,
      () => FIELD.clone().add(new THREE.Vector3(0, 0.09, 0)),
      !!pend,
    );
    ov.tag('rev', v.revolution !== v.jback ? (v.revolution ? '革命中：強さが逆' : '11バック中：強さが逆') : null, () => FIELD.clone().add(new THREE.Vector3(0, 0.0, 0.12)), true);
    ov.tag('myRules', mineRules.length ? 'あなたの地元ルール' : null, () => new THREE.Vector3(-0.3, T + 0.1, 0.12));
    ov.tag('oppRules', oppTotal ? `${this.oppName}の地元ルール` : null, () => new THREE.Vector3(-0.04, T + 0.1, -0.17));
    void myTurn;
  }

  /** 画面の点の下の自分の札 */
  pickMine(x: number, y: number): CardId | null {
    const c = this.table.pick(x, y, this.mine);
    return c ? (c.data.id as CardId) : null;
  }

  /** 自分の札の位置（文字を出す所） */
  myHandPoint(): THREE.Vector3 {
    return new THREE.Vector3(0, T + 0.3, 0.5);
  }

  oppPoint(): THREE.Vector3 {
    return new THREE.Vector3(0, T + 0.32, -0.3);
  }

  fieldPoint(): THREE.Vector3 {
    return FIELD.clone().add(new THREE.Vector3(0, 0.12, 0));
  }

  render(dt: number): void {
    this.table.render(dt);
  }

  resize(): void {
    this.table.resize();
  }
}

export { q };
