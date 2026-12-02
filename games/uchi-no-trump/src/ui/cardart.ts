// 札の絵（3Dの札に貼る）。傷（折れ・シミ・破れ）を描き込む。欠けた所は透明にする。

import { cardShape, type Painter } from '@ochanoma/kit/three/cards';
import { SERIF } from '@ochanoma/kit/three/tex';
import { RANK_LABEL, SUITS } from '../core/cards';
import type { Mark } from '../core/types';

export const markKey = (marks: Mark[]): string =>
  marks.map((m) => (m.k === 'fold' ? `f${m.c}${m.d}` : m.k === 'stain' ? `s${m.x.toFixed(2)}${m.y.toFixed(2)}${m.r.toFixed(2)}${m.t[0]}` : `t${m.e}${m.p.toFixed(2)}`)).join(',');

/** 紙の古び（黄ばみ・手垢） */
function paperAge(g: CanvasRenderingContext2D, w: number, h: number, seed: number): void {
  let s = seed * 9301 + 49297;
  const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  for (let i = 0; i < 40; i++) {
    g.fillStyle = `rgba(120,90,40,${0.015 + rnd() * 0.025})`;
    g.beginPath();
    g.ellipse(rnd() * w, rnd() * h, 6 + rnd() * 30, 6 + rnd() * 30, rnd() * 3, 0, Math.PI * 2);
    g.fill();
  }
  const edge = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.7);
  edge.addColorStop(0, 'rgba(0,0,0,0)');
  edge.addColorStop(1, 'rgba(110,70,20,0.18)');
  g.fillStyle = edge;
  g.fillRect(0, 0, w, h);
}

function foldSize(w: number, d: number): number {
  return (0.12 + d * 0.07) * w;
}

/** 欠けた所（折れて向こうへ行った角・破れ）を透明にする */
function cutAway(g: CanvasRenderingContext2D, w: number, h: number, marks: Mark[], mirror: boolean): void {
  g.save();
  g.globalCompositeOperation = 'destination-out';
  for (const mk of marks) {
    if (mk.k === 'fold') {
      const s = foldSize(w, mk.d);
      const left = mk.c === 0 || mk.c === 2;
      const sx = (mirror ? !left : left) ? 0 : w;
      const sy = mk.c === 0 || mk.c === 1 ? 0 : h;
      const dx = sx === 0 ? 1 : -1;
      const dy = sy === 0 ? 1 : -1;
      g.beginPath();
      g.moveTo(sx, sy);
      g.lineTo(sx + dx * s, sy);
      g.lineTo(sx, sy + dy * s);
      g.closePath();
      g.fill();
    } else if (mk.k === 'tear') {
      const p = tearPoint(w, h, mk, mirror);
      const tx = -p.ny;
      const ty = p.nx;
      g.beginPath();
      g.moveTo(p.x - tx * 9, p.y - ty * 9);
      g.lineTo(p.x + p.nx * 14 + tx * 2, p.y + p.ny * 14 + ty * 2);
      g.lineTo(p.x + tx * 9, p.y + ty * 9);
      g.closePath();
      g.fill();
    }
  }
  g.restore();
}

function tearPoint(w: number, h: number, m: Extract<Mark, { k: 'tear' }>, mirror: boolean): { x: number; y: number; nx: number; ny: number } {
  const px = mirror ? 1 - m.p : m.p;
  switch (m.e) {
    case 0:
      return { x: px * w, y: 0, nx: 0, ny: 1 };
    case 1:
      return mirror ? { x: 0, y: m.p * h, nx: 1, ny: 0 } : { x: w, y: m.p * h, nx: -1, ny: 0 };
    case 2:
      return { x: px * w, y: h, nx: 0, ny: -1 };
    default:
      return mirror ? { x: w, y: m.p * h, nx: -1, ny: 0 } : { x: 0, y: m.p * h, nx: 1, ny: 0 };
  }
}

/** 折り返した三角（裏から見ると白い紙の裏地、表から見ると赤い柄） */
function foldFlaps(g: CanvasRenderingContext2D, w: number, h: number, marks: Mark[], mirror: boolean, color: string): void {
  for (const mk of marks) {
    if (mk.k !== 'fold') continue;
    const s = foldSize(w, mk.d);
    const left = mk.c === 0 || mk.c === 2;
    const sx = (mirror ? !left : left) ? 0 : w;
    const sy = mk.c === 0 || mk.c === 1 ? 0 : h;
    const dx = sx === 0 ? 1 : -1;
    const dy = sy === 0 ? 1 : -1;
    g.save();
    g.shadowColor = 'rgba(0,0,0,0.45)';
    g.shadowBlur = 8;
    g.shadowOffsetX = dx * 3;
    g.shadowOffsetY = dy * 3;
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(sx + dx * s, sy);
    g.lineTo(sx, sy + dy * s);
    g.lineTo(sx + dx * s, sy + dy * s);
    g.closePath();
    g.fill();
    g.restore();
    g.strokeStyle = 'rgba(60,40,20,0.5)';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(sx + dx * s, sy);
    g.lineTo(sx, sy + dy * s);
    g.stroke();
  }
}

/** 札の裏（赤い格子柄）。傷込み */
export function backPainter(marks: Mark[]): Painter {
  return (g, w, h) => {
    g.save();
    cardShape(g, w, h);
    g.clip();
    g.fillStyle = '#f2e9d6';
    g.fillRect(0, 0, w, h);
    const m = w * 0.06;
    g.fillStyle = '#a32c26';
    g.fillRect(m, m, w - m * 2, h - m * 2);
    // ひし形格子
    g.strokeStyle = 'rgba(242,233,214,0.5)';
    g.lineWidth = 2.2;
    g.beginPath();
    const step = w / 14;
    for (let k = -h; k < w + h; k += step) {
      g.moveTo(m + k, m);
      g.lineTo(m + k - h, m + h);
      g.moveTo(m + k - h, m);
      g.lineTo(m + k, m + h);
    }
    g.stroke();
    // 中央の飾り
    g.fillStyle = 'rgba(242,233,214,0.85)';
    g.beginPath();
    g.ellipse(w / 2, h / 2, w * 0.16, h * 0.1, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#a32c26';
    g.beginPath();
    g.ellipse(w / 2, h / 2, w * 0.1, h * 0.06, 0, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(242,233,214,0.95)';
    g.lineWidth = 4;
    g.strokeRect(m + 8, m + 8, w - m * 2 - 16, h - m * 2 - 16);
    paperAge(g, w, h, marks.length + 3);
    // シミ
    for (const mk of marks) {
      if (mk.k !== 'stain') continue;
      const sx = mk.x * w;
      const sy = mk.y * h;
      const r = mk.r * w;
      const grad = g.createRadialGradient(sx, sy, r * 0.1, sx, sy, r * 1.1);
      if (mk.t === 'oil') {
        grad.addColorStop(0, 'rgba(255,220,130,0.8)');
        grad.addColorStop(0.65, 'rgba(235,195,95,0.55)');
        grad.addColorStop(0.9, 'rgba(160,110,40,0.35)');
        grad.addColorStop(1, 'rgba(200,160,60,0)');
      } else {
        grad.addColorStop(0, 'rgba(60,25,10,0.88)');
        grad.addColorStop(0.75, 'rgba(70,30,10,0.6)');
        grad.addColorStop(1, 'rgba(70,30,10,0)');
      }
      g.fillStyle = grad;
      g.beginPath();
      g.ellipse(sx, sy, r * 1.2, r * 0.95, mk.x * 7, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
    foldFlaps(g, w, h, marks, false, '#fbf6ea');
    // 破れの線
    for (const mk of marks) {
      if (mk.k !== 'tear') continue;
      const p = tearPoint(w, h, mk, false);
      g.strokeStyle = 'rgba(60,40,20,0.6)';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(p.x + p.nx * 12, p.y + p.ny * 12);
      g.lineTo(p.x + p.nx * 24 + p.ny * 4, p.y + p.ny * 24 + p.nx * 4);
      g.stroke();
    }
    cutAway(g, w, h, marks, false);
  };
}

/** 札の表。傷は左右反転して見える */
export function facePainter(c: { rank: number; suit: number; joker: boolean }, marks: Mark[]): Painter {
  return (g, w, h) => {
    g.save();
    cardShape(g, w, h);
    g.clip();
    g.fillStyle = '#fbf7ee';
    g.fillRect(0, 0, w, h);
    paperAge(g, w, h, c.rank * 4 + c.suit + 7);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (c.joker) {
      g.fillStyle = '#1d1a17';
      g.font = `bold ${w * 0.15}px ${SERIF}`;
      g.fillText('JOKER', w / 2, h * 0.12);
      g.fillText('JOKER', w / 2, h * 0.88);
      // ピエロ
      const cx = w / 2;
      const cy = h * 0.52;
      g.fillStyle = '#2b5fa8';
      g.beginPath();
      g.moveTo(cx - w * 0.26, cy - h * 0.06);
      g.lineTo(cx - w * 0.08, cy - h * 0.3);
      g.lineTo(cx, cy - h * 0.1);
      g.lineTo(cx + w * 0.08, cy - h * 0.3);
      g.lineTo(cx + w * 0.26, cy - h * 0.06);
      g.closePath();
      g.fill();
      g.fillStyle = '#e8b830';
      for (const [x, y] of [[cx - w * 0.08, cy - h * 0.3], [cx + w * 0.08, cy - h * 0.3]]) {
        g.beginPath();
        g.arc(x, y, w * 0.035, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = '#f6dcc0';
      g.beginPath();
      g.arc(cx, cy + h * 0.03, w * 0.2, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#c0261d';
      g.beginPath();
      g.arc(cx, cy + h * 0.05, w * 0.045, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#1d1a17';
      g.beginPath();
      g.ellipse(cx - w * 0.07, cy, w * 0.022, w * 0.03, 0, 0, Math.PI * 2);
      g.ellipse(cx + w * 0.07, cy, w * 0.022, w * 0.03, 0, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = '#c0261d';
      g.lineWidth = 4;
      g.beginPath();
      g.arc(cx, cy + h * 0.07, w * 0.09, 0.25, Math.PI - 0.25);
      g.stroke();
      // 襟
      g.fillStyle = '#c0261d';
      for (let i = 0; i < 6; i++) {
        g.beginPath();
        g.arc(cx - w * 0.2 + i * w * 0.08, cy + h * 0.2, w * 0.05, 0, Math.PI);
        g.fill();
      }
    } else {
      const red = c.suit === 1 || c.suit === 2;
      g.fillStyle = red ? '#c0261d' : '#1d1a17';
      g.font = `bold ${w * 0.22}px ${SERIF}`;
      g.fillText(RANK_LABEL[c.rank], w * 0.17, h * 0.1);
      g.font = `${w * 0.17}px ${SERIF}`;
      g.fillText(SUITS[c.suit], w * 0.17, h * 0.24);
      g.save();
      g.translate(w * 0.83, h * 0.9);
      g.rotate(Math.PI);
      g.font = `bold ${w * 0.22}px ${SERIF}`;
      g.fillText(RANK_LABEL[c.rank], 0, 0);
      g.font = `${w * 0.17}px ${SERIF}`;
      g.fillText(SUITS[c.suit], 0, -h * 0.14);
      g.restore();
      g.font = `bold ${w * 0.55}px ${SERIF}`;
      g.fillText(SUITS[c.suit], w / 2, h * 0.53);
    }
    g.restore();
    foldFlaps(g, w, h, marks, true, '#a32c26');
    cutAway(g, w, h, marks, true);
  };
}
