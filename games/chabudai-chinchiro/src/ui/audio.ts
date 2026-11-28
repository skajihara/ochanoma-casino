// ちゃぶ台返しチンチロの効果音（WebAudioで合成）。

import { SfxBase } from '@ochanoma/kit/audio';

export class Sfx extends SfxBase {
  private lastClack = 0;

  clack(surface: string, strength: number): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (now - this.lastClack < 0.025) return;
    this.lastClack = now;
    const v = 0.08 + strength * 0.35;
    if (surface === 'bowl') {
      // 陶器に当たるカチッ
      this.tone(2400 + Math.random() * 900, 0.06, 'triangle', v * 0.6);
      this.noise(0.03, 4200, v);
    } else if (surface === 'dice') {
      this.noise(0.03, 3000, v * 0.8);
    } else {
      // 木の卓に当たるコトッ
      this.tone(380 + Math.random() * 120, 0.08, 'sine', v * 0.9, 240);
      this.noise(0.04, 1200, v * 0.6);
    }
  }
  throwDice(): void {
    this.noise(0.18, 900, 0.25);
  }
  flipCrash(): void {
    this.tone(90, 0.6, 'sawtooth', 0.35, 40);
    this.noise(0.7, 500, 0.6);
    for (let i = 0; i < 9; i++) this.noise(0.05, 1500 + Math.random() * 3000, 0.35, 0.15 + Math.random() * 0.6);
  }
  flipCall(): void {
    this.tone(220, 0.25, 'square', 0.18, 330);
    this.tone(330, 0.3, 'square', 0.14, 440, 0.12);
  }
  hyoshigi(): void {
    this.tone(1650, 0.08, 'square', 0.22);
    this.noise(0.05, 2500, 0.4, 0, 6);
  }
  mash(): void {
    this.noise(0.03, 700 + Math.random() * 300, 0.25);
  }
  pinpon(): void {
    this.tone(784, 0.5, 'sine', 0.25);
    this.tone(622, 0.7, 'sine', 0.25, undefined, 0.45);
  }
  kabedon(): void {
    this.tone(70, 0.35, 'sine', 0.6, 40);
    this.noise(0.15, 200, 0.6);
  }
  meow(): void {
    this.tone(620, 0.4, 'triangle', 0.18, 900);
    this.tone(900, 0.35, 'triangle', 0.15, 520, 0.35);
  }
  okan(): void {
    this.tone(180, 0.15, 'sawtooth', 0.3, 160);
    this.tone(150, 0.35, 'sawtooth', 0.3, 120, 0.16);
  }
  gikkuri(): void {
    this.noise(0.08, 2600, 0.5, 0, 8);
    this.tone(300, 0.4, 'sine', 0.15, 120, 0.05);
  }
  settle(good: boolean, bad: boolean): void {
    if (good) [659, 784, 988, 1319].forEach((f, i) => this.tone(f, 0.22, 'triangle', 0.16, undefined, i * 0.07));
    else if (bad) [392, 311].forEach((f, i) => this.tone(f, 0.3, 'triangle', 0.14, undefined, i * 0.15));
    else this.tone(523, 0.15, 'triangle', 0.1);
  }
  win(): void {
    [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.25, 'triangle', 0.18, undefined, i * 0.09));
  }
  lose(): void {
    [392, 330, 262].forEach((f, i) => this.tone(f, 0.3, 'triangle', 0.15, undefined, i * 0.14));
  }
  tick(): void {
    this.tone(1200, 0.04, 'square', 0.05);
  }
}
