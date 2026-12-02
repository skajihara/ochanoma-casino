// 初めての人向けの図解（3枚）。

import type { Slide } from '@ochanoma/kit/guide';

const back = (x: number, y: number, opts: { fold?: boolean; stain?: boolean; label?: string; rot?: number; glow?: boolean } = {}) => `
  <g transform="translate(${x} ${y}) rotate(${opts.rot ?? 0})">
    ${opts.glow ? '<rect x="-38" y="-52" width="76" height="104" rx="8" fill="none" stroke="#ffd27a" stroke-width="5"/>' : ''}
    <path d="M${opts.fold ? -14 : -30} -46 H26 Q30 -46 30 -42 V42 Q30 46 26 46 H-26 Q-30 46 -30 42 V${opts.fold ? -30 : -42} ${opts.fold ? '' : 'Q-30 -46 -26 -46'} Z" fill="#a32c26" stroke="#f2e9d6" stroke-width="4"/>
    <path d="M-22 -36 L22 36 M22 -36 L-22 36 M0 -40 L0 40" stroke="rgba(242,233,214,.35)" stroke-width="2"/>
    ${opts.fold ? '<path d="M-14 -46 L-30 -30 L-14 -30 Z" fill="#fbf6ea" stroke="#5a3d22" stroke-width="1.5"/>' : ''}
    ${opts.stain ? '<ellipse cx="8" cy="10" rx="13" ry="10" fill="rgba(250,215,120,.75)"/>' : ''}
    ${opts.label ? `<text y="72" text-anchor="middle" font-size="15" fill="#efe3c4">${opts.label}</text>` : ''}
  </g>`;

const face = (x: number, y: number, label: string, red = false, rot = 0) => `
  <g transform="translate(${x} ${y}) rotate(${rot})">
    <rect x="-30" y="-46" width="60" height="92" rx="5" fill="#fbf7ee" stroke="#cbb98f" stroke-width="2"/>
    <text y="12" text-anchor="middle" font-size="34" font-weight="bold" fill="${red ? '#c0261d' : '#1d1a17'}">${label}</text>
  </g>`;

const arrow = (x1: number, y1: number, x2: number, y2: number) =>
  `<path d="M${x1} ${y1} Q${(x1 + x2) / 2} ${Math.min(y1, y2) - 40} ${x2} ${y2}" fill="none" stroke="#ffd27a" stroke-width="4" marker-end="url(#ah)"/>`;

const defs = '<defs><marker id="ah" markerWidth="10" markerHeight="10" refX="6" refY="5" orient="auto"><path d="M0 0 L10 5 L0 10 Z" fill="#ffd27a"/></marker></defs>';

export const TRUMP_SLIDES: Slide[] = [
  {
    title: 'ふたりでババ抜き',
    art: `<svg viewBox="0 0 560 200" font-family="serif">${defs}
      <text x="110" y="24" text-anchor="middle" font-size="16" fill="#efe3c4">相手の手</text>
      ${back(70, 100)}${back(110, 96, { glow: true })}${back(150, 100)}
      ${arrow(130, 60, 300, 70)}
      <text x="280" y="190" text-anchor="middle" font-size="16" fill="#efe3c4">引いた札と同じ数字があれば……</text>
      ${face(300, 110, '7♥', true, -6)}${face(360, 110, '7♠', false, 6)}
      <text x="425" y="100" font-size="22" fill="#ffd27a" font-weight="bold">そろったら</text>
      <text x="425" y="130" font-size="22" fill="#ffd27a" font-weight="bold">2枚とも捨てる</text>
    </svg>`,
    text: '相手の手から<b>1枚引く</b>。同じ数字がそろったら2枚とも捨てる。これを交代でくり返し、最後に<b>ジョーカーが残った方の負け</b>。',
  },
  {
    title: '家のトランプはボロボロ',
    art: `<svg viewBox="0 0 560 200" font-family="serif">
      ${back(110, 96, { fold: true, label: 'ジョーカー', glow: true })}
      ${back(220, 96, { label: 'ふつうの札' })}${back(300, 96, { stain: true, label: 'ふつうの札' })}
      <text x="370" y="70" font-size="19" fill="#efe3c4">ジョーカーだけ</text>
      <text x="370" y="100" font-size="24" fill="#ffd27a" font-weight="bold">左上が折れている</text>
      <text x="370" y="130" font-size="16" fill="#efe3c4">（家族みんな知っている）</text>
    </svg>`,
    text: '相手の札は<b>裏しか見えない</b>けれど、裏の<b>折れ・シミ・破れ</b>は見える。<b>左上が折れた札はジョーカー</b>……のはず。避けて引こう。',
  },
  {
    title: 'だから細工する',
    art: `<svg viewBox="0 0 560 200" font-family="serif">${defs}
      ${back(70, 96, { fold: true })}${back(150, 96, { fold: true })}${back(230, 96, { fold: true, stain: true })}
      <text x="150" y="178" text-anchor="middle" font-size="16" fill="#efe3c4">どれがジョーカー？</text>
      <text x="300" y="60" font-size="18" fill="#efe3c4">相手が引く番に、自分の札に</text>
      <text x="300" y="92" font-size="22" fill="#ffd27a" font-weight="bold">角を折る・油を付ける</text>
      <text x="300" y="124" font-size="18" fill="#efe3c4">→ ジョーカーのそっくりさん</text>
      <text x="300" y="156" font-size="18" fill="#efe3c4">最後に「混ぜる」で並びを隠す</text>
    </svg>`,
    text: 'ジョーカーを持っているときは、相手が引く番に<b>ほかの札も左上を折って</b>おとりを作ろう。10回勝負して、<b>十円玉が多い方の勝ち</b>。',
  },
];
