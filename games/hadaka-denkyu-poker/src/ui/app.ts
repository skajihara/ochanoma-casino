// 画面全体のまとめ役。ホスト・コントローラ・描画・DOMをつなぐ。
// UIは HumanController が受け取るビューとイベントだけを見て動く。

import GUI from 'lil-gui';
import { DIFFICULTIES, type DifficultyId } from '@ochanoma/kit/difficulty';
import { mountStamps, openLobby, STAMPS, type LobbyResult } from '@ochanoma/kit/lobby';
import { asTransport, ClientSession, type Channel } from '@ochanoma/kit/net';
import { CpuController } from '../ai/cpu';
import { PERSONALITIES, type LineKey, type Personality } from '../ai/personalities';
import { cloneConfig, DEFAULT_CONFIG, type GameConfig } from '../core/config';
import { stepPendulum } from '../core/pendulum';
import { randomSeed } from '../core/rules';
import type { ActionInput, GameEvent, PlayerView } from '../core/types';
import { MatchHost } from '../match/host';
import { HumanController } from '../match/human';
import { RemoteController } from '../match/transport';
import { Sfx } from './audio';
import { bulbScreen, newFx, Renderer, type Fx, type Mood } from './renderer';

const CONFIG_KEY = 'hadaka-poker:config';

interface Stats {
  handsWon: number;
  bluffWins: number;
  exposedHands: number;
  sawOpp: number;
}

/** 自分の席（ローカルでも通信相手の画面でも同じ形） */
interface SeatPort {
  view: PlayerView | null;
  send(a: ActionInput): void;
  subscribe(fn: (v: PlayerView, ev: readonly GameEvent[]) => void): void;
}

interface Online {
  role: 'host' | 'guest';
  channel: Channel;
  oppAvatar: string;
  stamps: { remove(): void };
  session: ClientSession<PlayerView, GameEvent, ActionInput> | null;
}

/** 席1から見ると電球の向きが逆になる。画面はいつも「手前が自分」で描く */
const mirror = (v: PlayerView): PlayerView => ({ ...v, bulb: { angle: -v.bulb.angle, vel: -v.bulb.vel } });

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;

export class App {
  private renderer: Renderer;
  private sfx = new Sfx();
  private config: GameConfig = loadConfig();
  private host: MatchHost | null = null;
  private human: SeatPort | null = null;
  private online: Online | null = null;
  private bgTimer = 0;
  /** 通信相手の画面：届いたビューのあいだを電球の動きで埋める */
  private netBulb = { angle: 0, vel: 0, tick: -1 };
  private opp: Personality = PERSONALITIES[0];
  private difficulty: DifficultyId = loadDifficulty();
  private lastCpu: CpuController | null = null;
  private lastCpuKey = '';
  private fx: Fx = newFx();
  private stats: Stats = { handsWon: 0, bluffWins: 0, exposedHands: 0, sawOpp: 0 };
  private sawThisHand = false;
  private last = performance.now();
  private time = 0;
  private idleBulb = { angle: 0.45, vel: 0 };
  private lastTickSec = -1;
  private actionsKey = '';
  private gui: GUI | null = null;
  private endTimer = 0;

  constructor() {
    this.renderer = new Renderer($('#view'));
    this.layout();
    window.addEventListener('resize', () => this.layout());
    this.buildTitle();
    this.buildScribbleGrid();
    this.bindCommands();
    this.bindKeys();
    // 招待リンク（?room=コード）から来たら、すぐ受付を開く
    if (new URLSearchParams(location.search).get('room')) void this.startOnline();
    // 動作確認用：?debug で中身を触れるようにする
    if (location.search.includes('debug')) (window as unknown as { __poker: unknown }).__poker = this;
    requestAnimationFrame((t) => this.frame(t));
  }

  private layout(): void {
    const stage = $('#stage');
    const scale = stage.clientWidth / 1280;
    $('#ui').style.transform = `scale(${scale})`;
    this.renderer.resize();
  }

  // ───────── 画面の組み立て ─────────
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
        /* 保存できなくても遊べる */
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

  private buildScribbleGrid(): void {
    const grid = $('#scribble-grid');
    for (let n = 1; n <= 13; n++) {
      const b = document.createElement('button');
      b.textContent = String(n);
      b.dataset.scribble = String(n);
      grid.appendChild(b);
    }
    $('#scribble').addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest('button');
      if (!t || !t.dataset.scribble || !this.human) return;
      const v = t.dataset.scribble === 'skip' ? null : Number(t.dataset.scribble);
      this.human.send({ type: 'scribble', value: v });
    });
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
        case 'tune':
          this.toggleGui();
          break;
        case 'leave':
          this.toTitle();
          break;
        case 'online':
          void this.startOnline();
          break;
        case 'rematch':
          if (this.online) this.onlineRematch();
          else this.startMatch(this.opp);
          break;
        case 'to-title':
          this.toTitle();
          break;
      }
    });
    $('#actions').addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
      if (!t || t.disabled || !this.human) return;
      this.sfx.unlock();
      if (t.dataset.bet) this.human.send({ type: 'bet', kind: t.dataset.bet as 'check' });
      if (t.dataset.flick) this.human.send({ type: 'flick', power: Number(t.dataset.flick) as 1 | 2 | 3 });
    });
  }

  private bindKeys(): void {
    window.addEventListener('keydown', (e) => {
      const v = this.human?.view;
      if (!v || !this.human) return;
      const L = v.legal;
      const k = e.key.toLowerCase();
      if (v.phase === 'scribble' && k === 'escape' && L.scribble) this.human.send({ type: 'scribble', value: null });
      if (v.phase !== 'betting' || v.toAct !== v.seat) return;
      if (k === 'c') this.human.send({ type: 'bet', kind: L.check ? 'check' : 'call' });
      if (k === 'b' && (L.bet || L.raise)) this.human.send({ type: 'bet', kind: L.bet ? 'bet' : 'raise' });
      if (k === 'f' && L.fold) this.human.send({ type: 'bet', kind: 'fold' });
      if (['1', '2', '3'].includes(k) && L.flick) this.human.send({ type: 'flick', power: Number(k) as 1 | 2 | 3 });
    });
  }

  private toggleGui(): void {
    if (this.gui) {
      this.gui.destroy();
      this.gui = null;
      return;
    }
    const gui = new GUI({ title: '調整（次の局から反映される項目もあります）' });
    const c = this.config;
    const save = () => {
      try { localStorage.setItem(CONFIG_KEY, JSON.stringify(c)); } catch { /* 保存できなくても遊べる */ }
    };
    const g1 = gui.addFolder('電球（振り子）');
    g1.add(c.pendulum, 'omega', 1, 5, 0.05).name('揺れの速さ').onChange(save);
    g1.add(c.pendulum, 'damping', 0, 1, 0.01).name('揺れの収まりやすさ').onChange(save);
    g1.add(c.pendulum.flick, '0', 0.2, 3, 0.05).name('弾く強さ：弱').onChange(save);
    g1.add(c.pendulum.flick, '1', 0.2, 3, 0.05).name('弾く強さ：中').onChange(save);
    g1.add(c.pendulum.flick, '2', 0.2, 3, 0.05).name('弾く強さ：強').onChange(save);
    g1.add(c.pendulum, 'exposeStart', 0.05, 0.9, 0.01).name('透け始める角度').onChange(save);
    g1.add(c.pendulum, 'exposeFull', 0.1, 1.1, 0.01).name('完全に透ける角度').onChange(save);
    g1.add(c.pendulum, 'draftPerSec', 0, 1, 0.01).name('すきま風の頻度').onChange(save);
    g1.add(c.pendulum, 'draftImpulse', 0, 1.5, 0.05).name('すきま風の強さ').onChange(save);
    const g2 = gui.addFolder('勝負');
    g2.add(c, 'turnSeconds', 3, 30, 1).name('手番の時間（秒）').onChange(save);
    g2.add(c, 'scribbleSeconds', 3, 20, 1).name('落書きの時間（秒）').onChange(save);
    g2.add(c, 'inkPerMatch', 0, 10, 1).name('インク（回）').onChange(save);
    g2.add(c, 'blackoutChance', 0, 1, 0.01).name('電球が切れる確率').onChange(save);
    g2.add(c, 'startingChips', 5, 100, 1).name('十円玉の初期枚数').onChange(save);
    g2.add(c, 'betSize', 1, 10, 1).name('ベット額').onChange(save);
    g2.add(c, 'maxHands', 5, 60, 1).name('局数').onChange(save);
    gui.add({ reset: () => { try { localStorage.removeItem(CONFIG_KEY); } catch { /* noop */ } Object.assign(c, cloneConfig(DEFAULT_CONFIG)); gui.controllersRecursive().forEach((x) => x.updateDisplay()); } }, 'reset').name('初期値に戻す');
    this.gui = gui;
  }

  // ───────── 試合 ─────────
  private startMatch(p: Personality): void {
    this.sfx.unlock();
    this.host?.dispose();
    this.opp = p;
    this.fx = newFx();
    this.stats = { handsWon: 0, bluffWins: 0, exposedHands: 0, sawOpp: 0 };
    const seed = randomSeed();
    const human = new HumanController(0);
    const cpu = new CpuController(1, p, seed ^ 0x5bd1e995, this.difficulty);
    // 同じ相手・同じ強さで続けて遊ぶと、前の試合で覚えた癖を引き継ぐ
    const key = `${p.id}:${this.difficulty}`;
    if (this.lastCpu && this.lastCpuKey === key) cpu.inherit(this.lastCpu);
    this.lastCpu = cpu;
    this.lastCpuKey = key;
    cpu.onSpeak = (text, key) => this.onCpuSpeak(text, key);
    human.subscribe((v, ev) => this.onUpdate(v, ev));
    // 調整パネルの変更をその場で反映させるため、設定オブジェクトはそのまま渡す
    this.host = new MatchHost({ config: this.config, seed }, [human, cpu]);
    this.human = human;
    $('#title').hidden = true;
    $('#end').hidden = true;
    $('#topbar').hidden = false;
    this.actionsKey = '';
  }

  // ───────── 通信対戦 ─────────
  private async startOnline(): Promise<void> {
    this.sfx.unlock();
    const r = await openLobby({
      game: 'poker',
      title: '裸電球ポーカー',
      avatars: PERSONALITIES.map((p) => ({ id: p.id, label: p.title })),
    });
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
      oppAvatar: r.oppAvatar,
      stamps: mountStamps($('#ui'), (id) => {
        ch.send({ kind: 'chat', id });
        this.pop(STAMPS[id], 430, 560, '#e9a64a', 24);
      }, { left: '318px', bottom: '14px', width: '236px', transform: 'none', justifyContent: 'flex-start' }),
      session: null,
    };
    ch.onMessage((m) => {
      if (m.kind === 'chat') {
        this.fx.speech = { text: STAMPS[m.id] ?? '', born: this.time };
        this.sfx.knock();
      }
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
      $('#scribble').hidden = true;
      this.online.stamps.remove();
      this.online = null;
    });
    if (r.role === 'host') this.startHostedMatch();
    else {
      $('#title').hidden = true;
      this.pop('部屋を作った人が配ります……', 640, 330, '#efe3c4', 24);
    }
  }

  private resetMatchUi(): void {
    clearTimeout(this.endTimer);
    this.fx = newFx();
    this.stats = { handsWon: 0, bluffWins: 0, exposedHands: 0, sawOpp: 0 };
    $('#title').hidden = true;
    $('#end').hidden = true;
    $('#topbar').hidden = false;
    $<HTMLButtonElement>('[data-cmd="rematch"]').hidden = false;
    this.actionsKey = '';
  }

  /** 部屋を作った側のタブが裏に回っても、相手のために勝負を進め続ける */
  private keepHostAlive(): void {
    if (this.bgTimer) return;
    let last = performance.now();
    this.bgTimer = window.setInterval(() => {
      const now = performance.now();
      const dt = Math.min(2, (now - last) / 1000);
      last = now;
      if (!document.hidden || !this.host || !this.online) return;
      // 裏のタブはタイマーが間引かれるので、遅れた分をまとめて進める
      for (let left = dt; left > 0; left -= 0.15) this.host.advance(Math.min(0.15, left));
    }, 100);
  }

  private startHostedMatch(): void {
    this.keepHostAlive();
    const on = this.online!;
    this.host?.dispose();
    this.resetMatchUi();
    const seed = randomSeed();
    const human = new HumanController(0);
    const remote = new RemoteController(1, asTransport<PlayerView, GameEvent, ActionInput>(on.channel), 2);
    human.subscribe((v, ev) => this.onUpdate(v, ev));
    on.channel.send({ kind: 'start', setup: {} });
    this.host = new MatchHost({ config: cloneConfig(this.config), seed }, [human, remote]);
    this.human = human;
  }

  private startGuestMatch(): void {
    const on = this.online!;
    on.session?.dispose();
    this.resetMatchUi();
    const session = new ClientSession<PlayerView, GameEvent, ActionInput>(1, on.channel, mirror);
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

  private toTitle(): void {
    this.leaveOnline();
    $<HTMLButtonElement>('[data-cmd="rematch"]').hidden = false;
    this.host?.dispose();
    this.host = null;
    this.human = null;
    clearTimeout(this.endTimer);
    $('#title').hidden = false;
    $('#end').hidden = true;
    $('#topbar').hidden = true;
    $('#actions').hidden = true;
    $('#scribble').hidden = true;
  }

  private onCpuSpeak(text: string, key: LineKey): void {
    this.fx.speech = { text, born: this.time };
    const moods: Partial<Record<LineKey, Mood>> = {
      sawYou: 'smug', bluffWin: 'smug', win: 'smug', matchWin: 'smug', markerSeen: 'smug',
      gotSeen: 'shock', lose: 'angry', matchLose: 'angry', blackout: 'sweat', caught: 'shock', bigPot: 'sweat',
    };
    const m = moods[key];
    if (m) {
      this.fx.oppMood = m;
      this.fx.oppMoodUntil = this.time + 2.5;
    }
  }

  private onUpdate(v: PlayerView, events: readonly GameEvent[]): void {
    const t = this.time;
    const me = v.seat;
    if (v.opp.exposure >= 0.5 && v.opp.glyphs.length && !this.sawThisHand) {
      this.sawThisHand = true;
      this.stats.sawOpp += 1;
    }
    for (const e of events) {
      switch (e.type) {
        case 'handStart':
          this.fx.handBorn = t;
          this.sawThisHand = false;
          this.sfx.card();
          break;
        case 'flick': {
          this.sfx.flick(e.power);
          const b = bulbScreen(v.bulb.angle);
          this.pop(['ピン', 'ピィン', 'ビィィン'][e.power - 1], b.x + 50, b.y, e.player === me ? '#e9a64a' : '#8fb3c9', 24 + e.power * 6);
          break;
        }
        case 'bet': {
          if (e.amount > 0) this.sfx.chip(e.amount);
          else this.sfx.knock();
          const label = { check: 'チェック', bet: `ベット ${e.amount}枚`, call: `コール ${e.amount}枚`, raise: `レイズ ${e.amount}枚`, fold: '降りる' }[e.kind];
          const text = e.auto ? `時間切れ：${label}` : label;
          if (e.player === me) this.pop(text, 460, 600, '#e9a64a', 26);
          else this.pop(text, 470, 260, '#8fb3c9', 26);
          break;
        }
        case 'scribbled':
          if (e.wrote) {
            this.sfx.marker();
            if (e.player !== me) this.pop('キュキュッ（何か書いた）', 640, 330, '#8fb3c9', 22);
          }
          break;
        case 'blackout':
          this.sfx.blackout();
          this.fx.shakeUntil = t + 0.25;
          this.fx.darkAt = t;
          this.fx.darkSeconds = this.config.blackoutSeconds;
          break;
        case 'relight':
          this.fx.relightAt = t;
          this.sfx.relight();
          break;
        case 'handEnd': {
          const r = e.result;
          if (v.me.peakExposure >= 0.5) this.stats.exposedHands += 1;
          if (r.winner === me) {
            this.stats.handsWon += 1;
            if (r.outcome === 'fold' && r.cards[me] < r.cards[me === 0 ? 1 : 0]) this.stats.bluffWins += 1;
            this.sfx.win();
          } else if (r.winner !== null) this.sfx.lose();
          break;
        }
        case 'matchEnd':
          this.endTimer = window.setTimeout(() => this.showEnd(e.winner), 1600);
          break;
      }
    }
    this.syncControls(v);
  }

  private pop(text: string, x: number, y: number, color: string, size: number): void {
    this.fx.popups.push({ text, x, y, born: this.time, color, size });
  }

  private showEnd(winner: 0 | 1 | null | 'draw'): void {
    const v = this.human?.view;
    if (!v) return;
    $('#end-title').textContent = winner === v.seat ? 'あなたの勝ち' : winner === 'draw' ? '引き分け' : 'あなたの負け';
    const dn = DIFFICULTIES.find((d) => d.id === this.difficulty)!.name;
    $('#end-sub').textContent = `${this.online ? this.opp.name : this.opp.title}（${this.online ? '通信対戦' : dn}）　十円玉　あなた ${v.me.chips}枚 ／ ${this.opp.title} ${v.opp.chips}枚`;
    const s = this.stats;
    $('#end-stats').innerHTML = [
      `勝った局　${s.handsWon}`,
      `ハッタリ成功　${s.bluffWins}`,
      `相手の札が読めた局　${s.sawOpp}`,
      `自分の札が透けた局　${s.exposedHands}`,
    ].map((x) => `<li>${x}</li>`).join('');
    $('#end').hidden = false;
    $('#actions').hidden = true;
  }

  // ───────── 操作ボタン ─────────
  private syncControls(v: PlayerView): void {
    const scribble = $('#scribble');
    const actions = $('#actions');
    if (v.phase === 'scribble' && v.legal.scribble) {
      scribble.hidden = false;
      actions.hidden = true;
      $('#ink-left').textContent = String(v.me.ink);
      scribble.querySelectorAll<HTMLButtonElement>('#scribble-grid button').forEach((b) => {
        b.classList.toggle('mine', Number(b.dataset.scribble) === v.me.card);
        b.disabled = Number(b.dataset.scribble) === v.me.card;
      });
      return;
    }
    scribble.hidden = true;
    if (v.phase === 'matchEnd') {
      actions.hidden = true;
      return;
    }
    actions.hidden = false;
    const L = v.legal;
    const myTurn = v.phase === 'betting' && v.toAct === v.seat;
    const key = myTurn
      ? `t:${L.check}${L.bet}${L.call}${L.raise}${L.fold}${L.flick}:${L.toCall}:${L.raiseAmount}:${v.dark}`
      : `w:${v.phase}:${v.phase === 'scribble' ? v.me.scribbleDone : ''}`;
    if (key === this.actionsKey) return;
    this.actionsKey = key;
    if (!myTurn) {
      const msg =
        v.phase === 'betting' ? `${this.opp.title}が考えています` :
        v.phase === 'scribble' ? `${this.opp.title}が札に何か書くか迷っています` :
        v.phase === 'deal' ? '札を配っています' : '';
      actions.innerHTML = msg ? `<div class="wait">${msg}</div>` : '';
      return;
    }
    const first = L.check
      ? `<button data-bet="check">チェック</button>`
      : `<button data-bet="call">コール${L.toCall}枚</button>`;
    const second = L.toCall === 0
      ? `<button class="bet" data-bet="bet" ${L.bet ? '' : 'disabled'}>ベット${L.raiseAmount}枚</button>`
      : `<button class="bet" data-bet="raise" ${L.raise ? '' : 'disabled'}>レイズ+${L.raiseAmount}枚</button>`;
    const third = `<button class="fold" data-bet="fold" ${L.fold ? '' : 'disabled'}>降りる</button>`;
    const fl = (n: number, label: string) => `<button class="flick" data-flick="${n}" ${L.flick ? '' : 'disabled'}>${label}</button>`;
    actions.innerHTML = `
      <div class="flick-row"><span>電球を弾く</span>${fl(1, '弱')}${fl(2, '中')}${fl(3, '強')}</div>
      <div class="row">${first}${second}${third}</div>`;
  }

  // ───────── ループ ─────────
  private frame(now: number): void {
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.time += dt;
    this.host?.advance(dt);
    let v = this.human?.view;
    if (v && !this.host && this.online) {
      // 入った側：届いたビューの間は、手元で電球を動かしてなめらかに見せる
      const nb = this.netBulb;
      if (nb.tick !== v.tick) Object.assign(nb, v.bulb, { tick: v.tick });
      else stepPendulum(nb, v.pendulum, dt);
      v = { ...v, bulb: { angle: nb.angle, vel: nb.vel } };
    }
    if (v && (this.host || this.online)) {
      this.fx.trail.push(v.bulb.angle);
      if (this.fx.trail.length > 50) this.fx.trail.shift();
      this.sfx.setHum(v.dark ? 0 : 1);
      if (v.phase === 'betting' && v.toAct === v.seat) {
        const sec = Math.ceil(v.turnTicks / v.tickRate);
        if (sec <= 3 && sec !== this.lastTickSec) this.sfx.tick();
        this.lastTickSec = sec;
      }
      this.renderer.draw(v, this.fx, this.time, this.opp);
    } else {
      // タイトル画面：電球がゆっくり揺れている
      stepPendulum(this.idleBulb, { ...DEFAULT_CONFIG.pendulum, damping: 0 }, dt);
      this.sfx.setHum(0.6);
      this.renderer.drawIdle(this.time, this.idleBulb.angle * 0.8);
    }
    requestAnimationFrame((t) => this.frame(t));
  }
}

function loadConfig(): GameConfig {
  const base = cloneConfig(DEFAULT_CONFIG);
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (!raw) return base;
    const saved = JSON.parse(raw) as Partial<GameConfig>;
    return { ...base, ...saved, pendulum: { ...base.pendulum, ...(saved.pendulum ?? {}) } };
  } catch {
    return base;
  }
}

function loadDifficulty(): DifficultyId {
  try {
    const d = localStorage.getItem('ochanoma:difficulty');
    if (d === 'easy' || d === 'normal' || d === 'hard') return d;
  } catch {
    /* noop */
  }
  return 'normal';
}
