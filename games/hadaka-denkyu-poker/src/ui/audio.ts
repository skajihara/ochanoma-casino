// 効果音はすべてWebAudioでその場で合成する（素材ファイルなし）。

export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private hum: { osc: OscillatorNode; gain: GainNode } | null = null;
  muted = false;

  /** ユーザー操作の中で呼ぶ（ブラウザの自動再生制限のため） */
  unlock(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(this.ctx.destination);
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

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.5;
  }

  /** 電球の明るさに合わせてジー音の大きさを変える */
  setHum(level: number): void {
    if (!this.ctx || !this.hum) return;
    this.hum.gain.gain.setTargetAtTime(level * 0.025, this.ctx.currentTime, 0.05);
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, slideTo?: number, delay = 0): void {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private noise(dur: number, freq: number, vol: number, delay = 0): void {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime + delay;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq;
    f.Q.value = 2;
    const g = this.ctx.createGain();
    g.gain.value = vol;
    src.connect(f).connect(g).connect(this.master);
    src.start(t);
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
