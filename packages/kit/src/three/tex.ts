// 素材ファイルを使わずに、その場で描く質感（テクスチャ）。
// 3Dの部屋・卓・人物で共通に使う。

import * as THREE from 'three';
import { rand } from '../rng';

function mulberry32(seed: number): () => number {
  const h = { rng: seed | 0 };
  return () => rand(h);
}

export const SERIF = '"Hiragino Mincho ProN","Yu Mincho","YuMincho","Noto Serif JP","Noto Serif CJK JP",serif';

export function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

export function canvasTex(c: HTMLCanvasElement, opts: { repeat?: [number, number]; color?: boolean; aniso?: number } = {}): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (opts.color !== false) t.colorSpace = THREE.SRGBColorSpace;
  if (opts.repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(opts.repeat[0], opts.repeat[1]);
  }
  t.anisotropy = opts.aniso ?? 8;
  return t;
}

/** なめらかなノイズ（値ノイズを数段重ねる）。0〜1 */
export function noiseField(w: number, h: number, seed: number, scales: number[] = [64, 16, 4]): Float32Array {
  const rnd = mulberry32(seed);
  const out = new Float32Array(w * h);
  let total = 0;
  scales.forEach((s, k) => {
    const gw = Math.ceil(w / s) + 2;
    const gh = Math.ceil(h / s) + 2;
    const g = new Float32Array(gw * gh).map(() => rnd());
    const amp = 1 / (k + 1);
    total += amp;
    for (let y = 0; y < h; y++) {
      const fy = y / s;
      const y0 = Math.floor(fy);
      const ty = fy - y0;
      const sy = ty * ty * (3 - 2 * ty);
      for (let x = 0; x < w; x++) {
        const fx = x / s;
        const x0 = Math.floor(fx);
        const tx = fx - x0;
        const sx = tx * tx * (3 - 2 * tx);
        const a = g[y0 * gw + x0];
        const b = g[y0 * gw + x0 + 1];
        const c = g[(y0 + 1) * gw + x0];
        const d = g[(y0 + 1) * gw + x0 + 1];
        out[y * w + x] += amp * (a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy);
      }
    }
  });
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

/** 明るさ（高さ）から法線マップを作る。凹凸の見え方を足すだけで質感がぐっと実物らしくなる */
export function normalFrom(src: HTMLCanvasElement, strength = 2): THREE.CanvasTexture {
  const w = src.width;
  const h = src.height;
  const s = src.getContext('2d')!.getImageData(0, 0, w, h).data;
  const [c, g] = makeCanvas(w, h);
  const img = g.createImageData(w, h);
  const hAt = (x: number, y: number) => {
    const i = (((y + h) % h) * w + ((x + w) % w)) * 4;
    return (s[i] + s[i + 1] + s[i + 2]) / 765;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (hAt(x + 1, y) - hAt(x - 1, y)) * strength;
      const dy = (hAt(x, y + 1) - hAt(x, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * w + x) * 4;
      img.data[i] = ((-dx / len) * 0.5 + 0.5) * 255;
      img.data[i + 1] = ((dy / len) * 0.5 + 0.5) * 255;
      img.data[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return canvasTex(c, { color: false });
}

// ───────── 部屋の質感 ─────────

/** 畳（い草の目＋縁）。1枚分 */
export function tatami(): { map: THREE.CanvasTexture; normal: THREE.CanvasTexture } {
  const W = 512;
  const H = 1024;
  const [c, g] = makeCanvas(W, H);
  const [hc, hg] = makeCanvas(W, H);
  const n = noiseField(W, H, 11, [128, 32]);
  const img = g.createImageData(W, H);
  const himg = hg.createImageData(W, H);
  for (let y = 0; y < H; y++) {
    const row = y % 7;
    const weave = row < 1 ? 0.55 : 0.85 + 0.15 * Math.sin((row / 7) * Math.PI);
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const v = n[y * W + x];
      const stripe = 0.92 + 0.08 * Math.sin(x * 1.7 + v * 6);
      const k = weave * stripe * (0.85 + v * 0.3);
      img.data[i] = 168 * k;
      img.data[i + 1] = 150 * k;
      img.data[i + 2] = 92 * k;
      img.data[i + 3] = 255;
      const hv = weave * stripe * 255;
      himg.data[i] = himg.data[i + 1] = himg.data[i + 2] = hv;
      himg.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  hg.putImageData(himg, 0, 0);
  // 縁（長辺の両側）
  for (const x of [0, W - 34]) {
    g.fillStyle = '#2b2a22';
    g.fillRect(x, 0, 34, H);
    g.fillStyle = 'rgba(200,180,120,0.18)';
    for (let y = 0; y < H; y += 24) g.fillRect(x + 6, y, 22, 2);
    hg.fillStyle = '#888';
    hg.fillRect(x, 0, 34, H);
  }
  return { map: canvasTex(c), normal: normalFrom(hc, 3) };
}

/** 木（板目）。dark で濃い色 */
export function wood(opts: { seed?: number; base?: [number, number, number]; w?: number; h?: number; rings?: number; warp?: number } = {}): { map: THREE.CanvasTexture; normal: THREE.CanvasTexture; rough: THREE.CanvasTexture } {
  const W = opts.w ?? 1024;
  const H = opts.h ?? 1024;
  const base = opts.base ?? [122, 70, 34];
  const [c, g] = makeCanvas(W, H);
  const [hc, hg] = makeCanvas(W, H);
  const [rc, rg] = makeCanvas(W, H);
  const n = noiseField(W, H, opts.seed ?? 3, [256, 64, 8]);
  const img = g.createImageData(W, H);
  const himg = hg.createImageData(W, H);
  const rimg = rg.createImageData(W, H);
  const rings = opts.rings ?? 18;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const v = n[y * W + x];
      // 板目：縦方向に伸びた年輪をノイズでゆがめる
      const warp = opts.warp ?? 1;
      const t = (x / W) * rings + v * 3.2 * warp + Math.sin(y / 260 + v * 2) * 0.6 * warp;
      const ring = Math.pow(Math.abs(Math.sin(t * Math.PI)), 0.35);
      const fine = 0.94 + 0.06 * Math.sin(x * 0.9 + v * 40);
      const k = (0.62 + 0.38 * ring) * fine * (0.9 + v * 0.2);
      img.data[i] = base[0] * k;
      img.data[i + 1] = base[1] * k;
      img.data[i + 2] = base[2] * k;
      img.data[i + 3] = 255;
      const hv = (0.4 + 0.6 * ring) * 255 * fine;
      himg.data[i] = himg.data[i + 1] = himg.data[i + 2] = hv;
      himg.data[i + 3] = 255;
      const rv = (0.35 + 0.25 * (1 - ring) + v * 0.1) * 255;
      rimg.data[i] = rimg.data[i + 1] = rimg.data[i + 2] = rv;
      rimg.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  hg.putImageData(himg, 0, 0);
  rg.putImageData(rimg, 0, 0);
  return { map: canvasTex(c), normal: normalFrom(hc, 1.2), rough: canvasTex(rc, { color: false }) };
}

/** 土壁（聚楽壁） */
export function plaster(base: [number, number, number] = [150, 124, 88]): { map: THREE.CanvasTexture; normal: THREE.CanvasTexture } {
  const W = 512;
  const [c, g] = makeCanvas(W, W);
  const [hc, hg] = makeCanvas(W, W);
  const n = noiseField(W, W, 21, [96, 24, 3]);
  const rnd = mulberry32(5);
  const img = g.createImageData(W, W);
  const himg = hg.createImageData(W, W);
  for (let i = 0; i < W * W; i++) {
    const v = n[i];
    const speck = rnd() < 0.02 ? 0.75 : 1;
    const k = (0.85 + v * 0.3) * speck;
    img.data[i * 4] = base[0] * k;
    img.data[i * 4 + 1] = base[1] * k;
    img.data[i * 4 + 2] = base[2] * k;
    img.data[i * 4 + 3] = 255;
    const hv = (v * 0.8 + (speck < 1 ? 0.3 : 0)) * 255;
    himg.data[i * 4] = himg.data[i * 4 + 1] = himg.data[i * 4 + 2] = hv;
    himg.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  hg.putImageData(himg, 0, 0);
  return { map: canvasTex(c, { repeat: [3, 2] }), normal: normalFrom(hc, 4) };
}

/** 障子（格子＋和紙）。夜なので外は暗い */
export function shoji(cols = 4, rows = 6, paper = '#d8cdb2'): THREE.CanvasTexture {
  const W = 512;
  const H = 768;
  const [c, g] = makeCanvas(W, H);
  g.fillStyle = paper;
  g.fillRect(0, 0, W, H);
  const n = noiseField(W, H, 8, [64, 8]);
  const img = g.getImageData(0, 0, W, H);
  for (let i = 0; i < W * H; i++) {
    const k = 0.9 + n[i] * 0.16;
    img.data[i * 4] *= k;
    img.data[i * 4 + 1] *= k;
    img.data[i * 4 + 2] *= k;
  }
  g.putImageData(img, 0, 0);
  g.fillStyle = '#5b3c22';
  const fw = 26;
  g.fillRect(0, 0, W, fw);
  g.fillRect(0, H - fw * 2, W, fw * 2);
  g.fillRect(0, 0, fw, H);
  g.fillRect(W - fw, 0, fw, H);
  for (let i = 1; i < cols; i++) g.fillRect((W / cols) * i - 4, 0, 8, H);
  for (let j = 1; j < rows; j++) g.fillRect(0, ((H - fw) / rows) * j - 4, W, 8);
  return canvasTex(c);
}

/** 襖（唐紙の柄） */
export function fusuma(seed = 2): THREE.CanvasTexture {
  const W = 512;
  const H = 1024;
  const [c, g] = makeCanvas(W, H);
  g.fillStyle = '#cdbf9a';
  g.fillRect(0, 0, W, H);
  const rnd = mulberry32(seed);
  // 雲と松の唐紙柄（薄い金）
  g.fillStyle = 'rgba(176,150,90,0.55)';
  for (let k = 0; k < 9; k++) {
    const x = rnd() * W;
    const y = rnd() * H;
    for (let j = 0; j < 5; j++) {
      g.beginPath();
      g.ellipse(x + j * 26, y + Math.sin(j) * 8, 34, 16, 0, 0, Math.PI * 2);
      g.fill();
    }
  }
  g.strokeStyle = 'rgba(120,96,54,0.5)';
  g.lineWidth = 3;
  for (let k = 0; k < 14; k++) {
    const x = rnd() * W;
    const y = rnd() * H;
    g.beginPath();
    g.arc(x, y, 20 + rnd() * 20, Math.PI * 1.1, Math.PI * 1.9);
    g.stroke();
  }
  // 縁と引手
  g.strokeStyle = '#2e1c0e';
  g.lineWidth = 22;
  g.strokeRect(11, 11, W - 22, H - 22);
  g.fillStyle = '#1d140c';
  g.beginPath();
  g.ellipse(70, H * 0.52, 18, 28, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#8b6b3a';
  g.beginPath();
  g.ellipse(70, H * 0.52, 11, 19, 0, 0, Math.PI * 2);
  g.fill();
  return canvasTex(c);
}

/** 布（着物・カーディガンなど）。柄：無地・縞・格子・ドット */
export function cloth(base: string, pattern: 'plain' | 'stripe' | 'check' | 'dots' | 'knit', accent = 'rgba(0,0,0,0.18)', seed = 1): { map: THREE.CanvasTexture; normal: THREE.CanvasTexture } {
  const W = 512;
  const [c, g] = makeCanvas(W, W);
  const [hc, hg] = makeCanvas(W, W);
  g.fillStyle = base;
  g.fillRect(0, 0, W, W);
  hg.fillStyle = '#808080';
  hg.fillRect(0, 0, W, W);
  g.fillStyle = accent;
  if (pattern === 'stripe') for (let x = 0; x < W; x += 32) g.fillRect(x, 0, 10, W);
  if (pattern === 'check') {
    for (let x = 0; x < W; x += 64) g.fillRect(x, 0, 18, W);
    for (let y = 0; y < W; y += 64) g.fillRect(0, y, W, 18);
  }
  if (pattern === 'dots') for (let y = 0; y < W; y += 40) for (let x = (y / 40) % 2 ? 20 : 0; x < W; x += 40) {
    g.beginPath();
    g.arc(x, y, 7, 0, Math.PI * 2);
    g.fill();
  }
  if (pattern === 'knit') {
    hg.fillStyle = '#c0c0c0';
    for (let y = 0; y < W; y += 12) for (let x = 0; x < W; x += 12) {
      hg.beginPath();
      hg.ellipse(x + 3, y + 6, 3, 6, 0.4, 0, Math.PI * 2);
      hg.ellipse(x + 9, y + 6, 3, 6, -0.4, 0, Math.PI * 2);
      hg.fill();
    }
  }
  // 織り目
  const n = noiseField(W, W, seed, [32, 4]);
  const img = g.getImageData(0, 0, W, W);
  const himg = hg.getImageData(0, 0, W, W);
  for (let i = 0; i < W * W; i++) {
    const weave = ((i % W) + Math.floor(i / W)) % 4 < 2 ? 1.03 : 0.97;
    const k = (0.92 + n[i] * 0.14) * weave;
    img.data[i * 4] *= k;
    img.data[i * 4 + 1] *= k;
    img.data[i * 4 + 2] *= k;
    himg.data[i * 4] = himg.data[i * 4] * 0.7 + n[i] * 76;
    himg.data[i * 4 + 1] = himg.data[i * 4];
    himg.data[i * 4 + 2] = himg.data[i * 4];
  }
  g.putImageData(img, 0, 0);
  hg.putImageData(himg, 0, 0);
  return { map: canvasTex(c, { repeat: [2, 2] }), normal: normalFrom(hc, 2) };
}

/** 十円玉の面（平等院） */
export function coinFace(): { map: THREE.CanvasTexture; normal: THREE.CanvasTexture } {
  const W = 256;
  const [c, g] = makeCanvas(W, W);
  const [hc, hg] = makeCanvas(W, W);
  const grad = g.createRadialGradient(W * 0.4, W * 0.4, 10, W / 2, W / 2, W / 2);
  grad.addColorStop(0, '#d98a52');
  grad.addColorStop(1, '#8e4a24');
  g.fillStyle = grad;
  g.fillRect(0, 0, W, W);
  const n = noiseField(W, W, 9, [32, 4]);
  const img = g.getImageData(0, 0, W, W);
  for (let i = 0; i < W * W; i++) {
    const k = 0.8 + n[i] * 0.35;
    img.data[i * 4] *= k;
    img.data[i * 4 + 1] *= k;
    img.data[i * 4 + 2] *= k;
  }
  g.putImageData(img, 0, 0);
  hg.fillStyle = '#555';
  hg.fillRect(0, 0, W, W);
  hg.strokeStyle = '#ddd';
  hg.lineWidth = 8;
  hg.beginPath();
  hg.arc(W / 2, W / 2, W / 2 - 14, 0, Math.PI * 2);
  hg.stroke();
  // 鳳凰堂（簡略）
  hg.fillStyle = '#ccc';
  hg.fillRect(W * 0.3, W * 0.5, W * 0.4, W * 0.12);
  hg.beginPath();
  hg.moveTo(W * 0.22, W * 0.5);
  hg.lineTo(W * 0.5, W * 0.36);
  hg.lineTo(W * 0.78, W * 0.5);
  hg.fill();
  hg.font = `bold ${W * 0.12}px ${SERIF}`;
  hg.textAlign = 'center';
  hg.fillText('日本国', W / 2, W * 0.3);
  hg.fillText('十円', W / 2, W * 0.8);
  // 刻印の暗い溝を色にも少し
  g.globalAlpha = 0.25;
  g.drawImage(hc, 0, 0);
  g.globalAlpha = 1;
  return { map: canvasTex(c), normal: normalFrom(hc, 3) };
}

/** ふわっとした光の玉（電灯の暈・光のにじみ） */
export function glowSprite(color = '255,214,150'): THREE.CanvasTexture {
  const W = 128;
  const [c, g] = makeCanvas(W, W);
  const grad = g.createRadialGradient(W / 2, W / 2, 0, W / 2, W / 2, W / 2);
  grad.addColorStop(0, `rgba(${color},1)`);
  grad.addColorStop(0.25, `rgba(${color},0.45)`);
  grad.addColorStop(1, `rgba(${color},0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, W, W);
  return canvasTex(c);
}
