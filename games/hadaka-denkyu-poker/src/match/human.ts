import { HumanController as KitHuman } from '@ochanoma/kit/human';
import type { ActionInput, GameEvent, PlayerView } from '../core/types';

/** ローカルの人間プレイヤー（共通実装をポーカーの型で使う） */
export class HumanController extends KitHuman<PlayerView, GameEvent, ActionInput> {}
