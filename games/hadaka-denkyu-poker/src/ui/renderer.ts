// 描画。入力は PlayerView（自分の席から見えるもの）と演出用の状態だけ。
// 真の状態は見ないので、通信対戦のクライアントでもそのまま使える。

import { exposureAt } from '../core/pendulum';
import type { PlayerView } from '../core/types';
import type { Personality } from '../ai/personalities';

export const W = 1280;
export const H = 720;

const C = {
  wall: '#2a1d14',
  wallLit: '#5a3f28',
  light: '255,210,122',
  tatami: '#6b6a3a',
  tatamiLine: '#4f4e2a',
  table: '#7a4a26',
  tableEdge: '#4e2d15',
  back: '#a33a2c',
  paper: '#efe3c4',
  ink: '#1d1a17',
  coin: '#b87333',
  coinDark: '#7d4a1f',
  me: '#e9a64a',
  opp: '#8fb3c9',
};

const SERIF = '"Hiragino Mincho ProN","Yu Mincho","YuMincho","Noto Serif JP","Noto Serif CJK JP",serif';

export interface Popup {
  text: string;
  x: number;
  y: number;
  born: number;
  color: string;
  size: number;
}

export interface Fx {
  speech: { text: string; born: number } | null;
  popups: Popup[];
  trail: number[];
  handBorn: number;
  /** 点灯し直した瞬間（ちらつき演出） */
  relightAt: number;
  shakeUntil: number;
  oppMood: Mood;
  oppMoodUntil: number;
  /** 電球が切れた瞬間（店主の付け替え演出） */
  darkAt: number;
  darkSeconds: number;
}

export type Mood = 'calm' | 'smug' | 'sweat' | 'angry' | 'shock' | 'think';

export function newFx(): Fx {
  return { speech: null, popups: [], trail: [], handBorn: 0, relightAt: -10, shakeUntil: 0, oppMood: 'calm', oppMoodUntil: 0, darkAt: -10, darkSeconds: 4 };
}

const PIVOT = { x: 640, y: -20 };
const CORD = 200;

/** 振り子の角度から電球の画面上の位置と大きさを出す（手前に来るほど低く大きく見える） */
export function bulbScreen(angle: number): { x: number; y: number; s: number } {
  const z = Math.sin(angle) * CORD;
  const h = Math.cos(angle) * CORD;
  // 手前に来ると低く大きく、奥へ行くと高く小さく見える
  return { x: PIVOT.x, y: PIVOT.y + h * 0.9 + z * (z > 0 ? 0.6 : 0.35), s: 1 + (z / CORD) * 0.5 };
}

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

export class Renderer {
  private ctx: CanvasRenderingContext2D;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    this.resize();
  }

  resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = this.canvas.getBoundingClientRect();
    this.canvas.width = Math.round(rect.width * dpr);
    this.canvas.height = Math.round(rect.height * dpr);
  }

  /** タイトル画面用：電球と部屋だけ */
  drawIdle(t: number, angle: number): void {
    const ctx = this.begin();
    const b = bulbScreen(angle);
    this.drawRoom(ctx, b);
    this.drawTable(ctx);
    this.drawLighting(ctx, b, 1, t);
    this.drawBulb(ctx, b, 1, t);
    ctx.restore();
  }

  private begin(): CanvasRenderingContext2D {
    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    const sx = this.canvas.width / W;
    const sy = this.canvas.height / H;
    ctx.setTransform(sx, 0, 0, sy, 0, 0);
    return ctx;
  }

  draw(v: PlayerView, fx: Fx, t: number, opp: Personality): void {
    const ctx = this.begin();
    if (t < fx.shakeUntil) ctx.translate((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 6);
    const b = bulbScreen(v.bulb.angle);
    const sinceRelight = t - fx.relightAt;
    let brightness = v.dark ? 0 : 1;
    if (!v.dark && sinceRelight < 0.6) brightness = Math.sin(sinceRelight * 40) > 0 ? 1 : 0.15;

    this.drawRoom(ctx, b);
    this.drawOpponent(ctx, v, fx, t, opp);
    this.drawOppCard(ctx, v, t);
    this.drawTable(ctx);
    this.drawCoins(ctx, v, t);
    this.drawMyCard(ctx, v, fx, t);
    this.drawLighting(ctx, b, brightness, t);
    if (brightness > 0) this.drawBulb(ctx, b, brightness, t);
    this.drawGlowOverlays(ctx, v, t, brightness);
    if (v.dark) {
      this.drawDark(ctx, t, t - fx.darkAt, fx.darkSeconds);
      // 自分の札は手触りで分かる
      ctx.save();
      ctx.globalAlpha = 0.35;
      this.drawMyCard(ctx, { ...v, me: { ...v.me, exposure: 0 } }, fx, t);
      ctx.restore();
    }
    this.drawIncense(ctx, v, t);
    this.drawGauge(ctx, v, fx);
    this.drawHud(ctx, v, opp);
    this.drawSpeech(ctx, fx, t);
    this.drawPopups(ctx, fx, t);
    this.drawResult(ctx, v);
    ctx.restore();
  }

  // ───────── 部屋 ─────────
  private drawRoom(ctx: CanvasRenderingContext2D, b: { x: number; y: number }) {
    ctx.fillStyle = C.wall;
    ctx.fillRect(0, 0, W, H);
    // 障子（左右）
    for (const [x0, w] of [[40, 300], [940, 300]] as const) {
      ctx.fillStyle = '#3d2c1e';
      ctx.fillRect(x0, 70, w, 330);
      ctx.fillStyle = '#4a3a2a';
      ctx.fillRect(x0 + 8, 78, w - 16, 314);
      ctx.strokeStyle = '#2b1e13';
      ctx.lineWidth = 3;
      for (let i = 1; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(x0 + 8 + ((w - 16) * i) / 4, 78);
        ctx.lineTo(x0 + 8 + ((w - 16) * i) / 4, 392);
        ctx.stroke();
      }
      for (let j = 1; j < 6; j++) {
        ctx.beginPath();
        ctx.moveTo(x0 + 8, 78 + (314 * j) / 6);
        ctx.lineTo(x0 + w - 8, 78 + (314 * j) / 6);
        ctx.stroke();
      }
    }
    // カレンダー（昭和の居間らしさ）
    ctx.save();
    ctx.translate(1010, 430);
    ctx.rotate(0.03);
    ctx.fillStyle = '#d9cba6';
    ctx.fillRect(0, 0, 70, 90);
    ctx.fillStyle = '#8c2d24';
    ctx.font = `bold 34px ${SERIF}`;
    ctx.textAlign = 'center';
    ctx.fillText('28', 35, 62);
    ctx.font = `12px ${SERIF}`;
    ctx.fillStyle = '#3b2f20';
    ctx.fillText('十一月', 35, 22);
    ctx.restore();
    // 畳
    const g = ctx.createLinearGradient(0, 420, 0, H);
    g.addColorStop(0, '#4a4927');
    g.addColorStop(1, C.tatami);
    ctx.fillStyle = g;
    ctx.fillRect(0, 420, W, H - 420);
    ctx.strokeStyle = C.tatamiLine;
    ctx.lineWidth = 2;
    for (let i = 0; i < 18; i++) {
      ctx.beginPath();
      ctx.moveTo(640 + (i - 9) * 60, 420);
      ctx.lineTo(640 + (i - 9) * 170, H);
      ctx.stroke();
    }
    ctx.fillStyle = '#2f2a14';
    ctx.fillRect(0, 418, W, 6);
    // 電球のコード
    ctx.strokeStyle = '#1a120c';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(PIVOT.x, 0);
    ctx.lineTo(b.x, b.y - 18);
    ctx.stroke();
  }

  private drawTable(ctx: CanvasRenderingContext2D) {
    ctx.fillStyle = C.tableEdge;
    ctx.beginPath();
    ctx.ellipse(640, 548, 470, 100, 0, 0, Math.PI * 2);
    ctx.fill();
    const g = ctx.createRadialGradient(640, 520, 40, 640, 535, 470);
    g.addColorStop(0, '#93603a');
    g.addColorStop(1, C.table);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(640, 535, 462, 92, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(40,20,8,0.35)';
    ctx.lineWidth = 1.5;
    for (let i = 1; i < 5; i++) {
      ctx.beginPath();
      ctx.ellipse(640, 535, 462 - i * 70, 92 - i * 14, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // ───────── 人物 ─────────
  private drawOpponent(ctx: CanvasRenderingContext2D, v: PlayerView, fx: Fx, t: number, p: Personality) {
    const bob = Math.sin(t * 1.3) * 2;
    const x = 640;
    const y = 318 + bob;
    const look = {
      tome: { body: '#5b4b62', skin: '#e7c9a5', hair: '#c9c4c0' },
      kenji: { body: '#2f5b3c', skin: '#e2b98c', hair: '#5a3a22' },
      shigeru: { body: '#e8e2d2', skin: '#d9a77b', hair: '#3a2a1e' },
    }[p.id] ?? { body: '#555', skin: '#ddb', hair: '#222' };
    // 胴
    ctx.fillStyle = look.body;
    ctx.beginPath();
    ctx.moveTo(x - 150, 470);
    ctx.quadraticCurveTo(x - 140, y + 60, x, y + 50);
    ctx.quadraticCurveTo(x + 140, y + 60, x + 150, 470);
    ctx.closePath();
    ctx.fill();
    if (p.id === 'shigeru') {
      // ランニングシャツの肩ひも
      ctx.fillStyle = look.skin;
      ctx.fillRect(x - 95, y + 60, 40, 80);
      ctx.fillRect(x + 55, y + 60, 40, 80);
    }
    // 首と頭
    ctx.fillStyle = look.skin;
    ctx.fillRect(x - 22, y + 20, 44, 40);
    ctx.beginPath();
    ctx.ellipse(x, y - 20, 58, 66, 0, 0, Math.PI * 2);
    ctx.fill();
    // 髪
    ctx.fillStyle = look.hair;
    if (p.id === 'tome') {
      ctx.beginPath();
      ctx.ellipse(x, y - 62, 60, 32, 0, Math.PI, 0);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y - 96, 22, 0, Math.PI * 2);
      ctx.fill();
    } else if (p.id === 'kenji') {
      ctx.beginPath();
      ctx.moveTo(x - 62, y - 30);
      for (let i = 0; i <= 8; i++) ctx.lineTo(x - 62 + i * 15.5, y - 80 - (i % 2 ? 30 : 0));
      ctx.lineTo(x + 62, y - 30);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.ellipse(x - 50, y - 30, 12, 26, 0.2, 0, Math.PI * 2);
      ctx.ellipse(x + 50, y - 30, 12, 26, -0.2, 0, Math.PI * 2);
      ctx.fill();
      // はちまき
      ctx.fillStyle = '#f4f0e6';
      ctx.fillRect(x - 58, y - 62, 116, 14);
      ctx.fillStyle = '#b8342a';
      ctx.beginPath();
      ctx.arc(x, y - 55, 6, 0, Math.PI * 2);
      ctx.fill();
    }
    // 顔
    let mood: Mood = t < fx.oppMoodUntil ? fx.oppMood : 'calm';
    // 長考中は腕を組んで考え込む（考える時間の癖は、そのまま顔にも出る）
    const oppSeat = v.seat === 0 ? 1 : 0;
    if (mood === 'calm' && v.phase === 'betting' && v.toAct === oppSeat && !v.dark && v.turnTicksMax - v.turnTicks > 1.3 * v.tickRate) mood = 'think';
    ctx.fillStyle = '#2a1a10';
    ctx.strokeStyle = '#2a1a10';
    const blink = Math.sin(t * 2.1) > 0.985;
    for (const dx of [-20, 20]) {
      if (mood === 'shock') {
        ctx.fillStyle = '#fff8ea';
        ctx.beginPath();
        ctx.arc(x + dx, y - 16, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#2a1a10';
        ctx.beginPath();
        ctx.arc(x + dx, y - 16, 3, 0, Math.PI * 2);
        ctx.fill();
      } else if (blink || mood === 'think') {
        // 考え中は目を閉じて、片目だけ薄く開ける
        ctx.fillRect(x + dx - 7, y - 18, 14, 3);
        if (mood === 'think' && dx > 0 && Math.sin(t * 0.9) > 0.3) ctx.fillRect(x + dx - 4, y - 20, 8, 6);
      } else {
        ctx.beginPath();
        ctx.ellipse(x + dx + (mood === 'smug' ? 2 : 0), y - 16, 5, mood === 'smug' ? 3 : 6, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.lineWidth = 3;
    if (mood === 'angry' || mood === 'think') {
      // 眉
      for (const sx of [-1, 1]) {
        ctx.beginPath();
        // 怒りは眉間が下がり、考え中は眉間が上がる
        ctx.moveTo(x + sx * 32, y - 36);
        ctx.lineTo(x + sx * 10, y - 36 + (mood === 'angry' ? 8 : -5));
        ctx.stroke();
      }
    }
    ctx.beginPath();
    if (mood === 'shock') {
      ctx.ellipse(x, y + 20, 9, 13, 0, 0, Math.PI * 2);
    } else if (mood === 'angry') {
      ctx.moveTo(x - 16, y + 22);
      ctx.quadraticCurveTo(x, y + 8, x + 16, y + 22);
    } else if (mood === 'think') {
      ctx.moveTo(x - 10, y + 18);
      ctx.quadraticCurveTo(x - 2, y + 12, x + 12, y + 16);
    } else if (mood === 'smug') {
      ctx.moveTo(x - 16, y + 14);
      ctx.quadraticCurveTo(x + 4, y + 26, x + 20, y + 8);
    } else if (mood === 'sweat') {
      ctx.moveTo(x - 14, y + 20);
      ctx.lineTo(x - 5, y + 14);
      ctx.lineTo(x + 5, y + 20);
      ctx.lineTo(x + 14, y + 14);
    } else {
      ctx.moveTo(x - 12, y + 16);
      ctx.lineTo(x + 12, y + 16);
    }
    ctx.stroke();
    if (mood === 'sweat') {
      ctx.fillStyle = '#9fd3f0';
      ctx.beginPath();
      ctx.moveTo(x + 52, y - 40);
      ctx.quadraticCurveTo(x + 62, y - 20, x + 52, y - 14);
      ctx.quadraticCurveTo(x + 42, y - 20, x + 52, y - 40);
      ctx.fill();
    }
    if (mood === 'angry') {
      // 怒りの青筋
      ctx.strokeStyle = '#c0261d';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(x + 30, y - 58);
      ctx.lineTo(x + 46, y - 58);
      ctx.moveTo(x + 38, y - 66);
      ctx.lineTo(x + 38, y - 50);
      ctx.stroke();
    }
    if (mood === 'shock') {
      ctx.strokeStyle = 'rgba(40,40,80,0.55)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 5; i++) {
        ctx.beginPath();
        ctx.moveTo(x - 30 + i * 15, y - 70);
        ctx.lineTo(x - 30 + i * 15, y - 40);
        ctx.stroke();
      }
    }
    // 手（考え中はあごに手を当てる）
    ctx.fillStyle = look.skin;
    ctx.beginPath();
    ctx.ellipse(x - 52, y + 150, 20, 16, 0, 0, Math.PI * 2);
    if (mood === 'think') ctx.ellipse(x + 48, y + 30, 17, 15, -0.5, 0, Math.PI * 2);
    else ctx.ellipse(x + 52, y + 150, 20, 16, 0, 0, Math.PI * 2);
    ctx.fill();
    if (mood === 'think') {
      ctx.strokeStyle = look.body;
      ctx.lineWidth = 22;
      ctx.beginPath();
      ctx.moveTo(x + 105, y + 140);
      ctx.quadraticCurveTo(x + 100, y + 70, x + 60, y + 40);
      ctx.stroke();
    }
    void v;
  }

  // ───────── 札 ─────────
  private cardBack(ctx: CanvasRenderingContext2D, w: number, h: number) {
    rr(ctx, -w / 2, -h / 2, w, h, 8);
    ctx.fillStyle = C.paper;
    ctx.fill();
    rr(ctx, -w / 2 + 6, -h / 2 + 6, w - 12, h - 12, 5);
    ctx.fillStyle = C.back;
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = 'rgba(239,227,196,0.35)';
    ctx.lineWidth = 2;
    for (let i = -10; i < 10; i++) {
      ctx.beginPath();
      ctx.moveTo(i * 16, -h / 2);
      ctx.lineTo(i * 16 + h, h / 2);
      ctx.moveTo(i * 16, h / 2);
      ctx.lineTo(i * 16 + h, -h / 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  private numberGlyph(ctx: CanvasRenderingContext2D, value: number, x: number, y: number, size: number, color: string, mirrored: boolean, marker: boolean) {
    ctx.save();
    ctx.translate(x, y);
    if (mirrored) ctx.scale(-1, 1);
    ctx.fillStyle = color;
    ctx.font = `${marker ? 900 : 800} ${size}px ${SERIF}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (marker) ctx.rotate(-0.06);
    ctx.fillText(String(value), 0, 0);
    if (marker) {
      // 油性マジックのテカり
      ctx.save();
      ctx.globalCompositeOperation = 'source-atop';
      const g = ctx.createLinearGradient(-size * 0.5, -size * 0.4, size * 0.5, size * 0.4);
      g.addColorStop(0.35, 'rgba(255,255,255,0)');
      g.addColorStop(0.5, 'rgba(210,230,255,0.75)');
      g.addColorStop(0.65, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillText(String(value), 0, 0);
      ctx.restore();
    }
    ctx.restore();
  }

  private drawOppCard(ctx: CanvasRenderingContext2D, v: PlayerView, t: number) {
    if (v.phase === 'matchEnd' && v.opp.revealedCard === null) return;
    const w = 112;
    const h = 160;
    const x = 640;
    const y = 418 + Math.sin(t * 1.3) * 2;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(0.04);
    if (v.opp.revealedCard !== null) {
      this.cardFace(ctx, w, h, v.opp.revealedCard, v.opp.revealedScribble, null, true);
      ctx.restore();
      return;
    }
    const e = v.opp.exposure;
    this.cardBack(ctx, w, h);
    if (e > 0) {
      // 背後の電球で紙が透け、表の数字が裏返しに浮かぶ
      rr(ctx, -w / 2, -h / 2, w, h, 8);
      ctx.fillStyle = `rgba(255,236,190,${0.82 * e})`;
      ctx.fill();
      for (const g of v.opp.glyphs) {
        const gy = v.opp.glyphs.length === 1 ? 4 : g.slot === 0 ? -34 : 38;
        this.numberGlyph(ctx, g.value, 0, gy, v.opp.glyphs.length === 1 ? 56 : 44, `rgba(29,26,23,${Math.min(1, e * 1.25)})`, true, !!g.marker);
      }
    }
    ctx.restore();
  }

  private cardFace(ctx: CanvasRenderingContext2D, w: number, h: number, value: number, scribble: number | null, realSlot: 0 | 1 | null, reveal: boolean) {
    rr(ctx, -w / 2, -h / 2, w, h, 9);
    ctx.fillStyle = C.paper;
    ctx.fill();
    ctx.strokeStyle = '#b8a77f';
    ctx.lineWidth = 2;
    ctx.stroke();
    const slot = realSlot ?? 0;
    const two = scribble !== null;
    const size = two ? w * 0.38 : w * 0.5;
    const realY = !two ? 4 : slot === 0 ? -h * 0.21 : h * 0.24;
    this.numberGlyph(ctx, value, 0, realY, size, C.ink, false, false);
    if (two) {
      const sy = slot === 0 ? h * 0.24 : -h * 0.21;
      this.numberGlyph(ctx, scribble, 0, sy, size, reveal ? 'rgba(29,26,23,0.5)' : C.ink, false, true);
      if (reveal) {
        ctx.strokeStyle = '#b8342a';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(-w * 0.3, sy - h * 0.1);
        ctx.lineTo(w * 0.3, sy + h * 0.1);
        ctx.stroke();
      }
    }
  }

  private drawMyCard(ctx: CanvasRenderingContext2D, v: PlayerView, fx: Fx, t: number) {
    const card = v.me.card;
    if (card === null) return;
    const since = t - fx.handBorn;
    const slide = Math.max(0, 1 - since / 0.5);
    const w = 140;
    const h = 200;
    ctx.save();
    ctx.translate(640, 612 + slide * slide * 220);
    ctx.rotate(-0.05);
    const e = v.me.exposure;
    if (e > 0) {
      ctx.shadowColor = `rgba(${C.light},${0.9 * e})`;
      ctx.shadowBlur = 50 * e;
    }
    this.cardFace(ctx, w, h, card, v.me.scribble, v.me.realSlot, false);
    ctx.shadowBlur = 0;
    if (v.me.scribble !== null) {
      // 自分には、どちらが落書きか分かるよう小さな印を付ける
      const sy = v.me.realSlot === 0 ? h * 0.24 : -h * 0.21;
      ctx.fillStyle = '#b8342a';
      ctx.font = `13px ${SERIF}`;
      ctx.textAlign = 'left';
      ctx.fillText('落書き', w * 0.22, sy + 5);
    }
    ctx.restore();
  }

  // ───────── 十円玉（チップ） ─────────
  private coinStack(ctx: CanvasRenderingContext2D, x: number, y: number, n: number) {
    const shown = Math.min(n, 30);
    for (let i = 0; i < shown; i++) {
      const cx = x + ((i * 37) % 5) - 2;
      const cy = y - i * 4;
      ctx.fillStyle = C.coinDark;
      ctx.beginPath();
      ctx.ellipse(cx, cy + 2, 16, 7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = C.coin;
      ctx.beginPath();
      ctx.ellipse(cx, cy, 16, 7, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawCoins(ctx: CanvasRenderingContext2D, v: PlayerView, _t: number) {
    // 場
    const pot = v.pot;
    const cols = Math.ceil(pot / 8);
    for (let c = 0; c < cols; c++) this.coinStack(ctx, 860 + c * 34, 545, Math.min(8, pot - c * 8));
    ctx.fillStyle = 'rgba(239,227,196,0.8)';
    ctx.font = `17px ${SERIF}`;
    ctx.textAlign = 'left';
    ctx.fillText(`場 ${pot}枚`, 845, 585);
    // 持ち札
    this.coinStack(ctx, 300, 600, v.me.chips);
    this.coinStack(ctx, 470, 470, v.opp.chips);
  }

  // ───────── 光 ─────────
  private drawLighting(ctx: CanvasRenderingContext2D, b: { x: number; y: number; s: number }, brightness: number, _t: number) {
    const reach = 520 * b.s;
    const g = ctx.createRadialGradient(b.x, b.y + 120, 30, b.x, b.y + 160, reach + 380);
    const dark = 0.86 - brightness * 0.1;
    g.addColorStop(0, `rgba(255,190,110,${0.1 * brightness})`);
    g.addColorStop(0.35, `rgba(20,10,4,${0.25 + (1 - brightness) * 0.6})`);
    g.addColorStop(1, `rgba(5,2,0,${dark})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  private drawBulb(ctx: CanvasRenderingContext2D, b: { x: number; y: number; s: number }, brightness: number, t: number) {
    const flicker = 0.96 + Math.sin(t * 37) * 0.02 + Math.sin(t * 11) * 0.02;
    const r = 22 * b.s;
    const glow = ctx.createRadialGradient(b.x, b.y, 2, b.x, b.y, r * 9);
    glow.addColorStop(0, `rgba(${C.light},${0.75 * brightness * flicker})`);
    glow.addColorStop(0.2, `rgba(${C.light},${0.25 * brightness})`);
    glow.addColorStop(1, `rgba(${C.light},0)`);
    ctx.fillStyle = glow;
    ctx.fillRect(b.x - r * 9, b.y - r * 9, r * 18, r * 18);
    // ソケット
    ctx.fillStyle = '#2b241d';
    rr(ctx, b.x - r * 0.5, b.y - r * 1.55, r, r * 0.8, 3);
    ctx.fill();
    // ガラス
    ctx.fillStyle = `rgba(255,240,200,${0.6 + 0.4 * brightness})`;
    ctx.beginPath();
    ctx.ellipse(b.x, b.y, r * 0.85, r, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = `rgba(255,140,40,${brightness})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(b.x - r * 0.3, b.y - r * 0.1);
    ctx.lineTo(b.x - r * 0.1, b.y + r * 0.25);
    ctx.lineTo(b.x + r * 0.1, b.y - r * 0.1);
    ctx.lineTo(b.x + r * 0.3, b.y + r * 0.25);
    ctx.stroke();
  }

  /** 透けている札のまわりの光（暗さの上に重ねる） */
  private drawGlowOverlays(ctx: CanvasRenderingContext2D, v: PlayerView, _t: number, brightness: number) {
    if (brightness <= 0) return;
    const eo = v.opp.exposure;
    if (eo > 0 && v.opp.revealedCard === null) {
      const g = ctx.createRadialGradient(640, 418, 20, 640, 418, 180);
      g.addColorStop(0, `rgba(${C.light},${0.35 * eo})`);
      g.addColorStop(1, `rgba(${C.light},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(460, 220, 360, 360);
      // 光の上から、もう一度数字を描いて読めるようにする
      ctx.save();
      ctx.translate(640, 418);
      ctx.rotate(0.04);
      rr(ctx, -56, -80, 112, 160, 8);
      ctx.fillStyle = `rgba(255,236,190,${0.55 * eo})`;
      ctx.fill();
      for (const gl of v.opp.glyphs) {
        const gy = v.opp.glyphs.length === 1 ? 4 : gl.slot === 0 ? -34 : 38;
        this.numberGlyph(ctx, gl.value, 0, gy, v.opp.glyphs.length === 1 ? 56 : 44, `rgba(29,26,23,${Math.min(1, eo * 1.2)})`, true, !!gl.marker);
      }
      ctx.restore();
    }
    const em = v.me.exposure;
    if (em > 0) {
      ctx.save();
      ctx.globalAlpha = em;
      ctx.fillStyle = '#ffe9b0';
      ctx.font = `bold 26px ${SERIF}`;
      ctx.textAlign = 'center';
      ctx.fillText(em >= 0.5 ? 'あなたの札が透けている' : '札が透けはじめた', 640, 518);
      ctx.restore();
    }
  }

  /**
   * 停電：真っ暗な中を、懐中電灯を持った店主が脚立を抱えてやって来て、電球を付け替える。
   * since は切れてからの秒数、total は停電の長さ
   */
  private drawDark(ctx: CanvasRenderingContext2D, t: number, since: number, total: number) {
    ctx.fillStyle = 'rgba(0,0,0,0.9)';
    ctx.fillRect(0, 0, W, H);
    const k = Math.max(0, Math.min(1, since / Math.max(0.5, total)));
    // 0〜0.35 歩いてくる／0.35〜0.5 脚立を立てる／0.5〜0.75 登る／0.75〜1 回して付け替える
    const walk = Math.min(1, k / 0.35);
    const climb = Math.max(0, Math.min(1, (k - 0.5) / 0.25));
    const screw = Math.max(0, (k - 0.75) / 0.25);
    const ladderX = 700;
    const px = k < 0.35 ? -80 + walk * (ladderX - 40 + 80) : ladderX - 40;
    const py = 470 - climb * 190;
    const bob = k < 0.35 ? Math.abs(Math.sin(since * 9)) * 6 : 0;
    // 懐中電灯の光（上を照らす。登ったら電球のソケットへ）
    const aim = k < 0.35 ? { x: px + 220, y: 300 } : { x: PIVOT.x, y: 160 };
    ctx.save();
    const hx = px + 40;
    const hy = py - 70 - bob;
    const beam = ctx.createRadialGradient(aim.x, aim.y, 5, aim.x, aim.y, 120);
    beam.addColorStop(0, 'rgba(255,240,190,0.35)');
    beam.addColorStop(1, 'rgba(255,240,190,0)');
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    const ang = Math.atan2(aim.y - hy, aim.x - hx);
    const len = Math.hypot(aim.x - hx, aim.y - hy) + 120;
    ctx.lineTo(hx + Math.cos(ang - 0.22) * len, hy + Math.sin(ang - 0.22) * len);
    ctx.lineTo(hx + Math.cos(ang + 0.22) * len, hy + Math.sin(ang + 0.22) * len);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    // 脚立
    ctx.strokeStyle = 'rgba(150,140,120,0.9)';
    ctx.lineWidth = 6;
    if (k < 0.35) {
      // 抱えて歩く（横倒し）
      ctx.save();
      ctx.translate(px + 10, py - 60 - bob);
      ctx.rotate(-0.25);
      ctx.strokeRect(-70, -10, 140, 20);
      ctx.restore();
    } else {
      const up = Math.min(1, (k - 0.35) / 0.15);
      ctx.save();
      ctx.translate(ladderX, 560);
      ctx.beginPath();
      ctx.moveTo(-50 * up, 0);
      ctx.lineTo(0, -300 * up);
      ctx.lineTo(50 * up, 0);
      ctx.stroke();
      ctx.lineWidth = 4;
      for (let i = 1; i < 5; i++) {
        const yy = (-300 * up * i) / 5;
        const w = 50 * up * (1 - i / 5);
        ctx.beginPath();
        ctx.moveTo(-w, yy);
        ctx.lineTo(w, yy);
        ctx.stroke();
      }
      ctx.restore();
    }
    // 店主（懐中電灯に照らされた輪郭だけ）
    ctx.save();
    ctx.translate(px, py - bob);
    ctx.fillStyle = 'rgba(70,58,44,0.95)';
    ctx.beginPath();
    ctx.ellipse(0, -40, 34, 50, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, -110, 24, 0, Math.PI * 2);
    ctx.fill();
    // ねじり鉢巻き
    ctx.fillStyle = 'rgba(220,210,190,0.8)';
    ctx.fillRect(-25, -122, 50, 8);
    // 懐中電灯を持つ腕
    ctx.strokeStyle = 'rgba(70,58,44,0.95)';
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(14, -70);
    ctx.lineTo(40, -70 - bob);
    ctx.stroke();
    if (screw > 0) {
      // 新しい電球を回して付ける
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(-10, -80);
      ctx.lineTo(PIVOT.x - px - 6 + Math.sin(screw * 30) * 4, 175 - (py - bob));
      ctx.stroke();
    }
    ctx.restore();
    if (screw > 0) {
      ctx.fillStyle = `rgba(255,233,184,${0.25 + 0.2 * Math.sin(screw * 30)})`;
      ctx.beginPath();
      ctx.arc(PIVOT.x, 180, 14, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(239,227,196,0.85)';
    ctx.font = `24px ${SERIF}`;
    ctx.textAlign = 'center';
    ctx.fillText('電球が切れた。手探りで続行', 640, 330);
    ctx.font = `16px ${SERIF}`;
    ctx.fillStyle = 'rgba(239,227,196,0.55)';
    const dots = '・'.repeat(1 + (Math.floor(t * 2) % 3));
    const msg = k < 0.35 ? '店主が脚立を持ってきた' : k < 0.75 ? '店主が脚立に登っている' : '店主が電球を回している';
    ctx.fillText(`${msg}${dots}`, 640, 362);
  }

  // ───────── 線香（手番の残り時間） ─────────
  private drawIncense(ctx: CanvasRenderingContext2D, v: PlayerView, t: number) {
    let ratio = 0;
    let label = '';
    let mine = false;
    if (v.phase === 'betting') {
      ratio = v.turnTicks / v.turnTicksMax;
      mine = v.toAct === v.seat;
      label = mine ? 'あなたの番' : '相手の番';
    } else if (v.phase === 'scribble') {
      ratio = v.phaseTicks / (7 * v.tickRate);
      label = '落書きタイム';
      mine = true;
    } else return;
    const x = 180;
    const base = 548;
    const len = 150 * Math.max(0, Math.min(1, ratio));
    // 香炉
    ctx.fillStyle = '#3a3a38';
    ctx.beginPath();
    ctx.ellipse(x, base + 10, 34, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(x - 30, base - 8, 60, 18);
    ctx.fillStyle = '#5b5b57';
    ctx.beginPath();
    ctx.ellipse(x, base - 8, 30, 9, 0, 0, Math.PI * 2);
    ctx.fill();
    // 線香
    ctx.strokeStyle = '#5f7a3a';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(x, base - 8);
    ctx.lineTo(x, base - 8 - len);
    ctx.stroke();
    const tipY = base - 8 - len;
    ctx.fillStyle = `rgba(255,${120 + Math.sin(t * 9) * 40},40,1)`;
    ctx.beginPath();
    ctx.arc(x, tipY, 4, 0, Math.PI * 2);
    ctx.fill();
    // 煙
    ctx.strokeStyle = 'rgba(220,220,220,0.18)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i < 26; i++) {
      const yy = tipY - i * 5;
      const xx = x + Math.sin(t * 1.5 + i * 0.35) * (i * 0.6);
      if (i === 0) ctx.moveTo(xx, yy);
      else ctx.lineTo(xx, yy);
    }
    ctx.stroke();
    ctx.fillStyle = mine ? C.me : C.opp;
    ctx.font = `18px ${SERIF}`;
    ctx.textAlign = 'center';
    ctx.fillText(label, x, base + 44);
  }

  // ───────── 振り子の横からの図 ─────────
  private drawGauge(ctx: CanvasRenderingContext2D, v: PlayerView, fx: Fx) {
    const x0 = 1100;
    const y0 = 24;
    const w = 156;
    const h = 132;
    ctx.fillStyle = 'rgba(20,12,6,0.72)';
    rr(ctx, x0, y0, w, h, 10);
    ctx.fill();
    const px = x0 + w / 2;
    const py = y0 + 22;
    const L = 70;
    const cfg = v.pendulum;
    // 透ける範囲：左が相手側、右が自分側
    const zone = (from: number, to: number, color: string) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.arc(px, py, L + 12, Math.PI / 2 - to, Math.PI / 2 - from, false);
      ctx.closePath();
      ctx.fill();
    };
    zone(cfg.exposeStart, cfg.maxAngle, 'rgba(233,166,74,0.28)');
    zone(cfg.exposeFull, cfg.maxAngle, 'rgba(233,166,74,0.35)');
    zone(-cfg.maxAngle, -cfg.exposeStart, 'rgba(143,179,201,0.28)');
    zone(-cfg.maxAngle, -cfg.exposeFull, 'rgba(143,179,201,0.35)');
    // 軌跡
    ctx.strokeStyle = 'rgba(255,210,122,0.25)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    fx.trail.forEach((a, i) => {
      const sx = px + Math.sin(a) * L;
      const sy = py + Math.cos(a) * L;
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    });
    ctx.stroke();
    const a = v.bulb.angle;
    const bx = px + Math.sin(a) * L;
    const by = py + Math.cos(a) * L;
    ctx.strokeStyle = '#a89070';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(bx, by);
    ctx.stroke();
    ctx.fillStyle = v.dark ? '#444' : '#ffd27a';
    ctx.beginPath();
    ctx.arc(bx, by, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = `13px ${SERIF}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(239,227,196,0.7)';
    ctx.fillText('透ける側', px, y0 + h - 8);
    ctx.textAlign = 'left';
    ctx.fillStyle = C.opp;
    ctx.fillText('相手', x0 + 8, y0 + h - 8);
    ctx.textAlign = 'right';
    ctx.fillStyle = C.me;
    ctx.fillText('自分', x0 + w - 8, y0 + h - 8);
    void exposureAt;
  }

  // ───────── 文字情報 ─────────
  private drawHud(ctx: CanvasRenderingContext2D, v: PlayerView, opp: Personality) {
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    // 相手
    ctx.fillStyle = 'rgba(20,12,6,0.6)';
    rr(ctx, 24, 24, 270, 92, 10);
    ctx.fill();
    ctx.fillStyle = C.opp;
    ctx.font = `bold 24px ${SERIF}`;
    ctx.fillText(`${opp.title}（${opp.name}）`, 40, 58);
    ctx.font = `18px ${SERIF}`;
    ctx.fillStyle = C.paper;
    ctx.fillText(`十円玉 ${v.opp.chips}枚`, 40, 88);
    ctx.font = `14px ${SERIF}`;
    ctx.fillText('マジック', 160, 87);
    this.inkPens(ctx, 222, 82, v.opp.ink);
    // 自分
    ctx.fillStyle = 'rgba(20,12,6,0.6)';
    rr(ctx, 24, 610, 270, 86, 10);
    ctx.fill();
    ctx.fillStyle = C.me;
    ctx.font = `bold 24px ${SERIF}`;
    ctx.fillText('あなた', 40, 643);
    ctx.font = `18px ${SERIF}`;
    ctx.fillStyle = C.paper;
    ctx.fillText(`十円玉 ${v.me.chips}枚`, 40, 674);
    ctx.font = `14px ${SERIF}`;
    ctx.fillText('マジック', 160, 673);
    this.inkPens(ctx, 222, 668, v.me.ink);
    // 中央上
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(239,227,196,0.7)';
    ctx.font = `17px ${SERIF}`;
    ctx.fillText(`第${v.handNo}局／全${v.maxHands}局${v.dealer === v.seat ? '　あなたが親' : ''}`, 302, 92);
  }

  private inkPens(ctx: CanvasRenderingContext2D, x: number, y: number, n: number) {
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i < n ? '#1d1a17' : 'rgba(29,26,23,0.25)';
      rr(ctx, x + i * 22, y - 18, 10, 24, 3);
      ctx.fill();
      ctx.fillStyle = i < n ? '#e9e2cf' : 'rgba(233,226,207,0.25)';
      ctx.fillRect(x + i * 22 + 1, y - 10, 8, 6);
    }
  }

  private drawSpeech(ctx: CanvasRenderingContext2D, fx: Fx, t: number) {
    if (!fx.speech) return;
    const age = t - fx.speech.born;
    if (age > 3.2) return;
    const alpha = Math.min(1, age * 6, (3.2 - age) * 3);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `22px ${SERIF}`;
    const tw = ctx.measureText(fx.speech.text).width;
    const x = 712;
    const y = 236;
    ctx.fillStyle = C.paper;
    rr(ctx, x, y - 34, tw + 36, 52, 12);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x + 16, y + 18);
    ctx.lineTo(x - 6, y + 40);
    ctx.lineTo(x + 40, y + 18);
    ctx.fill();
    ctx.fillStyle = C.ink;
    ctx.textAlign = 'left';
    ctx.fillText(fx.speech.text, x + 18, y);
    ctx.restore();
  }

  private drawPopups(ctx: CanvasRenderingContext2D, fx: Fx, t: number) {
    fx.popups = fx.popups.filter((p) => t - p.born < 1.4);
    for (const p of fx.popups) {
      const age = t - p.born;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - age / 1.4);
      ctx.fillStyle = p.color;
      ctx.font = `bold ${p.size}px ${SERIF}`;
      ctx.textAlign = 'center';
      ctx.fillText(p.text, p.x, p.y - age * 40);
      ctx.restore();
    }
  }

  private drawResult(ctx: CanvasRenderingContext2D, v: PlayerView) {
    if (v.phase !== 'showdown' || !v.lastResult) return;
    const r = v.lastResult;
    const me = v.seat;
    const d = r.delta[me];
    let title: string;
    if (r.winner === null) title = '引き分け';
    else if (r.winner === me) title = r.outcome === 'fold' ? '相手が降りた' : 'あなたの勝ち';
    else title = r.outcome === 'fold' ? 'あなたが降りた' : 'あなたの負け';
    let sub = '';
    const opp = me === 0 ? 1 : 0;
    if (r.outcome === 'fold' && r.winner !== null) {
      const w = r.winner;
      const l = w === 0 ? 1 : 0;
      if (r.cards[w] < r.cards[l]) sub = w === me ? 'ハッタリ成功' : 'ハッタリにやられた';
    }
    const cx = 1035;
    ctx.fillStyle = 'rgba(20,12,6,0.82)';
    rr(ctx, cx - 200, 280, 400, 124, 14);
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillStyle = r.winner === me ? C.me : r.winner === null ? C.paper : C.opp;
    ctx.font = `bold 38px ${SERIF}`;
    ctx.fillText(title, cx, 328);
    ctx.font = `20px ${SERIF}`;
    ctx.fillStyle = C.paper;
    ctx.fillText(`あなた ${r.cards[me]}　対　相手 ${r.cards[opp]}　（${d >= 0 ? '+' : ''}${d}枚）`, cx, 364);
    if (sub) {
      ctx.fillStyle = '#ffd27a';
      ctx.font = `bold 22px ${SERIF}`;
      ctx.fillText(sub, cx, 392);
    }
  }
}
