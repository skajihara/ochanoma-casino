// ちゃぶ台返しチンチロを、お茶の間カジノ共通のホストに載せる接続部分。

import { MatchHost as KitHost, type Controller as KitController, type GameModule, type HostOptions } from '@ochanoma/kit/host';
import { HumanController as KitHuman } from '@ochanoma/kit/human';
import { applyAction, createGame, step, type ChinchiroSetup } from './rules';
import type { Action, ActionInput, ChinchiroView, GameEvent, GameState } from './types';
import { viewFor } from './view';

export const chinchiroGame: GameModule<GameState, ChinchiroSetup, Action, ChinchiroView, GameEvent> = {
  create: createGame,
  apply: applyAction,
  step,
  view: viewFor,
  finished: (s) => s.phase === 'matchEnd',
  tickRate: (s) => s.config.tickRate,
};

export type Controller = KitController<ChinchiroView, GameEvent, ActionInput>;

export class MatchHost extends KitHost<GameState, ChinchiroSetup, Action, ChinchiroView, GameEvent> {
  constructor(opts: HostOptions<ChinchiroSetup>, controllers: [Controller, Controller]) {
    super(chinchiroGame, opts, controllers);
  }
}

export class HumanController extends KitHuman<ChinchiroView, GameEvent, ActionInput> {}
