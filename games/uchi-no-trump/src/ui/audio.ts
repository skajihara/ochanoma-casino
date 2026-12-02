// うちのトランプの効果音（WebAudioで合成）。
import { SfxBase } from '@ochanoma/kit/audio';

export class Sfx extends SfxBase {
  card(): void {
    this.noise(0.08, 2200, 0.28);
  }
  /** 札を引く「シュッ」 */
  draw(): void {
    this.noise(0.12, 3200, 0.25, 0, 1.2);
  }
  /** 揃って捨てる「パサッ」 */
  pair(): void {
    this.noise(0.1, 1500, 0.35);
    this.noise(0.08, 900, 0.25, 0.06);
  }
  /** 角を折る「ピシッ」 */
  fold(): void {
    this.noise(0.04, 4200, 0.5, 0, 6);
    this.tone(1900, 0.05, 'square', 0.06);
  }
  /** せんべい「ボリッ」 */
  crunch(): void {
    for (let i = 0; i < 4; i++) this.noise(0.05, 700 + i * 200, 0.4, i * 0.05, 1.5);
  }
  shuffle(): void {
    for (let i = 0; i < 9; i++) this.noise(0.03, 2600 + (i % 3) * 400, 0.22, i * 0.045, 2);
  }
  /** ジョーカーを引いた「デーン」 */
  joker(): void {
    this.tone(196, 0.5, 'sawtooth', 0.18, 98);
    this.tone(233, 0.5, 'sawtooth', 0.12, 117, 0.02);
  }
  /** ジョーカーを引かせた「ニヤリ」 */
  passed(): void {
    this.tone(660, 0.12, 'triangle', 0.15);
    this.tone(880, 0.18, 'triangle', 0.15, undefined, 0.1);
  }
  coin(n = 1): void {
    for (let i = 0; i < Math.min(n, 6); i++) this.noise(0.05, 5200, 0.32, i * 0.05);
  }
  raise(): void {
    this.tone(520, 0.08, 'square', 0.1);
    this.tone(780, 0.12, 'square', 0.1, undefined, 0.08);
  }
  tick(): void {
    this.tone(1200, 0.03, 'sine', 0.06);
  }
  win(): void {
    [523, 659, 784].forEach((f, i) => this.tone(f, 0.2, 'triangle', 0.15, undefined, i * 0.1));
  }
  lose(): void {
    [392, 330, 262].forEach((f, i) => this.tone(f, 0.25, 'triangle', 0.13, undefined, i * 0.12));
  }
  knock(): void {
    this.tone(300, 0.06, 'sine', 0.2);
  }
}
