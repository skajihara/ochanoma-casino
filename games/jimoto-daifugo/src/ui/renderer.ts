// 描画（Canvas 2D、1280×720 の論理座標）。奥に相手、真ん中に場、手前に自分の手と地元ルール。

import { rankOf, RANK_LABEL, RULE, suitOf, SUITS } from '../core/cards';
import { JOKER, type CardId, type DaifugoView, type RuleId } from '../core/types';
import type { Personality } from '../ai/personalities';

export const W = 1280;
export const H = 720;
const SERIF = '"Hiragino Mincho ProN","Yu Mincho","YuMincho","Noto Serif JP","Noto Serif CJK JP",serif';

export const CARD = { w: 84, h: 120 };
export const HAND_Y = 612;

export type Mood = 'calm' | 'smug' | 'sweat' | 'shock';

export interface Fx {
  speech: { text: string; born: number } | null;
  mood: Mood;
  moodUntil: number;
  pops: { text: string; x: number; y: number; born: number; color: string; size: number }[];
  banner: { text: string; sub: string; born: number; good: boolean } | null;
  /** 地元ルールの宣言（大きく出す） */
  claim: { by: 'me' | 'opp'; rule: RuleId; born: number } | null;
}

export const newFx = (): Fx => ({ speech: null, mood: 'calm', moodUntil: 0, pops: [], banner: null, claim: null });

export interface Ui {
  selected: Set<CardId>;
  hoverCard: CardId | null;
}

export function handX(n: number, i: number): number {
  // 左の地元ルールと右の操作パネルの間（およそ 350〜870）に収める
  const span = Math.min(70, (520 - CARD.w) / Math.max(1, n - 1));
  return 610 + (i - (n - 1) / 2) * span;
}

const face = (id: CardId) => ({ rank: id === JOKER ? 0 : rankOf(id), suit: suitOf(id), joker: id === JOKER });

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

  drawIdle(t: number, p: Personality): void {
    const ctx = this.begin();
    ctx.save();
    ctx.translate(-250, 0);
    this.drawPerson(ctx, p, 'calm', t, false);
    ctx.restore();
    // 8切り・救急車・砂嵐の札
    const sets: CardId[][] = [[7, 20], [8, 21], [2, 15, 28]];
    sets.forEach((s, k) =>
      s.forEach((c, i) => this.drawFace(ctx, 230 + k * 150 + i * 26, 470 + i * 6, 110, 156, face(c), -0.15 + i * 0.12)),
    );
    this.drawRuleCard(ctx, 380, 620, 'eight', 1, -0.05, false);
  }

  /** 札の裏（ふつうの赤い柄） */
  drawBack(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, rot = 0): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    roundRect(ctx, -w / 2 + 3, -h / 2 + 4, w, h, 6);
    ctx.fill();
    roundRect(ctx, -w / 2, -h / 2, w, h, 6);
    ctx.fillStyle = '#f4ecdb';
    ctx.fill();
    ctx.clip();
    ctx.fillStyle = '#2f5b8a';
    ctx.fillRect(-w / 2 + 5, -h / 2 + 5, w - 10, h - 10);
    ctx.strokeStyle = 'rgba(244,236,219,0.5)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let k = -h; k < w + h; k += 9) {
      ctx.moveTo(-w / 2 + 5 + k, -h / 2 + 5);
      ctx.lineTo(-w / 2 + 5 + k - h, -h / 2 + 5 + h);
    }
    ctx.stroke();
    ctx.restore();
  }

  /** 地元ルールの札（名札のような短冊）。face=false で伏せ */
  drawRuleCard(ctx: CanvasRenderingContext2D, x: number, y: number, rule: RuleId | null, scale = 1, rot = 0, faceDown = false, glow = 0): void {
    const w = 150 * scale;
    const h = 64 * scale;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    roundRect(ctx, -w / 2 + 3, -h / 2 + 4, w, h, 8 * scale);
    ctx.fill();
    roundRect(ctx, -w / 2, -h / 2, w, h, 8 * scale);
    ctx.fillStyle = faceDown ? '#6b3d1f' : '#fbf3dc';
    ctx.fill();
    ctx.strokeStyle = faceDown ? '#3d200c' : '#b8342a';
    ctx.lineWidth = 3 * scale;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (faceDown || !rule) {
      ctx.fillStyle = '#e9cf98';
      ctx.font = `bold ${18 * scale}px ${SERIF}`;
      ctx.fillText('地元ルール', 0, 0);
    } else {
      ctx.fillStyle = '#8c1f17';
      ctx.font = `bold ${24 * scale}px ${SERIF}`;
      ctx.fillText(RULE[rule].name, 0, -8 * scale, w - 12);
      ctx.fillStyle = '#4a3d2a';
      ctx.font = `${12 * scale}px ${SERIF}`;
      ctx.fillText(RULE[rule].when, 0, 17 * scale, w - 12);
    }
    if (glow > 0) {
      ctx.strokeStyle = `rgba(255,214,110,${glow})`;
      ctx.lineWidth = 4;
      roundRect(ctx, -w / 2 - 3, -h / 2 - 3, w + 6, h + 6, 9 * scale);
      ctx.stroke();
    }
    ctx.restore();
  }

  draw(v: DaifugoView, fx: Fx, ui: Ui, p: Personality, t: number): void {
    const ctx = this.begin();
    const mood: Mood = t < fx.moodUntil ? fx.mood : 'calm';
    this.drawPerson(ctx, p, mood, t, false);
    // 相手の手（裏）と地元ルール
    const n = v.opp.handCount;
    for (let i = 0; i < n; i++) {
      const x = 640 + (i - (n - 1) / 2) * Math.min(34, 420 / Math.max(1, n));
      this.drawBack(ctx, x, 262 + Math.abs(i - (n - 1) / 2) * 1.5, 66, 94, (i - (n - 1) / 2) * 0.04);
    }
    const oppHidden = Math.max(0, v.opp.shownMax - v.opp.shown.length);
    let k = 0;
    for (const r of v.opp.shown) this.drawRuleCard(ctx, 890, 236 + k++ * 50, r, 0.7, 0.03);
    for (let i = 0; i < oppHidden; i++) this.drawRuleCard(ctx, 890, 236 + k++ * 50, null, 0.7, 0.03, true);
    // 山
    if (v.stockCount > 0) {
      for (let i = 0; i < Math.min(5, Math.ceil(v.stockCount / 6)); i++) this.drawBack(ctx, 300 + i * 2, 420 - i * 2, 70, 100, -0.08);
      ctx.fillStyle = 'rgba(239,227,196,0.75)';
      ctx.font = `14px ${SERIF}`;
      ctx.textAlign = 'center';
      ctx.fillText(`山 ${v.stockCount}枚（罰で引く）`, 305, 488);
    }
    // 場
    if (v.field) {
      const c = v.field.cards;
      c.forEach((id, i) => this.drawFace(ctx, 640 + (i - (c.length - 1) / 2) * 46, 412, 92, 130, face(id), (i - (c.length - 1) / 2) * 0.06));
    } else {
      ctx.fillStyle = 'rgba(239,227,196,0.35)';
      ctx.font = `18px ${SERIF}`;
      ctx.textAlign = 'center';
      ctx.fillText('場は空', 640, 418);
    }
    // 状態の札
    const tags: string[] = [];
    if (v.revolution) tags.push('革命中');
    if (v.jback) tags.push('11バック中');
    tags.forEach((tg, i) => {
      ctx.fillStyle = '#8c1f17';
      roundRect(ctx, 760, 352 + i * 40, 130, 32, 6);
      ctx.fill();
      ctx.fillStyle = '#fbf3dc';
      ctx.font = `bold 18px ${SERIF}`;
      ctx.textAlign = 'center';
      ctx.fillText(tg, 825, 374 + i * 40);
    });
    // 自分の手
    const hand = v.me.hand;
    hand.forEach((id, i) => {
      const sel = ui.selected.has(id);
      const hov = ui.hoverCard === id;
      this.drawFace(ctx, handX(hand.length, i), HAND_Y - (sel ? 26 : hov ? 8 : 0), CARD.w, CARD.h, face(id), 0, sel ? 0.95 : 0);
    });
    // 自分の地元ルール
    k = 0;
    for (const r of v.me.rules) this.drawRuleCard(ctx, 100, 548 + k++ * 70, r, 0.95, -0.02);
    for (const r of v.me.shown) {
      this.drawRuleCard(ctx, 100, 548 + k++ * 70, r, 0.95, -0.02);
      ctx.save();
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = '#8c1f17';
      ctx.font = `bold 15px ${SERIF}`;
      ctx.textAlign = 'center';
      ctx.fillText('使用済み', 100, 548 + (k - 1) * 70 + 30);
      ctx.restore();
    }
    ctx.fillStyle = 'rgba(239,227,196,0.7)';
    ctx.font = `14px ${SERIF}`;
    ctx.textAlign = 'left';
    ctx.fillText('あなたの地元ルール', 26, 500);
    ctx.fillText('（相手には見えない）', 26, 516);
    this.drawHud(ctx, v, p, t);
    this.drawClaim(ctx, v, fx, t);
    this.drawSpeech(ctx, fx, t);
    this.drawPops(ctx, fx, t);
    this.drawBanner(ctx, fx, t);
  }

  private drawHud(ctx: CanvasRenderingContext2D, v: DaifugoView, p: Personality, t: number): void {
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = 'rgba(20,12,6,0.6)';
    roundRect(ctx, 20, 20, 270, 64, 8);
    ctx.fill();
    ctx.fillStyle = '#efe3c4';
    ctx.font = `20px ${SERIF}`;
    ctx.fillText(`第${v.gameNo}回 / 全${v.games}回`, 36, 50);
    ctx.font = `14px ${SERIF}`;
    ctx.fillStyle = 'rgba(239,227,196,0.7)';
    ctx.fillText('負けたら 1＋残り枚数÷3 枚払う', 36, 72);
    this.drawCoins(ctx, 1110, 150, v.opp.coins, p.title);
    this.drawCoins(ctx, 1110, 470, v.me.coins, 'あなた');
    if (v.phase === 'play') {
      const mine = v.toAct === v.seat;
      ctx.font = `bold 22px ${SERIF}`;
      ctx.textAlign = 'center';
      ctx.fillStyle = mine ? '#ffd27a' : '#8fb3c9';
      ctx.fillText(mine ? 'あなたの番' : `${p.title}の番`, 610, 512);
      const kk = Math.max(0, v.turnTicks / v.turnTicksMax);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(540, 522, 200, 6);
      ctx.fillStyle = kk < 0.3 ? `rgba(230,90,60,${0.7 + 0.3 * Math.sin(t * 12)})` : '#efe3c4';
      ctx.fillRect(540, 522, 200 * kk, 6);
    }
  }

  /** 宣言と、突っ込みの結果 */
  private drawClaim(ctx: CanvasRenderingContext2D, v: DaifugoView, fx: Fx, t: number): void {
    const pend = v.pending;
    if (pend) {
      const mine = pend.by === v.seat;
      const y = mine ? 300 : 330;
      const k = Math.min(1, (v.phaseTicksMax - v.phaseTicks) / 10);
      this.drawRuleCard(ctx, 640, y - 40, pend.rule, 1.3 * (0.6 + 0.4 * k), -0.04, false, 0.6 + 0.4 * Math.sin(t * 8));
      this.pop2(ctx, mine ? '地元ルールを宣言！' : `「${RULE[pend.rule].claim}」`, 640, y + 26, '#ffe08a', 24);
      const left = v.phaseTicks / v.phaseTicksMax;
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.fillRect(540, y + 40, 200, 6);
      ctx.fillStyle = '#ffe08a';
      ctx.fillRect(540, y + 40, 200 * left, 6);
    }
    const r = v.reveal;
    if (r) {
      const k = Math.min(1, (v.phaseTicksMax - v.phaseTicks) / 20);
      ctx.save();
      ctx.fillStyle = `rgba(10,6,3,${0.55 * k})`;
      ctx.fillRect(0, 230, W, 200);
      ctx.restore();
      const flip = Math.abs(Math.cos(Math.min(1, k) * Math.PI));
      ctx.save();
      ctx.translate(640, 300);
      ctx.scale(k < 0.5 ? flip : 1, 1);
      if (r.truth) this.drawRuleCard(ctx, 0, 0, r.rule, 1.5, 0, k < 0.5);
      else this.drawRuleCard(ctx, 0, 0, null, 1.5, 0, true);
      ctx.restore();
      if (k >= 0.5) this.pop2(ctx, r.truth ? 'あった！' : 'なかった！（嘘）', 640, 400, r.truth ? '#ffd27a' : '#e8a29a', 40);
    }
    void fx;
  }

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
  drawFace(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, c: { rank: number; suit: number; joker: boolean }, rot = 0, glow = 0): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    roundRect(ctx, -w / 2 + 3, -h / 2 + 4, w, h, 6);
    ctx.fill();
    ctx.save();
    roundRect(ctx, -w / 2, -h / 2, w, h, 6);
    ctx.clip();
    ctx.fillStyle = '#fbf7ee';
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.restore();
    roundRect(ctx, -w / 2, -h / 2, w, h, 6);
    ctx.strokeStyle = 'rgba(60,40,20,0.35)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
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
    if (glow > 0) {
      ctx.strokeStyle = `rgba(255,214,110,${glow})`;
      ctx.lineWidth = 4;
      roundRect(ctx, -w / 2 - 2, -h / 2 - 2, w + 4, h + 4, 7);
      ctx.stroke();
    }
    ctx.restore();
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
