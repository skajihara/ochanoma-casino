// 相手のキャラ。腕前（難易度）とは別に、細工の好みとクセを持つ。

export type LineKey =
  | 'greet'
  | 'gotJoker'
  | 'passedJoker'
  | 'decoy'
  | 'shuffle'
  | 'think'
  | 'raise'
  | 'accept'
  | 'foldBet'
  | 'win'
  | 'lose'
  | 'matchWin'
  | 'matchLose'
  | 'sawFold'
  | 'timeout';

export interface Personality {
  id: 'tome' | 'kenji' | 'shigeru';
  name: string;
  title: string;
  blurb: string;
  /** ジョーカーを持つと、ついそれを飛び出させてしまう（あるある） */
  popsJoker: number;
  /** 細工の好み（折る・シミ）。0〜1 */
  folder: number;
  stainer: number;
  /** 混ぜる回数の多さ */
  shuffler: number;
  /** 上乗せの気の強さ */
  bold: number;
  lines: Record<LineKey, string[]>;
}

export const PERSONALITIES: Personality[] = [
  {
    id: 'tome',
    name: 'トメ',
    title: 'ばあちゃん',
    blurb: 'ジョーカーを持つと、なぜかその札だけ飛び出ている',
    popsJoker: 0.55,
    folder: 0.3,
    stainer: 0.2,
    shuffler: 0.3,
    bold: 0.3,
    lines: {
      greet: ['このトランプも長いこと使うとるねえ', 'ジョーカーの角が折れとるのは、みんな知っとるよ'],
      gotJoker: ['あらまあ', 'おやおや……'],
      passedJoker: ['ほっほっほ', 'ばあちゃんの勝ちかねえ'],
      decoy: ['ちょっと角がね', '指が滑ったわ'],
      shuffle: ['よう混ぜとかんとね'],
      think: ['どれにしようかねえ', 'うーん、これかねえ'],
      raise: ['もう一枚、乗せとこうかね'],
      accept: ['ええよ'],
      foldBet: ['やめとくわ'],
      win: ['ありがとね', 'ほい、上がり'],
      lose: ['あらら、ババ持ちやわ'],
      matchWin: ['ばあちゃんの勝ち。お茶にしようか'],
      matchLose: ['強いねえ。みかんお食べ'],
      sawFold: ['その角、さっき折ったやつやね'],
      timeout: ['あら、時間？'],
    },
  },
  {
    id: 'kenji',
    name: 'ケンジ',
    title: '兄ちゃん',
    blurb: 'とにかく混ぜる。細工もせんべいも遠慮なし',
    popsJoker: 0.1,
    folder: 0.6,
    stainer: 0.7,
    shuffler: 0.9,
    bold: 0.6,
    lines: {
      greet: ['このトランプ、もうボロボロっすね', '折れてるのジョーカーっすよね。知ってる知ってる'],
      gotJoker: ['うわ', 'マジか'],
      passedJoker: ['あざーす', 'はいババ持ち〜'],
      decoy: ['あ、せんべいの手で触っちゃった', 'ちょっと折っとこ'],
      shuffle: ['はい混ぜまーす', 'シャッフルシャッフル'],
      think: ['これ……いや、こっち', 'どれっすかね〜'],
      raise: ['乗せます', '一枚追加で'],
      accept: ['受けるっす'],
      foldBet: ['今のはやめとくっす'],
      win: ['上がりっす'],
      lose: ['ババ残った〜'],
      matchWin: ['俺の勝ちっすね'],
      matchLose: ['……次は折り目全部覚えてきます'],
      sawFold: ['今その札、折ったっすよね'],
      timeout: ['え、もう？'],
    },
  },
  {
    id: 'shigeru',
    name: 'シゲル',
    title: 'おとん',
    blurb: 'せんべいを食べながら打つ。混ぜない。賭けは強気',
    popsJoker: 0.2,
    folder: 0.15,
    stainer: 0.8,
    shuffler: 0.15,
    bold: 0.85,
    lines: {
      greet: ['このトランプはな、お前が生まれる前からある', 'せんべい取ってくれ'],
      gotJoker: ['……む', 'ぬう'],
      passedJoker: ['ふっ', 'よし'],
      decoy: ['（ボリボリ）', 'おっと、油が'],
      shuffle: ['混ぜたぞ'],
      think: ['…………', 'これだな'],
      raise: ['倍や', '乗せる'],
      accept: ['受けて立つ'],
      foldBet: ['……今日はやめとく'],
      win: ['上がりや'],
      lose: ['くっ'],
      matchWin: ['まだまだやな'],
      matchLose: ['……風呂入ってくる'],
      sawFold: ['今、折ったな'],
      timeout: ['ん？'],
    },
  },
];
