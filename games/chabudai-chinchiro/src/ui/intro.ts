// 初めての人向けの図解（3枚）。

import type { Slide } from '@ochanoma/kit/guide';

const die = (x: number, y: number, n: number) => {
  const pips: Record<number, [number, number][]> = {
    1: [[0, 0]],
    2: [[-8, -8], [8, 8]],
    3: [[-9, -9], [0, 0], [9, 9]],
    4: [[-8, -8], [8, -8], [-8, 8], [8, 8]],
    5: [[-9, -9], [9, -9], [0, 0], [-9, 9], [9, 9]],
    6: [[-8, -10], [8, -10], [-8, 0], [8, 0], [-8, 10], [8, 10]],
  };
  return `<g transform="translate(${x} ${y})"><rect x="-17" y="-17" width="34" height="34" rx="7" fill="#f7f2e6" stroke="#b8a77f" stroke-width="2"/>${pips[n].map(([a, b]) => `<circle cx="${a}" cy="${b}" r="${n === 1 ? 7 : 4}" fill="${n === 1 ? '#c0261d' : '#1d1a17'}"/>`).join('')}</g>`;
};

const bowl = (x: number, y: number) => `<path d="M${x - 70} ${y - 20} Q${x} ${y + 60} ${x + 70} ${y - 20} Z" fill="#1d1310" stroke="#8a6a3a" stroke-width="3"/>`;

export const CHINCHIRO_SLIDES: Slide[] = [
  {
    title: 'サイコロ3個の役で勝負',
    art: `<svg viewBox="0 0 560 200" font-family="serif">
      ${bowl(120, 110)}${die(95, 95, 4)}${die(125, 108, 5)}${die(150, 92, 6)}
      <text x="120" y="172" text-anchor="middle" font-size="16" fill="#ffd27a" font-weight="bold">4・5・6＝シゴロ（強い）</text>
      <text x="260" y="60" font-size="17" fill="#efe3c4">2個同じなら、残り1個が「目」</text>
      ${die(290, 100, 3)}${die(328, 100, 3)}${die(366, 100, 5)}
      <text x="400" y="108" font-size="18" fill="#ffd27a" font-weight="bold">→ 5の目</text>
      <text x="260" y="160" font-size="16" fill="#efe3c4">1・2・3（ヒフミ）や器の外は負け</text>
    </svg>`,
    text: '親と子が順番に、器へサイコロ3個を振る。<b>強い役を出した方の勝ち</b>。役が出なければ<b>3回まで振り直せる</b>。子は最初に賭け金（1〜3枚）を決める。',
  },
  {
    title: '相手のサイコロが転がっている間に……',
    art: `<svg viewBox="0 0 560 200" font-family="serif">
      <g transform="translate(150 120) rotate(-28)"><ellipse rx="110" ry="22" fill="#7a3a18" stroke="#3d200c" stroke-width="4"/><rect x="-60" y="18" width="10" height="34" fill="#3d200c"/><rect x="50" y="18" width="10" height="34" fill="#3d200c"/></g>
      ${die(90, 40, 6)}${die(140, 30, 1)}${die(200, 50, 4)}
      <text x="300" y="80" font-size="26" fill="#ffd27a" font-weight="bold">ちゃぶ台返し！</text>
      <text x="300" y="116" font-size="17" fill="#efe3c4">いい目が出そうなら、ひっくり返して</text>
      <text x="300" y="142" font-size="17" fill="#efe3c4">振り直しにさせる（1試合3回まで）</text>
    </svg>`,
    text: '相手のサイコロが<b>転がっている間だけ</b>、右下の<b>「ちゃぶ台返し！」</b>が押せる。いい目が出そうなら返して振り直させよう。',
  },
  {
    title: '返されたら押さえ込み',
    art: `<svg viewBox="0 0 560 200" font-family="serif">
      <text x="40" y="60" font-size="20" fill="#efe3c4">①型を同時に出す（じゃんけんのように相性がある）</text>
      <text x="40" y="104" font-size="20" fill="#efe3c4">②連打！ 力が勝った方の勝ち</text>
      <text x="40" y="150" font-size="17" fill="#ffd27a">箸に立てかかる・鏡餅に乗る・金魚鉢に入る</text>
      <text x="40" y="176" font-size="17" fill="#ffd27a">……卓の上の物にサイコロが絡むと、特別な役になる</text>
    </svg>`,
    text: '返された側は<b>押さえ込み</b>で抵抗できる。まず型を選び、次に<b>連打</b>。勝てば返しは失敗。卓の上の小物や、ときどき来る家族も勝負に絡んでくる。',
  },
];
