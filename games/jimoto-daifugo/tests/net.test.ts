// 通信対戦：入った側の席をCPUに操作させ、回線越しで最後まで遊べるか
import { describe, expect, it } from 'vitest';
import { asTransport, channelPair, ClientSession, driveSession } from '@ochanoma/kit/net';
import { RemoteController } from '@ochanoma/kit/transport';
import { DaifugoCpu } from '../src/ai/cpu';
import { PERSONALITIES } from '../src/ai/personalities';
import { cloneConfig, DEFAULT_CONFIG } from '../src/core/config';
import { MatchHost } from '../src/core/module';
import type { ActionInput, GameEvent, DaifugoView } from '../src/core/types';

describe('通信対戦', () => {
  it('入った側（席1）をCPUが回線越しに操作して、最後まで進む。相手の手札と地元ルールは届かない', async () => {
    const [h, g] = channelPair();
    const cfg = { ...cloneConfig(DEFAULT_CONFIG), games: 2 };
    const remote = new RemoteController<DaifugoView, GameEvent, ActionInput>(1, asTransport<DaifugoView, GameEvent, ActionInput>(h), 2);
    const host = new MatchHost({ config: cfg, seed: 4 }, [new DaifugoCpu(0, PERSONALITIES[0], 1, 'normal'), remote]);
    const session = new ClientSession<DaifugoView, GameEvent, ActionInput>(1, g);
    driveSession(session, new DaifugoCpu(1, PERSONALITIES[1], 2, 'hard'));
    let leaked = false;
    session.subscribe((v) => {
      if ('hand' in v.opp || 'rules' in v.opp) leaked = true;
    });
    for (let i = 0; i < 60 * 60 * 10 && !host.finished; i++) {
      host.tick();
      if (i % 2 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    await new Promise((r) => setTimeout(r, 10));
    expect(host.finished).toBe(true);
    expect(session.view!.phase).toBe('matchEnd');
    expect(session.view!.me.coins).toBe(host.state.players[1].coins);
    expect(leaked).toBe(false);
  }, 120000);
});
