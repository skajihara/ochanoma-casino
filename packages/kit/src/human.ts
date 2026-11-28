// ローカルの人間プレイヤー。UIはこのコントローラ経由でビューを読み、操作を送る。
// 通信対戦のクライアント側も、同じ形（ビューを受け取って操作を返す）で実装できる。

import type { Controller, Seat } from './host';

export class HumanController<V, E, I> implements Controller<V, E, I> {
  view: V | null = null;
  private submitFn: ((a: I) => void) | null = null;
  private listeners: ((view: V, events: readonly E[]) => void)[] = [];

  constructor(readonly seat: Seat) {}

  connect(submit: (a: I) => void): void {
    this.submitFn = submit;
  }

  update(view: V, events: readonly E[]): void {
    this.view = view;
    for (const l of this.listeners) l(view, events);
  }

  send(a: I): void {
    this.submitFn?.(a);
  }

  subscribe(fn: (view: V, events: readonly E[]) => void): void {
    this.listeners.push(fn);
  }
}
