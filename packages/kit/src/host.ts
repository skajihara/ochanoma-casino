// 対戦の進行役（権威ホスト）。どのゲームでも共通。
//
// ゲームごとの違いは GameModule（状態の作成・操作の適用・1tick進める・席ごとのビュー）に閉じ込める。
// 席にぶら下がるのは Controller だけ。人間（ローカルUI）・CPU・リモート（通信相手）は
// すべて同じインターフェースなので、通信対戦はリモート用の Controller を足すだけで済む。
// 操作の player はホストが「どの席のコントローラから来たか」で上書きするため、
// 通信相手が他人の席を名乗って操作することはできない。

export type Seat = 0 | 1;

export interface GameModule<S, Cfg, A extends { player: Seat }, V, E> {
  create(config: Cfg, seed: number): S;
  /** ルール上できない操作は無視して false を返す */
  apply(state: S, action: A, events: E[]): boolean;
  step(state: S, events: E[]): void;
  view(state: S, seat: Seat): V;
  finished(state: S): boolean;
  tickRate(state: S): number;
}

/** 操作から player を除いたもの（クライアントが送る形） */
export type InputOf<A> = A extends { player: Seat } ? Omit<A, 'player'> : never;

export interface Controller<V, E, I> {
  readonly seat: Seat;
  /** ホストに接続されたときに呼ばれる。submit で操作を送る */
  connect(submit: (input: I) => void): void;
  /** tickごとに、その席のビューと、そのtickで起きたイベントを受け取る */
  update(view: V, events: readonly E[]): void;
  dispose?(): void;
}

export interface HostOptions<Cfg> {
  config: Cfg;
  seed: number;
  /** 1フレームで進める最大tick数（タブ復帰時の暴走防止） */
  maxTicksPerAdvance?: number;
}

export class MatchHost<S, Cfg, A extends { player: Seat }, V, E> {
  readonly state: S;
  private queue: A[] = [];
  private acc = 0;
  private readonly maxTicks: number;
  /** イベントを全部見たいもの（記録・統計など）向け */
  onEvents: ((events: readonly E[], state: S) => void) | null = null;

  constructor(
    private readonly game: GameModule<S, Cfg, A, V, E>,
    opts: HostOptions<Cfg>,
    private readonly controllers: [Controller<V, E, InputOf<A>>, Controller<V, E, InputOf<A>>],
  ) {
    if (controllers[0].seat !== 0 || controllers[1].seat !== 1) throw new Error('controller seats mismatch');
    this.state = game.create(opts.config, opts.seed);
    this.maxTicks = opts.maxTicksPerAdvance ?? 10;
    for (const c of controllers) {
      c.connect((input) => this.queue.push({ ...(input as object), player: c.seat } as A));
    }
  }

  /** 実時間で進める（requestAnimationFrame から呼ぶ） */
  advance(seconds: number): void {
    const dt = 1 / this.game.tickRate(this.state);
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
    return this.game.finished(this.state);
  }

  tick(): void {
    const ev: E[] = [];
    const q = this.queue;
    this.queue = [];
    for (const a of q) this.game.apply(this.state, a, ev);
    this.game.step(this.state, ev);
    this.onEvents?.(ev, this.state);
    for (const c of this.controllers) c.update(this.game.view(this.state, c.seat), ev);
  }

  dispose(): void {
    for (const c of this.controllers) c.dispose?.();
  }
}
