// ローカルルール大富豪の効果音（WebAudioで合成）。
import { SfxBase } from '@ochanoma/kit/audio';

export class Sfx extends SfxBase {
  card(n = 1): void {
    for (let i = 0; i < n; i++) this.noise(0.07, 2000 + i * 150, 0.3, i * 0.04);
  }
  pass(): void {
    this.tone(330, 0.12, 'sine', 0.1);
  }
  clear(): void {
    this.noise(0.25, 1400, 0.25, 0, 0.8);
  }
  /** 地元ルールの宣言「ドン！」 */
  claim(): void {
    this.tone(110, 0.25, 'square', 0.18, 70);
    this.noise(0.12, 300, 0.4);
  }
  /** 「そんなルールねえよ！」 */
  doubt(): void {
    this.tone(880, 0.08, 'square', 0.12);
    this.tone(660, 0.12, 'square', 0.12, undefined, 0.09);
  }
  truth(): void {
    [523, 784, 1047].forEach((f, i) => this.tone(f, 0.18, 'triangle', 0.15, undefined, i * 0.08));
  }
  lie(): void {
    this.tone(300, 0.4, 'sawtooth', 0.15, 120);
  }
  revolution(): void {
    for (let i = 0; i < 6; i++) this.tone(200 + i * 80, 0.12, 'sawtooth', 0.1, undefined, i * 0.05);
  }
  coin(n = 1): void {
    for (let i = 0; i < Math.min(n, 6); i++) this.noise(0.05, 5200, 0.32, i * 0.05);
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
