// 裸電球ポーカーをお茶の間カジノ共通のホストに載せるための接続部分。
// ホスト本体（権威・席の上書き・固定tick）は @ochanoma/kit/host にある。

import { MatchHost as KitHost, type Controller as KitController, type GameModule, type HostOptions } from '@ochanoma/kit/host';
import type { GameConfig } from '../core/config';
import { applyAction, createGame, step } from '../core/rules';
import type { Action, ActionInput, GameEvent, GameState, PlayerView } from '../core/types';
import { viewFor } from '../core/view';

export const pokerGame: GameModule<GameState, GameConfig, Action, PlayerView, GameEvent> = {
  create: createGame,
  apply: applyAction,
  step,
  view: viewFor,
  finished: (s) => s.phase === 'matchEnd',
  tickRate: (s) => s.config.tickRate,
};

export type Controller = KitController<PlayerView, GameEvent, ActionInput>;

export class MatchHost extends KitHost<GameState, GameConfig, Action, PlayerView, GameEvent> {
  constructor(opts: HostOptions<GameConfig>, controllers: [Controller, Controller]) {
    super(pokerGame, opts, controllers);
  }
}
