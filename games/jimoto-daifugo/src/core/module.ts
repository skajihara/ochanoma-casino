// お茶の間カジノ共通のホストに載せる接続部分。
import { MatchHost as KitHost, type Controller as KitController, type GameModule, type HostOptions } from '@ochanoma/kit/host';
import { HumanController as KitHuman } from '@ochanoma/kit/human';
import type { DaifugoConfig } from './config';
import { applyAction, createGame, step, viewFor } from './rules';
import type { Action, ActionInput, DaifugoView, GameEvent, GameState } from './types';

export const daifugoGame: GameModule<GameState, DaifugoConfig, Action, DaifugoView, GameEvent> = {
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

export type Controller = KitController<DaifugoView, GameEvent, ActionInput>;

export class MatchHost extends KitHost<GameState, DaifugoConfig, Action, DaifugoView, GameEvent> {
  constructor(opts: HostOptions<DaifugoConfig>, controllers: [Controller, Controller]) {
    super(daifugoGame, opts, controllers);
  }
}

export class HumanController extends KitHuman<DaifugoView, GameEvent, ActionInput> {}
