// 裸電球ポーカーの効果音（WebAudioで合成）。

import { SfxBase } from '@ochanoma/kit/audio';

export class Sfx extends SfxBase {
  private hum: { osc: OscillatorNode; gain: GainNode } | null = null;

  protected override onUnlock(): void {
    if (!this.ctx || !this.master) return;
    // 電球のジーという音
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 100;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 400;
    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    osc.connect(f).connect(gain).connect(this.master);
    osc.start();
    this.hum = { osc, gain };
  }

  /** 電球の明るさに合わせてジー音の大きさを変える */
  setHum(level: number): void {
    if (!this.ctx || !this.hum) return;
    this.hum.gain.gain.setTargetAtTime(level * 0.025, this.ctx.currentTime, 0.05);
  }

  flick(power: number): void {
    this.tone(1800 + power * 300, 0.25, 'sine', 0.25, 900);
    this.tone(2600, 0.08, 'triangle', 0.1);
  }
  chip(n = 1): void {
    for (let i = 0; i < Math.min(n, 6); i++) this.noise(0.05, 5200, 0.35, i * 0.045);
  }
  card(): void {
    this.noise(0.09, 1800, 0.3);
  }
  marker(): void {
    for (let i = 0; i < 3; i++) this.noise(0.12, 3200, 0.12, i * 0.1);
  }
  knock(): void {
    this.tone(160, 0.12, 'sine', 0.4, 90);
  }
  tick(): void {
    this.tone(1200, 0.04, 'square', 0.05);
  }
  blackout(): void {
    this.tone(120, 0.35, 'sawtooth', 0.2, 40);
    this.noise(0.2, 600, 0.3);
  }
  relight(): void {
    this.tone(90, 0.06, 'square', 0.08);
    this.tone(90, 0.06, 'square', 0.08, undefined, 0.12);
    this.tone(880, 0.2, 'sine', 0.08, undefined, 0.25);
  }
  win(): void {
    [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.25, 'triangle', 0.18, undefined, i * 0.09));
  }
  lose(): void {
    [392, 330, 262].forEach((f, i) => this.tone(f, 0.3, 'triangle', 0.15, undefined, i * 0.14));
  }
  gasp(): void {
    this.tone(700, 0.2, 'sine', 0.12, 1100);
  }
}
