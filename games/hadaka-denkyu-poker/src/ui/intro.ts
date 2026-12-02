// 初めての人向けの図解（3枚）。

import type { Slide } from '@ochanoma/kit/guide';

const card = (x: number, y: number, label: string, opts: { back?: boolean; lit?: boolean; mirror?: boolean; scrib?: string } = {}) => `
  <g transform="translate(${x} ${y})">
    ${opts.lit ? '<circle r="70" fill="url(#lit)"/>' : ''}
    <rect x="-34" y="-48" width="68" height="96" rx="6" fill="${opts.back ? (opts.lit ? '#f3d9a0' : '#a33a2c') : '#efe3c4'}" stroke="#b8a77f" stroke-width="2"/>
    ${opts.back && !opts.lit ? '<path d="M-28 -42 L28 42 M28 -42 L-28 42" stroke="rgba(239,227,196,.35)" stroke-width="2"/>' : ''}
    ${label ? `<text y="${opts.scrib ? -10 : 12}" text-anchor="middle" font-size="${opts.scrib ? 26 : 36}" font-weight="bold" fill="${opts.lit ? 'rgba(29,18,8,.85)' : '#1d1a17'}" ${opts.mirror ? 'transform="scale(-1 1)"' : ''}>${label}</text>` : ''}
    ${opts.scrib ? `<text y="32" text-anchor="middle" font-size="26" font-weight="900" fill="${opts.lit ? 'rgba(29,18,8,.85)' : '#1d1a17'}" ${opts.mirror ? 'transform="scale(-1 1) rotate(4)"' : 'transform="rotate(-4)"'}>${opts.scrib}</text>` : ''}
  </g>`;

const defs = '<defs><radialGradient id="lit"><stop offset="0" stop-color="rgba(255,220,150,.7)"/><stop offset="1" stop-color="rgba(255,220,150,0)"/></radialGradient></defs>';

const bulb = (x: number, y: number, ang: number) => `
  <g transform="translate(${x} 0) rotate(${ang})">
    <line x1="0" y1="0" x2="0" y2="${y}" stroke="#a89070" stroke-width="2"/>
    <circle cy="${y}" r="13" fill="#ffd27a"/><circle cy="${y}" r="26" fill="rgba(255,210,122,.25)"/>
  </g>`;

export const POKER_SLIDES: Slide[] = [
  {
    title: '1枚ずつの数字勝負',
    art: `<svg viewBox="0 0 560 200" font-family="serif">${defs}
      ${card(130, 100, '7')}${card(300, 100, '11')}
      <text x="130" y="175" text-anchor="middle" font-size="16" fill="#efe3c4">あなた</text>
      <text x="300" y="175" text-anchor="middle" font-size="16" fill="#efe3c4">相手</text>
      <text x="215" y="110" text-anchor="middle" font-size="22" fill="#efe3c4">対</text>
      <text x="390" y="80" font-size="20" fill="#ffd27a" font-weight="bold">大きい方が勝ち</text>
      <text x="390" y="112" font-size="16" fill="#efe3c4">（1〜13の数字）</text>
      <text x="390" y="144" font-size="16" fill="#efe3c4">十円玉を賭けて勝負</text>
    </svg>`,
    text: '札は1人1枚。<b>自分の札は見えるけれど、相手の札は裏しか見えない</b>。十円玉を賭けて、<b>チェック（そのまま）・ベット（賭ける）・コール（受ける）・降りる</b>で勝負する。',
  },
  {
    title: '裸電球が揺れると、札が透ける',
    art: `<svg viewBox="0 0 560 200" font-family="serif">${defs}
      ${bulb(280, 120, 30)}
      ${card(150, 120, '11', { back: true, lit: true, mirror: true })}
      <text x="150" y="190" text-anchor="middle" font-size="15" fill="#efe3c4">相手の札（裏）</text>
      <text x="320" y="100" font-size="18" fill="#efe3c4">電球が相手の後ろに来ると</text>
      <text x="320" y="132" font-size="22" fill="#ffd27a" font-weight="bold">数字が裏から透ける</text>
      <text x="320" y="162" font-size="15" fill="#efe3c4">（自分の側に来ると、自分のが透ける）</text>
    </svg>`,
    text: '天井の電球が<b>相手の側に振れると、相手の札の数字が透けて見える</b>。こちら側に振れたら、こちらの数字が相手にばれる。右上の図で、いまどちらに振れているか分かる。',
  },
  {
    title: '電球を弾く・落書きでだます',
    art: `<svg viewBox="0 0 560 200" font-family="serif">${defs}
      ${bulb(110, 110, -25)}
      <text x="40" y="186" font-size="16" fill="#efe3c4">自分の番に「弾く」</text>
      ${card(330, 100, '4', { scrib: '12' })}
      <text x="380" y="70" font-size="17" fill="#efe3c4">配られた直後、</text>
      <text x="380" y="100" font-size="20" fill="#ffd27a" font-weight="bold">マジックで偽の数字</text>
      <text x="380" y="130" font-size="17" fill="#efe3c4">を書き足せる</text>
      <text x="380" y="160" font-size="15" fill="#efe3c4">（透けると2つ見える）</text>
    </svg>`,
    text: '自分の番に1回、<b>電球を弾いて</b>相手の側へ揺らせる（でも振り子なので、やがて戻ってくる）。札には<b>偽の数字を書き足して</b>、どちらが本物か分からなくできる。',
  },
];
