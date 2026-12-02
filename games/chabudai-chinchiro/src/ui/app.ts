// 画面全体のまとめ役。UIは HumanController が受け取るビューとイベントだけを見て動く。

import GUI from 'lil-gui';
import { DIFFICULTIES, type DifficultyId } from '@ochanoma/kit/difficulty';
import { Coach, introSeen, showIntro } from '@ochanoma/kit/guide';
import { CHINCHIRO_SLIDES } from './intro';
import { mountStamps, openLobby, STAMPS, type LobbyResult } from '@ochanoma/kit/lobby';
import { asTransport, ClientSession, type Channel } from '@ochanoma/kit/net';
import { RemoteController } from '@ochanoma/kit/transport';
import { ChinchiroCpu } from '../ai/cpu';
import { CHINCHIRO_CPUS, type ChinchiroPersonality, type LineKey } from '../ai/personalities';
import { cloneConfig, DEFAULT_CONFIG, STAGES, type ChinchiroConfig, type StageKind, type VesselKind } from '../core/config';
import { HumanController, MatchHost } from '../core/module';
import { sideOf, stanceMultipliers } from '../core/rules';
import type { PropKind } from '../core/physics';
import type { ActionInput, ChinchiroView, GameEvent, Seat, Stance, VisitorKind } from '../core/types';
import { yakuLabel, type Yaku } from '../core/yaku';
import { Sfx } from './audio';
import { Scene3D } from './scene';
import type { Mood } from './textures';

const CONFIG_KEY = 'chabudai-chinchiro:config';
const GAME = 'chinchiro';
const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const VESSEL_HINT: Record<VesselKind, string> = {
  chawan: '返される時間が短い／外に出やすい',
  donburi: 'ほどほど',
  nabe: '外に出ない／返される時間が長い',
};
const RETURN_STANCES = [
  ['持ち上げる', '両手で押さえられると弱い'],
  ['傾ける', '肘で押さえられると弱い'],
  ['膝で蹴り上げる', '顔面で覆われると弱い'],
];
const PRESS_STANCES = [
  ['両手で押さえる', '持ち上げに強い'],
  ['肘で押さえる', '傾けに強い'],
  ['顔面で覆いかぶさる', '膝蹴りに強い。みかんに注意'],
];

/** 自分の席（ローカルでも通信相手の画面でも同じ形） */
interface SeatPort {
  view: ChinchiroView | null;
  send(a: ActionInput): void;
  subscribe(fn: (v: ChinchiroView, ev: readonly GameEvent[]) => void): void;
}

interface Online {
  role: 'host' | 'guest';
  channel: Channel;
  stamps: { remove(): void };
  session: ClientSession<ChinchiroView, GameEvent, ActionInput> | null;
}

interface Stats {
  flipsWon: number;
  pressWon: number;
  okan: number;
  best: Yaku | null;
  roundsWon: number;
}

export class App {
  private scene: Scene3D;
  private coach: Coach;
  private sfx = new Sfx();
  private config: ChinchiroConfig = loadConfig();
  private host: MatchHost | null = null;
  private human: SeatPort | null = null;
  private online: Online | null = null;
  private bgTimer = 0;
  private opp: ChinchiroPersonality = CHINCHIRO_CPUS[1];
  private stage: StageKind = 'kotatsu';
  private difficulty: DifficultyId = loadDifficulty();
  private lastCpu: ChinchiroCpu | null = null;
  private lastCpuKey = '';
  private vessel: VesselKind = 'donburi';
  private time = 0;
  private last = performance.now();
  private actionsKey = '';
  private actionsEmpty = true;
  private struggleKey = '';
  private speechUntil = 0;
  private yakuUntil = 0;
  private moodUntil = 0;
  private gui: GUI | null = null;
  private stats: Stats = { flipsWon: 0, pressWon: 0, okan: 0, best: null, roundsWon: 0 };
  private struggleResultUntil = 0;
  private lastTickSec = -1;

  constructor() {
    this.scene = new Scene3D($('#three'));
    this.coach = new Coach($('#stage'));
    this.scene.setVessels(this.config.vessels);
    this.scene.setOpponent(this.opp.id);
    this.layout();
    window.addEventListener('resize', () => this.layout());
    this.buildTitle();
    // 招待リンク（?room=コード）から来たら、すぐ受付を開く
    if (new URLSearchParams(location.search).get('room')) void this.startOnline();
    // 動作確認用：?debug で中身を触れるようにする
    if (location.search.includes('debug')) (window as unknown as { __chin: unknown }).__chin = this;
    this.bindCommands();
    this.bindKeys();
    requestAnimationFrame((t) => this.frame(t));
  }

  private layout(): void {
    const scale = $('#stage').clientWidth / 1280;
    $('#ui').style.transform = `scale(${scale})`;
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
        /* 保存できなくても遊べる */
      }
      this.buildTitle();
    };
    const opps = $('#opponents');
    opps.innerHTML = CHINCHIRO_CPUS.map(
      (p, i) => `<button data-opp="${i}" class="${p.id === this.opp.id ? 'on' : ''}"><b>${p.title}</b><small>${p.blurb}</small></button>`,
    ).join('');
    const stages = $('#stages');
    stages.innerHTML = (Object.keys(STAGES) as StageKind[])
      .map((k) => `<button data-stage="${k}" class="${k === this.stage ? 'on' : ''}"><b>${STAGES[k].name}</b><small>${STAGES[k].blurb}</small></button>`)
      .join('');
    opps.onclick = (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b) return;
      this.opp = CHINCHIRO_CPUS[Number(b.dataset.opp)];
      this.scene.setOpponent(this.opp.id);
      this.buildTitle();
    };
    stages.onclick = (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b) return;
      this.stage = b.dataset.stage as StageKind;
      this.buildTitle();
    };
  }

  private bindCommands(): void {
    document.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest('[data-cmd]') as HTMLElement | null;
      if (!t) return;
      this.sfx.unlock();
      switch (t.dataset.cmd) {
        case 'start':
          void this.firstStart();
          break;
        case 'rematch':
          if (this.online) this.onlineRematch();
          else this.startMatch();
          break;
        case 'online':
          void this.startOnline();
          break;
        case 'howto':
          void showIntro(GAME, CHINCHIRO_SLIDES, { last: '閉じる' });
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
        case 'tune':
          this.toggleGui();
          break;
        case 'leave':
        case 'to-title':
          this.toTitle();
          break;
      }
    });
    $('#actions').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
      if (!b || b.disabled || !this.human) return;
      this.sfx.unlock();
      if (b.dataset.stake) this.human.send({ type: 'stake', amount: Number(b.dataset.stake) });
      if (b.dataset.vessel) {
        this.vessel = b.dataset.vessel as VesselKind;
        this.actionsKey = '';
      }
      if (b.dataset.act === 'throw') this.human.send({ type: 'throw', vessel: this.vessel });
      if (b.dataset.act === 'flip') this.human.send({ type: 'flip' });
    });
    $('#struggle').addEventListener('pointerdown', (e) => {
      const b = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
      if (!b || b.disabled || !this.human) return;
      if (b.dataset.stance) this.human.send({ type: 'stance', stance: Number(b.dataset.stance) as Stance });
      if (b.dataset.act === 'mash') this.mash();
    });
  }

  private mash(): void {
    if (!this.human?.view?.legal.mash) return;
    this.human.send({ type: 'mash' });
    this.sfx.mash();
  }

  private bindKeys(): void {
    window.addEventListener('keydown', (e) => {
      const v = this.human?.view;
      if (!v || !this.human) return;
      const k = e.key.toLowerCase();
      const L = v.legal;
      if (k === ' ' || k === 'spacebar') {
        e.preventDefault();
        if (e.repeat) return;
        if (L.mash) this.mash();
        else if (L.throw) this.human.send({ type: 'throw', vessel: this.vessel });
      }
      if (k === 'f' && (L.flip || L.okan)) this.human.send({ type: 'flip' });
      const vk = ({ q: 'chawan', w: 'donburi', e: 'nabe' } as Record<string, VesselKind>)[k];
      if (vk && L.throw) {
        this.vessel = vk;
        this.actionsKey = '';
      }
      if (['1', '2', '3'].includes(k)) {
        const n = Number(k) - 1;
        if (L.stance) this.human.send({ type: 'stance', stance: n as Stance });
        else if (L.stake) this.human.send({ type: 'stake', amount: v.stakes[n] });
      }
    });
  }

  private toggleGui(): void {
    if (this.gui) {
      this.gui.destroy();
      this.gui = null;
      return;
    }
    const c = this.config;
    const save = () => {
      try {
        localStorage.setItem(CONFIG_KEY, JSON.stringify(c));
      } catch {
        /* 保存できなくても遊べる */
      }
    };
    const gui = new GUI({ title: '調整（次の試合から反映される項目もあります）' });
    const g1 = gui.addFolder('器');
    for (const k of ['chawan', 'donburi', 'nabe'] as VesselKind[]) {
      g1.add(c.vessels[k], 'flipWindow', 0.2, 4, 0.1).name(`${c.vessels[k].name}：返せる時間`).onChange(save);
    }
    const g2 = gui.addFolder('勝負');
    g2.add(c, 'rounds', 2, 30, 1).name('局数').onChange(save);
    g2.add(c, 'startingCoins', 5, 100, 1).name('十円玉の初期枚数').onChange(save);
    g2.add(c, 'flipsPerMatch', 0, 10, 1).name('返せる回数').onChange(save);
    g2.add(c, 'okanFine', 0, 10, 1).name('おかんの没収額').onChange(save);
    g2.add(c, 'eventChance', 0, 1, 0.05).name('来客の起きやすさ').onChange(save);
    const g3 = gui.addFolder('押さえ込み');
    g3.add(c, 'stanceSeconds', 0.4, 3, 0.1).name('型を出す時間').onChange(save);
    g3.add(c, 'mashSeconds', 0.5, 4, 0.1).name('連打の時間').onChange(save);
    g3.add(c, 'flipWinRatio', 0.5, 0.8, 0.01).name('返し成功の境目').onChange(save);
    g3.add(c, 'readWin', 1, 3, 0.05).name('型を読み勝ったときの力').onChange(save);
    g3.add(c, 'readLose', 0.2, 1, 0.05).name('型を読まれたときの力').onChange(save);
    g2.add(c, 'cleanupFee', 0, 5, 1).name('片付け代').onChange(save);
    g3.add(c, 'flipFailRatio', 0.2, 0.5, 0.01).name('返し失敗の境目').onChange(save);
    const g4 = gui.addFolder('物理');
    g4.add(c, 'gravity', 10, 80, 1).name('重力').onChange(save);
    gui.add({ reset: () => { try { localStorage.removeItem(CONFIG_KEY); } catch { /* noop */ } Object.assign(c, cloneConfig(DEFAULT_CONFIG)); gui.controllersRecursive().forEach((x) => x.updateDisplay()); } }, 'reset').name('初期値に戻す');
    this.gui = gui;
  }

  /** 初めてなら図解を見せてから始める */
  private async firstStart(): Promise<void> {
    this.sfx.unlock();
    if (!introSeen(GAME)) {
      $('#title').hidden = true;
      await showIntro(GAME, CHINCHIRO_SLIDES, { last: `${this.opp.title}と勝負する` });
    }
    this.startMatch();
  }

  private startMatch(): void {
    this.sfx.unlock();
    this.leaveOnline();
    this.host?.dispose();
    this.stats = { flipsWon: 0, pressWon: 0, okan: 0, best: null, roundsWon: 0 };
    const seed = (Math.random() * 2 ** 31) | 0;
    const human = new HumanController(0);
    const cpu = new ChinchiroCpu(1, this.opp, seed ^ 0x2545f491, this.difficulty);
    // 同じ相手・同じ強さで続けて遊ぶと、前の試合で覚えた癖を引き継ぐ
    const key = `${this.opp.id}:${this.difficulty}`;
    if (this.lastCpu && this.lastCpuKey === key) cpu.inherit(this.lastCpu);
    this.lastCpu = cpu;
    this.lastCpuKey = key;
    cpu.onSpeak = (text, key) => this.speak(text, key);
    human.subscribe((v, ev) => this.onUpdate(v, ev));
    // CPU戦は持ち時間なし（賭け金・振る・型はじっくり選べる。連打だけは勝負なので時間あり）
    this.host = new MatchHost({ config: { ...cloneConfig(this.config), stage: this.stage, timed: false }, seed }, [human, cpu]);
    this.human = human;
    this.scene.setOpponent(this.opp.id);
    this.scene.setSeat(0);
    this.scene.resetTable();
    $('#title').hidden = true;
    $('#end').hidden = true;
    $('#topbar').hidden = false;
    $('#hud').hidden = false;
    this.actionsKey = '';
  }

  // ───────── 通信対戦 ─────────
  private async startOnline(): Promise<void> {
    this.sfx.unlock();
    const r = await openLobby({
      game: 'chinchiro',
      title: `ちゃぶ台返しチンチロ（献立：${STAGES[this.stage].name}。部屋を作った人の献立で遊びます）`,
      avatars: CHINCHIRO_CPUS.map((p) => ({ id: p.id, label: p.title })),
    });
    if (r) this.beginOnline(r);
  }

  private beginOnline(r: LobbyResult): void {
    this.leaveOnline();
    const persona = CHINCHIRO_CPUS.find((p) => p.id === r.oppAvatar) ?? CHINCHIRO_CPUS[0];
    this.opp = { ...persona, title: '友だち', name: persona.title };
    this.scene.setOpponent(persona.id);
    const ch = r.channel;
    this.online = {
      role: r.role,
      channel: ch,
      stamps: mountStamps($('#ui'), (id) => {
        ch.send({ kind: 'chat', id });
        this.notice(`あなた「${STAMPS[id]}」`);
      }, { left: '24px', bottom: '112px', width: '420px', transform: 'none', justifyContent: 'flex-start' }),
      session: null,
    };
    ch.onMessage((m) => {
      if (m.kind === 'chat') this.speak(STAMPS[m.id] ?? '', 'greet');
      if (m.kind === 'rematch' && this.online?.role === 'host') this.startHostedMatch();
      if (m.kind === 'start' && this.online?.role === 'guest') this.startGuestMatch((m.setup as { stage: StageKind }).stage);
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
      for (const id of ['#actions', '#struggle']) $(id).hidden = true;
      this.online.stamps.remove();
      this.online = null;
    });
    if (r.role === 'host') this.startHostedMatch();
    else {
      $('#title').hidden = true;
      this.notice('部屋を作った人が卓を用意しています……');
    }
  }

  private resetMatchUi(seat: Seat): void {
    this.stats = { flipsWon: 0, pressWon: 0, okan: 0, best: null, roundsWon: 0 };
    this.scene.setSeat(seat);
    this.scene.smooth = seat === 1;
    this.scene.resetTable();
    $('#title').hidden = true;
    $('#end').hidden = true;
    $('#topbar').hidden = false;
    $('#hud').hidden = false;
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
    this.resetMatchUi(0);
    const seed = (Math.random() * 2 ** 31) | 0;
    const human = new HumanController(0);
    const remote = new RemoteController<ChinchiroView, GameEvent, ActionInput>(1, asTransport<ChinchiroView, GameEvent, ActionInput>(on.channel), 2);
    human.subscribe((v, ev) => this.onUpdate(v, ev));
    on.channel.send({ kind: 'start', setup: { stage: this.stage } });
    this.host = new MatchHost({ config: { ...cloneConfig(this.config), stage: this.stage, timed: true }, seed }, [human, remote]);
    this.human = human;
  }

  private startGuestMatch(stage: StageKind): void {
    const on = this.online!;
    on.session?.dispose();
    this.resetMatchUi(1);
    this.notice(`献立：${STAGES[stage]?.name ?? ''}`);
    const session = new ClientSession<ChinchiroView, GameEvent, ActionInput>(1, on.channel);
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
      $('#end-sub').textContent = '相手の画面で卓を用意するのを待っています……';
    }
  }

  private leaveOnline(): void {
    if (!this.online) return;
    const on = this.online;
    this.online = null;
    on.session?.dispose();
    on.stamps.remove();
    on.channel.close('leave');
    this.scene.smooth = false;
  }

  private toTitle(): void {
    this.leaveOnline();
    $<HTMLButtonElement>('[data-cmd="rematch"]').hidden = false;
    this.opp = CHINCHIRO_CPUS.find((p) => p.id === this.opp.id) ?? this.opp;
    this.scene.setOpponent(this.opp.id);
    this.host?.dispose();
    this.host = null;
    this.human = null;
    for (const id of ['#hud', '#actions', '#struggle', '#yaku', '#speech', '#end', '#topbar']) $(id).hidden = true;
    $('#title').hidden = false;
    this.scene.resetTable();
  }

  // ───────── 演出 ─────────
  private speak(text: string, key: LineKey): void {
    const sp = $('#speech');
    sp.textContent = text;
    sp.hidden = false;
    this.speechUntil = this.time + 3;
    const moods: Partial<Record<LineKey, Mood>> = {
      good: 'smug', win: 'smug', flipWin: 'smug', pressWin: 'smug', okanOpp: 'smug', matchWin: 'smug',
      bad: 'sweat', lose: 'sweat', gikkuri: 'sweat', okanSelf: 'sweat', matchLose: 'sweat', mikanFace: 'sweat',
      flip: 'angry', gotFlipped: 'angry', kabedon: 'angry',
    };
    if (moods[key]) this.mood(moods[key]!);
  }

  private mood(m: Mood): void {
    this.scene.setMood(m);
    this.moodUntil = this.time + 2.5;
  }

  private notice(text: string): void {
    const box = $('#notice');
    const p = document.createElement('p');
    p.textContent = text;
    box.appendChild(p);
    while (box.children.length > 3) box.firstElementChild!.remove();
    setTimeout(() => p.remove(), 3300);
  }

  private showYaku(text: string, sub: string, bad: boolean, seconds = 1.8): void {
    const y = $('#yaku');
    y.innerHTML = `<div class="big ${bad ? 'bad' : ''}"></div><div class="sub"></div>`;
    (y.firstElementChild as HTMLElement).textContent = text;
    (y.lastElementChild as HTMLElement).textContent = sub;
    y.hidden = false;
    this.yakuUntil = this.time + seconds;
  }

  private who(v: ChinchiroView, s: Seat): string {
    return s === v.seat ? 'あなた' : this.opp.title;
  }

  private onUpdate(v: ChinchiroView, events: readonly GameEvent[]): void {
    const t = this.time;
    const me = v.seat;
    for (const e of events) {
      switch (e.type) {
        case 'roundStart':
          this.notice(`第${e.round}局　親は${this.who(v, e.oya)}`);
          this.scene.resetTable();
          this.scene.showFamily(null, t);
          break;
        case 'family': {
          const f = FAMILY_LINES[e.visitor];
          this.scene.showFamily(e.visitor, t);
          this.notice(f.enter);
          this.showYaku(f.name, f.rule, false, 2.6);
          break;
        }
        case 'spill':
          this.sfx.clack('table', 0.5);
          this.notice(SPILL_LINES[e.kind] ?? '何かが倒れた');
          break;
        case 'fall':
          this.sfx.kabedon();
          this.scene.shake(t, 0.25, 0.6);
          this.notice(`天井から${e.kinds.map((k) => PROP_NAMES[k] ?? k).join('と')}が落ちてきた！（さっきの返しの余波）`);
          break;
        case 'halfTilt':
          this.scene.shake(t, 0.3, 0.5);
          break;
        case 'kaeshiKaeshi':
          this.scene.showFamily('oton', t, 9999, 'angry');
          this.sfx.flipCrash();
          this.showYaku('返し返し', 'おとんが黙って卓を戻した。この局ははじめから（親の結果も消える）', true, 2.6);
          break;
        case 'scold':
          this.scene.showFamily('baachan', t, 9999, 'angry');
          this.notice(`ばあちゃん「食べ物を粗末にして！」${this.who(v, e.player)}が${e.fine}枚払う`);
          break;
        case 'tell':
          this.notice(e.visitor === 'takuhai' ? '（玄関のほうで足音がする……）' : '（隣の部屋がなにやら騒がしい……）');
          break;
        case 'stake':
          this.notice(`賭け金 ${e.amount}枚${e.auto ? '（時間切れ）' : ''}`);
          break;
        case 'throw':
          this.sfx.throwDice();
          break;
        case 'clack':
          this.sfx.clack(e.surface, e.strength);
          break;
        case 'settled': {
          const y = e.yaku;
          const bad = y.rank <= 5;
          const final = y.kind !== 'menashi' || e.attempt >= 3;
          this.showYaku(yakuLabel(y), `${this.who(v, e.player)}・${e.attempt}回目${final ? '' : '（振り直し）'}`, bad);
          this.sfx.settle(y.rank >= 70, bad);
          if (e.player === me && (!this.stats.best || y.rank > this.stats.best.rank)) this.stats.best = y;
          if (e.player === me && y.rank >= 70) this.mood('sweat');
          break;
        }
        case 'flipCall':
          this.sfx.flipCall();
          $('#yaku').hidden = true;
          this.yakuUntil = 0;
          break;
        case 'stanceReveal':
          this.sfx.hyoshigi();
          break;
        case 'struggleEnd': {
          const o = e.outcome;
          const iReturned = o.returner === me;
          if (o.result === 'flip' && iReturned) this.stats.flipsWon += 1;
          if (o.result !== 'flip' && !iReturned) this.stats.pressWon += 1;
          this.struggleResultUntil = t + 1.4;
          this.renderStruggleResult(v, o.result, iReturned, o.ratio);
          break;
        }
        case 'flip':
          this.scene.flipTable(t, sideOf(e.player));
          this.sfx.flipCrash();
          if (e.fee > 0) this.notice(`${this.who(v, e.player)}が片付け代 ${e.fee}枚を払う`);
          break;
        case 'reset':
          this.scene.resetTable();
          this.notice(e.lostAll ? '（卓を片付けたが、もう振れる回数が残っていない）' : '（卓を片付けて、振り直し。この回は使ったことになる）');
          break;
        case 'okan':
          this.scene.showOkan(t);
          this.sfx.okan();
          if (e.player === me) this.stats.okan += 1;
          this.showYaku('コラッ！', `おかん「ちゃぶ台を返すんじゃありません！」${this.who(v, e.player)}から${e.fine}枚没収`, true, 2.4);
          break;
        case 'pinpon':
          this.sfx.pinpon();
          this.notice('ピンポーン（宅配便です）……この回は、ちゃぶ台を返せない');
          break;
        case 'kabedon':
          this.sfx.kabedon();
          this.scene.shake(t, 0.35, 0.9);
          this.notice('ドン！（隣の部屋から壁ドン）');
          break;
        case 'catWake':
          this.sfx.meow();
          this.notice('猫が起きた！');
          break;
        case 'mikanFace':
          this.notice(`${this.who(v, e.player)}の顔面に、みかんが！`);
          break;
        case 'gikkuri':
          this.sfx.gikkuri();
          this.notice(`${this.who(v, e.player)}、ぎっくり腰！　次の局まで返せない`);
          break;
        case 'judge': {
          const r = e.result;
          if (r.winner === me) {
            this.stats.roundsWon += 1;
            this.sfx.win();
          } else if (r.winner !== null) this.sfx.lose();
          const title = r.winner === null ? '引き分け' : r.winner === me ? `あなたの勝ち　+${r.amount}枚` : `あなたの負け　−${r.amount}枚`;
          const ys = [r.yaku[v.oya], r.yaku[v.oya === 0 ? 1 : 0]];
          const sub = `親 ${ys[0] ? yakuLabel(ys[0]) : '—'}　／　子 ${ys[1] ? yakuLabel(ys[1]) : '（振らずに決着）'}`;
          this.showYaku(title, sub, r.winner !== me && r.winner !== null, 2.8);
          break;
        }
        case 'matchEnd':
          setTimeout(() => this.showEnd(e.winner), 1800);
          break;
      }
    }
    this.renderHud(v);
    this.renderActions(v);
    this.renderStruggle(v);
  }

  // ───────── HUD ─────────
  private renderHud(v: ChinchiroView): void {
    const panel = (el: HTMLElement, name: string, s: ChinchiroView['me'], isOya: boolean) => {
      const flips = Array.from({ length: Math.max(3, s.flips) }, (_, i) => `<i class="${i < s.flips ? '' : 'used'}"></i>`).join('');
      el.innerHTML = `<div class="name">${name}${isOya ? '（親）' : ''}</div>
        <div class="coins">十円玉 ${s.coins}枚</div>
        <div class="flips">ちゃぶ台返し ${flips}</div>
        ${s.gikkuri > 0 ? '<div class="status">ぎっくり腰で返せない</div>' : ''}`;
    };
    panel($('#opp-panel'), `${this.opp.title}（${this.opp.name}）`, v.opp, v.oya !== v.seat);
    panel($('#me-panel'), 'あなた', v.me, v.oya === v.seat);
    const ko = v.oya === 0 ? 1 : 0;
    const r = (s: Seat) => (v.results[s] ? yakuLabel(v.results[s]!) : v.roller === s && v.phase !== 'judge' && v.phase !== 'stake' ? `${v.attempts}回目` : '—');
    $('#roundinfo').innerHTML = `第${v.round}局／全${v.rounds}局　賭け金 <b>${v.stake}枚</b><br>親（${this.who(v, v.oya)}）${r(v.oya)}　／　子（${this.who(v, ko)}）${r(ko)}`;
  }

  private renderActions(v: ChinchiroView): void {
    const el = $('#actions');
    if (v.phase === 'matchEnd' || v.phase === 'struggle') {
      el.hidden = true;
      this.actionsKey = '';
      return;
    }
    el.hidden = this.actionsEmpty;
    const L = v.legal;
    const myRoll = v.roller === v.seat;
    const gaugeRatio = v.flipWindowMax > 0 ? v.flipWindowTicks / v.flipWindowMax : 0;
    const key = [v.phase, L.stake, L.throw, L.flip, L.okan, myRoll, this.vessel, v.me.gikkuri, v.flipLocked, v.me.flips, v.attempts].join('|');
    if (key !== this.actionsKey) {
      this.actionsKey = key;
      let html = '';
      if (L.stake) {
        html = `<div class="label">あなたは子。賭け金を決める</div><div class="row">${v.stakes.map((s) => `<button data-stake="${s}">${s}枚</button>`).join('')}</div>`;
      } else if (v.phase === 'stake') {
        html = `<div class="wait">${this.opp.title}が賭け金を考えています</div>`;
      } else if (L.throw) {
        const vs = (['chawan', 'donburi', 'nabe'] as VesselKind[])
          .map((k) => `<button class="vessel ${k === this.vessel ? 'on' : ''}" data-vessel="${k}"><b>${v.vessels[k].name}</b><small>${VESSEL_HINT[k]}</small></button>`)
          .join('');
        html = `<div class="label">器を選んで振る（${v.attempts + 1}回目／3回）</div><div class="row">${vs}</div><button class="throw" data-act="throw">振る</button>`;
      } else if (v.phase === 'aim') {
        html = `<div class="wait">${this.opp.title}が振ろうとしています</div>`;
      } else if (v.phase === 'rolling' && !myRoll) {
        let btn: string;
        if (v.me.gikkuri > 0) btn = `<button class="flip" disabled>ぎっくり腰で返せない</button>`;
        else if (v.flipLocked) btn = `<button class="flip" disabled>今は返せない</button>`;
        else if (v.me.flips <= 0) btn = `<button class="flip okan" data-act="flip" ${L.okan ? '' : 'disabled'}>4回目を返す（おかんが来る）</button>`;
        else btn = `<button class="flip" data-act="flip" ${L.flip ? '' : 'disabled'}>ちゃぶ台返し！（残り${v.me.flips}）</button>`;
        html = `<div class="label">返せる残り時間</div><div class="gauge"><i id="window-bar"></i></div>${btn}`;
      } else if (v.phase === 'rolling' && myRoll) {
        html = `<div class="label">${this.opp.title}に返されるまでの時間</div><div class="gauge danger"><i id="window-bar"></i></div>`;
      } else {
        html = '';
      }
      el.innerHTML = html;
      this.actionsEmpty = html === '';
      el.hidden = this.actionsEmpty;
    }
    const bar = document.getElementById('window-bar');
    if (bar) bar.style.width = `${Math.round(gaugeRatio * 100)}%`;
    // 返せる時間が過ぎたらボタンを押せなくする
    const flipBtn = el.querySelector<HTMLButtonElement>('button[data-act="flip"]');
    if (flipBtn) flipBtn.disabled = !(L.flip || L.okan);
  }

  // ───────── 押さえ込み ─────────
  private renderStruggle(v: ChinchiroView): void {
    const el = $('#struggle');
    const st = v.struggle;
    if (!st) {
      if (this.time > this.struggleResultUntil) el.hidden = true;
      this.struggleKey = '';
      return;
    }
    el.hidden = false;
    const amR = st.returner === v.seat;
    const myList = amR ? RETURN_STANCES : PRESS_STANCES;
    const oppList = amR ? PRESS_STANCES : RETURN_STANCES;
    const key = `${st.stage}:${st.myStance}:${st.oppStance}`;
    if (key !== this.struggleKey) {
      this.struggleKey = key;
      const title = amR ? 'ちゃぶ台を返せ！' : '押さえ込め！';
      if (st.stage === 'stance') {
        el.innerHTML = `<div class="sg"><h2>${title}</h2>
          <div class="hint">型を選ぶ（1・2・3）</div>
          <div class="gauge"><i id="sg-bar"></i></div>
          <div class="stances">${myList
            .map(([n, h], i) => `<button data-stance="${i}" class="${st.myStance === i ? 'on' : ''}" ${st.myStance !== null ? 'disabled' : ''}>${n}<small>${h}</small></button>`)
            .join('')}</div></div>`;
      } else {
        const stances: [Stance | null, Stance | null] = [null, null];
        stances[v.seat] = st.myStance;
        stances[v.seat === 0 ? 1 : 0] = st.oppStance;
        const m = stanceMultipliers(stances, st.returner, false, v.readWin, v.readLose);
        let match = '型が決まらなかった';
        if (st.myStance !== null && st.oppStance !== null) {
          const rWins = m.r > 1.01;
          const read = m.r < 0.99;
          match = rWins ? (amR ? '読み勝ち！' : '読まれた！') : read ? (amR ? '読まれた！' : '読み勝ち！') : '五分';
        }
        el.innerHTML = `<div class="sg"><h2>${title}</h2>
          <div class="vs"><span class="opp">${st.oppStance !== null ? oppList[st.oppStance][0] : '（出せず）'}</span><span>対</span><span class="me">${st.myStance !== null ? myList[st.myStance][0] : '（出せず）'}</span></div>
          <div class="match">${match}</div>
          ${tableSvg()}
          <div class="tug"><i id="sg-tug"></i><span class="mark" style="left:${amR ? 56 : 44}%">${amR ? 'ここを越えたら返る' : 'ここより左で返される'}</span></div>
          <div class="gauge"><i id="sg-bar"></i></div>
          <button class="mash" data-act="mash">連打！（Space）</button></div>`;
      }
    }
    const bar = document.getElementById('sg-bar');
    if (bar) bar.style.width = `${Math.round((st.ticks / st.ticksMax) * 100)}%`;
    if (st.stage === 'mash') {
      const stances: [Stance | null, Stance | null] = [null, null];
      stances[v.seat] = st.myStance;
      stances[v.seat === 0 ? 1 : 0] = st.oppStance;
      const mikan = v.props.some((p) => p.kind === 'mikan' && !p.gone);
      const m = stanceMultipliers(stances, st.returner, mikan, v.readWin, v.readLose);
      const myPow = st.myTaps * (amR ? m.r : m.d);
      const oppPow = st.oppTaps * (amR ? m.d : m.r);
      const ratio = myPow + oppPow === 0 ? 0.5 : myPow / (myPow + oppPow);
      const tug = document.getElementById('sg-tug');
      if (tug) tug.style.left = `${Math.round(ratio * 100)}%`;
      const tbl = document.getElementById('sg-table');
      // 自分が返す側なら、勝っているほど卓が持ち上がる
      const lift = amR ? ratio - 0.5 : 0.5 - ratio;
      if (tbl) tbl.setAttribute('transform', `rotate(${Math.max(-8, lift * 70)} 260 120)`);
    }
  }

  private renderStruggleResult(v: ChinchiroView, result: 'flip' | 'fail' | 'half', iReturned: boolean, ratio: number): void {
    const el = $('#struggle');
    const text = result === 'flip' ? (iReturned ? '返した！' : '返された！') : result === 'half' ? '半返し' : iReturned ? '押さえ込まれた' : '押さえ込んだ！';
    const sub = result === 'half' ? '卓が振った人のほうへ傾いて、サイコロが縁へ寄っていく' : result === 'fail' ? `${iReturned ? 'あなた' : this.opp.title}はぎっくり腰` : '卓の上が全部ひっくり返る';
    el.innerHTML = `<div class="sg"><h2>${text}</h2><div class="hint">${sub}（力の差 ${Math.round(ratio * 100)}：${100 - Math.round(ratio * 100)}）</div></div>`;
    el.hidden = false;
    void v;
  }

  private showEnd(winner: Seat | 'draw'): void {
    const v = this.human?.view;
    if (!v) return;
    $('#end-title').textContent = winner === v.seat ? 'あなたの勝ち' : winner === 'draw' ? '引き分け' : 'あなたの負け';
    const dn = DIFFICULTIES.find((d) => d.id === this.difficulty)!.name;
    $('#end-sub').textContent = `${this.online ? this.opp.name : this.opp.title}（${this.online ? '通信対戦' : dn}）　十円玉　あなた ${v.me.coins}枚 ／ ${this.opp.title} ${v.opp.coins}枚`;
    const s = this.stats;
    $('#end-stats').innerHTML = [
      `勝った局　${s.roundsWon}`,
      `ちゃぶ台返し成功　${s.flipsWon}`,
      `押さえ込み成功　${s.pressWon}`,
      `おかんに見つかった　${s.okan}`,
      `いちばんいい目　${s.best ? yakuLabel(s.best) : '—'}`,
    ].map((x) => `<li>${x}</li>`).join('');
    $('#end').hidden = false;
    $('#actions').hidden = true;
  }

  // ───────── ループ ─────────
  private frame(now: number): void {
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.time += dt;
    this.host?.advance(dt);
    const v = this.human?.view;
    if (this.time > this.speechUntil) $('#speech').hidden = true;
    if (this.time > this.yakuUntil) $('#yaku').hidden = true;
    if (this.moodUntil && this.time > this.moodUntil) {
      this.moodUntil = 0;
      this.scene.setMood('calm');
    }
    if (v && (this.host || this.online)) {
      this.scene.update(v, this.time, dt);
      const head = this.scene.oppHead;
      const p = this.scene.project(head.x, head.y, head.z);
      const sp = $('#speech');
      sp.style.left = `${p.x * 1280 + 90}px`;
      sp.style.top = `${p.y * 720 + 80}px`;
      this.updateCoach(v);
      if (v.phase === 'aim' && v.legal.throw && v.timed) {
        const sec = Math.ceil(v.phaseTicks / v.tickRate);
        if (sec <= 3 && sec !== this.lastTickSec) this.sfx.tick();
        this.lastTickSec = sec;
      }
    } else {
      this.scene.update(idleView(this.config), this.time, dt);
      this.coach.hide();
    }
    requestAnimationFrame((t) => this.frame(t));
  }

  // ───────── 案内 ─────────
  private updateCoach(v: ChinchiroView): void {
    const c = this.coach;
    const name = this.opp.title;
    if (!$('#end').hidden || v.phase === 'matchEnd') {
      c.hide();
      return;
    }
    const L = v.legal;
    const secs = (ticks: number) => (v.timed ? `（あと${Math.ceil(ticks / v.tickRate)}秒）` : '');
    const myRoll = v.roller === v.seat;
    switch (v.phase) {
      case 'stake':
        if (L.stake) {
          c.set('turn', 'あなたは子', `賭け金を決める（右下で1〜3枚）${secs(v.phaseTicks)}`, '親が先に振り、あなたは後から振る。強い役が出た方が賭け金をもらう');
          this.coach.tip(GAME, 'stake', '賭け金', '勝てば賭け金をもらい、負ければ払います。役によっては2倍〜5倍になります。迷ったら1枚で。');
        } else c.set('wait', 'あなたは親', `${name}が賭け金を考えています`);
        return;
      case 'aim':
        if (L.throw) {
          c.set('turn', 'あなたが振る番', `器を選んで「振る」（${v.attempts + 1}回目／3回）${secs(v.phaseTicks)}`, '役が出なければ3回まで振れる（器の違いは右下）');
          this.coach.tip(GAME, 'throw', '器の違い', '<b>茶碗</b>は返される時間が短いけど、サイコロが外に出やすい。<b>鍋</b>は外に出ないけど、返されやすい。');
        } else c.set('wait', `${name}が振る番`, `${name}が振ろうとしています`, 'サイコロが転がり始めたら、ちゃぶ台を返せる');
        return;
      case 'rolling':
        if (!myRoll) {
          if (L.flip) {
            c.set('turn', `${name}のサイコロが転がっている！`, 'いい目が出そうなら「ちゃぶ台返し！」（F）', `返すと${name}は振り直し。返せるのは1試合3回（残り${v.me.flips}回）`);
            this.coach.tip(GAME, 'flip', 'ちゃぶ台返し', '相手のサイコロが転がっている<b>間だけ</b>、右下のボタン（またはFキー）でちゃぶ台を返せます。返された相手は押さえ込みで抵抗してきます。');
          } else c.set('wait', `${name}のサイコロ`, '転がっています……', v.me.flips <= 0 ? 'もう返せない（返すとおかんに叱られる）' : '');
        } else c.set('wait', 'あなたのサイコロ', '転がっています……', `${name}に返されないよう祈ろう`);
        return;
      case 'struggle': {
        const st = v.struggle;
        if (!st) return;
        const amR = st.returner === v.seat;
        if (st.stage === 'stance') {
          if (st.myStance === null) c.set('turn', amR ? '返せ！' : '押さえろ！', '型を1つ選ぶ（相手と同時に出す）', '型には相性がある。相手の得意な型を読もう');
          else c.set('wait', amR ? '返せ！' : '押さえろ！', '相手が型を選ぶのを待っています');
        } else c.set('turn', amR ? '返せ！' : '押さえろ！', '連打！（Space かボタン）', '型の読み勝ちは力1.6倍');
        return;
      }
      case 'flipping':
        c.set('info', 'ちゃぶ台返し！', 'サイコロがばらばらに……振り直し');
        return;
      case 'result':
      case 'judge':
        c.set('info', `第${v.round}局 / 全${v.rounds}局`, '役を確かめています');
        return;
    }
  }
}

const FAMILY_LINES: Record<VisitorKind, { name: string; enter: string; rule: string }> = {
  takuhai: { name: '', enter: '', rule: '' },
  kabedon: { name: '', enter: '', rule: '' },
  oton: { name: 'おとん', enter: 'おとんが晩酌しながら見ている', rule: 'この局で卓を返すと、おとんが返し返す。局がはじめからやり直しになる' },
  jiichan: { name: 'じいちゃん', enter: 'じいちゃん「わしの若いころはのう……」', rule: '昔話が始まる。振るまでの時間が半分。入れ歯に当たったら「噛み」で倍払い' },
  baachan: { name: 'ばあちゃん', enter: 'ばあちゃんがおかずを足していった', rule: '卓に物が増える。返すと叱られて、相手にもう1枚払う' },
  ototo: { name: '弟', enter: '弟がサイコロを1個持っていった', rule: 'この局は2個で振る。揃えばゾロ目、揃わなければ大きいほうが目' },
};

const SPILL_LINES: Partial<Record<PropKind, string>> = {
  yunomi: '湯呑みが倒れた！　お茶の上ではサイコロがよく滑る',
  shoyu: '醤油差しが倒れた！　醤油の上ではサイコロが止まる',
  yoji: '爪楊枝が散らばった！　立てかかれば「箸立ち」',
  biiru: 'おとんのビールが倒れた！',
};

const PROP_NAMES: Partial<Record<PropKind, string>> = {
  mikan: 'みかん',
  tamago: 'ゆで卵',
  yunomi: '湯呑み',
  shoyu: '醤油差し',
  biidama: 'ビー玉',
};

function tableSvg(): string {
  return `<svg viewBox="0 0 520 170" aria-hidden="true">
    <g id="sg-table">
      <ellipse cx="260" cy="120" rx="230" ry="26" fill="#4e2d15"/>
      <ellipse cx="260" cy="112" rx="230" ry="26" fill="#9a6538"/>
      <rect x="140" y="132" width="20" height="36" fill="#3e2410"/><rect x="360" y="132" width="20" height="36" fill="#3e2410"/>
    </g>
    <g fill="#e2b98c" stroke="#7a4a26" stroke-width="2">
      <ellipse cx="200" cy="96" rx="26" ry="14"/><ellipse cx="320" cy="96" rx="26" ry="14"/>
      <ellipse cx="190" cy="140" rx="24" ry="13"/><ellipse cx="330" cy="140" rx="24" ry="13"/>
    </g>
  </svg>`;
}

/** タイトル画面の背景用（試合前の空の卓） */
function idleView(cfg: ChinchiroConfig): ChinchiroView {
  return {
    seat: 0, tick: 0, tickRate: 60, phase: 'stake', phaseTicks: 0, timed: false, phaseTicksMax: 1, stage: 'kotatsu', round: 0, rounds: cfg.rounds,
    oya: 0, stake: 1, stakes: cfg.stakes, roller: 0, attempts: 0, results: [null, null], lastThrow: null, rollTicks: 0,
    flipWindowTicks: 0, flipWindowMax: 1, flipLocked: false, visitor: null, zones: [], tilt: null, diceCount: 3,
    me: { coins: 0, flips: 0, gikkuri: 0, vessel: 'donburi' }, opp: { coins: 0, flips: 0, gikkuri: 0, vessel: 'donburi' },
    vessel: 'donburi', vessels: cfg.vessels, tableRadius: cfg.tableRadius,
    dice: [
      { p: [-0.6, 0.74, 0.3], q: [0, 0, 0, 1] },
      { p: [0.7, 0.74, -0.2], q: [0, 0.38, 0, 0.92] },
      { p: [0.1, 0.74, 0.9], q: [0.7071, 0, 0, 0.7071] },
    ],
    diceFaces: [1, 1, 1], diceSpeed: [0, 0, 0],
    props: [
      { id: -1, kind: 'mikan', t: { p: [5.5, 0.55, 2], q: [0, 0, 0, 1] }, gone: false, walking: false, state: 0 },
      { id: -2, kind: 'mikan', t: { p: [6.2, 0.55, 2.9], q: [0, 0, 0, 1] }, gone: false, walking: false, state: 0 },
      { id: -3, kind: 'yunomi', t: { p: [-5.8, 0.55, 1.5], q: [0, 0, 0, 1] }, gone: false, walking: false, state: 0 },
      { id: -4, kind: 'neko', t: { p: [-4.5, 0.95, -4.8], q: [0, 0.5, 0, 0.866] }, gone: false, walking: false, state: 0 },
    ],
    struggle: null, lastStruggle: null, readWin: cfg.readWin, readLose: cfg.readLose,
    legal: { stake: false, throw: false, flip: false, okan: false, stance: false, mash: false },
    lastJudge: null, matchWinner: null,
  };
}

function loadConfig(): ChinchiroConfig {
  const base = cloneConfig(DEFAULT_CONFIG);
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (!raw) return base;
    const saved = JSON.parse(raw) as Partial<ChinchiroConfig>;
    const vessels = { ...base.vessels };
    for (const k of Object.keys(vessels) as VesselKind[]) vessels[k] = { ...vessels[k], ...(saved.vessels?.[k] ?? {}) };
    return { ...base, ...saved, vessels };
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
