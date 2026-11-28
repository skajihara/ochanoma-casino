// 権威ホスト。真の状態を持ち、各席のコントローラから操作を受け取り、
// 固定tickで進めてから、各席にビューとイベントを配る。
//
// 席にぶら下がるのは Controller だけ。人間（ローカルUI）・CPU・リモート（通信相手）は
// すべて同じインターフェースなので、通信対戦はリモート用の Controller を足すだけで済む。
// 操作の player はホストが「どの席のコントローラから来たか」で上書きするため、
// 通信相手が他人の席を名乗って操作することはできない。

import type { GameConfig } from '../core/config';
import { applyAction, createGame, step } from '../core/rules';
import type { Action, ActionInput, GameEvent, GameState, PlayerView, Seat } from '../core/types';
import { viewFor } from '../core/view';

export interface Controller {
  readonly seat: Seat;
  /** ホストに接続されたときに呼ばれる。submit で操作を送る */
  connect(submit: (a: ActionInput) => void): void;
  /** tickごとに、その席のビューと、そのtickで起きたイベントを受け取る */
  update(view: PlayerView, events: readonly GameEvent[]): void;
  dispose?(): void;
}

export interface HostOptions {
  config: GameConfig;
  seed: number;
  /** 1フレームで進める最大tick数（タブ復帰時の暴走防止） */
  maxTicksPerAdvance?: number;
}

export class MatchHost {
  readonly state: GameState;
  private readonly controllers: [Controller, Controller];
  private queue: Action[] = [];
  private acc = 0;
  private readonly maxTicks: number;
  /** イベントを全部見たいもの（記録・デバッグ表示など）向け */
  onEvents: ((events: readonly GameEvent[], state: GameState) => void) | null = null;

  constructor(opts: HostOptions, controllers: [Controller, Controller]) {
    if (controllers[0].seat !== 0 || controllers[1].seat !== 1) throw new Error('controller seats mismatch');
    this.state = createGame(opts.config, opts.seed);
    this.controllers = controllers;
    this.maxTicks = opts.maxTicksPerAdvance ?? 10;
    for (const c of controllers) {
      c.connect((a) => this.queue.push({ ...a, player: c.seat } as Action));
    }
  }

  /** 実時間で進める（requestAnimationFrame から呼ぶ） */
  advance(seconds: number): void {
    const dt = 1 / this.state.config.tickRate;
    this.acc = Math.min(this.acc + seconds, dt * this.maxTicks);
    while (this.acc >= dt) {
      this.acc -= dt;
      this.tick();
    }
  }

  /** 指定tick数ぶん進める（テスト・シミュレーション用） */
  runTicks(n: number): void {
    for (let i = 0; i < n; i++) this.tick();
  }

  get finished(): boolean {
    return this.state.phase === 'matchEnd';
  }

  tick(): void {
    const ev: GameEvent[] = [];
    const q = this.queue;
    this.queue = [];
    for (const a of q) applyAction(this.state, a, ev);
    step(this.state, ev);
    this.onEvents?.(ev, this.state);
    for (const c of this.controllers) c.update(viewFor(this.state, c.seat), ev);
  }

  dispose(): void {
    for (const c of this.controllers) c.dispose?.();
  }
}
