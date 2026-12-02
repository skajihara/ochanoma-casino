// トランプの表と裏の絵（3Dの札に貼る）。数字の札はマークを本物と同じ並びで描く。

import { cardShape, type Painter } from './cards';
import { SERIF } from './tex';

export const SUIT_CHARS = ['♠', '♥', '♦', '♣'];
export const RANK_LABELS = ['JK', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

/** 数字の札のマークの並び（札の幅・高さに対する割合。y は上から） */
const PIPS: Record<number, [number, number][]> = {
  2: [[0.5, 0.22], [0.5, 0.78]],
  3: [[0.5, 0.22], [0.5, 0.5], [0.5, 0.78]],
  4: [[0.32, 0.22], [0.68, 0.22], [0.32, 0.78], [0.68, 0.78]],
  5: [[0.32, 0.22], [0.68, 0.22], [0.5, 0.5], [0.32, 0.78], [0.68, 0.78]],
  6: [[0.32, 0.22], [0.68, 0.22], [0.32, 0.5], [0.68, 0.5], [0.32, 0.78], [0.68, 0.78]],
  7: [[0.32, 0.22], [0.68, 0.22], [0.5, 0.36], [0.32, 0.5], [0.68, 0.5], [0.32, 0.78], [0.68, 0.78]],
  8: [[0.32, 0.22], [0.68, 0.22], [0.5, 0.36], [0.32, 0.5], [0.68, 0.5], [0.5, 0.64], [0.32, 0.78], [0.68, 0.78]],
  9: [[0.32, 0.2], [0.68, 0.2], [0.32, 0.4], [0.68, 0.4], [0.5, 0.5], [0.32, 0.6], [0.68, 0.6], [0.32, 0.8], [0.68, 0.8]],
  10: [[0.32, 0.2], [0.68, 0.2], [0.5, 0.3], [0.32, 0.4], [0.68, 0.4], [0.32, 0.6], [0.68, 0.6], [0.5, 0.7], [0.32, 0.8], [0.68, 0.8]],
};

function aged(g: CanvasRenderingContext2D, w: number, h: number, seed: number): void {
  let s = (seed * 7919 + 17) % 233280;
  const rnd = () => (s = (s * 9301 + 49297) % 233280) / 233280;
  for (let i = 0; i < 24; i++) {
    g.fillStyle = `rgba(120,90,40,${0.012 + rnd() * 0.02})`;
    g.beginPath();
    g.ellipse(rnd() * w, rnd() * h, 6 + rnd() * 26, 6 + rnd() * 26, rnd() * 3, 0, Math.PI * 2);
    g.fill();
  }
  const edge = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.72);
  edge.addColorStop(0, 'rgba(0,0,0,0)');
  edge.addColorStop(1, 'rgba(110,70,20,0.14)');
  g.fillStyle = edge;
  g.fillRect(0, 0, w, h);
}

/** 表。rank 0 はジョーカー */
export function faceArt(c: { rank: number; suit: number; joker?: boolean }, opts: { glowEdge?: string } = {}): Painter {
  return (g, w, h) => {
    g.save();
    cardShape(g, w, h);
    g.clip();
    g.fillStyle = '#fbf7ee';
    g.fillRect(0, 0, w, h);
    aged(g, w, h, c.rank * 4 + c.suit + 3);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const joker = c.joker || c.rank === 0;
    if (joker) {
      g.fillStyle = '#1d1a17';
      g.font = `bold ${w * 0.14}px ${SERIF}`;
      g.fillText('JOKER', w / 2, h * 0.1);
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
      g.fillStyle = '#1d1a17';
      g.font = `bold ${w * 0.14}px ${SERIF}`;
      g.fillText('JOKER', w / 2, h * 0.9);
    } else {
      const red = c.suit === 1 || c.suit === 2;
      const ink = red ? '#c0261d' : '#1d1a17';
      const sym = SUIT_CHARS[c.suit];
      g.fillStyle = ink;
      // 隅の数字とマーク（左上と、逆さに右下）
      const corner = () => {
        g.font = `bold ${w * 0.2}px ${SERIF}`;
        g.fillText(RANK_LABELS[c.rank], w * 0.13, h * 0.09);
        g.font = `${w * 0.15}px ${SERIF}`;
        g.fillText(sym, w * 0.13, h * 0.21);
      };
      corner();
      g.save();
      g.translate(w, h);
      g.rotate(Math.PI);
      corner();
      g.restore();
      const pips = PIPS[c.rank];
      if (pips) {
        g.font = `${w * 0.2}px ${SERIF}`;
        for (const [px, py] of pips) {
          g.save();
          g.translate(px * w, py * h);
          if (py > 0.55) g.rotate(Math.PI);
          g.fillText(sym, 0, 0);
          g.restore();
        }
      } else if (c.rank === 1) {
        g.font = `${w * 0.5}px ${SERIF}`;
        g.fillText(sym, w / 2, h * 0.52);
      } else {
        // 絵札：枠の中に大きな文字と冠
        g.strokeStyle = ink;
        g.lineWidth = 3;
        g.strokeRect(w * 0.22, h * 0.17, w * 0.56, h * 0.66);
        g.fillStyle = red ? 'rgba(192,38,29,0.08)' : 'rgba(29,26,23,0.07)';
        g.fillRect(w * 0.22, h * 0.17, w * 0.56, h * 0.66);
        g.fillStyle = '#d6a72e';
        g.beginPath();
        const cx = w / 2;
        const cy = h * 0.32;
        g.moveTo(cx - w * 0.13, cy + w * 0.06);
        g.lineTo(cx - w * 0.13, cy - w * 0.04);
        g.lineTo(cx - w * 0.06, cy + w * 0.01);
        g.lineTo(cx, cy - w * 0.07);
        g.lineTo(cx + w * 0.06, cy + w * 0.01);
        g.lineTo(cx + w * 0.13, cy - w * 0.04);
        g.lineTo(cx + w * 0.13, cy + w * 0.06);
        g.closePath();
        g.fill();
        g.fillStyle = ink;
        g.font = `bold ${w * 0.34}px ${SERIF}`;
        g.fillText(RANK_LABELS[c.rank], w / 2, h * 0.55);
        g.font = `${w * 0.16}px ${SERIF}`;
        g.fillText(sym, w / 2, h * 0.74);
      }
    }
    g.restore();
    if (opts.glowEdge) {
      g.strokeStyle = opts.glowEdge;
      g.lineWidth = 8;
      cardShape(g, w, h);
      g.stroke();
    }
  };
}

/** 裏。色違いの格子柄 */
export function backArt(color = '#2f5b8a'): Painter {
  return (g, w, h) => {
    g.save();
    cardShape(g, w, h);
    g.clip();
    g.fillStyle = '#f2e9d6';
    g.fillRect(0, 0, w, h);
    const m = w * 0.06;
    g.fillStyle = color;
    g.fillRect(m, m, w - m * 2, h - m * 2);
    g.strokeStyle = 'rgba(242,233,214,0.45)';
    g.lineWidth = 2;
    g.beginPath();
    const step = w / 14;
    for (let k = -h; k < w + h; k += step) {
      g.moveTo(m + k, m);
      g.lineTo(m + k - h, m + h);
      g.moveTo(m + k - h, m);
      g.lineTo(m + k, m + h);
    }
    g.stroke();
    g.strokeStyle = 'rgba(242,233,214,0.9)';
    g.lineWidth = 4;
    g.strokeRect(m + 8, m + 8, w - m * 2 - 16, h - m * 2 - 16);
    g.fillStyle = 'rgba(242,233,214,0.9)';
    g.beginPath();
    g.ellipse(w / 2, h / 2, w * 0.14, h * 0.09, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = color;
    g.beginPath();
    g.ellipse(w / 2, h / 2, w * 0.08, h * 0.055, 0, 0, Math.PI * 2);
    g.fill();
    aged(g, w, h, 99);
    g.restore();
  };
}
