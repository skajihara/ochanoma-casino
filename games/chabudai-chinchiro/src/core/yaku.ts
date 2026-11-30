// 役の判定と強さ。

export type YakuKind =
  | 'hashidachi'
  | 'pinzoro'
  | 'zorome'
  | 'shigoro'
  | 'me'
  | 'menashi'
  | 'shonben'
  | 'miso'
  | 'jogai'
  | 'hifumi'
  | 'kagami'
  | 'deco'
  | 'kingyo'
  | 'kami';

export interface Yaku {
  kind: YakuKind;
  /** 目（ゾロ目・目の数字） */
  n: number;
  /** 強さ（大きいほど強い） */
  rank: number;
  /** 勝ったときの倍率 */
  winMult: number;
  /** 負けたときの支払い倍率（ヒフミ・みそ・場外は倍払い） */
  losePenalty: number;
  /** 振り直しなしでその人の番が終わる（目なしはやり直し） */
  final: boolean;
  /** 親が出したら子は振らずに勝負が決まる */
  instant: boolean;
  faces: number[];
}

export const YAKU_NAMES: Record<YakuKind, string> = {
  hashidachi: '箸立ち',
  pinzoro: 'ピンゾロ',
  zorome: 'ゾロ目',
  shigoro: 'シゴロ',
  me: '目',
  menashi: '目なし',
  shonben: 'ションベン',
  miso: 'みそ',
  jogai: '場外',
  hifumi: 'ヒフミ',
  kagami: '鏡',
  deco: 'デコレーション',
  kingyo: '金魚すくい',
  kami: '噛み',
};

/** 卓の上の物で決まる役（サイコロの目は関係ない） */
export type SpecialKind = 'hashidachi' | 'shonben' | 'miso' | 'jogai' | 'kagami' | 'deco' | 'kingyo' | 'kami';

const KANJI = ['', '一', '二', '三', '四', '五', '六'];

export function yakuLabel(y: Yaku): string {
  if (y.kind === 'zorome') return `${KANJI[y.n]}のゾロ目`;
  if (y.kind === 'me') return `${KANJI[y.n]}の目`;
  return YAKU_NAMES[y.kind];
}

function mk(kind: YakuKind, rank: number, winMult: number, losePenalty: number, instant: boolean, faces: number[], n = 0): Yaku {
  return { kind, n, rank, winMult, losePenalty, final: kind !== 'menashi', instant, faces };
}

/** サイコロの上の目から役を出す（弟に1個取られた局は2個） */
export function evalFaces(faces: number[]): Yaku {
  const f = [...faces].sort((a, b) => a - b);
  if (f.length === 2) {
    // 2個：揃えばゾロ目（ただし倍率は控えめ）、揃わなければ大きいほうが目。目なしはない
    const [x, y] = f;
    if (x === y) return x === 1 ? mk('pinzoro', 90, 3, 1, true, f, 1) : mk('zorome', 80 + x, 2, 1, false, f, x);
    return mk('me', 10 + y, 1, 1, false, f, y);
  }
  const [a, b, c] = f;
  if (a === b && b === c) {
    return a === 1 ? mk('pinzoro', 90, 5, 1, true, f, 1) : mk('zorome', 80 + a, 3, 1, false, f, a);
  }
  if (a === 4 && b === 5 && c === 6) return mk('shigoro', 70, 2, 1, false, f);
  if (a === 1 && b === 2 && c === 3) return mk('hifumi', 1, 1, 2, true, f);
  if (a === b) return mk('me', 10 + c, 1, 1, false, f, c);
  if (b === c) return mk('me', 10 + a, 1, 1, false, f, a);
  return mk('menashi', 5, 1, 1, false, f);
}

export function specialYaku(kind: SpecialKind, faces: number[]): Yaku {
  switch (kind) {
    case 'kagami':
      return mk('kagami', 95, 4, 1, true, faces);
    case 'deco':
      return mk('deco', 85, 3, 1, false, faces);
    case 'kingyo':
      return mk('kingyo', 75, 2, 1, false, faces);
    case 'kami':
      return mk('kami', 2, 1, 2, true, faces);
    case 'hashidachi':
      return mk('hashidachi', 100, 5, 1, true, faces);
    case 'shonben':
      return mk('shonben', 3, 1, 1, true, faces);
    case 'miso':
      return mk('miso', 2, 1, 2, true, faces);
    case 'jogai':
      return mk('jogai', 2, 1, 2, true, faces);
  }
}

/** 勝敗：+1 なら a の勝ち、-1 なら b の勝ち、0 は引き分け */
export function compareYaku(a: Yaku, b: Yaku): -1 | 0 | 1 {
  return a.rank > b.rank ? 1 : a.rank < b.rank ? -1 : 0;
}

/** 勝者が受け取る枚数（賭け金 × 倍率） */
export function payout(winner: Yaku, loser: Yaku, stake: number): number {
  return stake * Math.max(winner.winMult, loser.losePenalty);
}

/** 3回目を返されて振れなくなったときの「目なし」 */
export function menashiFinal(): Yaku {
  return { kind: 'menashi', n: 0, rank: 5, winMult: 1, losePenalty: 1, final: true, instant: false, faces: [] };
}
