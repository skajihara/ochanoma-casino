// 画像素材は使わず、すべてcanvasで描いてテクスチャにする。

import * as THREE from 'three';

const SERIF = '"Hiragino Mincho ProN","Yu Mincho","YuMincho","Noto Serif JP","Noto Serif CJK JP",serif';

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function tex(c: HTMLCanvasElement, repeat = 1): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat !== 1) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat, repeat);
  }
  return t;
}

export function tatamiTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(512, 512);
  g.fillStyle = '#7d7a45';
  g.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 4) {
    g.fillStyle = y % 8 === 0 ? 'rgba(60,58,25,0.35)' : 'rgba(150,145,90,0.18)';
    g.fillRect(0, y, 512, 2);
  }
  g.fillStyle = '#2e3a24';
  g.fillRect(0, 0, 512, 14);
  g.fillRect(0, 256, 512, 14);
  return tex(c, 3);
}

export function woodTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(512, 512);
  const grad = g.createRadialGradient(256, 256, 10, 256, 256, 256);
  grad.addColorStop(0, '#9a6538');
  grad.addColorStop(1, '#6e4020');
  g.fillStyle = grad;
  g.fillRect(0, 0, 512, 512);
  g.strokeStyle = 'rgba(50,25,8,0.28)';
  for (let r = 18; r < 260; r += 13 + Math.sin(r) * 4) {
    g.lineWidth = 1 + (r % 3);
    g.beginPath();
    g.ellipse(256 + Math.sin(r * 0.1) * 6, 256, r, r * 0.97, 0, 0, Math.PI * 2);
    g.stroke();
  }
  return tex(c);
}

export function shojiTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(512, 512);
  g.fillStyle = '#d8ccb0';
  g.fillRect(0, 0, 512, 512);
  g.strokeStyle = '#4a3420';
  g.lineWidth = 10;
  g.strokeRect(5, 5, 502, 502);
  g.lineWidth = 6;
  for (let i = 1; i < 4; i++) {
    g.beginPath();
    g.moveTo((512 * i) / 4, 0);
    g.lineTo((512 * i) / 4, 512);
    g.stroke();
  }
  for (let j = 1; j < 6; j++) {
    g.beginPath();
    g.moveTo(0, (512 * j) / 6);
    g.lineTo(512, (512 * j) / 6);
    g.stroke();
  }
  return tex(c);
}

export function wallTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(256, 256);
  g.fillStyle = '#8a6e4c';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1500; i++) {
    g.fillStyle = `rgba(${60 + Math.random() * 40},${40 + Math.random() * 30},20,0.15)`;
    g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  return tex(c, 4);
}

const PIPS: Record<number, [number, number][]> = {
  1: [[0.5, 0.5]],
  2: [[0.28, 0.28], [0.72, 0.72]],
  3: [[0.25, 0.25], [0.5, 0.5], [0.75, 0.75]],
  4: [[0.28, 0.28], [0.72, 0.28], [0.28, 0.72], [0.72, 0.72]],
  5: [[0.27, 0.27], [0.73, 0.27], [0.5, 0.5], [0.27, 0.73], [0.73, 0.73]],
  6: [[0.28, 0.24], [0.72, 0.24], [0.28, 0.5], [0.72, 0.5], [0.28, 0.76], [0.72, 0.76]],
};

export function dieFaceTexture(n: number): THREE.CanvasTexture {
  const [c, g] = canvas(128, 128);
  g.fillStyle = '#f3eee2';
  g.fillRect(0, 0, 128, 128);
  g.strokeStyle = 'rgba(120,100,70,0.35)';
  g.lineWidth = 6;
  g.strokeRect(3, 3, 122, 122);
  for (const [x, y] of PIPS[n]) {
    g.fillStyle = n === 1 ? '#c0261d' : '#1d1a17';
    g.beginPath();
    g.arc(x * 128, y * 128, n === 1 ? 24 : 11, 0, Math.PI * 2);
    g.fill();
  }
  return tex(c);
}

export function bowlTexture(kind: 'chawan' | 'donburi' | 'nabe'): THREE.CanvasTexture {
  const [c, g] = canvas(512, 128);
  if (kind === 'chawan') {
    g.fillStyle = '#ebe5d6';
    g.fillRect(0, 0, 512, 128);
    g.fillStyle = '#2f4f86';
    g.fillRect(0, 88, 512, 10);
    for (let i = 0; i < 16; i++) {
      g.strokeStyle = '#3a5fa0';
      g.lineWidth = 3;
      g.beginPath();
      g.arc(16 + i * 32, 50, 9, 0, Math.PI);
      g.stroke();
    }
  } else if (kind === 'donburi') {
    g.fillStyle = '#8e2419';
    g.fillRect(0, 0, 512, 128);
    g.fillStyle = '#d9b45a';
    for (let i = 0; i < 8; i++) {
      g.font = `bold 34px ${SERIF}`;
      g.fillText('寿', 20 + i * 64, 70);
    }
  } else {
    const grad = g.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0, '#a7a49c');
    grad.addColorStop(1, '#6f6c66');
    g.fillStyle = grad;
    g.fillRect(0, 0, 512, 128);
    g.fillStyle = 'rgba(255,255,255,0.15)';
    for (let i = 0; i < 40; i++) g.fillRect(i * 13, 0, 2, 128);
  }
  return tex(c);
}

export function yunomiTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(256, 128);
  g.fillStyle = '#5f7f6a';
  g.fillRect(0, 0, 256, 128);
  g.fillStyle = '#e5dfcf';
  g.font = `bold 44px ${SERIF}`;
  g.fillText('茶', 30, 82);
  g.fillText('茶', 158, 82);
  return tex(c);
}

export function calicoTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(256, 256);
  g.fillStyle = '#f4efe6';
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = '#d98a3a';
  g.beginPath();
  g.ellipse(70, 90, 50, 40, 0.4, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#2b2420';
  g.beginPath();
  g.ellipse(180, 160, 55, 45, -0.3, 0, Math.PI * 2);
  g.fill();
  return tex(c);
}

export type Mood = 'calm' | 'smug' | 'sweat' | 'angry';

/** 相手の上半身（板に描いたもの） */
export function characterTexture(id: string, mood: Mood): THREE.CanvasTexture {
  const [c, g] = canvas(512, 512);
  const look = {
    tome: { body: '#5b4b62', skin: '#e7c9a5', hair: '#cfc9c4' },
    kenji: { body: '#2f5b3c', skin: '#e2b98c', hair: '#5a3a22' },
    shigeru: { body: '#ece6d6', skin: '#d9a77b', hair: '#3a2a1e' },
    okan: { body: '#c98fa6', skin: '#ecc9a6', hair: '#2b211a' },
    oton: { body: '#f2efe6', skin: '#dfb08a', hair: '#1e1712' },
    jiichan: { body: '#4f5a6a', skin: '#e4c29c', hair: '#eeeae2' },
    baachan: { body: '#7c5a86', skin: '#ecd0b0', hair: '#dcd8d2' },
    ototo: { body: '#2f6fb2', skin: '#f0cfa8', hair: '#1b1410' },
  }[id] ?? { body: '#555', skin: '#ddb', hair: '#222' };
  const x = 256;
  const y = 210;
  g.fillStyle = look.body;
  g.beginPath();
  g.moveTo(x - 200, 512);
  g.quadraticCurveTo(x - 190, y + 80, x, y + 70);
  g.quadraticCurveTo(x + 190, y + 80, x + 200, 512);
  g.closePath();
  g.fill();
  if (id === 'shigeru') {
    g.fillStyle = look.skin;
    g.fillRect(x - 120, y + 85, 50, 130);
    g.fillRect(x + 70, y + 85, 50, 130);
  }
  if (id === 'oton') {
    // ランニングシャツと腹巻き
    g.fillStyle = look.skin;
    g.fillRect(x - 150, y + 90, 50, 140);
    g.fillRect(x + 100, y + 90, 50, 140);
    g.fillStyle = '#b5532c';
    g.fillRect(x - 130, 440, 260, 72);
  }
  if (id === 'ototo') {
    g.fillStyle = '#f2f2ea';
    for (let k = 0; k < 4; k++) g.fillRect(x - 200, y + 120 + k * 50, 400, 18);
  }
  if (id === 'okan' || id === 'baachan') {
    // 割烹着
    g.fillStyle = '#f6f2ea';
    g.beginPath();
    g.moveTo(x - 150, 512);
    g.lineTo(x - 110, y + 95);
    g.lineTo(x + 110, y + 95);
    g.lineTo(x + 150, 512);
    g.fill();
  }
  g.fillStyle = look.skin;
  g.fillRect(x - 28, y + 30, 56, 50);
  g.beginPath();
  g.ellipse(x, y - 20, 76, 86, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = look.hair;
  if (id === 'tome') {
    g.beginPath();
    g.ellipse(x, y - 76, 80, 42, 0, Math.PI, 0);
    g.fill();
    g.beginPath();
    g.arc(x, y - 120, 30, 0, Math.PI * 2);
    g.fill();
  } else if (id === 'kenji') {
    g.beginPath();
    g.moveTo(x - 80, y - 36);
    for (let i = 0; i <= 8; i++) g.lineTo(x - 80 + i * 20, y - 100 - (i % 2 ? 40 : 0));
    g.lineTo(x + 80, y - 36);
    g.closePath();
    g.fill();
  } else if (id === 'oton') {
    // 薄い頭頂に、横だけ残る
    g.fillRect(x - 80, y - 60, 16, 46);
    g.fillRect(x + 64, y - 60, 16, 46);
    g.strokeStyle = '#2a1a10';
    g.lineWidth = 5;
    for (const dx of [-26, 26]) {
      g.beginPath();
      g.rect(x + dx - 20, y - 30, 40, 28);
      g.stroke();
    }
  } else if (id === 'jiichan') {
    g.beginPath();
    g.ellipse(x - 70, y - 20, 14, 26, 0, 0, Math.PI * 2);
    g.ellipse(x + 70, y - 20, 14, 26, 0, 0, Math.PI * 2);
    g.fill();
    // 白いひげ
    g.beginPath();
    g.ellipse(x, y + 40, 52, 34, 0, 0, Math.PI);
    g.fill();
  } else if (id === 'baachan') {
    g.beginPath();
    g.ellipse(x, y - 70, 84, 46, 0, Math.PI, 0);
    g.fill();
    g.beginPath();
    g.arc(x, y - 124, 32, 0, Math.PI * 2);
    g.fill();
  } else if (id === 'ototo') {
    g.beginPath();
    g.ellipse(x, y - 64, 82, 46, 0, Math.PI, 0);
    g.fill();
    g.fillRect(x - 70, y - 70, 140, 22);
  } else if (id === 'okan') {
    g.beginPath();
    g.ellipse(x, y - 70, 84, 50, 0, Math.PI, 0);
    g.fill();
    g.fillStyle = '#e8d9c0';
    g.fillRect(x - 84, y - 92, 168, 22);
  } else {
    g.beginPath();
    g.ellipse(x - 66, y - 30, 14, 32, 0.2, 0, Math.PI * 2);
    g.ellipse(x + 66, y - 30, 14, 32, -0.2, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#f4f0e6';
    g.fillRect(x - 78, y - 78, 156, 18);
    g.fillStyle = '#b8342a';
    g.beginPath();
    g.arc(x, y - 69, 8, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = '#2a1a10';
  g.strokeStyle = '#2a1a10';
  g.lineWidth = 5;
  if (mood === 'angry') {
    for (const dx of [-26, 26]) {
      g.beginPath();
      g.moveTo(x + dx - 14, y - 40 + (dx < 0 ? -6 : 6));
      g.lineTo(x + dx + 14, y - 40 + (dx < 0 ? 6 : -6));
      g.stroke();
    }
  }
  for (const dx of [-26, 26]) {
    g.beginPath();
    g.ellipse(x + dx, y - 16, 6, mood === 'smug' ? 3 : 8, 0, 0, Math.PI * 2);
    g.fill();
  }
  g.beginPath();
  if (mood === 'smug') {
    g.moveTo(x - 22, y + 20);
    g.quadraticCurveTo(x + 4, y + 36, x + 26, y + 12);
  } else if (mood === 'sweat') {
    g.moveTo(x - 18, y + 26);
    g.lineTo(x - 6, y + 18);
    g.lineTo(x + 6, y + 26);
    g.lineTo(x + 18, y + 18);
  } else if (mood === 'angry') {
    g.ellipse(x, y + 26, 18, 12, 0, 0, Math.PI * 2);
  } else {
    g.moveTo(x - 16, y + 22);
    g.lineTo(x + 16, y + 22);
  }
  g.stroke();
  if (mood === 'sweat') {
    g.fillStyle = '#9fd3f0';
    g.beginPath();
    g.moveTo(x + 70, y - 50);
    g.quadraticCurveTo(x + 84, y - 22, x + 70, y - 14);
    g.quadraticCurveTo(x + 56, y - 22, x + 70, y - 50);
    g.fill();
  }
  if (mood === 'angry') {
    g.strokeStyle = '#c0261d';
    g.lineWidth = 6;
    const ax = x + 64;
    const ay = y - 80;
    g.beginPath();
    g.moveTo(ax - 12, ay);
    g.lineTo(ax + 12, ay);
    g.moveTo(ax, ay - 12);
    g.lineTo(ax, ay + 12);
    g.stroke();
  }
  return tex(c);
}
