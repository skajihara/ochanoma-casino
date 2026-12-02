// 通信対戦（物理的に離れた人と対戦）。
//
// 構成：部屋を作った側（ホスト）のブラウザが MatchHost を動かす権威ホストになる。
//   ホスト: MatchHost ── RemoteController(席1) ── Channel ══ インターネット ══ Channel ── ClientSession ── UI
// ホストは相手の席のビューだけを送る（隠し情報は入らない）。相手は操作だけを送り、席はホストが決める。
//
// 通信路（Channel）は2種類：
//   - peerChannel：WebRTC（PeerJS）。部屋コードで相手とつながる。シグナリングは PeerJS の公開サーバ
//   - localChannel：BroadcastChannel。同じブラウザの別タブどうし（動作確認用、URLに ?net=local）

import type { Controller, Seat } from './host';
import type { ClientToHost, HostToClient, Transport } from './transport';

export const PROTOCOL = 1;

/** 回線の上を流れるもの */
export type NetMsg =
  | { kind: 'hello'; proto: number; game: string; avatar: string }
  | { kind: 'welcome'; avatar: string }
  | { kind: 'start'; setup: unknown }
  | { kind: 'view'; view: unknown; events: unknown[] }
  | { kind: 'action'; action: unknown }
  | { kind: 'chat'; id: number }
  | { kind: 'rematch' }
  | { kind: 'ping' }
  | { kind: 'bye'; reason?: string };

export interface Channel {
  send(msg: NetMsg): void;
  onMessage(fn: (msg: NetMsg) => void): () => void;
  onClose(fn: (reason: string) => void): void;
  close(reason?: string): void;
  readonly closed: boolean;
}

/** 小数を丸めて送る量を減らす（位置や角度は 1/1000 で十分） */
export function encode(msg: NetMsg): string {
  return JSON.stringify(msg, (_k, v: unknown) => (typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 1000) / 1000 : v));
}

/** 生の送受信口から Channel を作る（受信の配り分け・生存確認・切断の通知） */
export function makeChannel(raw: { send(text: string): void; close(): void }, opts: { heartbeatMs?: number; timeoutMs?: number } = {}) {
  const listeners = new Set<(m: NetMsg) => void>();
  const backlog: NetMsg[] = [];
  const closers: ((reason: string) => void)[] = [];
  let closed = false;
  let lastHeard = Date.now();
  const hb = opts.heartbeatMs ?? 2000;
  const timeout = opts.timeoutMs ?? 10000;
  const timer = setInterval(() => {
    if (closed) return;
    if (Date.now() - lastHeard > timeout) finish('timeout');
    else safeSend({ kind: 'ping' });
  }, hb);
  const safeSend = (m: NetMsg) => {
    if (closed) return;
    try {
      raw.send(encode(m));
    } catch {
      finish('error');
    }
  };
  const finish = (reason: string) => {
    if (closed) return;
    closed = true;
    clearInterval(timer);
    for (const c of closers) c(reason);
  };
  const ch: Channel = {
    send: safeSend,
    onMessage(fn) {
      listeners.add(fn);
      // 聞き手がいない間に届いたものは、最初の聞き手に渡す
      if (backlog.length) {
        const q = backlog.splice(0);
        queueMicrotask(() => q.forEach((m) => fn(m)));
      }
      return () => listeners.delete(fn);
    },
    onClose(fn) {
      closers.push(fn);
    },
    close(reason = 'bye') {
      if (closed) return;
      safeSend({ kind: 'bye', reason });
      finish(reason);
      try {
        raw.close();
      } catch {
        /* もう閉じている */
      }
    },
    get closed() {
      return closed;
    },
  };
  return {
    channel: ch,
    /** 生の受信口から呼ぶ */
    receive(text: string) {
      if (closed) return;
      lastHeard = Date.now();
      let m: NetMsg;
      try {
        m = JSON.parse(text) as NetMsg;
      } catch {
        return;
      }
      if (m.kind === 'ping') return;
      if (m.kind === 'bye') {
        finish(m.reason ?? 'bye');
        return;
      }
      if (listeners.size === 0) backlog.push(m);
      else for (const l of [...listeners]) l(m);
    },
    /** 生の通信路が切れたとき */
    lost(reason = 'lost') {
      finish(reason);
    },
  };
}

/** 同じプロセス内の2つの Channel を直結する（テスト用） */
export function channelPair(): [Channel, Channel] {
  let a: ReturnType<typeof makeChannel> | null = null;
  let b: ReturnType<typeof makeChannel> | null = null;
  a = makeChannel({ send: (t) => queueMicrotask(() => b!.receive(t)), close: () => b!.lost('bye') }, { heartbeatMs: 1e9 });
  b = makeChannel({ send: (t) => queueMicrotask(() => a!.receive(t)), close: () => a!.lost('bye') }, { heartbeatMs: 1e9 });
  return [a.channel, b.channel];
}

// ───────── 部屋コード ─────────
const CODE_CHARS = 'ACDEFGHJKMNPQRTUVWXY34679';
export function newRoomCode(rand: () => number = Math.random): string {
  let s = '';
  for (let i = 0; i < 5; i++) s += CODE_CHARS[Math.floor(rand() * CODE_CHARS.length)];
  return s;
}
export function normalizeCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .replace(/O/g, '0')
    .slice(0, 5);
}

export interface Room {
  code: string;
  /** 相手が入ってくるのを待つ */
  waitGuest(): Promise<Channel>;
  cancel(): void;
}

export interface Network {
  host(game: string): Promise<Room>;
  join(game: string, code: string): Promise<Channel>;
}

// ───────── 同じブラウザの別タブ（BroadcastChannel） ─────────
export const localNetwork: Network = {
  async host(game) {
    const code = newRoomCode();
    const bc = new BroadcastChannel(`ochanoma:${game}:${code}`);
    let cancelled = false;
    return {
      code,
      waitGuest: () =>
        new Promise<Channel>((resolve, reject) => {
          const ch = makeChannel({ send: (t) => bc.postMessage(t), close: () => bc.close() });
          let joined = false;
          bc.onmessage = (e: MessageEvent<string>) => {
            if (!joined) {
              if (e.data !== '"knock"') return;
              joined = true;
              bc.postMessage('"open"');
              resolve(ch.channel);
              return;
            }
            ch.receive(e.data);
          };
          if (cancelled) reject(new Error('cancelled'));
        }),
      cancel() {
        cancelled = true;
        bc.close();
      },
    };
  },
  join(game, code) {
    return new Promise<Channel>((resolve, reject) => {
      const bc = new BroadcastChannel(`ochanoma:${game}:${code}`);
      const ch = makeChannel({ send: (t) => bc.postMessage(t), close: () => bc.close() });
      let open = false;
      const timer = setTimeout(() => {
        if (!open) {
          bc.close();
          reject(new Error('not-found'));
        }
      }, 3000);
      bc.onmessage = (e: MessageEvent<string>) => {
        if (!open) {
          if (e.data !== '"open"') return;
          open = true;
          clearTimeout(timer);
          resolve(ch.channel);
          return;
        }
        ch.receive(e.data);
      };
      bc.postMessage('"knock"');
    });
  },
};

// ───────── WebRTC（PeerJS） ─────────
const peerId = (game: string, code: string) => `ochanoma-casino-${game}-${code}`;

type PeerModule = typeof import('peerjs');
type PeerConn = import('peerjs').DataConnection;

function wrapConn(conn: PeerConn, onDone: () => void): Channel {
  const ch = makeChannel({ send: (t) => conn.send(t), close: () => conn.close() });
  conn.on('data', (d) => ch.receive(String(d)));
  conn.on('close', () => ch.lost('lost'));
  conn.on('error', () => ch.lost('error'));
  ch.channel.onClose(onDone);
  return ch.channel;
}

export function peerNetwork(load: () => Promise<PeerModule> = () => import('peerjs')): Network {
  return {
    async host(game) {
      const { Peer } = await load();
      for (let attempt = 0; attempt < 4; attempt++) {
        const code = newRoomCode();
        const peer = new Peer(peerId(game, code));
        const ok = await new Promise<boolean>((resolve, reject) => {
          peer.on('open', () => resolve(true));
          peer.on('error', (e: { type?: string }) => {
            if (e.type === 'unavailable-id') resolve(false);
            else reject(netError(e.type));
          });
        });
        if (!ok) {
          peer.destroy();
          continue;
        }
        return {
          code,
          waitGuest: () =>
            new Promise<Channel>((resolve) => {
              peer.on('connection', (conn) => {
                conn.on('open', () => {
                  // 2人目以降は断る
                  peer.off('connection');
                  resolve(wrapConn(conn, () => peer.destroy()));
                });
              });
            }),
          cancel: () => peer.destroy(),
        };
      }
      throw new Error('部屋を作れませんでした。もう一度試してください');
    },
    async join(game, code) {
      const { Peer } = await load();
      const peer = new Peer();
      return new Promise<Channel>((resolve, reject) => {
        const fail = (e: Error) => {
          peer.destroy();
          reject(e);
        };
        const timer = setTimeout(() => fail(new Error('つながりませんでした（相手の回線やファイアウォールの都合かもしれません）')), 15000);
        peer.on('error', (e: { type?: string }) => {
          clearTimeout(timer);
          fail(netError(e.type));
        });
        peer.on('open', () => {
          const conn = peer.connect(peerId(game, code), { reliable: true, serialization: 'raw' });
          conn.on('open', () => {
            clearTimeout(timer);
            resolve(wrapConn(conn, () => peer.destroy()));
          });
        });
      });
    },
  };
}

function netError(type?: string): Error {
  switch (type) {
    case 'peer-unavailable':
      return new Error('その部屋は見つかりません。コードを確かめてください');
    case 'browser-incompatible':
      return new Error('このブラウザでは通信対戦ができません');
    case 'network':
    case 'server-error':
    case 'socket-error':
      return new Error('接続用のサーバにつながりません。ネットワークを確かめてください（Claude上のプレビューでは通信対戦はできません）');
    default:
      return new Error(`つながりませんでした（${type ?? '不明なエラー'}）`);
  }
}

/** URL（?net=local）で通信路を選ぶ */
export function pickNetwork(): Network {
  return typeof location !== 'undefined' && location.search.includes('net=local') ? localNetwork : peerNetwork();
}

// ───────── 挨拶 ─────────
/** 入った側：挨拶して、相手の見た目を受け取る */
export function greetAsGuest(ch: Channel, game: string, avatar: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const off = ch.onMessage((m) => {
      if (m.kind !== 'welcome') return;
      off();
      resolve(m.avatar);
    });
    ch.onClose((r) => reject(new Error(r)));
    ch.send({ kind: 'hello', proto: PROTOCOL, game, avatar });
  });
}

/** 部屋を作った側：挨拶を待って、こちらの見た目を返す */
export function greetAsHost(ch: Channel, game: string, avatar: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const off = ch.onMessage((m) => {
      if (m.kind !== 'hello') return;
      off();
      if (m.game !== game || m.proto !== PROTOCOL) {
        ch.close('mismatch');
        reject(new Error('相手の遊んでいるゲームか版が違います'));
        return;
      }
      ch.send({ kind: 'welcome', avatar });
      resolve(m.avatar);
    });
    ch.onClose((r) => reject(new Error(r)));
  });
}

// ───────── 試合中 ─────────
/** RemoteController に渡せる形に変換する（view / action だけを通す） */
export function asTransport<V, E, I>(ch: Channel): Transport<HostToClient<V, E>, ClientToHost<I>> {
  let off: (() => void) | null = null;
  return {
    send: (m) => ch.send({ kind: 'view', view: m.view, events: m.events as unknown[] }),
    onMessage: (fn) => {
      off?.();
      off = ch.onMessage((m) => {
        if (m.kind === 'action') fn({ kind: 'action', action: m.action as I });
      });
    },
    close: () => off?.(),
  };
}

/**
 * 入った側の席。HumanController と同じ形（view・subscribe・send）なので、UIはそのまま使える。
 * mapView で、自分の席から見た向きに直せる（ポーカーの電球の向きなど）
 */
export class ClientSession<V, E, I> {
  view: V | null = null;
  private listeners: ((view: V, events: readonly E[]) => void)[] = [];
  private off: () => void;

  constructor(
    readonly seat: Seat,
    private readonly ch: Channel,
    private readonly mapView: (v: V) => V = (v) => v,
  ) {
    this.off = ch.onMessage((m) => {
      if (m.kind !== 'view') return;
      const v = this.mapView(m.view as V);
      this.view = v;
      for (const l of this.listeners) l(v, m.events as E[]);
    });
  }

  send(a: I): void {
    this.ch.send({ kind: 'action', action: a });
  }

  subscribe(fn: (view: V, events: readonly E[]) => void): void {
    this.listeners.push(fn);
  }

  dispose(): void {
    this.off();
    this.listeners = [];
  }
}

/** 入った側の席を、CPUなどの Controller に操作させる（テスト用） */
export function driveSession<V, E, I>(session: ClientSession<V, E, I>, c: Controller<V, E, I>): void {
  c.connect((a) => session.send(a));
  session.subscribe((v, ev) => c.update(v, ev));
}
