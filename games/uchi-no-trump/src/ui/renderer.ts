// 描画（Canvas 2D、1280×720 の論理座標）。
// 奥に相手と相手の手（裏向き＝傷が見える）、手前に自分の手（表）と、その札が相手からどう見えているか（裏）。

import { RANK_LABEL, SUITS } from '../core/cards';
import type { BackCard, Mark, OwnCard, TrumpView } from '../core/types';
import type { Personality } from '../ai/personalities';

export const W = 1280;
export const H = 720;
const SERIF = '"Hiragino Mincho ProN","Yu Mincho","YuMincho","Noto Serif JP","Noto Serif CJK JP",serif';

/** 札の大きさ */
export const OPP_CARD = { w: 100, h: 142 };
export const MY_FACE = { w: 88, h: 124 };
export const MY_BACK = { w: 70, h: 99 };

export type Mood = 'calm' | 'smug' | 'sweat' | 'shock';

export interface Fly {
  from: { x: number; y: number };
  to: { x: number; y: number };
  born: number;
  dur: number;
  marks: Mark[];
  face?: { rank: number; suit: number; joker: boolean };
}

export interface Fx {
  speech: { text: string; born: number } | null;
  mood: Mood;
  moodUntil: number;
  flies: Fly[];
  pops: { text: string; x: number; y: number; born: number; color: string; size: number }[];
  /** 傷が付いた札の光（自分の札は 'me'、相手の札は 'opp'） */
  flashes: { side: 'me' | 'opp'; index: number; born: number }[];
  banner: { text: string; sub: string; born: number; good: boolean } | null;
}

export const newFx = (): Fx => ({ speech: null, mood: 'calm', moodUntil: 0, flies: [], pops: [], flashes: [], banner: null });

export interface Ui {
  /** 自分が指を置いている相手の札 */
  myHover: number | null;
  /** 道具（細工）を選んでいるとき */
  tool: 'fold' | 'stain' | 'pop' | null;
  /** 自分の札の上にマウスがあるとき（道具の当てる場所） */
  myCursor: { index: number; u: number; v: number } | null;
}

// ───────── 配置 ─────────
export function oppCardPos(n: number, i: number, shuffling: boolean, t: number): { x: number; y: number; rot: number } {
  if (shuffling) {
    // 手元でまとめて混ぜている
    return { x: 640 + Math.sin(t * 30 + i * 2) * 10, y: 250 + Math.cos(t * 26 + i) * 6, rot: Math.sin(t * 20 + i) * 0.15 };
  }
  const span = Math.min(118, 760 / Math.max(1, n));
  const x = 640 + (i - (n - 1) / 2) * span;
  const rot = (i - (n - 1) / 2) * 0.035;
  return { x, y: 255 + Math.abs(i - (n - 1) / 2) * 3, rot };
}

export function myCardX(n: number, i: number): number {
  // 左の細工パネルと右の賭けパネルの間（およそ 330〜950）に収める
  const span = Math.min(96, (620 - MY_FACE.w) / Math.max(1, n - 1));
  return 640 + (i - (n - 1) / 2) * span;
}
export const MY_FACE_Y = 600;
export const MY_BACK_Y = 452;

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private bg: HTMLCanvasElement;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    this.bg = document.createElement('canvas');
    this.bg.width = W;
    this.bg.height = H;
    this.paintRoom(this.bg.getContext('2d')!);
    this.resize();
  }

  resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = this.canvas.getBoundingClientRect();
    this.canvas.width = Math.max(1, Math.round(rect.width * dpr));
    this.canvas.height = Math.max(1, Math.round(rect.height * dpr));
  }

  private begin(): CanvasRenderingContext2D {
    const ctx = this.ctx;
    ctx.setTransform(this.canvas.width / W, 0, 0, this.canvas.height / H, 0, 0);
    ctx.drawImage(this.bg, 0, 0);
    return ctx;
  }

  /** 居間とこたつ（一度だけ描いて使い回す） */
  private paintRoom(g: CanvasRenderingContext2D): void {
    // 壁（土壁）と障子
    g.fillStyle = '#6b5a44';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#e9dfc6';
    for (let k = 0; k < 4; k++) {
      const x = 40 + k * 310;
      g.fillRect(x, 20, 280, 200);
    }
    g.strokeStyle = '#5a3d22';
    g.lineWidth = 6;
    for (let k = 0; k < 4; k++) {
      const x = 40 + k * 310;
      g.strokeRect(x, 20, 280, 200);
      g.lineWidth = 2;
      for (let i = 1; i < 4; i++) {
        g.beginPath();
        g.moveTo(x + i * 70, 20);
        g.lineTo(x + i * 70, 220);
        g.stroke();
      }
      for (let j = 1; j < 3; j++) {
        g.beginPath();
        g.moveTo(x, 20 + j * 66);
        g.lineTo(x + 280, 20 + j * 66);
        g.stroke();
      }
      g.lineWidth = 6;
    }
    // こたつ布団と天板
    g.fillStyle = '#7d2f2a';
    g.beginPath();
    g.moveTo(60, H);
    g.lineTo(140, 300);
    g.lineTo(1140, 300);
    g.lineTo(1220, H);
    g.closePath();
    g.fill();
    for (let i = 0; i < 26; i++) {
      g.fillStyle = i % 2 ? 'rgba(255,220,160,0.08)' : 'rgba(0,0,0,0.06)';
      g.fillRect(140 + i * 40, 300, 20, H - 300);
    }
    const top = g.createLinearGradient(0, 300, 0, H);
    top.addColorStop(0, '#9b6a3c');
    top.addColorStop(1, '#7a4f2a');
    g.fillStyle = top;
    g.beginPath();
    g.moveTo(170, H - 20);
    g.lineTo(220, 330);
    g.lineTo(1060, 330);
    g.lineTo(1110, H - 20);
    g.closePath();
    g.fill();
    // 木目
    g.strokeStyle = 'rgba(60,30,10,0.18)';
    g.lineWidth = 2;
    for (let i = 0; i < 14; i++) {
      g.beginPath();
      g.moveTo(220 - i * 3, 350 + i * 26);
      g.bezierCurveTo(500, 340 + i * 26, 800, 365 + i * 26, 1060 + i * 3, 350 + i * 26);
      g.stroke();
    }
    // みかんかご
    g.fillStyle = '#c9a36a';
    g.beginPath();
    g.ellipse(1010, 370, 60, 22, 0, 0, Math.PI * 2);
    g.fill();
    for (const [x, y] of [[985, 356], [1020, 350], [1040, 362], [1000, 345]]) {
      g.fillStyle = '#f08a1c';
      g.beginPath();
      g.arc(x, y, 17, 0, Math.PI * 2);
      g.fill();
    }
    // せんべいの袋
    g.fillStyle = '#d8c29a';
    g.beginPath();
    g.ellipse(270, 372, 52, 20, -0.1, 0, Math.PI * 2);
    g.fill();
    for (const [x, y] of [[255, 362], [285, 368]]) {
      g.fillStyle = '#a8682e';
      g.beginPath();
      g.arc(x, y, 15, 0, Math.PI * 2);
      g.fill();
    }
  }

  // ───────── 札 ─────────
  /** 札の裏（傷込み）。中心 (x,y) */
  drawBack(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, marks: Mark[], rot = 0, glow = 0): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    // 影
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    roundRect(ctx, -w / 2 + 3, -h / 2 + 4, w, h, 6);
    ctx.fill();
    // 破れ（欠けた所は描かない）を表すため、先に輪郭を切り抜く
    ctx.save();
    clipCard(ctx, w, h, marks);
    ctx.fillStyle = '#f4ecdb';
    ctx.fillRect(-w / 2, -h / 2, w, h);
    // 柄：赤のひし形格子
    const m = 5;
    ctx.fillStyle = '#a3302a';
    ctx.fillRect(-w / 2 + m, -h / 2 + m, w - m * 2, h - m * 2);
    ctx.strokeStyle = 'rgba(244,236,219,0.55)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let k = -h; k < w + h; k += 9) {
      ctx.moveTo(-w / 2 + m + k, -h / 2 + m);
      ctx.lineTo(-w / 2 + m + k - h, -h / 2 + m + h);
      ctx.moveTo(-w / 2 + m + k - h, -h / 2 + m);
      ctx.lineTo(-w / 2 + m + k, -h / 2 + m + h);
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(244,236,219,0.9)';
    ctx.lineWidth = 2;
    ctx.strokeRect(-w / 2 + m + 3, -h / 2 + m + 3, w - m * 2 - 6, h - m * 2 - 6);
    // シミ
    for (const mk of marks) {
      if (mk.k !== 'stain') continue;
      const sx = -w / 2 + mk.x * w;
      const sy = -h / 2 + mk.y * h;
      const r = mk.r * w;
      const grad = ctx.createRadialGradient(sx, sy, r * 0.1, sx, sy, r);
      if (mk.t === 'oil') {
        grad.addColorStop(0, 'rgba(250,215,120,0.75)');
        grad.addColorStop(0.7, 'rgba(230,190,90,0.45)');
        grad.addColorStop(1, 'rgba(200,160,60,0)');
      } else {
        grad.addColorStop(0, 'rgba(60,25,10,0.85)');
        grad.addColorStop(0.75, 'rgba(70,30,10,0.55)');
        grad.addColorStop(1, 'rgba(70,30,10,0)');
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(sx, sy, r * 1.15, r * 0.9, mk.x * 7, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    // 折れた角：紙の裏地（白）が三角に見え、折り目に影
    for (const mk of marks) {
      if (mk.k !== 'fold') continue;
      const s = (0.12 + mk.d * 0.07) * w;
      const sxn = mk.c === 0 || mk.c === 2 ? -1 : 1;
      const syn = mk.c === 0 || mk.c === 1 ? -1 : 1;
      const cx = (sxn * w) / 2;
      const cy = (syn * h) / 2;
      // 折れて無くなった角の部分は下の色（こたつの天板）
      ctx.fillStyle = '#8a5c33';
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx - sxn * s, cy);
      ctx.lineTo(cx, cy - syn * s);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#fbf6ea';
      ctx.beginPath();
      ctx.moveTo(cx - sxn * s, cy);
      ctx.lineTo(cx, cy - syn * s);
      ctx.lineTo(cx - sxn * s, cy - syn * s);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(60,40,20,0.55)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    // 破れの線
    for (const mk of marks) {
      if (mk.k !== 'tear') continue;
      const p = tearPoint(w, h, mk);
      // 欠けた小さな三角（下のこたつの色が見える）
      const tx = -p.ny;
      const ty = p.nx;
      ctx.fillStyle = '#8a5c33';
      ctx.beginPath();
      ctx.moveTo(p.x - tx * 5, p.y - ty * 5);
      ctx.lineTo(p.x + p.nx * 7, p.y + p.ny * 7);
      ctx.lineTo(p.x + tx * 5, p.y + ty * 5);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(60,40,20,0.6)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x + p.nx * 10, p.y + p.ny * 10);
      ctx.stroke();
    }
    if (glow > 0) {
      ctx.strokeStyle = `rgba(255,236,170,${glow})`;
      ctx.lineWidth = 4;
      roundRect(ctx, -w / 2 - 2, -h / 2 - 2, w + 4, h + 4, 7);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawFace(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, c: { rank: number; suit: number; joker: boolean }, rot = 0, marks: Mark[] = []): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    roundRect(ctx, -w / 2 + 3, -h / 2 + 4, w, h, 6);
    ctx.fill();
    ctx.save();
    clipCard(ctx, w, h, marks);
    ctx.fillStyle = '#fbf7ee';
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.restore();
    // 表から見た折れ（左右が反転する）
    for (const mk of marks) {
      if (mk.k !== 'fold') continue;
      const s = (0.12 + mk.d * 0.07) * w;
      const sxn = mk.c === 0 || mk.c === 2 ? 1 : -1;
      const syn = mk.c === 0 || mk.c === 1 ? -1 : 1;
      const cx = (sxn * w) / 2;
      const cy = (syn * h) / 2;
      ctx.fillStyle = '#a3302a';
      ctx.beginPath();
      ctx.moveTo(cx - sxn * s, cy);
      ctx.lineTo(cx, cy - syn * s);
      ctx.lineTo(cx - sxn * s, cy - syn * s);
      ctx.closePath();
      ctx.fill();
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (c.joker) {
      ctx.fillStyle = '#1d1a17';
      ctx.font = `bold ${w * 0.17}px ${SERIF}`;
      ctx.fillText('JOKER', 0, -h * 0.36);
      // ピエロ
      ctx.fillStyle = '#f2d2b0';
      ctx.beginPath();
      ctx.arc(0, h * 0.02, w * 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#c0261d';
      ctx.beginPath();
      ctx.arc(0, h * 0.04, w * 0.05, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2b5fa8';
      ctx.beginPath();
      ctx.moveTo(-w * 0.22, -h * 0.08);
      ctx.lineTo(0, -h * 0.3);
      ctx.lineTo(w * 0.22, -h * 0.08);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#1d1a17';
      ctx.fillRect(-w * 0.09, -h * 0.01, w * 0.04, w * 0.04);
      ctx.fillRect(w * 0.05, -h * 0.01, w * 0.04, w * 0.04);
      ctx.strokeStyle = '#c0261d';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, h * 0.06, w * 0.09, 0.2, Math.PI - 0.2);
      ctx.stroke();
    } else {
      const red = c.suit === 1 || c.suit === 2;
      ctx.fillStyle = red ? '#c0261d' : '#1d1a17';
      ctx.font = `bold ${w * 0.22}px ${SERIF}`;
      ctx.fillText(RANK_LABEL[c.rank], -w * 0.3, -h * 0.36);
      ctx.font = `${w * 0.18}px ${SERIF}`;
      ctx.fillText(SUITS[c.suit], -w * 0.3, -h * 0.2);
      ctx.font = `bold ${w * 0.5}px ${SERIF}`;
      ctx.fillText(SUITS[c.suit], 0, h * 0.08);
      ctx.font = `bold ${w * 0.22}px ${SERIF}`;
      ctx.fillText(RANK_LABEL[c.rank], w * 0.3, h * 0.36);
    }
    ctx.restore();
  }

  // ───────── 全体 ─────────
  drawIdle(t: number, p: Personality): void {
    const ctx = this.begin();
    ctx.save();
    ctx.translate(-250, 0);
    this.drawPerson(ctx, p, 'calm', t, false);
    ctx.restore();
    // ジョーカー（左上が折れている）を見せる
    this.drawBack(ctx, 300, 480, 140, 200, [{ k: 'fold', c: 0, d: 2 }], -0.12);
    this.drawFace(ctx, 470, 480, 140, 200, { rank: 0, suit: -1, joker: true }, 0.1, [{ k: 'fold', c: 0, d: 2 }]);
  }

  draw(v: TrumpView, fx: Fx, ui: Ui, p: Personality, t: number): void {
    const ctx = this.begin();
    const mood: Mood = t < fx.moodUntil ? fx.mood : v.opp.hand.length > 0 && v.toAct === v.seat ? 'calm' : 'calm';
    this.drawPerson(ctx, p, mood, t, v.toAct !== v.seat && v.phase === 'play');
    this.drawDiscards(ctx, v);
    this.drawOppHand(ctx, v, fx, ui, t);
    this.drawMyHand(ctx, v, fx, ui, t);
    this.drawHud(ctx, v, p, t);
    this.drawFlies(ctx, fx, t);
    this.drawSpeech(ctx, fx, t);
    this.drawPops(ctx, fx, t);
    this.drawBanner(ctx, fx, t);
  }

  private drawPerson(ctx: CanvasRenderingContext2D, p: Personality, mood: Mood, t: number, drawing: boolean): void {
    const x = 640;
    const y = 120 + Math.sin(t * 1.3) * 2;
    const look = {
      tome: { body: '#5b4b62', skin: '#e7c9a5', hair: '#c9c4c0' },
      kenji: { body: '#2f5b3c', skin: '#e2b98c', hair: '#5a3a22' },
      shigeru: { body: '#e8e2d2', skin: '#d9a77b', hair: '#3a2a1e' },
    }[p.id];
    ctx.fillStyle = look.body;
    ctx.beginPath();
    ctx.moveTo(x - 190, 330);
    ctx.quadraticCurveTo(x - 170, y + 70, x, y + 60);
    ctx.quadraticCurveTo(x + 170, y + 70, x + 190, 330);
    ctx.closePath();
    ctx.fill();
    if (p.id === 'shigeru') {
      ctx.fillStyle = look.skin;
      ctx.fillRect(x - 110, y + 70, 40, 90);
      ctx.fillRect(x + 70, y + 70, 40, 90);
    }
    ctx.fillStyle = look.skin;
    ctx.fillRect(x - 22, y + 26, 44, 40);
    ctx.beginPath();
    ctx.ellipse(x, y - 14, 56, 64, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = look.hair;
    if (p.id === 'tome') {
      ctx.beginPath();
      ctx.ellipse(x, y - 56, 58, 30, 0, Math.PI, 0);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y - 88, 21, 0, Math.PI * 2);
      ctx.fill();
    } else if (p.id === 'kenji') {
      ctx.beginPath();
      ctx.moveTo(x - 60, y - 24);
      for (let i = 0; i <= 8; i++) ctx.lineTo(x - 60 + i * 15, y - 74 - (i % 2 ? 28 : 0));
      ctx.lineTo(x + 60, y - 24);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.ellipse(x - 48, y - 24, 12, 24, 0.2, 0, Math.PI * 2);
      ctx.ellipse(x + 48, y - 24, 12, 24, -0.2, 0, Math.PI * 2);
      ctx.fill();
    }
    // 顔
    ctx.fillStyle = '#2a1a10';
    ctx.strokeStyle = '#2a1a10';
    ctx.lineWidth = 3;
    const blink = Math.sin(t * 2.1) > 0.985;
    for (const dx of [-20, 20]) {
      if (mood === 'shock') {
        ctx.fillStyle = '#fff8ea';
        ctx.beginPath();
        ctx.arc(x + dx, y - 12, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#2a1a10';
        ctx.beginPath();
        ctx.arc(x + dx, y - 12, 3, 0, Math.PI * 2);
        ctx.fill();
      } else if (blink) ctx.fillRect(x + dx - 7, y - 14, 14, 3);
      else {
        // 引く番は、こちらの札をじっと見る（目線が下）
        ctx.beginPath();
        ctx.ellipse(x + dx + (mood === 'smug' ? 2 : 0), y - 10 + (drawing ? 3 : 0), 5, mood === 'smug' ? 3 : 6, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.beginPath();
    if (mood === 'shock') ctx.ellipse(x, y + 24, 9, 13, 0, 0, Math.PI * 2);
    else if (mood === 'smug') {
      ctx.moveTo(x - 18, y + 20);
      ctx.quadraticCurveTo(x, y + 34, x + 18, y + 16);
    } else if (mood === 'sweat') {
      ctx.moveTo(x - 14, y + 26);
      ctx.quadraticCurveTo(x, y + 18, x + 14, y + 26);
    } else {
      ctx.moveTo(x - 14, y + 22);
      ctx.lineTo(x + 14, y + 22);
    }
    ctx.stroke();
    if (mood === 'sweat') {
      ctx.fillStyle = 'rgba(160,210,255,0.9)';
      ctx.beginPath();
      ctx.ellipse(x + 46, y - 20 + ((t * 30) % 20), 5, 8, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // 手（札を持つ）
    ctx.fillStyle = look.skin;
    ctx.beginPath();
    ctx.ellipse(x - 120, 300, 24, 18, 0, 0, Math.PI * 2);
    ctx.ellipse(x + 120, 300, 24, 18, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawOppHand(ctx: CanvasRenderingContext2D, v: TrumpView, fx: Fx, ui: Ui, t: number): void {
    const n = v.opp.hand.length;
    const sh = v.opp.shuffling > 0;
    const myHover = v.toAct === v.seat && v.phase === 'play' ? ui.myHover : null;
    v.opp.hand.forEach((c: BackCard, i) => {
      const pos = oppCardPos(n, i, sh, t);
      let y = pos.y;
      if (v.opp.popped === i && !sh) y -= 30;
      if (myHover === i) y += 18;
      const flash = fx.flashes.find((f) => f.side === 'opp' && f.index === i && t - f.born < 1.2);
      this.drawBack(ctx, pos.x, y, OPP_CARD.w, OPP_CARD.h, c.marks, pos.rot, myHover === i ? 0.9 : flash ? 1 - (t - flash.born) / 1.2 : 0);
    });
    if (sh) this.pop2(ctx, '混ぜている……', 640, 360, '#efe3c4', 20);
  }

  private drawMyHand(ctx: CanvasRenderingContext2D, v: TrumpView, fx: Fx, ui: Ui, t: number): void {
    const n = v.me.hand.length;
    const sh = v.me.shuffling > 0;
    if (n) {
      ctx.fillStyle = 'rgba(239,227,196,0.7)';
      ctx.font = `15px ${SERIF}`;
      ctx.textAlign = 'center';
      ctx.textAlign = 'left';
      ctx.fillText('↓ 相手から見えている裏', myCardX(n, 0) - MY_BACK.w / 2, MY_BACK_Y - MY_BACK.h / 2 - 10);
    }
    v.me.hand.forEach((c: OwnCard, i) => {
      let x = myCardX(n, i);
      let dy = v.me.popped === i ? -22 : 0;
      if (sh) {
        x = 640 + Math.sin(t * 30 + i * 2) * 12;
        dy = Math.cos(t * 24 + i) * 6;
      }
      const flash = fx.flashes.find((f) => f.side === 'me' && f.index === i && t - f.born < 1.2);
      const hovered = ui.myCursor?.index === i && ui.tool !== null;
      this.drawBack(ctx, x, MY_BACK_Y + dy, MY_BACK.w, MY_BACK.h, c.marks, 0, hovered ? 0.8 : flash ? 1 - (t - flash.born) / 1.2 : 0);
      this.drawFace(ctx, x, MY_FACE_Y + dy, MY_FACE.w, MY_FACE.h, c, 0, c.marks);
    });
    // 道具を当てる場所の目印
    const cur = ui.myCursor;
    if (cur && ui.tool && !sh && v.me.hand[cur.index]) {
      const x = myCardX(n, cur.index);
      const y = MY_BACK_Y + (v.me.popped === cur.index ? -22 : 0);
      ctx.save();
      ctx.strokeStyle = '#ffe08a';
      ctx.lineWidth = 3;
      if (ui.tool === 'fold') {
        const sx = cur.u < 0.5 ? -1 : 1;
        const sy = cur.v < 0.5 ? -1 : 1;
        const cx = x + (sx * MY_BACK.w) / 2;
        const cy = y + (sy * MY_BACK.h) / 2;
        ctx.beginPath();
        ctx.moveTo(cx - sx * 22, cy);
        ctx.lineTo(cx, cy - sy * 22);
        ctx.stroke();
      } else if (ui.tool === 'stain') {
        ctx.beginPath();
        ctx.arc(x - MY_BACK.w / 2 + cur.u * MY_BACK.w, y - MY_BACK.h / 2 + cur.v * MY_BACK.h, 9, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
    // 相手の指（相手が引く番に、どの札の上で迷っているか）
    if (v.toAct !== v.seat && v.phase === 'play' && v.hover !== null && v.hover < n && !sh) {
      const x = myCardX(n, v.hover);
      const y = MY_BACK_Y - MY_BACK.h / 2 - 34 + Math.sin(t * 6) * 4;
      this.drawFinger(ctx, x, y);
    }
  }

  private drawFinger(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    ctx.save();
    ctx.fillStyle = '#e7c19a';
    ctx.strokeStyle = 'rgba(60,30,10,0.6)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(x, y - 18, 16, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    roundRect(ctx, x - 6, y - 10, 12, 30, 6);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private drawDiscards(ctx: CanvasRenderingContext2D, v: TrumpView): void {
    // 捨て札の山（表向き）
    const n = v.discards.length;
    for (let i = Math.max(0, n - 10); i < n; i++) {
      const k = i - Math.max(0, n - 10);
      this.drawFace(ctx, 150 + (k % 5) * 7, 470 + Math.floor(k / 5) * 5, 56, 78, { rank: v.discards[i], suit: (i * 7) % 4, joker: false }, ((i * 37) % 10) * 0.04 - 0.2);
    }
    if (n) {
      ctx.fillStyle = 'rgba(239,227,196,0.75)';
      ctx.font = `14px ${SERIF}`;
      ctx.textAlign = 'center';
      ctx.fillText(`捨て札 ${n}枚`, 165, 535);
    }
  }

  private drawHud(ctx: CanvasRenderingContext2D, v: TrumpView, p: Personality, t: number): void {
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    // 左上：勝負の数と賭け金
    ctx.fillStyle = 'rgba(20,12,6,0.6)';
    roundRect(ctx, 20, 20, 250, 92, 8);
    ctx.fill();
    ctx.fillStyle = '#efe3c4';
    ctx.font = `20px ${SERIF}`;
    ctx.fillText(`第${v.gameNo}回 / 全${v.games}回`, 36, 50);
    ctx.font = `bold 22px ${SERIF}`;
    ctx.fillStyle = '#ffd27a';
    ctx.fillText(`賭け金 ${v.stake}枚`, 36, 84);
    ctx.font = `14px ${SERIF}`;
    ctx.fillStyle = 'rgba(239,227,196,0.6)';
    ctx.fillText(`上限 ${v.maxStake}枚`, 170, 84);
    // 十円玉
    this.drawCoins(ctx, 1110, 150, v.opp.coins, `${p.title}`);
    this.drawCoins(ctx, 1110, 520, v.me.coins, 'あなた');
    // 手番と持ち時間
    if (v.phase === 'play' || v.phase === 'answer') {
      const mine = v.toAct === v.seat;
      const text = v.phase === 'answer' ? (mine ? '相手の返事を待っています' : '上乗せされた！') : mine ? 'あなたが引く番' : `${p.title}が引く番`;
      ctx.font = `bold 22px ${SERIF}`;
      ctx.textAlign = 'center';
      ctx.fillStyle = mine ? '#ffd27a' : '#8fb3c9';
      ctx.fillText(text, 820, 366);
      if (v.phase === 'play') {
        const k = Math.max(0, v.turnTicks / v.turnTicksMax);
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.fillRect(720, 376, 200, 6);
        ctx.fillStyle = k < 0.3 ? `rgba(230,90,60,${0.7 + 0.3 * Math.sin(t * 12)})` : '#efe3c4';
        ctx.fillRect(720, 376, 200 * k, 6);
      }
    }
  }

  private drawCoins(ctx: CanvasRenderingContext2D, x: number, y: number, n: number, label: string): void {
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(239,227,196,0.8)';
    ctx.font = `15px ${SERIF}`;
    ctx.fillText(label, x, y - 46);
    const shown = Math.min(n, 20);
    for (let i = 0; i < shown; i++) {
      const cx = x - 40 + (i % 5) * 20;
      const cy = y + Math.floor(i / 5) * -8;
      ctx.fillStyle = '#9c5a2c';
      ctx.beginPath();
      ctx.ellipse(cx, cy + 3, 15, 7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#c97c40';
      ctx.beginPath();
      ctx.ellipse(cx, cy, 15, 7, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#ffd27a';
    ctx.font = `bold 22px ${SERIF}`;
    ctx.fillText(`${n}枚`, x, y + 36);
  }

  private drawFlies(ctx: CanvasRenderingContext2D, fx: Fx, t: number): void {
    fx.flies = fx.flies.filter((f) => t - f.born < f.dur);
    for (const f of fx.flies) {
      const k = ease((t - f.born) / f.dur);
      const x = f.from.x + (f.to.x - f.from.x) * k;
      const y = f.from.y + (f.to.y - f.from.y) * k - Math.sin(k * Math.PI) * 60;
      if (f.face) this.drawFace(ctx, x, y, 80, 113, f.face, k * 0.6 - 0.3, f.marks);
      else this.drawBack(ctx, x, y, 80, 113, f.marks, k * 0.6 - 0.3);
    }
  }

  private drawSpeech(ctx: CanvasRenderingContext2D, fx: Fx, t: number): void {
    if (!fx.speech || t - fx.speech.born > 3.2) return;
    const a = Math.min(1, (3.2 - (t - fx.speech.born)) * 2);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.font = `20px ${SERIF}`;
    const w = Math.min(420, ctx.measureText(fx.speech.text).width + 36);
    const x = 730;
    const y = 50;
    ctx.fillStyle = '#fbf6ea';
    roundRect(ctx, x, y, w, 46, 18);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x + 20, y + 40);
    ctx.lineTo(x - 6, y + 64);
    ctx.lineTo(x + 40, y + 44);
    ctx.fill();
    ctx.fillStyle = '#2a1a10';
    ctx.textAlign = 'left';
    ctx.fillText(fx.speech.text, x + 18, y + 30, w - 30);
    ctx.restore();
  }

  private pop2(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, size: number): void {
    ctx.font = `bold ${size}px ${SERIF}`;
    ctx.textAlign = 'center';
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(20,10,4,0.8)';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  private drawPops(ctx: CanvasRenderingContext2D, fx: Fx, t: number): void {
    fx.pops = fx.pops.filter((p) => t - p.born < 1.4);
    for (const p of fx.pops) {
      const k = (t - p.born) / 1.4;
      ctx.save();
      ctx.globalAlpha = 1 - k * k;
      this.pop2(ctx, p.text, p.x, p.y - k * 40, p.color, p.size);
      ctx.restore();
    }
  }

  private drawBanner(ctx: CanvasRenderingContext2D, fx: Fx, t: number): void {
    const b = fx.banner;
    if (!b || t - b.born > 2.4) return;
    const k = t - b.born;
    const a = Math.min(1, k * 4, (2.4 - k) * 3);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.fillStyle = 'rgba(10,6,3,0.7)';
    ctx.fillRect(0, 300, W, 120);
    this.pop2(ctx, b.text, 640, 362, b.good ? '#ffd27a' : '#e8a29a', 48);
    ctx.font = `20px ${SERIF}`;
    ctx.fillStyle = '#efe3c4';
    ctx.textAlign = 'center';
    ctx.fillText(b.sub, 640, 400);
    ctx.restore();
  }
}

// ───────── 小物 ─────────
function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function tearPoint(w: number, h: number, m: Extract<Mark, { k: 'tear' }>): { x: number; y: number; nx: number; ny: number } {
  switch (m.e) {
    case 0:
      return { x: -w / 2 + m.p * w, y: -h / 2, nx: 0, ny: 1 };
    case 1:
      return { x: w / 2, y: -h / 2 + m.p * h, nx: -1, ny: 0 };
    case 2:
      return { x: -w / 2 + m.p * w, y: h / 2, nx: 0, ny: -1 };
    default:
      return { x: -w / 2, y: -h / 2 + m.p * h, nx: 1, ny: 0 };
  }
}

/** 札の輪郭で clip する */
function clipCard(ctx: CanvasRenderingContext2D, w: number, h: number, _marks: Mark[]): void {
  roundRect(ctx, -w / 2, -h / 2, w, h, 6);
  ctx.clip();
}

function ease(k: number): number {
  return k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
}
