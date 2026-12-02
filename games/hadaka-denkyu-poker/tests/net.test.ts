// 通信対戦：ホストと入った側を、実際の回線と同じメッセージ（文字列にして丸める）でつなぐ
import { describe, expect, it } from 'vitest';
import { asTransport, channelPair, ClientSession, driveSession, encode, greetAsGuest, greetAsHost, localNetwork, normalizeCode } from '@ochanoma/kit/net';
import { CpuController } from '../src/ai/cpu';
import { PERSONALITIES } from '../src/ai/personalities';
import { cloneConfig, DEFAULT_CONFIG } from '../src/core/config';
import type { ActionInput, GameEvent, PlayerView } from '../src/core/types';
import { MatchHost } from '../src/match/host';
import { RemoteController } from '../src/match/transport';

const yieldNet = () => new Promise((r) => setTimeout(r, 0));

describe('通信対戦', () => {
  it('挨拶で見た目を交換し、遊んでいるゲームが違えば断る', async () => {
    const [h, g] = channelPair();
    const [ho, go] = await Promise.all([greetAsHost(h, 'poker', 'tome'), greetAsGuest(g, 'poker', 'kenji')]);
    expect(ho).toBe('kenji');
    expect(go).toBe('tome');
    const [h2, g2] = channelPair();
    const host = greetAsHost(h2, 'poker', 'tome');
    void greetAsGuest(g2, 'chinchiro', 'kenji').catch(() => undefined);
    await expect(host).rejects.toThrow();
  });

  it('入った側の席はCPUでも最後まで遊べ、ホストと同じ結果になる。他人の席は名乗れない', async () => {
    const [h, g] = channelPair();
    const cfg = cloneConfig(DEFAULT_CONFIG);
    cfg.maxHands = 4;
    const remote = new RemoteController(1, asTransport<PlayerView, GameEvent, ActionInput>(h), 2);
    const host = new MatchHost({ config: cfg, seed: 42 }, [new CpuController(0, PERSONALITIES[0], 1, 'normal'), remote]);
    const session = new ClientSession<PlayerView, GameEvent, ActionInput>(1, g);
    driveSession(session, new CpuController(1, PERSONALITIES[1], 2, 'hard'));
    let seenEnd = false;
    session.subscribe((_v, ev) => {
      if (ev.some((e) => e.type === 'matchEnd')) seenEnd = true;
    });
    // 席0を名乗る操作を送っても、ホストは席1の操作として扱う
    g.send({ kind: 'action', action: { type: 'bet', kind: 'fold', player: 0 } });
    for (let i = 0; i < 60 * 60 * 10 && !(host.finished && seenEnd); i++) {
      host.tick();
      if (i % 2 === 0) await yieldNet();
    }
    expect(host.finished).toBe(true);
    expect(seenEnd).toBe(true);
    expect(session.view!.seat).toBe(1);
    expect(session.view!.me.chips).toBe(host.state.players[1].chips);
    expect(host.state.players[0].chips + host.state.players[1].chips).toBe(cfg.startingChips * 2);
  }, 120000);

  it('送るビューに相手の札は入らない（小数は丸める）', () => {
    const text = encode({ kind: 'view', view: { a: 0.123456, b: 3 }, events: [] });
    expect(text).toContain('0.123');
    expect(text).not.toContain('0.1234');
  });

  it('部屋コードの読み違いを直す', () => {
    expect(normalizeCode(' ab-c7o ')).toBe('ABC70');
  });

  it('同じブラウザの別タブ（BroadcastChannel）で部屋を作って入れる', async () => {
    const room = await localNetwork.host('poker');
    const [hc, gc] = await Promise.all([room.waitGuest(), localNetwork.join('poker', room.code)]);
    const got = new Promise((r) => hc.onMessage((m) => r(m)));
    gc.send({ kind: 'chat', id: 3 });
    expect(await got).toEqual({ kind: 'chat', id: 3 });
    const closed = new Promise((r) => hc.onClose((reason) => r(reason)));
    gc.close('bye');
    expect(await closed).toBe('bye');
    await expect(localNetwork.join('poker', 'ZZZZZ')).rejects.toThrow();
  });
});
