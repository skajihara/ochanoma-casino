// 画面と操作。ホスト（ルール）は席0のビューをこちらに渡し、こちらは操作を送るだけ。

import { DIFFICULTIES, type DifficultyId } from '@ochanoma/kit/difficulty';
import { Coach, introSeen, showIntro } from '@ochanoma/kit/guide';
import { mountStamps, openLobby, STAMPS, type LobbyResult } from '@ochanoma/kit/lobby';
import { asTransport, ClientSession, type Channel } from '@ochanoma/kit/net';
import { RemoteController } from '@ochanoma/kit/transport';
import * as THREE from 'three';
import { TrumpCpu } from '../ai/cpu';
import { PERSONALITIES, type LineKey, type Personality } from '../ai/personalities';
import { cloneConfig, DEFAULT_CONFIG } from '../core/config';
import { HumanController, MatchHost } from '../core/module';
import type { ActionInput, GameEvent, Seat, TrumpView } from '../core/types';
import { Sfx } from './audio';
import { backPainter, facePainter } from './cardart';
import { TRUMP_SLIDES } from './intro';
import { TrumpScene, type SceneUi } from './scene';
import type { FigureMood } from '@ochanoma/kit/three/figure';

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

const GAME = 'trump';
const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const randomSeed = () => (Math.random() * 2 ** 31) | 0;

export class App {
  private scene: TrumpScene;
  private coach: Coach;
  private sfx = new Sfx();
  private config = cloneConfig(DEFAULT_CONFIG);
  private difficulty: DifficultyId = 'normal';
  private opp: Personality = PERSONALITIES[0];
  private host: MatchHost | null = null;
  private human: SeatPort | null = null;
  private online: Online | null = null;
  private bgTimer = 0;
  private lastCpu: TrumpCpu | null = null;
  private ui: SceneUi = { myHover: null, tool: null, myCursor: null, hintDraw: true };
  private stats: Stats = { won: 0, passed: 0, got: 0, decoys: 0, raises: 0 };
  private last = 0;
  private panelKey = '';
  private endTimer = 0;
  private sentHover: number | null = null;
  private lastGameNo = 0;
  private sentBusy = false;

  constructor() {
    const stage = $('#stage');
    this.scene = new TrumpScene(stage);
    this.coach = new Coach(stage);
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
    this.scene.resize();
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
      b.addEventListener('click', () => void this.pickOpponent(p));
      b.addEventListener('mouseenter', () => this.scene.setOpponent(p.id));
      box.appendChild(b);
    }
  }

  /** 初めてなら図解を見せてから始める */
  private async pickOpponent(p: Personality): Promise<void> {
    this.sfx.unlock();
    if (!introSeen(GAME)) {
      $('#title').hidden = true;
      await showIntro(GAME, TRUMP_SLIDES, { last: `${p.title}と勝負する` });
    }
    this.startMatch(p);
  }

  private resetUi(): void {
    clearTimeout(this.endTimer);
    this.ui = { myHover: null, tool: null, myCursor: null, hintDraw: true };
    this.sentHover = null;
    this.sentBusy = false;
    this.lastGameNo = 0;
    this.stats = { won: 0, passed: 0, got: 0, decoys: 0, raises: 0 };
    this.scene.clearTable();
    this.scene.overlay.clear();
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
    this.scene.setOpponent(p.id);
    this.scene.oppName = p.title;
    this.resetUi();
    const seed = randomSeed();
    const human = new HumanController(0);
    const cpu = new TrumpCpu(1, p, seed ^ 0x5bd1e995, this.difficulty).inherit(this.lastCpu);
    this.lastCpu = cpu;
    cpu.onSpeak = (text, key) => this.speak(text, key);
    human.subscribe((v, ev) => this.onUpdate(v, ev));
    // CPU戦は持ち時間なし（じっくり考えてよい）
    const config = { ...cloneConfig(this.config), timed: false };
    this.host = new MatchHost({ config, seed }, [human, cpu]);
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
    this.coach.hide();
    this.scene.overlay.clear();
    this.scene.clearTable();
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
    this.scene.setOpponent(persona.id);
    this.scene.oppName = '友だち';
    const ch = r.channel;
    this.online = {
      role: r.role,
      channel: ch,
      stamps: mountStamps(
        $('#ui'),
        (id) => {
          ch.send({ kind: 'chat', id });
          this.scene.overlay.pop(`あなた「${STAMPS[id]}」`, new THREE.Vector3(0, 0.6, 0.3), { color: '#e9a64a', size: 20 });
        },
        { left: 'auto', right: '16px', top: '80px', bottom: 'auto', width: '270px', transform: 'none', justifyContent: 'flex-end' },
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
      this.coach.hide();
      this.online.stamps.remove();
      this.online = null;
    });
    if (r.role === 'host') this.startHostedMatch();
    else {
      $('#title').hidden = true;
      this.coach.set('wait', '友だちと対戦', '部屋を作った人が配ります……');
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
    this.host = new MatchHost({ config: { ...cloneConfig(this.config), timed: true }, seed: randomSeed() }, [human, remote]);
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
          void showIntro(GAME, TRUMP_SLIDES, { last: '閉じる' });
          break;
        case 'rules':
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
      const tool = b.dataset.tool as SceneUi['tool'] | 'shuffle' | 'unpop';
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

  private bindPointer(): void {
    const stage = $('#stage');
    const onMove = (e: PointerEvent) => {
      const v = this.human?.view;
      if (!v) return;
      if (v.legal.draw || (v.phase === 'play' && v.toAct === v.seat)) {
        const i = this.scene.pickOpp(e.clientX, e.clientY);
        this.ui.myHover = i;
        if (i !== this.sentHover) {
          this.sentHover = i;
          this.send({ type: 'hover', index: i });
        }
      } else this.ui.myHover = null;
      const m = this.ui.tool ? this.scene.pickMine(e.clientX, e.clientY) : null;
      this.ui.myCursor = m && (!m.face || this.ui.tool === 'pop') ? m : null;
      stage.style.cursor = this.ui.myHover !== null || this.ui.myCursor ? 'pointer' : 'default';
    };
    stage.addEventListener('pointermove', onMove);
    stage.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('button, .sheet, .lobby, #title, nav')) return;
      const v = this.human?.view;
      if (!v) return;
      this.sfx.unlock();
      onMove(e as PointerEvent);
      if (v.legal.draw) {
        const i = this.scene.pickOpp(e.clientX, e.clientY);
        if (i !== null) {
          this.send({ type: 'draw', index: i });
          return;
        }
      }
      if (v.legal.tools && this.ui.tool) {
        const m = this.scene.pickMine(e.clientX, e.clientY);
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
    this.host?.advance(dt);
    const v = this.human?.view;
    if (v && (this.host || this.online)) {
      // 細工の道具を持っている間は「細工中」（CPUは引くのを待つ）
      const busy = this.ui.tool !== null && v.legal.tools;
      if (busy !== this.sentBusy) {
        this.sentBusy = busy;
        this.send({ type: 'busy', on: busy });
      }
      this.scene.sync(v, this.ui);
      this.updatePanels(v);
      this.updateCoach(v);
    }
    this.scene.showPip = !!v && (this.host !== null || this.online !== null) && $('#title').hidden === true;
    this.scene.render(dt);
    requestAnimationFrame((t) => this.frame(t));
  }

  private speak(text: string, key: LineKey): void {
    this.scene.say(text);
    const moods: Partial<Record<LineKey, FigureMood>> = { passedJoker: 'happy', gotJoker: 'shock', win: 'happy', lose: 'sweat', matchWin: 'smug', matchLose: 'sad', raise: 'smug', think: 'think', decoy: 'smug' };
    const m = moods[key];
    if (m) this.scene.mood(m);
    if (key === 'greet' && this.online) this.sfx.knock();
  }

  private onUpdate(v: TrumpView, events: readonly GameEvent[]): void {
    const me = v.seat;
    const ov = this.scene.overlay;
    const center = new THREE.Vector3(0, 0.52, 0);
    for (const e of events) {
      switch (e.type) {
        case 'gameStart':
          this.sfx.shuffle();
          if (e.gameNo !== this.lastGameNo) this.scene.clearTable();
          this.lastGameNo = e.gameNo;
          ov.banner(`第${e.gameNo}回`, e.first === me ? 'あなたが先に引きます' : `${this.opp.title}が先に引きます`, true);
          this.ui.tool = null;
          break;
        case 'draw': {
          const mine = e.drawer === me;
          this.sfx.draw();
          if (mine) {
            this.scene.myDraw(v, e.index, e.paired, e.rank, e.insertAt, e.mateIndex);
            if (e.paired) {
              setTimeout(() => this.sfx.pair(), 420);
              ov.pop('そろった！', new THREE.Vector3(-0.24, 0.42, 0.05), { color: '#efe3c4', size: 22 });
            } else {
              this.sfx.joker();
              this.stats.got += 1;
              ov.banner('ババを引いた……', 'いま、あなたの手にジョーカー', false);
              this.scene.mood('happy');
            }
          } else {
            this.scene.oppDraw(v, e.index, e.paired, e.rank, e.insertAt);
            if (e.paired) setTimeout(() => this.sfx.pair(), 420);
            else {
              this.sfx.passed();
              this.stats.passed += 1;
              ov.banner('引かせた！', `${this.opp.title}がジョーカーを引いた`, true);
              this.scene.mood('shock');
            }
          }
          this.ui.myHover = null;
          this.sentHover = null;
          break;
        }
        case 'mark': {
          const side = e.owner === me ? 'me' : 'opp';
          if (e.mark.k === 'stain') this.sfx.crunch();
          else this.sfx.fold();
          if (e.owner === me && !e.natural) this.stats.decoys += 1;
          const at = side === 'me' ? this.scene.myCardPoint(v.me.hand.length, e.index).add(new THREE.Vector3(0, 0.08, 0)) : this.scene.oppCardPoint(v.opp.hand.length, e.index).add(new THREE.Vector3(0, 0.08, 0));
          if (e.natural) ov.pop(e.mark.k === 'fold' ? '角が折れた' : '端が破れた', at, { color: '#efe3c4', size: 17 });
          else if (side === 'opp') ov.pop(e.mark.k === 'stain' ? 'ボリッ（油）' : 'ピシッ（折った）', at, { color: '#ffe08a', size: 20 });
          if (e.natural && side === 'me') this.coach.tip(GAME, 'wear', '引かれた札は傷む', '引かれた札は角が折れたり破れたりします。傷は<b>この試合が終わるまで残ります</b>。前の勝負の傷も手がかりに。');
          break;
        }
        case 'shuffle':
          this.sfx.shuffle();
          break;
        case 'raise':
          this.sfx.raise();
          if (e.player === me) this.stats.raises += 1;
          ov.banner('上乗せ！', `賭け金が${e.stake}枚になった`, true);
          if (e.player !== me) this.scene.mood('smug');
          break;
        case 'answer':
          ov.pop(e.accept ? '受けた' : '降りた', center, { color: e.accept ? '#efe3c4' : '#e8a29a', size: 26 });
          break;
        case 'timeout':
          ov.pop('時間切れ', center, { color: '#e8a29a', size: 28 });
          break;
        case 'gameEnd': {
          const r = e.result;
          const won = r.winner === me;
          if (won) this.stats.won += 1;
          this.sfx.coin(r.stake);
          if (won) this.sfx.win();
          else this.sfx.lose();
          const sub = r.reason === 'fold' ? (won ? '相手が降りた' : '降りた') : won ? '相手の手にジョーカーが残った' : 'あなたの手にジョーカーが残った';
          ov.banner(won ? `上がり！ ＋${r.stake}枚` : `ババ残り…… −${r.stake}枚`, sub, won);
          this.scene.mood(won ? 'sad' : 'happy', 2.2);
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
    this.coach.hide();
    $('#end-title').textContent = winner === 'draw' ? '引き分け' : winner === me ? 'あなたの勝ち' : `${this.opp.title}の勝ち`;
    $('#end-sub').textContent = `十円玉　あなた ${v.me.coins}枚 ／ ${this.opp.title} ${v.opp.coins}枚`;
    const s = this.stats;
    $('#end-stats').innerHTML = [`上がった回数：${s.won}`, `ジョーカーを引かせた：${s.passed}回`, `ジョーカーを引いた：${s.got}回`, `細工した：${s.decoys}回`, `上乗せ：${s.raises}回`].map((x) => `<li>${x}</li>`).join('');
    // 今日のジョーカー（試合中に付いた傷そのまま）
    const c = $<HTMLCanvasElement>('#end-joker');
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, c.width, c.height);
    const marks = v.lastResult?.jokerMarks ?? [];
    const put = (paint: (g: CanvasRenderingContext2D, w: number, h: number) => void, x: number, rot: number) => {
      const sub = document.createElement('canvas');
      sub.width = 128;
      sub.height = 179;
      paint(sub.getContext('2d')!, 128, 179);
      g.save();
      g.translate(x, 100);
      g.rotate(rot);
      g.shadowColor = 'rgba(0,0,0,0.4)';
      g.shadowBlur = 8;
      g.shadowOffsetY = 4;
      g.drawImage(sub, -64, -89);
      g.restore();
    };
    put(backPainter(marks), 110, -0.08);
    put(facePainter({ rank: 0, suit: -1, joker: true }, marks), 250, 0.08);
    g.fillStyle = '#5a4a33';
    g.font = '15px serif';
    g.textAlign = 'center';
    g.fillText('今日のジョーカー（裏と表）', 180, 210);
    $('#end').hidden = false;
    $('#actions').hidden = true;
    $('#tools').hidden = true;
  }

  // ───────── 案内 ─────────
  private updateCoach(v: TrumpView): void {
    const c = this.coach;
    const name = this.opp.title;
    const L = v.legal;
    const iHaveJoker = v.me.hand.some((h) => h.joker);
    const secs = v.timed ? `（あと${Math.ceil((v.phase === 'answer' ? v.phaseTicks : v.turnTicks) / v.tickRate)}秒）` : '';
    if (!$('#end').hidden || v.phase === 'matchEnd') {
      c.hide();
      return;
    }
    switch (v.phase) {
      case 'deal':
        c.set('info', `第${v.gameNo || 1}回 / 全${v.games}回`, '札を配っています');
        return;
      case 'gameEnd':
        c.set('info', `第${v.gameNo}回 / 全${v.games}回`, '次の勝負を配ります');
        return;
      case 'answer':
        if (L.answer) c.set('turn', '上乗せされた！', `受ける（賭け金${v.stake}枚で続ける）か、降りるか${secs}`, `降りると${v.stake - 1}枚払ってこの回は負け。右下のボタンで答えてください`);
        else c.set('wait', 'あなたが上乗せした', `${name}の返事を待っています${secs}`);
        return;
      case 'play':
        break;
    }
    if (v.toAct === v.seat) {
      if (v.opp.shuffling > 0) {
        c.set('wait', 'あなたの番', `${name}が札を混ぜています……`);
        return;
      }
      const hover = this.ui.myHover;
      const sub =
        hover !== null && v.opp.hand[hover]?.marks.some((m) => m.k === 'fold' && m.c === 0)
          ? 'その札は左上が折れている。ジョーカーかも？ それとも、おとり？'
          : 'ジョーカーは左上が折れている。裏をよく見て、ジョーカーを避けて引こう';
      c.set('turn', 'あなたの番', `${name}の札を1枚クリックして引く${secs}`, sub);
      this.coach.tip(GAME, 'firstDraw', 'ジョーカーの見分け方', '相手の札は裏しか見えません。<b>左上が折れている札がジョーカー</b>（のはず）。札にマウスを乗せると大きく見えます。');
      if (L.raise && v.gameNo >= 2) this.coach.tip(GAME, 'raise', '上乗せ', 'ジョーカーを持っていないときや、相手の札が読めているときは、右下の<b>上乗せ</b>で賭け金を増やせます。相手は受けるか降りるかを選びます。');
    } else {
      if (this.ui.tool === 'fold') c.set('turn', '細工：角を折る', '左の窓で、折りたい札の角をクリック', '窓に映っているのは、相手から見たあなたの手（裏）。やめるときは Esc');
      else if (this.ui.tool === 'stain') c.set('turn', '細工：せんべいの油', '左の窓で、シミを付けたい場所をクリック', '窓に映っているのは、相手から見たあなたの手（裏）。やめるときは Esc');
      else if (this.ui.tool === 'pop') c.set('turn', '細工：飛び出させる', '飛び出させる札をクリック（もう一度押すと戻す）', '1枚だけ出しておくと、相手はつい気になる');
      else if (iHaveJoker) c.set('wait', `${name}の番`, `${name}があなたの札を選んでいます`, 'ジョーカーを引かせたい！ 左下の「細工」で、ほかの札をジョーカーに似せよう（細工中は待ってくれます）');
      else c.set('wait', `${name}の番`, `${name}があなたの札を選んでいます`, 'このあいだ、待つだけでOK。左下の「細工」もできます');
      if (iHaveJoker) this.coach.tip(GAME, 'decoy', 'おとりを作ろう', 'ジョーカーを持っています。左下の<b>「角を折る」</b>を押してから、ほかの札の<b>左上の角</b>をクリック。ジョーカーそっくりになります。最後に<b>「混ぜる」</b>で並びを隠すのがコツ。', 14);
    }
  }

  // ───────── パネル（DOM） ─────────
  private updatePanels(v: TrumpView): void {
    const L = v.legal;
    const secs = Math.ceil(v.phaseTicks / v.tickRate);
    const key = [v.phase, v.toAct, L.draw, L.raise, L.answer, L.tools, L.shuffle, v.stake, v.me.folds, v.me.stains, v.me.popped, this.ui.tool, v.phase === 'answer' && v.timed ? secs : 0, v.matchWinner, v.gameNo].join('|');
    if (key === this.panelKey) return;
    this.panelKey = key;
    const actions = $('#actions');
    const tools = $('#tools');
    $('#round').textContent = v.gameNo ? `第${v.gameNo}回 / 全${v.games}回` : '';
    if (v.phase === 'matchEnd' || v.phase === 'deal' || v.phase === 'gameEnd') {
      actions.hidden = true;
      tools.hidden = true;
      return;
    }
    // 右下：賭け
    if (L.answer) {
      actions.hidden = false;
      actions.innerHTML = `<p class="panel-title">上乗せされた</p><div class="row two"><button class="raise" data-act="accept">受ける<small>賭け金${v.stake}枚で続ける（Y）</small></button><button class="no" data-act="decline">降りる<small>${v.stake - 1}枚払って負け（N）</small></button></div>`;
    } else if (v.phase === 'play' && v.toAct === v.seat && L.raise) {
      actions.hidden = false;
      actions.innerHTML = `<p class="panel-title">賭け（なくてもOK）</p><button class="raise wide" data-act="raise">上乗せする<small>賭け金 ${v.stake} → ${v.stake + 1}枚（R）</small></button>`;
    } else actions.hidden = true;
    // 左下：細工（相手が引く番だけ）
    if (L.tools && v.me.hand.length > 0) {
      tools.hidden = false;
      const on = (t: string) => (this.ui.tool === t ? 'on' : '');
      tools.innerHTML = `<p class="panel-title">細工（相手が引くあいだだけ）</p>
        <div class="row"><button class="${on('fold')}" data-tool="fold" ${v.me.folds ? '' : 'disabled'}>角を折る<small>あと${v.me.folds}回（1）</small></button><button class="${on('stain')}" data-tool="stain" ${v.me.stains ? '' : 'disabled'}>せんべいの油<small>あと${v.me.stains}回（2）</small></button></div>
        <div class="row"><button data-tool="shuffle" ${L.shuffle ? '' : 'disabled'}>混ぜる<small>並びを隠す（S）</small></button><button class="${on('pop')}" data-tool="pop">飛び出させる<small>1枚だけ出す（3）</small></button></div>`;
    } else {
      tools.hidden = true;
      if (this.ui.tool) this.ui.tool = null;
    }
  }
}
