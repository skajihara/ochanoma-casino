// ローカルの人間プレイヤー。UIはこのコントローラ経由でビューを読み、操作を送る。
// 通信対戦のクライアント側も、同じ形（ビューを受け取って操作を返す）で実装できる。

import type { ActionInput, GameEvent, PlayerView, Seat } from '../core/types';
import type { Controller } from './host';

export class HumanController implements Controller {
  view: PlayerView | null = null;
  private submitFn: ((a: ActionInput) => void) | null = null;
  private listeners: ((view: PlayerView, events: readonly GameEvent[]) => void)[] = [];

  constructor(readonly seat: Seat) {}

  connect(submit: (a: ActionInput) => void): void {
    this.submitFn = submit;
  }

  update(view: PlayerView, events: readonly GameEvent[]): void {
    this.view = view;
    for (const l of this.listeners) l(view, events);
  }

  send(a: ActionInput): void {
    this.submitFn?.(a);
  }

  subscribe(fn: (view: PlayerView, events: readonly GameEvent[]) => void): void {
    this.listeners.push(fn);
  }
}
