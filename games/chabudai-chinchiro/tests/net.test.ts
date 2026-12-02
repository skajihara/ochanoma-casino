// 通信対戦：入った側の席をCPUに操作させ、文字列にした回線越しで最後まで遊べるか
import { describe, expect, it } from 'vitest';
import { asTransport, channelPair, ClientSession, driveSession, encode } from '@ochanoma/kit/net';
import { RemoteController } from '@ochanoma/kit/transport';
import { ChinchiroCpu } from '../src/ai/cpu';
import { CHINCHIRO_CPUS } from '../src/ai/personalities';
import { cloneConfig, DEFAULT_CONFIG } from '../src/core/config';
import { MatchHost } from '../src/core/module';
import type { ActionInput, ChinchiroView, GameEvent } from '../src/core/types';

describe('通信対戦', () => {
  it('入った側（席1）をCPUが回線越しに操作して、最後まで進む', async () => {
    const [h, g] = channelPair();
    const cfg = { ...cloneConfig(DEFAULT_CONFIG), rounds: 3, eventChance: 1, stage: 'natsu' as const };
    let bytes = 0;
    let views = 0;
    h.onMessage(() => undefined);
    const tr = asTransport<ChinchiroView, GameEvent, ActionInput>(h);
    const sendView = tr.send;
    tr.send = (m) => {
      bytes += encode({ kind: 'view', view: m.view, events: m.events as unknown[] }).length;
      views++;
      sendView(m);
    };
    const remote = new RemoteController<ChinchiroView, GameEvent, ActionInput>(1, tr, 2);
    const host = new MatchHost({ config: cfg, seed: 7 }, [new ChinchiroCpu(0, CHINCHIRO_CPUS[0], 1, 'normal'), remote]);
    const session = new ClientSession<ChinchiroView, GameEvent, ActionInput>(1, g);
    driveSession(session, new ChinchiroCpu(1, CHINCHIRO_CPUS[1], 2, 'hard'));
    for (let i = 0; i < 60 * 60 * 8 && !host.finished; i++) {
      host.tick();
      if (i % 2 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    await new Promise((r) => setTimeout(r, 10));
    expect(host.finished).toBe(true);
    expect(session.view!.phase).toBe('matchEnd');
    expect(session.view!.me.coins).toBe(host.state.players[1].coins);
    // 30回/秒送っても、1秒あたり数十KB程度に収まる
    expect(bytes / views).toBeLessThan(4000);
  }, 120000);
});
