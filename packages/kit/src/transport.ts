// 通信対戦の差し込み口（通信路そのものは未実装）。
//
// 想定構成：ホスト側のブラウザが MatchHost を動かし、相手の席には RemoteController を置く。
//   ホスト: MatchHost ── RemoteController(seat 1) ── Transport ── 相手のブラウザ
//   相手:   Transport ── ClientSession ── UI（HumanController と同じ形でビューを受け取る）
//
// 送るもの
//   ホスト→相手: { kind: 'view', view, events }（相手の席のビューだけ。隠し情報は入らない）
//   相手→ホスト: { kind: 'action', action }（席はホストが決める）
// 帯域を抑えるため、ビューは毎tickではなく間引き、イベントは溜めてまとめて送る。
// Transport の実装候補：WebRTC DataChannel（ルームコードで接続、シグナリングに PeerJS 等）。

import type { Controller, Seat } from './host';

export type HostToClient<V, E> = { kind: 'view'; view: V; events: E[] };
export type ClientToHost<I> = { kind: 'action'; action: I };

export interface Transport<Out, In> {
  send(msg: Out): void;
  onMessage(fn: (msg: In) => void): void;
  close(): void;
}

/** ホスト側で相手の席を担当するコントローラ */
export class RemoteController<V extends { tick: number }, E, I> implements Controller<V, E, I> {
  private pending: E[] = [];
  private lastSent = -Infinity;

  constructor(
    readonly seat: Seat,
    private readonly transport: Transport<HostToClient<V, E>, ClientToHost<I>>,
    private readonly sendEveryTicks = 3,
  ) {}

  connect(submit: (a: I) => void): void {
    this.transport.onMessage((msg) => {
      if (msg.kind === 'action') submit(msg.action);
    });
  }

  update(view: V, events: readonly E[]): void {
    this.pending.push(...events);
    if (events.length > 0 || view.tick - this.lastSent >= this.sendEveryTicks) {
      this.transport.send({ kind: 'view', view, events: this.pending });
      this.pending = [];
      this.lastSent = view.tick;
    }
  }

  dispose(): void {
    this.transport.close();
  }
}

/** 同じプロセス内で2つのTransportを直結する（通信対戦の動作確認用） */
export function loopbackPair<A, B>(): [Transport<A, B>, Transport<B, A>] {
  let aListener: ((m: B) => void) | null = null;
  let bListener: ((m: A) => void) | null = null;
  const a: Transport<A, B> = {
    send: (m) => queueMicrotask(() => bListener?.(structuredClone(m))),
    onMessage: (fn) => (aListener = fn),
    close: () => (aListener = null),
  };
  const b: Transport<B, A> = {
    send: (m) => queueMicrotask(() => aListener?.(structuredClone(m))),
    onMessage: (fn) => (bListener = fn),
    close: () => (bListener = null),
  };
  return [a, b];
}
