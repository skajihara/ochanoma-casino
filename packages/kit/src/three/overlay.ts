// 3Dの上に重ねる文字（吹き出し・飛び出す文字・大きな見出し）。
// 位置は3Dの点から毎フレーム計算するので、カメラが動いてもついてくる。

import type * as THREE from 'three';

const CSS = `
.ov-layer{position:absolute;inset:0;pointer-events:none;overflow:hidden;font-family:"Hiragino Mincho ProN","Yu Mincho","YuMincho","Noto Serif JP","Noto Serif CJK JP",serif;z-index:1}
.ov-speech{position:absolute;transform:translate(-50%,-100%);background:#fbf6ea;color:#1d1a17;border-radius:14px;padding:.45em .8em;font-size:clamp(13px,1.7vw,20px);line-height:1.35;max-width:28vw;box-shadow:0 4px 14px rgba(0,0,0,.45);transition:opacity .25s}
.ov-speech::after{content:"";position:absolute;left:50%;bottom:-9px;margin-left:-8px;border:9px solid transparent;border-top-color:#fbf6ea;border-bottom:0}
.ov-speech.side{transform:translate(0,-50%)}
.ov-speech.side::after{left:-9px;top:50%;bottom:auto;margin:-8px 0 0;border:9px solid transparent;border-right-color:#fbf6ea;border-left:0}
.ov-pop{position:absolute;transform:translate(-50%,-50%);font-weight:bold;white-space:nowrap;text-shadow:0 2px 0 rgba(0,0,0,.65),0 0 12px rgba(0,0,0,.6);animation:ovpop 1.6s ease-out forwards}
@keyframes ovpop{0%{opacity:0;transform:translate(-50%,-30%) scale(.7)}12%{opacity:1;transform:translate(-50%,-50%) scale(1.08)}70%{opacity:1}100%{opacity:0;transform:translate(-50%,-110%) scale(1)}}
.ov-banner{position:absolute;left:50%;top:38%;transform:translate(-50%,-50%);text-align:center;padding:.5em 1.6em .6em;border-radius:10px;background:rgba(20,12,6,.82);border:2px solid rgba(239,227,196,.35);animation:ovban 2.6s ease-out forwards}
.ov-banner b{display:block;font-size:clamp(22px,3.6vw,46px);color:#ffd27a;letter-spacing:.04em}
.ov-banner.bad b{color:#e8a29a}
.ov-banner span{display:block;font-size:clamp(13px,1.6vw,19px);color:#efe3c4;margin-top:.25em}
@keyframes ovban{0%{opacity:0;transform:translate(-50%,-50%) scale(.85)}10%{opacity:1;transform:translate(-50%,-50%) scale(1)}80%{opacity:1}100%{opacity:0}}
.ov-tag{position:absolute;transform:translate(-50%,-50%);background:rgba(20,12,6,.72);color:#efe3c4;border:1px solid rgba(239,227,196,.3);border-radius:6px;padding:.15em .5em;font-size:clamp(11px,1.25vw,15px);white-space:nowrap}
.ov-tag.hot{background:#ffd27a;color:#1d1a17;border-color:#ffd27a;font-weight:bold}
`;

let injected = false;
function inject(): void {
  if (injected) return;
  injected = true;
  const s = document.createElement('style');
  s.textContent = CSS;
  document.head.appendChild(s);
}

export interface Projector {
  toScreen(p: THREE.Vector3): { x: number; y: number } | null;
}

interface Anchored {
  el: HTMLElement;
  at: () => THREE.Vector3 | null;
  until: number;
  dy: number;
}

export class Overlay {
  readonly el: HTMLDivElement;
  private items: Anchored[] = [];
  private speechEl: HTMLDivElement | null = null;
  private tags = new Map<string, Anchored>();
  private t = 0;

  constructor(host: HTMLElement) {
    inject();
    this.el = document.createElement('div');
    this.el.className = 'ov-layer';
    const canvas = host.querySelector('canvas');
    if (canvas?.nextSibling) host.insertBefore(this.el, canvas.nextSibling);
    else host.appendChild(this.el);
  }

  /** 相手の吹き出し（at は頭の上の点） */
  speech(text: string, at: () => THREE.Vector3 | null, seconds = 3.2, side = false): void {
    this.speechEl?.remove();
    const el = document.createElement('div');
    el.className = side ? 'ov-speech side' : 'ov-speech';
    el.textContent = text;
    this.el.appendChild(el);
    this.speechEl = el;
    this.items.push({ el, at, until: this.t + seconds, dy: side ? 0 : -6 });
  }

  /** 3Dの点から文字を飛び出させる */
  pop(text: string, at: THREE.Vector3 | (() => THREE.Vector3 | null), opts: { color?: string; size?: number } = {}): void {
    const el = document.createElement('div');
    el.className = 'ov-pop';
    el.textContent = text;
    el.style.color = opts.color ?? '#ffd27a';
    el.style.fontSize = `clamp(14px, ${((opts.size ?? 26) / 1280) * 100}vw, ${opts.size ?? 26}px)`;
    this.el.appendChild(el);
    const fn = typeof at === 'function' ? at : () => at;
    this.items.push({ el, at: fn, until: this.t + 1.6, dy: 0 });
  }

  /** 画面中央の大きな見出し */
  banner(text: string, sub = '', good = true): void {
    this.el.querySelectorAll('.ov-banner').forEach((e) => e.remove());
    const el = document.createElement('div');
    el.className = `ov-banner${good ? '' : ' bad'}`;
    el.innerHTML = `<b></b><span></span>`;
    el.querySelector('b')!.textContent = text;
    el.querySelector('span')!.textContent = sub;
    this.el.appendChild(el);
    setTimeout(() => el.remove(), 2700);
  }

  /** 3Dの点に付いた小さな札（名前・枚数など）。毎フレーム呼んで中身を更新する。text が null なら消す */
  tag(id: string, text: string | null, at: () => THREE.Vector3 | null, hot = false): void {
    let a = this.tags.get(id);
    if (text === null) {
      if (a) {
        a.el.remove();
        this.tags.delete(id);
      }
      return;
    }
    if (!a) {
      const el = document.createElement('div');
      el.className = 'ov-tag';
      this.el.appendChild(el);
      a = { el, at, until: Infinity, dy: 0 };
      this.tags.set(id, a);
    }
    a.at = at;
    if (a.el.textContent !== text) a.el.textContent = text;
    a.el.classList.toggle('hot', hot);
  }

  clearTags(): void {
    for (const a of this.tags.values()) a.el.remove();
    this.tags.clear();
  }

  clear(): void {
    for (const it of this.items) it.el.remove();
    this.items = [];
    this.speechEl = null;
    this.clearTags();
    this.el.querySelectorAll('.ov-banner').forEach((e) => e.remove());
  }

  update(dt: number, proj: Projector): void {
    this.t += dt;
    const place = (it: Anchored) => {
      const p = it.at();
      const s = p ? proj.toScreen(p) : null;
      if (!s) {
        it.el.style.opacity = '0';
        return;
      }
      it.el.style.left = `${s.x}px`;
      it.el.style.top = `${s.y + it.dy}px`;
    };
    this.items = this.items.filter((it) => {
      if (this.t > it.until) {
        if (it.el === this.speechEl) {
          it.el.style.opacity = '0';
          setTimeout(() => it.el.remove(), 300);
          this.speechEl = null;
        } else it.el.remove();
        return false;
      }
      place(it);
      return true;
    });
    for (const a of this.tags.values()) place(a);
  }
}
