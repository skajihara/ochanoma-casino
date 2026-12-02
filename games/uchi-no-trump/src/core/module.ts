// お茶の間カジノ共通のホストに載せる接続部分。
import { MatchHost as KitHost, type Controller as KitController, type GameModule, type HostOptions } from '@ochanoma/kit/host';
import { HumanController as KitHuman } from '@ochanoma/kit/human';
import type { TrumpConfig } from './config';
import { applyAction, createGame, step } from './rules';
import type { Action, ActionInput, GameEvent, GameState, TrumpView } from './types';
import { viewFor } from './view';

export const trumpGame: GameModule<GameState, TrumpConfig, Action, TrumpView, GameEvent> = {
  create: createGame,
  apply: (s, a, ev) => {
    applyAction(s, a, ev);
    return true;
  },
  step,
  view: viewFor,
  finished: (s) => s.phase === 'matchEnd',
  tickRate: (s) => s.config.tickRate,
};

export type Controller = KitController<TrumpView, GameEvent, ActionInput>;

export class MatchHost extends KitHost<GameState, TrumpConfig, Action, TrumpView, GameEvent> {
  constructor(opts: HostOptions<TrumpConfig>, controllers: [Controller, Controller]) {
    super(trumpGame, opts, controllers);
  }
}

export class HumanController extends KitHuman<TrumpView, GameEvent, ActionInput> {}
