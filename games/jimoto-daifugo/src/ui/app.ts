// 画面と操作。

import { DIFFICULTIES, type DifficultyId } from '@ochanoma/kit/difficulty';
import { Coach, introSeen, showIntro } from '@ochanoma/kit/guide';
import { mountStamps, openLobby, STAMPS, type LobbyResult } from '@ochanoma/kit/lobby';
import { asTransport, ClientSession, type Channel } from '@ochanoma/kit/net';
import type { FigureMood } from '@ochanoma/kit/three/figure';
import { RemoteController } from '@ochanoma/kit/transport';
import { DaifugoCpu } from '../ai/cpu';
import { PERSONALITIES, type LineKey, type Personality } from '../ai/personalities';
import { beatsPlain, beatsWithRule, rankOf, RULE, RULES, shapeOf, triggers } from '../core/cards';
import { cloneConfig, DEFAULT_CONFIG } from '../core/config';
import { HumanController, MatchHost } from '../core/module';
import type { ActionInput, CardId, DaifugoView, GameEvent, RuleId, Seat } from '../core/types';
import { Sfx } from './audio';
import { DAIFUGO_SLIDES } from './intro';
import { DaifugoScene, type SceneUi } from './scene';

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

const GAME = 'daifugo';
const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const randomSeed = () => (Math.random() * 2 ** 31) | 0;
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const LABEL = ['JK', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

export class App {
  private scene: DaifugoScene;
  private coach: Coach;
  private sfx = new Sfx();
  private config = cloneConfig(DEFAULT_CONFIG);
  private difficulty: DifficultyId = 'normal';
  private opp: Personality = PERSONALITIES[0];
  private host: MatchHost | null = null;
  private human: SeatPort | null = null;
  private online: Online | null = null;
  private bgTimer = 0;
  private lastCpu: DaifugoCpu | null = null;
  private ui: SceneUi = { selected: new Set(), hoverCard: null, hint: true };
  private stats: Stats = { won: 0, claims: 0, lies: 0, caught: 0, doubtsRight: 0, doubtsWrong: 0 };
  private last = 0;
  private panelKey = '';
  private endTimer = 0;

  constructor() {
    const stage = $('#stage');
    this.scene = new DaifugoScene(stage);
    this.coach = new Coach(stage);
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
    this.scene.resize();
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
      b.addEventListener('click', () => void this.pickOpponent(p));
      b.addEventListener('mouseenter', () => this.scene.table.setOpponent(p.id));
      box.appendChild(b);
    }
  }

  private async pickOpponent(p: Personality): Promise<void> {
    this.sfx.unlock();
    if (!introSeen(GAME)) {
      $('#title').hidden = true;
      await showIntro(GAME, DAIFUGO_SLIDES, { last: `${p.title}と勝負する` });
    }
    this.startMatch(p);
  }

  private resetUi(): void {
    clearTimeout(this.endTimer);
    this.ui = { selected: new Set(), hoverCard: null, hint: true };
    this.stats = { won: 0, claims: 0, lies: 0, caught: 0, doubtsRight: 0, doubtsWrong: 0 };
    this.scene.reset();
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
    this.scene.table.setOpponent(p.id);
    this.scene.oppName = p.title;
    this.resetUi();
    const seed = randomSeed();
    const human = new HumanController(0);
    const cpu = new DaifugoCpu(1, p, seed ^ 0x5bd1e995, this.difficulty).inherit(this.lastCpu);
    this.lastCpu = cpu;
    cpu.onSpeak = (text, key) => this.speak(text, key);
    human.subscribe((v, ev) => this.onUpdate(v, ev));
    // CPU戦は持ち時間なし
    this.host = new MatchHost({ config: { ...cloneConfig(this.config), timed: false }, seed }, [human, cpu]);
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
    this.coach.hide();
    this.scene.overlay.clear();
    this.scene.reset();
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
    this.scene.table.setOpponent(persona.id);
    this.scene.oppName = '友だち';
    const ch = r.channel;
    this.online = {
      role: r.role,
      channel: ch,
      stamps: mountStamps(
        $('#ui'),
        (id) => {
          ch.send({ kind: 'chat', id });
          this.scene.overlay.pop(`あなた「${STAMPS[id]}」`, this.scene.myHandPoint(), { color: '#e9a64a', size: 20 });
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
    const remote = new RemoteController<DaifugoView, GameEvent, ActionInput>(1, asTransport<DaifugoView, GameEvent, ActionInput>(on.channel), 2);
    human.subscribe((v, ev) => this.onUpdate(v, ev));
    on.channel.send({ kind: 'start', setup: {} });
    this.host = new MatchHost({ config: { ...cloneConfig(this.config), timed: true }, seed: randomSeed() }, [human, remote]);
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
          void showIntro(GAME, DAIFUGO_SLIDES, { last: '閉じる' });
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

  private bindPointer(): void {
    const stage = $('#stage');
    stage.addEventListener('pointermove', (e) => {
      const v = this.human?.view;
      if (!v) return;
      this.ui.hoverCard = this.scene.pickMine(e.clientX, e.clientY);
      stage.style.cursor = this.ui.hoverCard !== null ? 'pointer' : 'default';
    });
    stage.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('button, .sheet, #title, nav, .lobby')) return;
      const v = this.human?.view;
      if (!v) return;
      this.sfx.unlock();
      const id = this.scene.pickMine(e.clientX, e.clientY);
      if (id === null) return;
      if (this.ui.selected.has(id)) this.ui.selected.delete(id);
      else {
        // 違う数字を選んだら、選び直し（同じ数字だけ一緒に出せる）
        const r = rankOf(id);
        for (const c of [...this.ui.selected]) if (rankOf(c) !== r && rankOf(c) !== 0 && r !== 0) this.ui.selected.delete(c);
        this.ui.selected.add(id);
      }
      this.sfx.card();
      this.panelKey = '';
    });
  }

  // ───────── 進行 ─────────
  private frame(now: number): void {
    const dt = Math.min(0.1, (now - (this.last || now)) / 1000);
    this.last = now;
    this.host?.advance(dt);
    const v = this.human?.view;
    if (v && (this.host || this.online)) {
      for (const c of [...this.ui.selected]) if (!v.me.hand.includes(c)) this.ui.selected.delete(c);
      this.scene.sync(v, this.ui);
      this.updatePanels(v);
      this.updateCoach(v);
    }
    this.scene.render(dt);
    requestAnimationFrame((t) => this.frame(t));
  }

  private speak(text: string, key: LineKey): void {
    this.scene.table.say(text);
    const moods: Partial<Record<LineKey, FigureMood>> = { claim: 'smug', proved: 'happy', rightDoubt: 'smug', caught: 'sweat', wrongDoubt: 'shock', win: 'happy', lose: 'sad', matchWin: 'smug', matchLose: 'sad' };
    const m = moods[key];
    if (m) this.scene.table.mood(m, 2);
  }

  private onUpdate(v: DaifugoView, events: readonly GameEvent[]): void {
    const me = v.seat;
    const ov = this.scene.overlay;
    const name = this.opp.title;
    for (const e of events) {
      switch (e.type) {
        case 'gameStart':
          this.sfx.card(4);
          this.scene.reset();
          ov.banner(`第${e.gameNo}回`, e.first === me ? 'あなたから出します' : `${name}から出します`, true);
          this.ui.selected.clear();
          break;
        case 'play':
          this.sfx.card(e.cards.length);
          this.scene.played(v, e.player, e.cards);
          if (e.rule) {
            this.sfx.claim();
            ov.pop(`「${RULE[e.rule].name}」宣言！`, this.scene.fieldPoint(), { color: '#ffd27a', size: 32 });
            if (e.player !== me && this.online) this.speak(RULE[e.rule].claim, 'claim');
          }
          break;
        case 'pass':
          this.sfx.pass();
          ov.pop(e.player === me ? 'パス' : `${name}はパス`, e.player === me ? this.scene.myHandPoint() : this.scene.oppPoint(), { color: '#efe3c4', size: 22 });
          break;
        case 'clear':
          this.sfx.clear();
          this.scene.cleared();
          ov.pop('場が流れた', this.scene.fieldPoint(), { color: '#efe3c4', size: 20 });
          break;
        case 'challenge':
          if (e.doubt) {
            this.sfx.doubt();
            ov.pop('そんなルールねえよ！', e.player === me ? this.scene.myHandPoint() : this.scene.oppPoint(), { color: '#e8a29a', size: 34 });
            this.scene.table.room.shake(0.01);
            if (e.player !== me) this.scene.table.mood('angry', 1.5);
          } else ov.pop('……あるね', e.player === me ? this.scene.myHandPoint() : this.scene.oppPoint(), { color: '#efe3c4', size: 22 });
          break;
        case 'reveal': {
          if (e.truth) this.sfx.truth();
          else this.sfx.lie();
          const mine = e.by === me;
          if (mine) {
            if (!e.truth) this.stats.caught += 1;
          } else if (e.truth) this.stats.doubtsWrong += 1;
          else this.stats.doubtsRight += 1;
          const who = mine ? 'あなた' : name;
          ov.banner(e.truth ? '本当にあった！' : 'ハッタリだった！', `${who}の「${RULE[e.rule].name}」は${e.truth ? '本物' : 'ウソ'}。${e.truth === mine ? '突っ込んだ側' : '宣言した側'}が罰`, e.truth === mine);
          if (!mine) this.scene.table.mood(e.truth ? 'smug' : 'sweat', 2.2);
          break;
        }
        case 'effect':
          ov.pop(`${RULE[e.rule].name}！${e.moved ? `（${e.moved}枚）` : ''}`, this.scene.fieldPoint(), { color: '#ffd27a', size: 34 });
          break;
        case 'penalty':
          this.sfx.coin(e.coins);
          ov.pop(`罰：山から${e.cards}枚＋十円玉${e.coins}枚`, e.player === me ? this.scene.myHandPoint() : this.scene.oppPoint(), { color: '#e8a29a', size: 22 });
          break;
        case 'revolution':
          this.sfx.revolution();
          ov.banner(e.on ? '革命！' : '革命返し！', e.on ? '強さが逆になった（3がいちばん強い）' : '強さが元に戻った', true);
          this.scene.table.room.shake(0.02);
          break;
        case 'timeout':
          ov.pop('時間切れ', this.scene.fieldPoint(), { color: '#e8a29a', size: 26 });
          break;
        case 'gameEnd': {
          const r = e.result;
          const won = r.winner === me;
          if (won) this.stats.won += 1;
          this.sfx.coin(r.stake);
          if (won) this.sfx.win();
          else this.sfx.lose();
          ov.banner(won ? `上がり！ ＋${r.stake}枚` : `負け…… −${r.stake}枚`, `負けた方の残り${r.loserCards}枚`, won);
          this.scene.table.mood(won ? 'sad' : 'happy', 2.4);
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
    this.coach.hide();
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

  // ───────── 案内 ─────────
  private updateCoach(v: DaifugoView): void {
    const c = this.coach;
    const name = this.opp.title;
    if (!$('#end').hidden || v.phase === 'matchEnd') {
      c.hide();
      return;
    }
    const secs = (ticks: number) => (v.timed ? `（あと${Math.ceil(ticks / v.tickRate)}秒）` : '');
    const rev = v.revolution !== v.jback;
    const order = rev ? '強さが逆：2＜A＜K＜…＜3' : '強さ：3＜4＜…＜K＜A＜2＜ジョーカー';
    switch (v.phase) {
      case 'deal':
        c.set('info', `第${v.gameNo || 1}回 / 全${v.games}回`, '札を配っています');
        return;
      case 'gameEnd':
        c.set('info', `第${v.gameNo}回 / 全${v.games}回`, '次の勝負を配ります');
        return;
      case 'reveal':
        c.set('info', '突っ込みの結果', v.reveal ? (v.reveal.truth ? 'そのルールは本当にあった' : 'そのルールはハッタリだった') : '');
        return;
      case 'challenge': {
        const p = v.pending;
        if (!p) return;
        const r = RULE[p.rule];
        if (v.canChallenge) {
          const held = v.me.rules.includes(p.rule) || v.me.shown.includes(p.rule);
          c.set('turn', `${name}が「${r.name}」を宣言！`, `ウソだと思ったら「そんなルールねえよ！」${secs(v.phaseTicks)}`, held ? '同じルールは1つしかない。それはあなたが持っているルール……つまり相手はウソ！' : `効き目：${r.does}。外した方が罰（山から2枚＋十円玉1枚）。信じるなら「……あるね」`);
          this.coach.tip(GAME, 'doubt', '突っ込むか、信じるか', '相手は持っていないルールを<b>ハッタリ</b>で言っているかもしれません。ウソだと思えば右下の<b>「そんなルールねえよ！」</b>。当たれば相手が罰、外れたらあなたが罰です。');
        } else c.set('wait', `あなたが「${r.name}」を宣言`, `${name}が突っ込むか考えています……`);
        return;
      }
      case 'play':
        break;
    }
    if (!v.canPlay) {
      c.set('wait', `${name}の番`, `${name}が出す札を考えています`, '待っている間に、次に出す札を選んでおけます');
      return;
    }
    const sel = this.selection(v);
    const f = v.field;
    const fieldText = f ? `場は「${f.rank ? LABEL[f.rank] : 'ジョーカー'}」が${f.count}枚` : '';
    if (!sel.length) {
      if (!f) c.set('turn', 'あなたの番（場は空）', `出したい札をクリックして選ぶ${secs(v.turnTicks)}`, `何を出してもいい。同じ数字なら何枚でも一緒に出せる。弱い札から出すのが基本`);
      else c.set('turn', 'あなたの番', `${fieldText}。これより強い札を${f.count}枚選ぶ${secs(v.turnTicks)}`, `${order}。出せない・出したくないときは「パス」`);
      this.coach.tip(GAME, 'firstTurn', '出し方', '手札をクリックすると持ち上がって選ばれます。選んだら右下の<b>「出す」</b>。出せる札がないときは<b>「パス」</b>（場が流れて相手の番）。');
      return;
    }
    const shape = shapeOf(sel);
    const claimable = RULES.filter((r) => triggers(r.id, sel, v.field) && this.legal(v, sel, r.id));
    if (!shape) c.set('turn', 'あなたの番', '同じ数字の札だけ選んでください', '違う数字は一緒に出せない');
    else if (f && sel.length !== f.count) c.set('turn', 'あなたの番', `場は${f.count}枚出し。同じ${f.count}枚を選ぶ`, `いま${sel.length}枚選んでいます`);
    else if (!this.legal(v, sel, null) && !claimable.length) c.set('turn', 'あなたの番', 'その札では場に勝てません', `${order}。別の札を選ぶか「パス」`);
    else if (claimable.length) {
      c.set('turn', 'あなたの番', '「出す」か、地元ルールを宣言して出す', `宣言できる：${claimable.map((r) => r.name).join('・')}（持っていなくてもハッタリで言える）`);
      this.coach.tip(GAME, 'claim', '地元ルールの宣言', 'この札なら地元ルールを宣言できます。右下に<b>「持ってる」</b>（本当に持っている）か<b>「ハッタリ」</b>（持っていない）のボタンが出ます。ハッタリは突っ込まれると罰。');
    } else c.set('turn', 'あなたの番', '右下の「出す」で場に出す（Enter）', '選び直すときは札をもう一度クリック');
  }

  // ───────── 右下のボタン ─────────
  private updatePanels(v: DaifugoView): void {
    const sel = this.selection(v);
    const secs = Math.ceil(v.phaseTicks / v.tickRate);
    const key = [v.phase, v.toAct, v.canPlay, v.canPass, v.canChallenge, sel.join(','), v.field?.cards.join(',') ?? '', v.revolution, v.jback, v.phase === 'challenge' && v.timed ? secs : 0, v.me.rules.join(','), v.matchWinner, v.gameNo].join('|');
    if (key === this.panelKey) return;
    this.panelKey = key;
    $('#round').textContent = v.gameNo ? `第${v.gameNo}回 / 全${v.games}回` : '';
    const box = $('#actions');
    if (v.phase === 'matchEnd' || v.phase === 'deal' || v.phase === 'gameEnd' || v.phase === 'reveal') {
      box.hidden = true;
      return;
    }
    if (v.canChallenge && v.pending) {
      box.hidden = false;
      const r = RULE[v.pending.rule];
      box.innerHTML = `<p class="panel-title">「${esc(r.name)}」を信じる？</p>
        <button class="doubt" data-act="doubt">そんなルールねえよ！<small>ウソだと思う（D）</small></button>
        <button data-act="accept">……あるね<small>信じて通す（A）</small></button>`;
      return;
    }
    if (!v.canPlay) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    const plainOk = this.legal(v, sel, null);
    const claims = RULES.filter((r) => sel.length && triggers(r.id, sel, v.field)).map((r) => {
      const ok = this.legal(v, sel, r.id);
      const held = v.me.rules.includes(r.id);
      return `<button class="claim ${held ? 'held' : 'bluff'}" data-act="claim" data-rule="${r.id}" ${ok ? '' : 'disabled'}>「${esc(r.name)}」と宣言して出す<small>${held ? '持ってる（本当）' : 'ハッタリ（持っていない）'}：${esc(r.does)}</small></button>`;
    });
    box.innerHTML = `<p class="panel-title">${sel.length ? `${sel.length}枚選択中` : '札を選んでください'}</p>${claims.join('')}
      <div class="row two"><button class="raise" data-act="play" ${plainOk ? '' : 'disabled'}>出す<small>Enter</small></button><button class="no" data-act="pass" ${v.canPass ? '' : 'disabled'}>パス<small>P</small></button></div>`;
  }
}

