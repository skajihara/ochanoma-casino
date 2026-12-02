// 3D描画。裸電球は本物の明かり（点光源）として天井から吊るし、振り子の角度で揺らす。
// 電球が自分側に振れると、自分の札の裏に数字が透けて浮かぶ（相手にはそれが見える）。

import * as THREE from 'three';
import { Card3D, cardShape, CoinPile } from '@ochanoma/kit/three/cards';
import { CardTable, q, T } from '@ochanoma/kit/three/table';
import { glowSprite, SERIF } from '@ochanoma/kit/three/tex';
import type { Glyph, PlayerView } from '../core/types';

const PIVOT_Y = 1.8;
const CORD = 0.95;
const PIVOT_X = -0.17;
const PAPER = '#efe3c4';
const INK = '#1d1a17';

/** 数字を描く。marker は油性マジックの手書き（テカりあり） */
function glyph(g: CanvasRenderingContext2D, value: number, x: number, y: number, size: number, color: string, mirrored: boolean, marker: boolean): void {
  g.save();
  g.translate(x, y);
  if (mirrored) g.scale(-1, 1);
  g.fillStyle = color;
  g.font = `${marker ? 900 : 800} ${size}px ${SERIF}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  if (marker) g.rotate(-0.06);
  g.fillText(String(value), 0, 0);
  if (marker) {
    g.globalCompositeOperation = 'source-atop';
    const gr = g.createLinearGradient(-size * 0.5, -size * 0.4, size * 0.5, size * 0.4);
    gr.addColorStop(0.35, 'rgba(255,255,255,0)');
    gr.addColorStop(0.5, 'rgba(210,230,255,0.75)');
    gr.addColorStop(0.65, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillText(String(value), 0, 0);
  }
  g.restore();
}

/** 札の表。本物の数字と、落書き（ある場合）を上下に。reveal は勝負のあとの公開（落書きに×） */
function faceArt(value: number, scribble: number | null, realSlot: 0 | 1, opts: { reveal?: boolean; tag?: boolean } = {}) {
  return (g: CanvasRenderingContext2D, w: number, h: number) => {
    g.save();
    cardShape(g, w, h);
    g.clip();
    g.fillStyle = PAPER;
    g.fillRect(0, 0, w, h);
    g.restore();
    g.strokeStyle = '#b8a77f';
    g.lineWidth = 4;
    cardShape(g, w, h);
    g.stroke();
    const two = scribble !== null;
    const size = two ? w * 0.38 : w * 0.52;
    const realY = !two ? h / 2 : realSlot === 0 ? h * 0.29 : h * 0.74;
    glyph(g, value, w / 2, realY, size, INK, false, false);
    if (two) {
      const sy = realSlot === 0 ? h * 0.74 : h * 0.29;
      glyph(g, scribble, w / 2, sy, size, opts.reveal ? 'rgba(29,26,23,0.5)' : INK, false, true);
      if (opts.reveal) {
        g.strokeStyle = '#b8342a';
        g.lineWidth = 8;
        g.beginPath();
        g.moveTo(w * 0.2, sy - h * 0.1);
        g.lineTo(w * 0.8, sy + h * 0.1);
        g.stroke();
      }
      if (opts.tag) {
        g.fillStyle = '#b8342a';
        g.font = `bold ${w * 0.08}px ${SERIF}`;
        g.textAlign = 'left';
        g.fillText('落書き', w * 0.06, sy - h * 0.12);
      }
    }
  };
}

function backArt(g: CanvasRenderingContext2D, w: number, h: number): void {
  g.save();
  cardShape(g, w, h);
  g.clip();
  g.fillStyle = PAPER;
  g.fillRect(0, 0, w, h);
  const m = w * 0.05;
  g.fillStyle = '#a33a2c';
  g.fillRect(m, m, w - m * 2, h - m * 2);
  g.strokeStyle = 'rgba(239,227,196,0.35)';
  g.lineWidth = 3;
  for (let i = -10; i < 14; i++) {
    g.beginPath();
    g.moveTo(i * 30, 0);
    g.lineTo(i * 30 + h, h);
    g.moveTo(i * 30, h);
    g.lineTo(i * 30 + h, 0);
    g.stroke();
  }
  g.restore();
}

/** 裏から光が当たったときの絵（発光に使う）。紙が明るく、数字は影になって裏返しに見える */
function backlitArt(glyphs: Glyph[]) {
  return (g: CanvasRenderingContext2D, w: number, h: number) => {
    g.save();
    cardShape(g, w, h);
    g.clip();
    const gr = g.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, h * 0.7);
    gr.addColorStop(0, '#fff4d8');
    gr.addColorStop(1, '#c8a060');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
    for (const gl of glyphs) {
      const one = glyphs.length === 1;
      const gy = one ? h / 2 : gl.slot === 0 ? h * 0.29 : h * 0.74;
      glyph(g, gl.value, w / 2, gy, one ? w * 0.52 : w * 0.4, '#1d1208', true, !!gl.marker);
      if (gl.marker) {
        // 深く照らすと、マジックの字だけ縁が青白く光る
        g.strokeStyle = 'rgba(120,170,255,0.9)';
        g.lineWidth = 3;
        g.save();
        g.translate(w / 2, gy);
        g.scale(-1, 1);
        g.font = `900 ${one ? w * 0.52 : w * 0.4}px ${SERIF}`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.rotate(-0.06);
        g.strokeText(String(gl.value), 0, 0);
        g.restore();
      }
    }
    g.restore();
  };
}

const glyphKey = (gs: Glyph[]) => gs.map((g) => `${g.slot}${g.value}${g.marker ? 'm' : ''}`).join(',');

export class PokerScene {
  readonly table: CardTable;
  private myCard: Card3D;
  private oppCard: Card3D;
  private pot = new CoinPile(6);
  private bulbPivot = new THREE.Group();
  private bulbGlass: THREE.Mesh;
  private bulbLight: THREE.PointLight;
  private halo: THREE.Sprite;
  private brightness = 1;
  private relightAt = -10;
  private gauge: HTMLCanvasElement;
  private trail: number[] = [];
  private pip: THREE.PerspectiveCamera;
  private pipLabel: HTMLDivElement;
  showPip = false;
  oppName = 'ばあちゃん';
  private dealtAt = -10;

  constructor(host: HTMLElement) {
    this.table = new CardTable(host, { lamp: 'none' });
    const s = this.table.room.scene;
    this.pot.scale.setScalar(1.7);
    this.pot.position.set(0.0, T, 0.02);
    s.add(this.pot);
    // 裸電球（天井から吊るす）
    this.bulbPivot.position.set(PIVOT_X, PIVOT_Y, 0);
    s.add(this.bulbPivot);
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, CORD, 6), new THREE.MeshStandardMaterial({ color: '#1a120c' }));
    cord.position.y = -CORD / 2;
    this.bulbPivot.add(cord);
    const socket = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.05, 16), new THREE.MeshStandardMaterial({ color: '#2a2a28', roughness: 0.5, metalness: 0.3 }));
    socket.position.y = -CORD - 0.01;
    this.bulbPivot.add(socket);
    this.bulbGlass = new THREE.Mesh(
      new THREE.SphereGeometry(0.034, 24, 18),
      new THREE.MeshStandardMaterial({ color: '#fff6e0', emissive: new THREE.Color('#ffcf7a'), emissiveIntensity: 3, roughness: 0.2 }),
    );
    this.bulbGlass.scale.y = 1.2;
    this.bulbGlass.position.y = -CORD - 0.065;
    this.bulbPivot.add(this.bulbGlass);
    this.halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowSprite(), transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.halo.scale.set(0.22, 0.22, 1);
    this.halo.position.y = -CORD - 0.065;
    this.bulbPivot.add(this.halo);
    this.bulbLight = new THREE.PointLight('#ffd29a', 3.2, 6, 1.5);
    this.bulbLight.position.y = -CORD - 0.065;
    this.bulbLight.castShadow = true;
    this.bulbLight.shadow.mapSize.set(1024, 1024);
    this.bulbLight.shadow.bias = -0.002;
    this.bulbLight.shadow.camera.near = 0.05;
    this.bulbPivot.add(this.bulbLight);

    this.myCard = this.table.card();
    this.oppCard = this.table.card();
    // 振れ具合の図（右上）
    this.gauge = document.createElement('canvas');
    this.gauge.className = 'gauge3d';
    this.gauge.width = 312;
    this.gauge.height = 264;
    host.appendChild(this.gauge);
    // 相手から見た自分の札
    this.pip = new THREE.PerspectiveCamera(16, 1, 0.05, 10);
    this.pip.position.set(0, 0.88, -0.75);
    this.pip.lookAt(0, T + 0.2, 0.5);
    this.pipLabel = document.createElement('div');
    this.pipLabel.className = 'pip-label';
    this.pipLabel.innerHTML = '<b>相手から見たあなたの札</b><span>電球がこちらに振れると透ける</span>';
    host.appendChild(this.pipLabel);
  }

  get overlay() {
    return this.table.overlay;
  }

  /** 電球の世界座標 */
  bulbPoint(): THREE.Vector3 {
    return this.bulbGlass.getWorldPosition(new THREE.Vector3());
  }

  dealt(): void {
    this.dealtAt = this.table.t;
  }

  relight(): void {
    this.relightAt = this.table.t;
  }

  sync(v: PlayerView): void {
    const tb = this.table;
    const t = tb.t;
    // 電球：+ が自分（手前）側
    this.bulbPivot.rotation.x = -v.bulb.angle;
    let bright = v.dark ? 0 : 1;
    const since = t - this.relightAt;
    if (!v.dark && since < 0.6) bright = Math.sin(since * 40) > 0 ? 1 : 0.15;
    this.brightness = bright;
    this.bulbLight.intensity = 3.2 * bright;
    (this.bulbGlass.material as THREE.MeshStandardMaterial).emissiveIntensity = 3 * bright;
    this.halo.material.opacity = 0.45 * bright;
    tb.room.renderer.toneMappingExposure = 0.35 + 0.8 * bright;
    // 自分の札（表をこちらに）
    const mine = this.myCard;
    mine.visible = v.me.card !== null;
    if (v.me.card !== null) {
      tb.paint(mine, { key: `pf:${v.me.card}:${v.me.scribble}:${v.me.realSlot}`, art: faceArt(v.me.card, v.me.scribble, v.me.realSlot, { tag: true }) }, { key: 'pb', art: backArt });
      const slide = Math.max(0, 1 - (t - this.dealtAt) / 0.5);
      tb.mover.set(mine, { pos: new THREE.Vector3(0.02, T + 0.19 - slide * 0.25, 0.52), rot: q(-0.4, 0, -0.04), scale: 1.75 }, 14);
      this.backlight(mine, v.me.exposure * bright, this.myGlyphs(v));
    }
    // 相手の札（裏をこちらに。勝負のあとは表）
    const opp = this.oppCard;
    const shown = v.opp.revealedCard !== null;
    opp.visible = v.phase !== 'matchEnd' || shown;
    if (shown) {
      tb.paint(opp, { key: `pr:${v.opp.revealedCard}:${v.opp.revealedScribble}`, art: faceArt(v.opp.revealedCard!, v.opp.revealedScribble, 0, { reveal: true }) }, { key: 'pb', art: backArt });
      tb.mover.set(opp, { pos: new THREE.Vector3(0, T + 0.18, -0.26), rot: q(-0.12, 0, 0.04), scale: 2.0 }, 8);
      this.backlight(opp, 0, []);
    } else {
      tb.paint(opp, null, { key: 'pb', art: backArt });
      tb.mover.set(opp, { pos: new THREE.Vector3(0, T + 0.19 + Math.sin(t * 1.3) * 0.003, -0.3), rot: q(-0.1, Math.PI, 0.04), scale: 2.0 }, 10);
      this.backlight(opp, v.opp.exposure * bright, v.opp.glyphs);
    }
    // 相手は札を胸の前に両手で持つ
    const hold = opp.position.clone().add(new THREE.Vector3(0, -0.075, 0.0));
    tb.fig.setHand('left', hold.clone().add(new THREE.Vector3(-0.05, 0, 0)));
    tb.fig.setHand('right', hold.clone().add(new THREE.Vector3(0.05, 0, 0)));
    tb.fig.lookAt(v.me.exposure > 0.3 ? mine.position.clone() : v.phase === 'betting' && v.toAct !== v.seat ? this.bulbPoint() : null);
    tb.fig.setLean(v.me.exposure > 0.3 ? 0.7 : 0);
    // 十円玉
    tb.myCoins.setCount(v.me.chips);
    tb.oppCoins.setCount(v.opp.chips);
    this.pot.setCount(v.pot);
    const ov = tb.overlay;
    ov.tag('myCoins', `あなた ${v.me.chips}枚`, () => tb.myCoins.position.clone().add(new THREE.Vector3(0.02, -0.01, 0.06)));
    ov.tag('oppCoins', `${this.oppName} ${v.opp.chips}枚`, () => tb.oppCoins.position.clone().add(new THREE.Vector3(0.02, 0.06, 0)));
    ov.tag('pot', v.pot ? `場 ${v.pot}枚` : null, () => this.pot.position.clone().add(new THREE.Vector3(0, 0.05, 0)));
    ov.tag('seeMe', v.me.exposure > 0.25 && bright > 0.5 ? 'あなたの札が透けている！' : null, () => mine.position.clone().add(new THREE.Vector3(0, 0.15, 0)), true);
    ov.tag('seeOpp', v.opp.exposure > 0.25 && bright > 0.5 && !shown ? `${this.oppName}の札が透けている！` : null, () => opp.position.clone().add(new THREE.Vector3(0, 0.2, 0)), true);
    // 振れ具合の図
    this.trail.push(v.bulb.angle);
    if (this.trail.length > 50) this.trail.shift();
    this.drawGauge(v);
  }

  /** タイトル画面：電球だけゆっくり揺らす */
  syncIdle(angle: number): void {
    this.bulbPivot.rotation.x = -angle;
    this.bulbLight.intensity = 3.2;
    (this.bulbGlass.material as THREE.MeshStandardMaterial).emissiveIntensity = 3;
    this.halo.material.opacity = 0.6;
    this.table.room.renderer.toneMappingExposure = 1.15;
    this.myCard.visible = false;
    this.oppCard.visible = false;
    this.table.holdFan(false);
    this.table.myCoins.setCount(0);
    this.table.oppCoins.setCount(0);
    this.pot.setCount(0);
    this.table.overlay.clearTags();
  }

  /** 自分の札の裏に浮かぶ数字（相手に見えているもの） */
  private myGlyphs(v: PlayerView): Glyph[] {
    if (v.me.card === null) return [];
    const two = v.me.scribble !== null;
    const out: Glyph[] = [{ slot: two ? v.me.realSlot : 0, value: v.me.card }];
    if (two) out.push({ slot: v.me.realSlot === 0 ? 1 : 0, value: v.me.scribble!, marker: Math.abs(v.bulb.angle) >= v.pendulum.markerAngle });
    return out;
  }

  /** 札の裏を発光させる（光が透けた紙と数字の影） */
  private backlight(c: Card3D, e: number, glyphs: Glyph[]): void {
    const m = c.back.material as THREE.MeshStandardMaterial;
    if (e > 0.01 && glyphs.length) {
      const tex = this.table.tex.get(`bl:${glyphKey(glyphs)}`, backlitArt(glyphs));
      if (m.emissiveMap !== tex) {
        m.emissiveMap = tex;
        m.needsUpdate = true;
      }
      m.emissive.set('#ffffff');
      m.emissiveIntensity = Math.min(1.4, e * 1.5);
      m.color.setScalar(1 - e * 0.85);
    } else {
      m.emissiveIntensity = 0;
      m.color.setScalar(1);
    }
  }

  private drawGauge(v: PlayerView): void {
    const g = this.gauge.getContext('2d')!;
    const S = 2;
    g.setTransform(S, 0, 0, S, 0, 0);
    g.clearRect(0, 0, 156, 132);
    g.fillStyle = 'rgba(20,12,6,0.78)';
    g.beginPath();
    g.roundRect(0, 0, 156, 132, 10);
    g.fill();
    const px = 78;
    const py = 22;
    const L = 70;
    const cfg = v.pendulum;
    // 横から見た図：右が自分側、左が相手側
    const zone = (from: number, to: number, color: string) => {
      g.fillStyle = color;
      g.beginPath();
      g.moveTo(px, py);
      g.arc(px, py, L + 12, Math.PI / 2 - to, Math.PI / 2 - from, false);
      g.closePath();
      g.fill();
    };
    zone(cfg.exposeStart, cfg.maxAngle, 'rgba(233,166,74,0.3)');
    zone(-cfg.maxAngle, -cfg.exposeStart, 'rgba(143,179,201,0.3)');
    g.strokeStyle = 'rgba(255,210,122,0.25)';
    g.lineWidth = 2;
    g.beginPath();
    this.trail.forEach((a, i) => {
      const sx = px + Math.sin(a) * L;
      const sy = py + Math.cos(a) * L;
      if (i === 0) g.moveTo(sx, sy);
      else g.lineTo(sx, sy);
    });
    g.stroke();
    const a = v.bulb.angle;
    const bx = px + Math.sin(a) * L;
    const by = py + Math.cos(a) * L;
    g.strokeStyle = '#a89070';
    g.beginPath();
    g.moveTo(px, py);
    g.lineTo(bx, by);
    g.stroke();
    g.fillStyle = v.dark ? '#444' : '#ffd27a';
    g.beginPath();
    g.arc(bx, by, 8, 0, Math.PI * 2);
    g.fill();
    g.font = `12px ${SERIF}`;
    g.textAlign = 'left';
    g.fillStyle = '#8fb3c9';
    g.fillText('相手が透ける', 6, 124);
    g.textAlign = 'right';
    g.fillStyle = '#e9a64a';
    g.fillText('自分が透ける', 150, 124);
    g.textAlign = 'center';
    g.fillStyle = 'rgba(239,227,196,0.75)';
    g.fillText('電球の振れ', px, 12);
  }

  render(dt: number): void {
    this.table.render(dt);
    // 相手の目（小窓）：自分の札の裏
    const r = this.table.room.renderer;
    const host = this.table.host;
    const W = host.clientWidth;
    const H = host.clientHeight;
    const pw = Math.round(W * 0.17);
    const ph = Math.round(pw * 0.9);
    const px = Math.round(W * 0.012);
    const top = Math.round(H * 0.15);
    const show = this.showPip && this.myCard.visible;
    this.pipLabel.hidden = !show;
    this.gauge.hidden = !this.showPip;
    if (show) {
      this.pip.aspect = pw / ph;
      this.pip.updateProjectionMatrix();
      r.setScissorTest(true);
      r.setScissor(px, H - top - ph, pw, ph);
      r.setViewport(px, H - top - ph, pw, ph);
      const oppVis = this.oppCard.visible;
      this.table.fig.group.visible = false;
      this.oppCard.visible = false;
      r.render(this.table.room.scene, this.pip);
      this.table.fig.group.visible = true;
      this.oppCard.visible = oppVis;
      r.setScissorTest(false);
      r.setViewport(0, 0, W, H);
      this.pipLabel.style.left = `${px}px`;
      this.pipLabel.style.top = `${top}px`;
      this.pipLabel.style.width = `${pw}px`;
      this.pipLabel.style.height = `${ph}px`;
    }
    void this.brightness;
  }

  resize(): void {
    this.table.resize();
  }
}
