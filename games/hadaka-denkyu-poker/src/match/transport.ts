// 通信対戦の差し込み口（未実装）。
//
// 想定構成：ホスト側のブラウザが MatchHost を動かし、相手の席には RemoteController を置く。
//   ホスト: MatchHost ── RemoteController(seat 1) ── Transport ── 相手のブラウザ
//   相手:   Transport ── ClientSession ── UI（HumanController と同じ形でビューを受け取る）
//
// 送るもの
//   ホスト→相手: { kind: 'view', view: PlayerView, events: GameEvent[] }（相手の席のビューだけ。隠し情報は入らない）
//   相手→ホスト: { kind: 'action', action: ActionInput }（席はホストが決める）
// 帯域を抑えるため、ビューは毎tickではなく 20Hz 程度に間引き、イベントは溜めてまとめて送る。
// 電球の振り子は相手側で predict() を使って補間できる。
//
// Transport の実装候補：WebRTC DataChannel（ルームコードで接続、シグナリングに PeerJS 等）。

import type { ActionInput, GameEvent, PlayerView, Seat } from '../core/types';
import type { Controller } from './host';

export type HostToClient = { kind: 'view'; view: PlayerView; events: GameEvent[] };
export type ClientToHost = { kind: 'action'; action: ActionInput };

export interface Transport<Out, In> {
  send(msg: Out): void;
  onMessage(fn: (msg: In) => void): void;
  close(): void;
}

/** ホスト側で相手の席を担当するコントローラ */
export class RemoteController implements Controller {
  private pending: GameEvent[] = [];
  private lastSent = -Infinity;

  constructor(
    readonly seat: Seat,
    private readonly transport: Transport<HostToClient, ClientToHost>,
    private readonly sendEveryTicks = 3,
  ) {}

  connect(submit: (a: ActionInput) => void): void {
    this.transport.onMessage((msg) => {
      if (msg.kind === 'action') submit(msg.action);
    });
  }

  update(view: PlayerView, events: readonly GameEvent[]): void {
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
