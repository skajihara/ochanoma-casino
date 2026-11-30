// 通信対戦の受付（部屋を作る／コードで入る）と、試合中のひとことスタンプ。
// どのゲームでも同じ見た目で使えるよう、DOMとスタイルをここで作る。

import { greetAsGuest, greetAsHost, normalizeCode, pickNetwork, type Channel, type Network, type Room } from './net';

export interface Avatar {
  id: string;
  label: string;
  blurb?: string;
}

export interface LobbyResult {
  role: 'host' | 'guest';
  channel: Channel;
  myAvatar: string;
  oppAvatar: string;
}

/** 試合中に送れるひとこと（心理戦用。番号だけを送る） */
export const STAMPS = ['へっへっへ', 'まさか……', 'はよせえ', '見えてるで', 'やるやん', 'ちょっと待って', '今のはずるい', 'もう一回！'];

const CSS = `
.och-lobby{position:fixed;inset:0;z-index:50;display:grid;place-items:center;background:rgba(10,6,3,.72);font-family:"Hiragino Mincho ProN","Yu Mincho","Noto Serif JP",serif;color:#2b2118}
.och-lobby .sheet{width:min(560px,92vw);background:#f3ead6;border-radius:6px;padding:28px 30px;box-shadow:0 20px 60px rgba(0,0,0,.5)}
.och-lobby h2{margin:0 0 4px;font-size:26px}
.och-lobby p{margin:6px 0;line-height:1.7}
.och-lobby .muted{color:#6b5a45;font-size:14px}
.och-lobby .row{display:flex;gap:10px;flex-wrap:wrap;margin:12px 0}
.och-lobby button{font:inherit;cursor:pointer;border:1px solid #8a7354;background:#fbf6ea;border-radius:4px;padding:10px 14px;color:#2b2118}
.och-lobby button:hover{background:#fff}
.och-lobby button:focus-visible,.och-lobby input:focus-visible{outline:3px solid #c8761f;outline-offset:2px}
.och-lobby button.on{background:#e7c78b;border-color:#6b4a1c}
.och-lobby button.main{background:#3b2a1a;color:#f8ecd2;border-color:#3b2a1a;font-size:18px;padding:12px 18px}
.och-lobby .avatar small{display:block;color:#6b5a45;font-size:12px}
.och-lobby input{font:inherit;font-size:28px;letter-spacing:.3em;width:8em;padding:6px 10px;text-transform:uppercase;border:1px solid #8a7354;border-radius:4px;background:#fff}
.och-lobby .code{font-size:52px;letter-spacing:.25em;font-weight:700;margin:8px 0;color:#7a2e17}
.och-lobby .err{color:#a1261b;min-height:1.5em}
.och-lobby .close{float:right;border:none;background:none;font-size:22px;padding:2px 6px}
.och-stamps{position:absolute;left:50%;bottom:8px;transform:translateX(-50%);display:flex;gap:6px;z-index:20;flex-wrap:wrap;justify-content:center;max-width:760px}
.och-stamps button{font:14px "Hiragino Mincho ProN","Yu Mincho","Noto Serif JP",serif;background:rgba(243,234,214,.9);border:1px solid #8a7354;border-radius:14px;padding:4px 10px;cursor:pointer;color:#2b2118}
.och-stamps button:disabled{opacity:.4;cursor:default}
`;

function ensureStyle(): void {
  if (document.getElementById('och-lobby-css')) return;
  const s = document.createElement('style');
  s.id = 'och-lobby-css';
  s.textContent = CSS;
  document.head.appendChild(s);
}

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/**
 * 受付を開く。つながったら LobbyResult を返す。閉じたら null。
 * URLに ?room=コード が付いていれば、入る側の画面から始める。
 */
export function openLobby(opts: { game: string; title: string; avatars: Avatar[]; network?: Network }): Promise<LobbyResult | null> {
  ensureStyle();
  const net = opts.network ?? pickNetwork();
  const root = document.createElement('div');
  root.className = 'och-lobby';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  document.body.appendChild(root);
  let avatar = loadAvatar(opts.avatars);
  let room: Room | null = null;
  let pending: Channel | null = null;
  const invited = new URLSearchParams(location.search).get('room');

  return new Promise((resolve) => {
    const done = (r: LobbyResult | null) => {
      root.remove();
      if (!r) {
        room?.cancel();
        pending?.close('cancel');
      }
      resolve(r);
    };

    const avatarRow = () =>
      `<p class="muted">相手からどう見えるか</p><div class="row" data-avatars>${opts.avatars
        .map((a) => `<button class="avatar ${a.id === avatar ? 'on' : ''}" data-avatar="${a.id}">${esc(a.label)}${a.blurb ? `<small>${esc(a.blurb)}</small>` : ''}</button>`)
        .join('')}</div>`;

    const menu = (err = '') => {
      root.innerHTML = `<div class="sheet"><button class="close" data-x aria-label="閉じる">×</button>
        <h2>友だちと対戦</h2>
        <p class="muted">${esc(opts.title)}。離れた場所の人と、部屋のコードで対戦します。</p>
        ${avatarRow()}
        <div class="row"><button class="main" data-make>部屋を作る</button></div>
        <p class="muted">コードを教えてもらったら</p>
        <div class="row"><input data-code maxlength="5" placeholder="コード" aria-label="部屋のコード" value="${esc(invited ?? '')}"><button data-join>部屋に入る</button></div>
        <p class="err" role="alert">${esc(err)}</p></div>`;
      wire();
    };

    const wire = () => {
      root.querySelector('[data-x]')?.addEventListener('click', () => done(null));
      root.querySelectorAll<HTMLButtonElement>('[data-avatar]').forEach((b) =>
        b.addEventListener('click', () => {
          avatar = b.dataset.avatar!;
          saveAvatar(avatar);
          root.querySelectorAll('[data-avatar]').forEach((x) => x.classList.toggle('on', x === b));
        }),
      );
      root.querySelector('[data-make]')?.addEventListener('click', () => void make());
      const input = root.querySelector<HTMLInputElement>('[data-code]');
      const join = () => void enter(normalizeCode(input?.value ?? ''));
      root.querySelector('[data-join]')?.addEventListener('click', join);
      input?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') join();
      });
    };

    const waiting = (text: string) => {
      root.innerHTML = `<div class="sheet"><h2>${esc(text)}</h2><p class="muted">しばらくお待ちください</p><div class="row"><button data-back>やめる</button></div></div>`;
      root.querySelector('[data-back]')?.addEventListener('click', () => {
        room?.cancel();
        room = null;
        menu();
      });
    };

    const make = async () => {
      waiting('部屋を用意しています');
      try {
        room = await net.host(opts.game);
      } catch (e) {
        menu((e as Error).message);
        return;
      }
      const link = `${location.origin}${location.pathname}?room=${room.code}${location.search.includes('net=local') ? '&net=local' : ''}`;
      root.innerHTML = `<div class="sheet"><h2>相手を待っています</h2>
        <p>この部屋のコードを相手に伝えてください</p>
        <div class="code" data-roomcode>${room.code}</div>
        <div class="row"><button data-copy>招待リンクをコピー</button><button data-back>やめる</button></div>
        <p class="muted">相手が入ると、すぐに始まります。部屋を作った側の画面で勝負を進めるので、試合中はこのタブを開いたままにしてください。</p>
        <p class="err" role="alert"></p></div>`;
      root.querySelector('[data-copy]')?.addEventListener('click', (e) => {
        void navigator.clipboard?.writeText(link).then(() => ((e.target as HTMLElement).textContent = 'コピーしました'));
      });
      root.querySelector('[data-back]')?.addEventListener('click', () => {
        room?.cancel();
        room = null;
        menu();
      });
      try {
        const ch = await room.waitGuest();
        pending = ch;
        const opp = await greetAsHost(ch, opts.game, avatar);
        pending = null;
        done({ role: 'host', channel: ch, myAvatar: avatar, oppAvatar: opp });
      } catch (e) {
        if (root.isConnected) menu((e as Error).message);
      }
    };

    const enter = async (code: string) => {
      if (code.length !== 5) {
        menu('コードは5文字です');
        return;
      }
      waiting(`部屋 ${code} に入っています`);
      try {
        const ch = await net.join(opts.game, code);
        pending = ch;
        const opp = await greetAsGuest(ch, opts.game, avatar);
        pending = null;
        done({ role: 'guest', channel: ch, myAvatar: avatar, oppAvatar: opp });
      } catch (e) {
        if (root.isConnected) menu((e as Error).message === 'not-found' ? 'その部屋は見つかりません' : (e as Error).message);
      }
    };

    menu();
  });
}

function loadAvatar(list: Avatar[]): string {
  try {
    const a = localStorage.getItem('ochanoma:avatar');
    if (a && list.some((x) => x.id === a)) return a;
  } catch {
    /* noop */
  }
  return list[0].id;
}

function saveAvatar(id: string): void {
  try {
    localStorage.setItem('ochanoma:avatar', id);
  } catch {
    /* noop */
  }
}

/** 試合中のひとことスタンプ。押すと onSend、相手から来たら呼び出し側が表示する */
export function mountStamps(parent: HTMLElement, onSend: (id: number) => void, place: Partial<Record<'left' | 'right' | 'top' | 'bottom' | 'width' | 'transform' | 'justifyContent', string>> = {}): { remove(): void } {
  ensureStyle();
  const bar = document.createElement('div');
  bar.className = 'och-stamps';
  Object.assign(bar.style, place);
  bar.innerHTML = STAMPS.map((s, i) => `<button data-stamp="${i}">${esc(s)}</button>`).join('');
  let cool = 0;
  bar.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-stamp]');
    if (!b || Date.now() < cool) return;
    // 連打で相手の画面を埋めないように、少し間を空ける
    cool = Date.now() + 1500;
    bar.querySelectorAll('button').forEach((x) => (x.disabled = true));
    setTimeout(() => bar.querySelectorAll('button').forEach((x) => (x.disabled = false)), 1500);
    onSend(Number(b.dataset.stamp));
  });
  parent.appendChild(bar);
  return { remove: () => bar.remove() };
}
