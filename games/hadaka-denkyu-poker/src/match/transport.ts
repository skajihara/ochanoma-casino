// 通信対戦の差し込み口。実装は @ochanoma/kit/transport を参照。
import {
  RemoteController as KitRemote,
  loopbackPair,
  type ClientToHost as KitC2H,
  type HostToClient as KitH2C,
  type Transport,
} from '@ochanoma/kit/transport';
import type { ActionInput, GameEvent, PlayerView } from '../core/types';

export type HostToClient = KitH2C<PlayerView, GameEvent>;
export type ClientToHost = KitC2H<ActionInput>;
export class RemoteController extends KitRemote<PlayerView, GameEvent, ActionInput> {}
export { loopbackPair, type Transport };
