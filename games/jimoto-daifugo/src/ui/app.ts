// 画面と操作。

import { DIFFICULTIES, type DifficultyId } from '@ochanoma/kit/difficulty';
import { mountStamps, openLobby, STAMPS, type LobbyResult } from '@ochanoma/kit/lobby';
import { asTransport, ClientSession, type Channel } from '@ochanoma/kit/net';
import { RemoteController } from '@ochanoma/kit/transport';
import { DaifugoCpu } from '../ai/cpu';
import { PERSONALITIES, type LineKey, type Personality } from '../ai/personalities';
import { beatsPlain, beatsWithRule, RULE, RULES, shapeOf, triggers } from '../core/cards';
import { cloneConfig, DEFAULT_CONFIG } from '../core/config';
import { HumanController, MatchHost } from '../core/module';
import type { ActionInput, CardId, DaifugoView, GameEvent, RuleId, Seat } from '../core/types';
import { Sfx } from './audio';
import { CARD, H, HAND_Y, handX, newFx, Renderer, W, type Fx, type Mood, type Ui } from './renderer';

interface SeatPort {
  view: DaifugoView | null;
  send(a: ActionInput): void;
  subscribe(fn: (v: DaifugoView, ev: readonly GameEvent[]) => void): void;
}

interface Online {
  role: 'host' | 'guest';
  channel: Channel;
  stamps: { remove(): void };
  session: ClientSession<DaifugoView, GameEvent, ActionInput> | null;
}

interface Stats {
  won: number;
  claims: number;
  lies: number;
  caught: number;
  doubtsRight: number;
  doubtsWrong: number;
}

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const randomSeed = () => (Math.random() * 2 ** 31) | 0;
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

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
  private lastCpu: DaifugoCpu | null = null;
  private fx: Fx = newFx();
  private ui: Ui = { selected: new Set(), hoverCard: null };
  private stats: Stats = { won: 0, claims: 0, lies: 0, caught: 0, doubtsRight: 0, doubtsWrong: 0 };
  private time = 0;
  private last = 0;
  private panelKey = '';
  private endTimer = 0;

  constructor() {
    this.renderer = new Renderer($('#view'));
    try {
      const d = localStorage.getItem('ochanoma:difficulty') as DifficultyId | null;
      if (d && DIFFICULTIES.some((x) => x.id === d)) this.difficulty = d;
    } catch {
      /* noop */
    }
    $('#rule-list').innerHTML = RULES.map((r) => `<li><b>${r.name}</b>：${r.when}、${r.does}</li>`).join('');
    this.layout();
    window.addEventListener('resize', () => this.layout());
    this.buildTitle();
    this.bindCommands();
    this.bindPointer();
    this.bindKeys();
    if (new URLSearchParams(location.search).get('room')) void this.startOnline();
    if (location.search.includes('debug')) (window as unknown as { __daifugo: unknown }).__daifugo = this;
    requestAnimationFrame((t) => this.frame(t));
  }

  private layout(): void {
    $('#ui').style.transform = `scale(${$('#stage').clientWidth / 1280})`;
    this.renderer.resize();
  }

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
    this.ui = { selected: new Set(), hoverCard: null };
    this.stats = { won: 0, claims: 0, lies: 0, caught: 0, doubtsRight: 0, doubtsWrong: 0 };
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
    const cpu = new DaifugoCpu(1, p, seed ^ 0x5bd1e995, this.difficulty).inherit(this.lastCpu);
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
    for (const id of ['#end', '#actions', '#topbar']) $(id).hidden = true;
    $<HTMLButtonElement>('[data-cmd="rematch"]').hidden = false;
    $('#title').hidden = false;
  }

  // ───────── 通信対戦 ─────────
  private async startOnline(): Promise<void> {
    this.sfx.unlock();
    const r = await openLobby({ game: 'daifugo', title: 'ローカルルール大富豪', avatars: PERSONALITIES.map((p) => ({ id: p.id, label: p.title })) });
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
          this.pop(`あなた「${STAMPS[id]}」`, 640, 470, '#e9a64a', 20);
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
    const remote = new RemoteController<DaifugoView, GameEvent, ActionInput>(1, asTransport<DaifugoView, GameEvent, ActionInput>(on.channel), 2);
    human.subscribe((v, ev) => this.onUpdate(v, ev));
    on.channel.send({ kind: 'start', setup: {} });
    this.host = new MatchHost({ config: cloneConfig(this.config), seed: randomSeed() }, [human, remote]);
    this.human = human;
  }

  private startGuestMatch(): void {
    const on = this.online!;
    on.session?.dispose();
    this.resetUi();
    const session = new ClientSession<DaifugoView, GameEvent, ActionInput>(1, on.channel);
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

  private selection(v: DaifugoView): CardId[] {
    return v.me.hand.filter((c) => this.ui.selected.has(c));
  }

  /** いまの選択で出せるか（rule を宣言した場合も） */
  private legal(v: DaifugoView, cards: CardId[], rule: RuleId | null): boolean {
    if (!v.canPlay || !shapeOf(cards)) return false;
    if (rule && !triggers(rule, cards, v.field)) return false;
    return beatsPlain(cards, v.field, v.revolution !== v.jback) || (!!rule && beatsWithRule(rule, cards, v.field));
  }

  private play(rule: RuleId | null): void {
    const v = this.human?.view;
    if (!v) return;
    const cards = this.selection(v);
    if (!this.legal(v, cards, rule)) return;
    this.send({ type: 'play', cards, rule });
    if (rule) {
      this.stats.claims += 1;
      if (!v.me.rules.includes(rule)) this.stats.lies += 1;
    }
    this.ui.selected.clear();
    this.panelKey = '';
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
      const a = b.dataset.act;
      if (a === 'play') this.play(null);
      if (a === 'claim') this.play(b.dataset.rule as RuleId);
      if (a === 'pass') this.send({ type: 'pass' });
      if (a === 'doubt' || a === 'accept') this.send({ type: 'challenge', doubt: a === 'doubt' });
      if (a === 'clear') this.ui.selected.clear();
      this.panelKey = '';
    });
  }

  private bindKeys(): void {
    window.addEventListener('keydown', (e) => {
      const v = this.human?.view;
      if (!v) return;
      const k = e.key.toLowerCase();
      if (k === 'p' && v.canPass) this.send({ type: 'pass' });
      if (k === 'd' && v.canChallenge) this.send({ type: 'challenge', doubt: true });
      if (k === 'a' && v.canChallenge) this.send({ type: 'challenge', doubt: false });
      if (k === 'enter') this.play(null);
      if (k === 'escape') this.ui.selected.clear();
      this.panelKey = '';
    });
  }

  private toLogical(e: PointerEvent): { x: number; y: number } {
    const r = $('#view').getBoundingClientRect();
    return { x: ((e.clientX - r.left) * W) / r.width, y: ((e.clientY - r.top) * H) / r.height };
  }

  private hitHand(v: DaifugoView, p: { x: number; y: number }): CardId | null {
    const n = v.me.hand.length;
    for (let i = n - 1; i >= 0; i--) {
      const id = v.me.hand[i];
      const y = HAND_Y - (this.ui.selected.has(id) ? 26 : 0);
      if (Math.abs(p.x - handX(n, i)) < CARD.w / 2 && Math.abs(p.y - y) < CARD.h / 2) return id;
    }
    return null;
  }

  private bindPointer(): void {
    const canvas = $('#view');
    canvas.addEventListener('pointermove', (e) => {
      const v = this.human?.view;
      if (!v) return;
      this.ui.hoverCard = this.hitHand(v, this.toLogical(e));
      canvas.style.cursor = this.ui.hoverCard !== null ? 'pointer' : 'default';
    });
    canvas.addEventListener('click', (e) => {
      const v = this.human?.view;
      if (!v) return;
      this.sfx.unlock();
      const id = this.hitHand(v, this.toLogical(e));
      if (id === null) return;
      if (this.ui.selected.has(id)) this.ui.selected.delete(id);
      else this.ui.selected.add(id);
      this.sfx.card();
      this.panelKey = '';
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
      // 手から消えた札は選択から外す
      for (const c of [...this.ui.selected]) if (!v.me.hand.includes(c)) this.ui.selected.delete(c);
      this.renderer.draw(v, this.fx, this.ui, this.opp, this.time);
      this.updatePanels(v);
    } else this.renderer.drawIdle(this.time, this.opp);
    requestAnimationFrame((t) => this.frame(t));
  }

  private speak(text: string, key: LineKey): void {
    this.fx.speech = { text, born: this.time };
    const moods: Partial<Record<LineKey, Mood>> = { claim: 'smug', proved: 'smug', rightDoubt: 'smug', caught: 'sweat', wrongDoubt: 'shock', win: 'smug', lose: 'sweat', matchWin: 'smug', matchLose: 'sweat' };
    const m = moods[key];
    if (m) this.mood(m);
  }

  private mood(m: Mood, sec = 2): void {
    this.fx.mood = m;
    this.fx.moodUntil = this.time + sec;
  }

  private pop(text: string, x: number, y: number, color = '#ffd27a', size = 26): void {
    this.fx.pops.push({ text, x, y, born: this.time, color, size });
  }

  private onUpdate(v: DaifugoView, events: readonly GameEvent[]): void {
    const me = v.seat;
    const t = this.time;
    for (const e of events) {
      switch (e.type) {
        case 'gameStart':
          this.sfx.card(4);
          this.pop(`第${e.gameNo}回`, 640, 330, '#efe3c4', 30);
          this.ui.selected.clear();
          break;
        case 'play':
          this.sfx.card(e.cards.length);
          if (e.rule) {
            this.sfx.claim();
            if (e.player !== me && !this.online) {
              /* CPU のセリフは onSpeak から */
            }
            if (e.player !== me && this.online) this.speak(RULE[e.rule].claim, 'claim');
          }
          break;
        case 'pass':
          this.sfx.pass();
          this.pop(e.player === me ? 'パス' : `${this.opp.title}はパス`, 640, 470, '#efe3c4', 22);
          break;
        case 'clear':
          this.sfx.clear();
          break;
        case 'challenge':
          if (e.doubt) {
            this.sfx.doubt();
            this.pop('そんなルールねえよ！', e.player === me ? 640 : 760, e.player === me ? 560 : 120, '#e8a29a', 34);
          }
          break;
        case 'reveal': {
          if (e.truth) this.sfx.truth();
          else this.sfx.lie();
          if (e.by === me) {
            if (!e.truth) this.stats.caught += 1;
          } else if (e.truth) this.stats.doubtsWrong += 1;
          else this.stats.doubtsRight += 1;
          break;
        }
        case 'effect':
          this.pop(`${RULE[e.rule].name}！${e.moved ? `（${e.moved}枚）` : ''}`, 640, 340, '#ffd27a', 34);
          break;
        case 'penalty':
          this.sfx.coin(e.coins);
          this.pop(`${e.player === me ? 'あなた' : this.opp.title}：山から${e.cards}枚＋十円玉${e.coins}枚`, 640, e.player === me ? 505 : 200, '#e8a29a', 22);
          break;
        case 'revolution':
          this.sfx.revolution();
          this.fx.banner = { text: e.on ? '革命！' : '革命返し！', sub: e.on ? '強さが逆になった' : '強さが元に戻った', born: t, good: true };
          break;
        case 'timeout':
          this.pop('時間切れ', 640, 470, '#e8a29a', 26);
          break;
        case 'gameEnd': {
          const r = e.result;
          const won = r.winner === me;
          if (won) this.stats.won += 1;
          this.sfx.coin(r.stake);
          if (won) this.sfx.win();
          else this.sfx.lose();
          this.fx.banner = { text: won ? `上がり！ ＋${r.stake}枚` : `負け…… −${r.stake}枚`, sub: `残り${r.loserCards}枚`, born: t, good: won };
          this.ui.selected.clear();
          break;
        }
        case 'matchEnd':
          clearTimeout(this.endTimer);
          this.endTimer = window.setTimeout(() => this.showEnd(v, e.winner), 2400);
          break;
      }
    }
  }

  private showEnd(v: DaifugoView, winner: Seat | 'draw'): void {
    $('#end-title').textContent = winner === 'draw' ? '引き分け' : winner === v.seat ? 'あなたの勝ち' : `${this.opp.title}の勝ち`;
    $('#end-sub').textContent = `十円玉　あなた ${v.me.coins}枚 ／ ${this.opp.title} ${v.opp.coins}枚`;
    const s = this.stats;
    $('#end-stats').innerHTML = [
      `上がった回数：${s.won}`,
      `地元ルールを宣言：${s.claims}回（うちハッタリ ${s.lies}回、ばれた ${s.caught}回）`,
      `「そんなルールねえよ」：当たり ${s.doubtsRight}回／外れ ${s.doubtsWrong}回`,
    ]
      .map((x) => `<li>${x}</li>`)
      .join('');
    $('#end').hidden = false;
    $('#actions').hidden = true;
  }

  private updatePanels(v: DaifugoView): void {
    const sel = this.selection(v);
    const secs = Math.ceil(v.phaseTicks / v.tickRate);
    const key = [v.phase, v.toAct, v.canPlay, v.canPass, v.canChallenge, sel.join(','), v.field?.cards.join(',') ?? '', v.revolution, v.jback, v.phase === 'challenge' ? secs : 0, v.me.rules.join(','), v.matchWinner].join('|');
    if (key === this.panelKey) return;
    this.panelKey = key;
    const box = $('#actions');
    if (v.phase === 'matchEnd' || v.phase === 'deal' || v.phase === 'gameEnd') {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    if (v.canChallenge && v.pending) {
      const r = RULE[v.pending.rule];
      const mine = v.me.rules.includes(v.pending.rule) || v.me.shown.includes(v.pending.rule);
      box.innerHTML = `<p class="wait">「${esc(r.name)}」を宣言された（${esc(r.does)}）。あと${secs}秒${mine ? '<br><b>そのルール、あなたが持っています</b>' : ''}</p>
        <button class="doubt" data-act="doubt">そんなルールねえよ！（D）</button>
        <button data-act="accept">……あるね（A）</button>`;
      return;
    }
    if (v.phase === 'challenge') {
      box.innerHTML = `<p class="wait">相手が突っ込むか待っています……</p>`;
      return;
    }
    if (v.phase === 'reveal') {
      box.innerHTML = `<p class="wait">手の内を見せています</p>`;
      return;
    }
    if (!v.canPlay) {
      box.innerHTML = `<p class="wait">${esc(this.opp.title)}の番です。出す札を選んでおけます</p>`;
      return;
    }
    const plainOk = this.legal(v, sel, null);
    const claims = RULES.filter((r) => sel.length && triggers(r.id, sel, v.field)).map((r) => {
      const ok = this.legal(v, sel, r.id);
      const held = v.me.rules.includes(r.id);
      return `<button class="${held ? 'held' : ''}" data-act="claim" data-rule="${r.id}" ${ok ? '' : 'disabled'}>出して「${esc(r.name)}」を宣言${held ? '（持ってる）' : '（ハッタリ）'}<small>${esc(r.does)}</small></button>`;
    });
    const hint = sel.length === 0 ? '手札をクリックして選ぶ（同じ数字なら何枚でも）' : !shapeOf(sel) ? '同じ数字だけ選んでください' : !plainOk && !claims.length ? 'その札では場に勝てません' : '';
    box.innerHTML = `${hint ? `<p class="wait">${hint}</p>` : ''}<div class="claims">${claims.join('')}</div>
      <div class="row" style="grid-template-columns:1fr 1fr"><button class="raise" data-act="play" ${plainOk ? '' : 'disabled'}>出す（Enter）</button><button class="no" data-act="pass" ${v.canPass ? '' : 'disabled'}>パス（P）</button></div>`;
  }
}
