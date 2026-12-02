// 初めての人向けの案内。
// ・showIntro：始める前の図解（3枚まで）。初回は自動で出し、「遊び方」からいつでも見られる
// ・Coach：画面上部に「いま何をすればいいか」を常に一行で出す
// ・Coach.tip：その場面が初めて来たときだけ出る短い助言

const CSS = `
.gd-intro{position:fixed;inset:0;z-index:50;display:flex;align-items:center;justify-content:center;background:rgba(10,6,3,.78);font-family:"Hiragino Mincho ProN","Yu Mincho","YuMincho","Noto Serif JP","Noto Serif CJK JP",serif;color:#1d1a17;padding:2vh 2vw}
.gd-card{background:#f6eedb;border-radius:14px;width:min(760px,96vw);max-height:96vh;overflow:auto;box-shadow:0 16px 50px rgba(0,0,0,.6);padding:clamp(14px,2.4vw,28px) clamp(16px,3vw,36px) clamp(12px,2vw,22px);display:grid;gap:clamp(8px,1.4vh,14px)}
.gd-step{font-size:14px;color:#8a6a3a;letter-spacing:.08em}
.gd-card h2{margin:0;font-size:clamp(22px,3.2vw,34px);line-height:1.25}
.gd-art{background:#3a2414;border-radius:10px;display:flex;justify-content:center;align-items:center;padding:10px;min-height:150px}
.gd-art svg{width:100%;max-height:34vh;height:auto}
.gd-text{font-size:clamp(16px,2vw,21px);line-height:1.6;margin:0}
.gd-text b{background:linear-gradient(transparent 60%,#ffd27a 60%)}
.gd-nav{display:flex;gap:10px;align-items:center;justify-content:space-between;margin-top:4px}
.gd-dots{display:flex;gap:6px}
.gd-dots i{width:9px;height:9px;border-radius:50%;background:#cbb98f;display:block}
.gd-dots i.on{background:#7a4a26}
.gd-nav button{box-shadow:none!important;transform:none!important;font-family:inherit;font-size:clamp(16px,2vw,20px);border-radius:8px;padding:.45em 1.2em;cursor:pointer;border:2px solid #7a4a26}
.gd-next{background:#7a4a26;color:#fbf6ea}
.gd-back{background:transparent;color:#7a4a26}
.gd-skip{background:none;border:none!important;color:#8a6a3a;text-decoration:underline;padding:.45em .3em!important}
.gd-coach{position:absolute;left:50%;top:clamp(8px,1.6vw,18px);transform:translateX(-50%);z-index:3;pointer-events:none;text-align:center;font-family:"Hiragino Mincho ProN","Yu Mincho","YuMincho","Noto Serif JP","Noto Serif CJK JP",serif;max-width:min(70%,820px)}
.gd-coach .who{display:inline-block;font-size:clamp(11px,1.2vw,14px);padding:.15em .7em;border-radius:20px;margin-bottom:.3em;letter-spacing:.06em}
.gd-coach .main{display:block;font-size:clamp(16px,2.3vw,28px);font-weight:bold;color:#fff6dd;text-shadow:0 2px 0 rgba(0,0,0,.7),0 0 16px rgba(0,0,0,.8);line-height:1.3}
.gd-coach .sub{display:block;font-size:clamp(12px,1.45vw,17px);color:#efe3c4;text-shadow:0 1px 0 rgba(0,0,0,.8),0 0 10px rgba(0,0,0,.9);margin-top:.25em;line-height:1.4}
.gd-coach.turn .who{background:#ffd27a;color:#1d1a17}
.gd-coach.turn .main{color:#ffe7a8}
.gd-coach.wait .who{background:rgba(143,179,201,.85);color:#10202a}
.gd-coach.info .who{background:rgba(239,227,196,.85);color:#1d1a17}
.gd-coach.pulse .main{animation:gdpulse 1.6s ease-in-out infinite}
@keyframes gdpulse{0%,100%{opacity:1}50%{opacity:.72}}
.gd-tip{position:absolute;right:clamp(8px,1.4vw,18px);top:clamp(60px,10vw,110px);z-index:4;width:min(320px,34%);background:#fbf6ea;color:#1d1a17;border-radius:10px;padding:.7em .9em .6em;font-family:"Hiragino Mincho ProN","Yu Mincho","YuMincho","Noto Serif JP","Noto Serif CJK JP",serif;font-size:clamp(13px,1.45vw,17px);line-height:1.5;box-shadow:0 8px 24px rgba(0,0,0,.5);border-left:6px solid #e9a64a;animation:gdtip .35s ease-out}
.gd-tip b.h{display:block;font-size:.85em;color:#8a5a20;margin-bottom:.2em}
.gd-tip button{font-family:inherit;font-size:.9em;margin-top:.45em;border:none;background:#7a4a26;color:#fbf6ea;border-radius:6px;padding:.25em .9em;cursor:pointer;float:right}
@keyframes gdtip{from{opacity:0;transform:translateY(-8px)}to{opacity:1;transform:none}}
`;

let injected = false;
function inject(): void {
  if (injected) return;
  injected = true;
  const s = document.createElement('style');
  s.textContent = CSS;
  document.head.appendChild(s);
}

const store = {
  get(k: string): string | null {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k: string, v: string): void {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* 保存できなくても遊べる */
    }
  },
};

export interface Slide {
  title: string;
  /** 図（SVG文字列） */
  art: string;
  /** 説明（<b> で強調できる） */
  text: string;
}

export function introSeen(game: string): boolean {
  return store.get(`ochanoma:intro:${game}`) === '1';
}

/** 図解を見せる。閉じたら解決する */
export function showIntro(game: string, slides: Slide[], opts: { last?: string } = {}): Promise<void> {
  inject();
  return new Promise((done) => {
    let i = 0;
    const root = document.createElement('div');
    root.className = 'gd-intro';
    document.body.appendChild(root);
    const close = () => {
      store.set(`ochanoma:intro:${game}`, '1');
      root.remove();
      window.removeEventListener('keydown', onKey);
      done();
    };
    const go = (d: number) => {
      i += d;
      if (i >= slides.length) close();
      else render();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        go(1);
      }
      if (e.key === 'ArrowLeft' && i > 0) go(-1);
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    const render = () => {
      const s = slides[i];
      const lastLabel = opts.last ?? 'はじめる';
      root.innerHTML = `<div class="gd-card" role="dialog" aria-modal="true">
        <div class="gd-step">遊び方　${i + 1} / ${slides.length}</div>
        <h2></h2>
        <div class="gd-art">${s.art}</div>
        <p class="gd-text">${s.text}</p>
        <div class="gd-nav">
          <div class="gd-dots">${slides.map((_, k) => `<i class="${k === i ? 'on' : ''}"></i>`).join('')}</div>
          <div>
            ${i < slides.length - 1 ? '<button class="gd-skip" data-a="skip">とばす</button>' : ''}
            ${i > 0 ? '<button class="gd-back" data-a="back">もどる</button>' : ''}
            <button class="gd-next" data-a="next">${i < slides.length - 1 ? 'つぎへ' : lastLabel}</button>
          </div>
        </div></div>`;
      root.querySelector('h2')!.textContent = s.title;
      (root.querySelector('.gd-next') as HTMLButtonElement).focus();
    };
    root.addEventListener('click', (e) => {
      const a = (e.target as HTMLElement).closest('[data-a]') as HTMLElement | null;
      if (!a) return;
      if (a.dataset.a === 'next') go(1);
      if (a.dataset.a === 'back') go(-1);
      if (a.dataset.a === 'skip') close();
    });
    render();
  });
}

export type CoachTone = 'turn' | 'wait' | 'info';

export class Coach {
  private el: HTMLDivElement;
  private key = '';
  private tipEl: HTMLDivElement | null = null;
  private tipTimer = 0;

  constructor(private host: HTMLElement) {
    inject();
    this.el = document.createElement('div');
    this.el.className = 'gd-coach';
    this.el.hidden = true;
    host.appendChild(this.el);
  }

  /** いまの指示。who は「あなたの番」などの小見出し */
  set(tone: CoachTone, who: string, main: string, sub = ''): void {
    const key = [tone, who, main, sub].join('|');
    if (key === this.key) return;
    this.key = key;
    this.el.hidden = false;
    this.el.className = `gd-coach ${tone}${tone === 'turn' ? ' pulse' : ''}`;
    this.el.innerHTML = `<span class="who"></span><span class="main"></span>${sub ? '<span class="sub"></span>' : ''}`;
    (this.el.querySelector('.who') as HTMLElement).textContent = who;
    (this.el.querySelector('.main') as HTMLElement).textContent = main;
    if (sub) (this.el.querySelector('.sub') as HTMLElement).textContent = sub;
  }

  hide(): void {
    this.key = '';
    this.el.hidden = true;
  }

  /** その場面が初めてのときだけ出る助言（id ごとに一度） */
  tip(game: string, id: string, head: string, body: string, seconds = 9): void {
    const k = `ochanoma:tip:${game}:${id}`;
    if (store.get(k) === '1') return;
    store.set(k, '1');
    this.tipEl?.remove();
    clearTimeout(this.tipTimer);
    const el = document.createElement('div');
    el.className = 'gd-tip';
    el.innerHTML = `<b class="h"></b><span></span><button>わかった</button>`;
    (el.querySelector('.h') as HTMLElement).textContent = head;
    (el.querySelector('span') as HTMLElement).innerHTML = body;
    el.querySelector('button')!.addEventListener('click', () => el.remove());
    this.host.appendChild(el);
    this.tipEl = el;
    this.tipTimer = window.setTimeout(() => el.remove(), seconds * 1000);
  }

  /** 助言を全部もう一度出すようにする（遊び方を見直したとき） */
  static resetTips(game: string): void {
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k?.startsWith(`ochanoma:tip:${game}:`)) localStorage.removeItem(k);
      }
    } catch {
      /* noop */
    }
  }
}
