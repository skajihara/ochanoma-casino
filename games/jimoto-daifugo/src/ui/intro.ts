// 初めての人向けの図解（3枚）。

import type { Slide } from '@ochanoma/kit/guide';

const card = (x: number, y: number, label: string, red = false, rot = 0, glow = false) => `
  <g transform="translate(${x} ${y}) rotate(${rot})">
    ${glow ? '<rect x="-34" y="-48" width="68" height="96" rx="8" fill="none" stroke="#ffd27a" stroke-width="5"/>' : ''}
    <rect x="-28" y="-42" width="56" height="84" rx="5" fill="#fbf7ee" stroke="#cbb98f" stroke-width="2"/>
    <text y="12" text-anchor="middle" font-size="28" font-weight="bold" fill="${red ? '#c0261d' : '#1d1a17'}">${label}</text>
  </g>`;

const tent = (x: number, y: number, name: string, open = true) => `
  <g transform="translate(${x} ${y})">
    <rect x="-62" y="-26" width="124" height="52" rx="6" fill="${open ? '#fbf3dc' : '#6b3d1f'}" stroke="${open ? '#b8342a' : '#3d200c'}" stroke-width="4"/>
    <text y="9" text-anchor="middle" font-size="${open ? 24 : 18}" font-weight="bold" fill="${open ? '#8c1f17' : '#e9cf98'}">${name}</text>
  </g>`;

export const DAIFUGO_SLIDES: Slide[] = [
  {
    title: '大富豪：手札を先になくした方の勝ち',
    art: `<svg viewBox="0 0 560 200" font-family="serif">
      <text x="20" y="30" font-size="16" fill="#efe3c4">場の札</text>
      ${card(60, 105, '6', true)}
      <text x="112" y="112" font-size="34" fill="#ffd27a">→</text>
      ${card(180, 105, '9', false, 0, true)}
      <text x="150" y="182" font-size="15" fill="#efe3c4">より強い札を、同じ枚数で出す</text>
      <text x="330" y="60" font-size="17" fill="#efe3c4">強さ</text>
      <text x="330" y="96" font-size="20" fill="#ffd27a" font-weight="bold">3＜4＜…＜K＜A＜2</text>
      <text x="330" y="126" font-size="17" fill="#efe3c4">いちばん強いのはジョーカー</text>
      <text x="330" y="160" font-size="17" fill="#efe3c4">出せなければ「パス」→場が流れる</text>
    </svg>`,
    text: '自分の番には、<b>場の札より強い札を同じ枚数</b>で出す（場が空なら何でもいい）。出せないときは<b>パス</b>。手札を先になくした方が、相手の残り枚数に応じて十円玉をもらう。',
  },
  {
    title: '地元ルールを、こっそり2つ持っている',
    art: `<svg viewBox="0 0 560 200" font-family="serif">
      ${tent(100, 60, '8切り')}${tent(240, 60, '救急車')}
      <text x="170" y="112" text-anchor="middle" font-size="15" fill="#efe3c4">あなたの地元ルール（相手には見えない）</text>
      ${card(80, 160, '8', false, -6)}
      <text x="128" y="168" font-size="18" fill="#ffd27a" font-weight="bold">8を出して「8切り！」→ 場が流れて、もう一度出せる</text>
    </svg>`,
    text: '配られた<b>地元ルールの札</b>は手前に置いてある。条件に合う札を出すときに、<b>右下のボタンで宣言</b>すると効き目が出る。',
  },
  {
    title: '持っていなくても言い張れる',
    art: `<svg viewBox="0 0 560 200" font-family="serif">
      ${tent(90, 56, '？', false)}
      <text x="160" y="50" font-size="18" fill="#efe3c4">相手「うちの地元じゃ</text>
      <text x="160" y="76" font-size="18" fill="#efe3c4">　　　8切りやから」</text>
      <text x="30" y="128" font-size="22" fill="#e8a29a" font-weight="bold">「そんなルールねえよ！」</text>
      <text x="30" y="162" font-size="16" fill="#efe3c4">ウソなら相手が罰、本当ならあなたが罰</text>
      <text x="30" y="186" font-size="16" fill="#efe3c4">（罰：山から2枚引いて、十円玉1枚払う）</text>
    </svg>`,
    text: '持っていないルールでも<b>ハッタリで宣言</b>できる。相手の宣言がウソだと思ったら<b>「そんなルールねえよ！」</b>。信じるなら<b>「……あるね」</b>。外した方が罰を受ける。',
  },
];
