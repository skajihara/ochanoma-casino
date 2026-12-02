// 画面と操作。ホスト（ルール）は席0のビューをこちらに渡し、こちらは操作を送るだけ。

import { DIFFICULTIES, type DifficultyId } from '@ochanoma/kit/difficulty';
import { mountStamps, openLobby, STAMPS, type LobbyResult } from '@ochanoma/kit/lobby';
import { asTransport, ClientSession, type Channel } from '@ochanoma/kit/net';
import { RemoteController } from '@ochanoma/kit/transport';
import { TrumpCpu } from '../ai/cpu';
import { PERSONALITIES, type LineKey, type Personality } from '../ai/personalities';
import { cloneConfig, DEFAULT_CONFIG } from '../core/config';
import { HumanController, MatchHost } from '../core/module';
import type { ActionInput, GameEvent, Seat, TrumpView } from '../core/types';
import { Sfx } from './audio';
import { H, MY_BACK, MY_BACK_Y, MY_FACE, MY_FACE_Y, myCardX, newFx, OPP_CARD, oppCardPos, Renderer, W, type Fx, type Mood, type Ui } from './renderer';

interface SeatPort {
  view: TrumpView | null;
  send(a: ActionInput): void;
  subscribe(fn: (v: TrumpView, ev: readonly GameEvent[]) => void): void;
}

interface Online {
  role: 'host' | 'guest';
  channel: Channel;
  stamps: { remove(): void };
  session: ClientSession<TrumpView, GameEvent, ActionInput> | null;
}

interface Stats {
  won: number;
  passed: number;
  got: number;
  decoys: number;
  raises: number;
}

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const randomSeed = () => (Math.random() * 2 ** 31) | 0;

export class App {
  private renderer: Renderer;
  private sfx = new Sfx();
  private config = cloneConfig(DEFAULT_CONFIG);
  private difficulty: DifficultyId = 'normal';
  private opp: Personality = PERSONALITIES[0];
  private host: MatchHost | null = null;
  private human: SeatPort | null = null;
  private online: Online | null = null;
  private bgTimer = 0;
  private lastCpu: TrumpCpu | null = null;
  private fx: Fx = newFx();
  private ui: Ui = { myHover: null, tool: null, myCursor: null };
  private stats: Stats = { won: 0, passed: 0, got: 0, decoys: 0, raises: 0 };
  private time = 0;
  private last = 0;
  private panelKey = '';
  private endTimer = 0;
  private sentHover: number | null = null;

  constructor() {
    this.renderer = new Renderer($('#view'));
    try {
      const d = localStorage.getItem('ochanoma:difficulty') as DifficultyId | null;
      if (d && DIFFICULTIES.some((x) => x.id === d)) this.difficulty = d;
    } catch {
      /* 保存できなくても遊べる */
    }
    this.layout();
    window.addEventListener('resize', () => this.layout());
    this.buildTitle();
    this.bindCommands();
    this.bindPointer();
    this.bindKeys();
    if (new URLSearchParams(location.search).get('room')) void this.startOnline();
    if (location.search.includes('debug')) (window as unknown as { __trump: unknown }).__trump = this;
    requestAnimationFrame((t) => this.frame(t));
  }

  private layout(): void {
    const stage = $('#stage');
    $('#ui').style.transform = `scale(${stage.clientWidth / 1280})`;
    this.renderer.resize();
  }

  // ───────── タイトル ─────────
  private buildTitle(): void {
    const diff = $('#difficulty');
    diff.innerHTML = DIFFICULTIES.map((d) => `<button data-diff="${d.id}" class="${d.id === this.difficulty ? 'on' : ''}"><b>${d.name}</b><small>${d.blurb}</small></button>`).join('');
    diff.onclick = (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b) return;
      this.difficulty = b.dataset.diff as DifficultyId;
      try {
        localStorage.setItem('ochanoma:difficulty', this.difficulty);
      } catch {
        /* noop */
      }
      this.buildTitle();
    };
    const box = $('#opponents');
    box.innerHTML = '';
    for (const p of PERSONALITIES) {
      const b = document.createElement('button');
      b.className = 'opp-card';
      b.innerHTML = `<b>${p.title}（${p.name}）</b><small>${p.blurb}</small>`;
      b.addEventListener('click', () => this.startMatch(p));
      box.appendChild(b);
    }
  }

  private resetUi(): void {
    clearTimeout(this.endTimer);
    this.fx = newFx();
    this.ui = { myHover: null, tool: null, myCursor: null };
    this.sentHover = null;
    this.stats = { won: 0, passed: 0, got: 0, decoys: 0, raises: 0 };
    $('#title').hidden = true;
    $('#end').hidden = true;
    $('#topbar').hidden = false;
    $<HTMLButtonElement>('[data-cmd="rematch"]').hidden = false;
    this.panelKey = '';
  }

  private startMatch(p: Personality): void {
    this.sfx.unlock();
    this.leaveOnline();
    this.host?.dispose();
    this.opp = p;
    this.resetUi();
    const seed = randomSeed();
    const human = new HumanController(0);
    const cpu = new TrumpCpu(1, p, seed ^ 0x5bd1e995, this.difficulty).inherit(this.lastCpu);
    this.lastCpu = cpu;
    cpu.onSpeak = (text, key) => this.speak(text, key);
    human.subscribe((v, ev) => this.onUpdate(v, ev));
    this.host = new MatchHost({ config: this.config, seed }, [human, cpu]);
    this.human = human;
  }

  private toTitle(): void {
    this.leaveOnline();
    this.host?.dispose();
    this.host = null;
    this.human = null;
    this.opp = PERSONALITIES.find((p) => p.id === this.opp.id) ?? PERSONALITIES[0];
    clearTimeout(this.endTimer);
    for (const id of ['#end', '#actions', '#tools', '#topbar']) $(id).hidden = true;
    $<HTMLButtonElement>('[data-cmd="rematch"]').hidden = false;
    $('#title').hidden = false;
  }

  // ───────── 通信対戦 ─────────
  private async startOnline(): Promise<void> {
    this.sfx.unlock();
    const r = await openLobby({ game: 'trump', title: 'うちのトランプ', avatars: PERSONALITIES.map((p) => ({ id: p.id, label: p.title })) });
    if (r) this.beginOnline(r);
  }

  private beginOnline(r: LobbyResult): void {
    this.leaveOnline();
    const persona = PERSONALITIES.find((p) => p.id === r.oppAvatar) ?? PERSONALITIES[0];
    this.opp = { ...persona, title: '友だち', name: persona.title };
    const ch = r.channel;
    this.online = {
      role: r.role,
      channel: ch,
      stamps: mountStamps(
        $('#ui'),
        (id) => {
          ch.send({ kind: 'chat', id });
          this.pop(`あなた「${STAMPS[id]}」`, 640, 520, '#e9a64a', 20);
        },
        { left: 'auto', right: '16px', top: '205px', bottom: 'auto', width: '270px', transform: 'none', justifyContent: 'flex-end' },
      ),
      session: null,
    };
    ch.onMessage((m) => {
      if (m.kind === 'chat') this.speak(STAMPS[m.id] ?? '', 'greet');
      if (m.kind === 'rematch' && this.online?.role === 'host') this.startHostedMatch();
      if (m.kind === 'start' && this.online?.role === 'guest') this.startGuestMatch();
    });
    ch.onClose((reason) => {
      if (!this.online || this.online.channel !== ch) return;
      this.host?.dispose();
      this.host = null;
      $('#end-title').textContent = reason === 'leave' ? '相手が部屋を出ました' : '相手との回線が切れました';
      $('#end-sub').textContent = 'この勝負は流れました';
      $('#end-stats').innerHTML = '';
      $<HTMLButtonElement>('[data-cmd="rematch"]').hidden = true;
      $('#end').hidden = false;
      $('#actions').hidden = true;
      $('#tools').hidden = true;
      this.online.stamps.remove();
      this.online = null;
    });
    if (r.role === 'host') this.startHostedMatch();
    else {
      $('#title').hidden = true;
      this.pop('部屋を作った人が配ります……', 640, 360, '#efe3c4', 24);
    }
  }

  private keepHostAlive(): void {
    if (this.bgTimer) return;
    let last = performance.now();
    this.bgTimer = window.setInterval(() => {
      const now = performance.now();
      const dt = Math.min(2, (now - last) / 1000);
      last = now;
      if (!document.hidden || !this.host || !this.online) return;
      for (let left = dt; left > 0; left -= 0.15) this.host.advance(Math.min(0.15, left));
    }, 100);
  }

  private startHostedMatch(): void {
    this.keepHostAlive();
    const on = this.online!;
    this.host?.dispose();
    this.resetUi();
    const human = new HumanController(0);
    const remote = new RemoteController<TrumpView, GameEvent, ActionInput>(1, asTransport<TrumpView, GameEvent, ActionInput>(on.channel), 2);
    human.subscribe((v, ev) => this.onUpdate(v, ev));
    on.channel.send({ kind: 'start', setup: {} });
    this.host = new MatchHost({ config: cloneConfig(this.config), seed: randomSeed() }, [human, remote]);
    this.human = human;
  }

  private startGuestMatch(): void {
    const on = this.online!;
    on.session?.dispose();
    this.resetUi();
    const session = new ClientSession<TrumpView, GameEvent, ActionInput>(1, on.channel);
    session.subscribe((v, ev) => this.onUpdate(v, ev));
    on.session = session;
    this.host = null;
    this.human = session;
  }

  private onlineRematch(): void {
    const on = this.online!;
    if (on.role === 'host') this.startHostedMatch();
    else {
      on.channel.send({ kind: 'rematch' });
      $('#end-sub').textContent = '相手の画面で配り直すのを待っています……';
    }
  }

  private leaveOnline(): void {
    if (!this.online) return;
    const on = this.online;
    this.online = null;
    on.session?.dispose();
    on.stamps.remove();
    on.channel.close('leave');
  }

  // ───────── 操作 ─────────
  private send(a: ActionInput): void {
    this.human?.send(a);
  }

  private bindCommands(): void {
    document.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest('[data-cmd]') as HTMLElement | null;
      if (!t) return;
      this.sfx.unlock();
      switch (t.dataset.cmd) {
        case 'howto':
          $('#howto').hidden = false;
          break;
        case 'close-howto':
          $('#howto').hidden = true;
          break;
        case 'mute':
          this.sfx.setMuted(!this.sfx.muted);
          $('#mute-btn').textContent = this.sfx.muted ? '音を出す' : '音を消す';
          break;
        case 'leave':
        case 'to-title':
          this.toTitle();
          break;
        case 'online':
          void this.startOnline();
          break;
        case 'rematch':
          if (this.online) this.onlineRematch();
          else this.startMatch(this.opp);
          break;
      }
    });
    $('#actions').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
      if (!b || b.disabled) return;
      this.sfx.unlock();
      if (b.dataset.act === 'raise') this.send({ type: 'raise' });
      if (b.dataset.act === 'accept') this.send({ type: 'answer', accept: true });
      if (b.dataset.act === 'decline') this.send({ type: 'answer', accept: false });
    });
    $('#tools').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
      if (!b || b.disabled) return;
      this.sfx.unlock();
      const tool = b.dataset.tool as Ui['tool'] | 'shuffle' | 'unpop';
      if (tool === 'shuffle') {
        this.ui.tool = null;
        this.send({ type: 'shuffle' });
      } else if (tool === 'unpop') this.send({ type: 'pop', index: null });
      else this.ui.tool = this.ui.tool === tool ? null : tool;
      this.panelKey = '';
    });
  }

  private bindKeys(): void {
    window.addEventListener('keydown', (e) => {
      const v = this.human?.view;
      if (!v) return;
      const k = e.key.toLowerCase();
      if (k === 'r' && v.legal.raise) this.send({ type: 'raise' });
      if (k === 'y' && v.legal.answer) this.send({ type: 'answer', accept: true });
      if (k === 'n' && v.legal.answer) this.send({ type: 'answer', accept: false });
      if (k === 's' && v.legal.shuffle) this.send({ type: 'shuffle' });
      if (k === 'escape') this.ui.tool = null;
      if (v.legal.tools) {
        if (k === '1' && v.me.folds > 0) this.ui.tool = 'fold';
        if (k === '2' && v.me.stains > 0) this.ui.tool = 'stain';
        if (k === '3') this.ui.tool = 'pop';
      }
      this.panelKey = '';
    });
  }

  private toLogical(e: PointerEvent): { x: number; y: number } {
    const r = $('#view').getBoundingClientRect();
    return { x: ((e.clientX - r.left) * W) / r.width, y: ((e.clientY - r.top) * H) / r.height };
  }

  /** 相手の札のどれの上か（上に重なっている札から調べる） */
  private hitOpp(v: TrumpView, p: { x: number; y: number }): number | null {
    const n = v.opp.hand.length;
    for (let i = n - 1; i >= 0; i--) {
      const c = oppCardPos(n, i, false, 0);
      const y = c.y - (v.opp.popped === i ? 30 : 0);
      if (Math.abs(p.x - c.x) < OPP_CARD.w / 2 && Math.abs(p.y - y) < OPP_CARD.h / 2 + 10) return i;
    }
    return null;
  }

  private hitMine(v: TrumpView, p: { x: number; y: number }): { index: number; u: number; v: number; face: boolean } | null {
    const n = v.me.hand.length;
    for (let i = n - 1; i >= 0; i--) {
      const x = myCardX(n, i);
      const dy = v.me.popped === i ? -22 : 0;
      const by = MY_BACK_Y + dy;
      if (Math.abs(p.x - x) < MY_BACK.w / 2 && Math.abs(p.y - by) < MY_BACK.h / 2) {
        return { index: i, u: (p.x - (x - MY_BACK.w / 2)) / MY_BACK.w, v: (p.y - (by - MY_BACK.h / 2)) / MY_BACK.h, face: false };
      }
      const fy = MY_FACE_Y + dy;
      if (Math.abs(p.x - x) < MY_FACE.w / 2 && Math.abs(p.y - fy) < MY_FACE.h / 2) return { index: i, u: 0.5, v: 0.5, face: true };
    }
    return null;
  }

  private bindPointer(): void {
    const canvas = $('#view');
    canvas.addEventListener('pointermove', (e) => {
      const v = this.human?.view;
      if (!v) return;
      const p = this.toLogical(e);
      if (v.legal.draw || (v.phase === 'play' && v.toAct === v.seat)) {
        const i = this.hitOpp(v, p);
        this.ui.myHover = i;
        if (i !== this.sentHover) {
          this.sentHover = i;
          this.send({ type: 'hover', index: i });
        }
      } else this.ui.myHover = null;
      const m = this.ui.tool ? this.hitMine(v, p) : null;
      this.ui.myCursor = m && (!m.face || this.ui.tool === 'pop') ? m : null;
      canvas.style.cursor = this.ui.myHover !== null || this.ui.myCursor ? 'pointer' : 'default';
    });
    canvas.addEventListener('click', (e) => {
      const v = this.human?.view;
      if (!v) return;
      this.sfx.unlock();
      const p = this.toLogical(e);
      if (v.legal.draw) {
        const i = this.hitOpp(v, p);
        if (i !== null) {
          this.send({ type: 'draw', index: i });
          return;
        }
      }
      if (v.legal.tools && this.ui.tool) {
        const m = this.hitMine(v, p);
        if (!m) return;
        if (this.ui.tool === 'fold' && !m.face) {
          const corner = ((m.v < 0.5 ? 0 : 2) + (m.u < 0.5 ? 0 : 1)) as 0 | 1 | 2 | 3;
          this.send({ type: 'fold', index: m.index, corner });
        } else if (this.ui.tool === 'stain' && !m.face) {
          this.send({ type: 'stain', index: m.index, x: m.u, y: m.v });
        } else if (this.ui.tool === 'pop') {
          this.send({ type: 'pop', index: v.me.popped === m.index ? null : m.index });
        }
        if (this.ui.tool !== 'pop') this.ui.tool = null;
        this.panelKey = '';
      }
    });
  }

  // ───────── 進行 ─────────
  private frame(now: number): void {
    const dt = Math.min(0.1, (now - (this.last || now)) / 1000);
    this.last = now;
    this.time += dt;
    this.host?.advance(dt);
    const v = this.human?.view;
    if (v && (this.host || this.online)) {
      this.renderer.draw(v, this.fx, this.ui, this.opp, this.time);
      this.updatePanels(v);
    } else this.renderer.drawIdle(this.time, this.opp);
    requestAnimationFrame((t) => this.frame(t));
  }

  private speak(text: string, key: LineKey): void {
    this.fx.speech = { text, born: this.time };
    const moods: Partial<Record<LineKey, Mood>> = { passedJoker: 'smug', gotJoker: 'shock', win: 'smug', lose: 'sweat', matchWin: 'smug', matchLose: 'sweat', raise: 'smug', think: 'calm' };
    const m = moods[key];
    if (m) this.mood(m);
    if (key === 'greet' && this.online) this.sfx.knock();
  }

  private mood(m: Mood, sec = 1.8): void {
    this.fx.mood = m;
    this.fx.moodUntil = this.time + sec;
  }

  private pop(text: string, x: number, y: number, color = '#ffd27a', size = 26): void {
    this.fx.pops.push({ text, x, y, born: this.time, color, size });
  }

  private onUpdate(v: TrumpView, events: readonly GameEvent[]): void {
    const me = v.seat;
    const t = this.time;
    for (const e of events) {
      switch (e.type) {
        case 'gameStart':
          this.sfx.shuffle();
          this.pop(`第${e.gameNo}回`, 640, 330, '#efe3c4', 30);
          if (e.gameNo === 1) this.pop('ジョーカーは左上が折れている。みんな知っている', 640, 430, '#efe3c4', 20);
          this.ui.tool = null;
          break;
        case 'draw': {
          const mine = e.drawer === me;
          this.sfx.draw();
          if (mine) {
            const n = v.opp.hand.length + 1;
            const from = oppCardPos(n, e.index, false, 0);
            if (e.paired) {
              this.fx.flies.push({ from, to: { x: 165, y: 470 }, born: t, dur: 0.45, marks: [], face: { rank: e.rank ?? 1, suit: 0, joker: false } });
              setTimeout(() => this.sfx.pair(), 380);
            } else {
              const at = e.insertAt ?? 0;
              this.fx.flies.push({ from, to: { x: myCardX(v.me.hand.length, at), y: MY_FACE_Y }, born: t, dur: 0.5, marks: v.me.hand[at]?.marks ?? [], face: { rank: 0, suit: -1, joker: true } });
              this.sfx.joker();
              this.stats.got += 1;
              this.fx.banner = { text: 'ババを引いた……', sub: 'いま、あなたの手にジョーカー', born: t, good: false };
              this.mood('smug');
            }
          } else {
            const n = v.me.hand.length + (e.paired ? 1 : 0) + 0;
            const from = { x: myCardX(Math.max(1, v.me.hand.length + 1), e.index), y: MY_BACK_Y };
            void n;
            if (e.paired) {
              this.fx.flies.push({ from, to: { x: 165, y: 470 }, born: t, dur: 0.45, marks: [], face: { rank: e.rank ?? 1, suit: 1, joker: false } });
              setTimeout(() => this.sfx.pair(), 380);
            } else {
              const at = e.insertAt ?? 0;
              const to = oppCardPos(v.opp.hand.length, at, false, 0);
              this.fx.flies.push({ from, to, born: t, dur: 0.5, marks: v.opp.hand[at]?.marks ?? [] });
              this.sfx.passed();
              this.stats.passed += 1;
              this.pop('引かせた！', 640, 330, '#ffd27a', 40);
              this.mood('shock');
            }
          }
          this.ui.myHover = null;
          this.sentHover = null;
          break;
        }
        case 'mark': {
          const side = e.owner === me ? 'me' : 'opp';
          this.fx.flashes.push({ side, index: e.index, born: t });
          if (e.mark.k === 'stain') this.sfx.crunch();
          else this.sfx.fold();
          if (e.owner === me && !e.natural) this.stats.decoys += 1;
          if (e.natural) {
            const label = e.mark.k === 'fold' ? '角が折れた' : '端が破れた';
            const pos = side === 'me' ? { x: myCardX(v.me.hand.length, e.index), y: MY_BACK_Y - 60 } : { ...oppCardPos(v.opp.hand.length, e.index, false, 0) };
            this.pop(label, pos.x, pos.y - (side === 'opp' ? 90 : 0), '#efe3c4', 16);
          } else if (side === 'opp') {
            const pos = oppCardPos(v.opp.hand.length, e.index, false, 0);
            this.pop(e.mark.k === 'stain' ? 'ボリッ（油）' : 'ピシッ', pos.x, pos.y - 90, '#ffe08a', 20);
          }
          break;
        }
        case 'shuffle':
          this.sfx.shuffle();
          break;
        case 'raise':
          this.sfx.raise();
          if (e.player === me) this.stats.raises += 1;
          this.pop(`上乗せ！ 賭け金${e.stake}枚`, 640, 330, '#ffd27a', 34);
          break;
        case 'answer':
          this.pop(e.accept ? '受けた' : '降りた', 640, 300, e.accept ? '#efe3c4' : '#e8a29a', 26);
          break;
        case 'timeout':
          this.pop('時間切れ', 640, 330, '#e8a29a', 28);
          break;
        case 'gameEnd': {
          const r = e.result;
          const won = r.winner === me;
          if (won) this.stats.won += 1;
          this.sfx.coin(r.stake);
          if (won) this.sfx.win();
          else this.sfx.lose();
          const sub = r.reason === 'fold' ? (won ? '相手が降りた' : '降りた') : won ? '相手の手にジョーカーが残った' : 'ジョーカーが残った';
          this.fx.banner = { text: won ? `上がり！ ＋${r.stake}枚` : `ババ残り…… −${r.stake}枚`, sub, born: t, good: won };
          this.ui.tool = null;
          break;
        }
        case 'matchEnd':
          clearTimeout(this.endTimer);
          this.endTimer = window.setTimeout(() => this.showEnd(v, e.winner), 2400);
          break;
        default:
          break;
      }
    }
  }

  private showEnd(v: TrumpView, winner: Seat | 'draw'): void {
    const me = v.seat;
    $('#end-title').textContent = winner === 'draw' ? '引き分け' : winner === me ? 'あなたの勝ち' : `${this.opp.title}の勝ち`;
    $('#end-sub').textContent = `十円玉　あなた ${v.me.coins}枚 ／ ${this.opp.title} ${v.opp.coins}枚`;
    const s = this.stats;
    $('#end-stats').innerHTML = [`上がった回数：${s.won}`, `ジョーカーを引かせた：${s.passed}回`, `ジョーカーを引いた：${s.got}回`, `細工した：${s.decoys}回`, `上乗せ：${s.raises}回`].map((x) => `<li>${x}</li>`).join('');
    // 今日のジョーカー（試合中に付いた傷そのまま）
    const c = $<HTMLCanvasElement>('#end-joker');
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, c.width, c.height);
    g.fillStyle = '#8a5c33';
    g.fillRect(0, 0, c.width, c.height);
    const marks = v.lastResult?.jokerMarks ?? [];
    this.renderer.drawBack(g, 110, 110, 120, 170, marks, -0.06);
    this.renderer.drawFace(g, 250, 110, 120, 170, { rank: 0, suit: -1, joker: true }, 0.06, marks);
    g.fillStyle = '#efe3c4';
    g.font = '15px serif';
    g.textAlign = 'center';
    g.fillText('今日のジョーカー', 180, 212);
    $('#end').hidden = false;
    $('#actions').hidden = true;
    $('#tools').hidden = true;
  }

  // ───────── パネル（DOM） ─────────
  private updatePanels(v: TrumpView): void {
    const L = v.legal;
    const secs = Math.ceil(v.phaseTicks / v.tickRate);
    const key = [v.phase, v.toAct, L.draw, L.raise, L.answer, L.tools, L.shuffle, v.stake, v.me.folds, v.me.stains, v.me.popped, this.ui.tool, v.phase === 'answer' ? secs : 0, v.matchWinner].join('|');
    if (key === this.panelKey) return;
    this.panelKey = key;
    const actions = $('#actions');
    const tools = $('#tools');
    if (v.phase === 'matchEnd' || v.phase === 'deal' || v.phase === 'gameEnd') {
      actions.hidden = true;
      tools.hidden = true;
      return;
    }
    // 右下：賭け
    if (L.answer) {
      actions.hidden = false;
      actions.innerHTML = `<p class="wait">上乗せされた（賭け金${v.stake}枚）。あと${secs}秒</p><div class="row" style="grid-template-columns:1fr 1fr"><button class="raise" data-act="accept">受ける（Y）</button><button class="no" data-act="decline">降りる（N）<br><small>${v.stake - 1}枚払う</small></button></div>`;
    } else if (v.phase === 'play' && v.toAct === v.seat) {
      actions.hidden = false;
      actions.innerHTML = `<p class="wait">相手の札をクリックして引く</p>${
        L.raise ? `<button class="raise wide" data-act="raise">上乗せ（R）：賭け金 ${v.stake} → ${v.stake + 1}枚</button>` : ''
      }`;
    } else {
      actions.hidden = false;
      actions.innerHTML = `<p class="wait">${v.phase === 'answer' ? '返事を待っています' : `${this.opp.title}が引いています`}</p>`;
    }
    // 左下：細工（相手が引く番だけ）
    if (L.tools && v.me.hand.length > 0) {
      tools.hidden = false;
      const on = (t: string) => (this.ui.tool === t ? 'on' : '');
      const hint =
        this.ui.tool === 'fold'
          ? '「相手から見えている裏」の、折りたい角をクリック'
          : this.ui.tool === 'stain'
            ? '「相手から見えている裏」の、シミを付けたい場所をクリック'
            : this.ui.tool === 'pop'
              ? '飛び出させる札をクリック（もう一度で戻す）'
              : 'ジョーカーと同じ傷をほかの札に付ければ、おとりになる。細工は相手にも見えるので、最後に混ぜる';
      tools.innerHTML = `<div class="row"><button class="${on('fold')}" data-tool="fold" ${v.me.folds ? '' : 'disabled'}>角を折る（1）残${v.me.folds}</button><button class="${on('stain')}" data-tool="stain" ${v.me.stains ? '' : 'disabled'}>せんべい（2）残${v.me.stains}</button></div><div class="row"><button data-tool="shuffle" ${L.shuffle ? '' : 'disabled'}>混ぜる（S）</button><button class="${on('pop')}" data-tool="pop">飛び出させる（3）</button></div><p class="hint">${hint}</p>`;
    } else {
      tools.hidden = true;
      if (this.ui.tool) this.ui.tool = null;
    }
  }
}
