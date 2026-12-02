// 相手のキャラ。地元ルールの言い張り方（嘘のつき方）と、突っ込み癖が違う。

export type LineKey = 'greet' | 'claim' | 'doubt' | 'accept' | 'caught' | 'proved' | 'wrongDoubt' | 'rightDoubt' | 'win' | 'lose' | 'matchWin' | 'matchLose' | 'pass';

export interface Personality {
  id: 'tome' | 'kenji' | 'shigeru';
  name: string;
  title: string;
  blurb: string;
  /** 持っていないルールを言い張る傾向 */
  liar: number;
  /** 「そんなルールねえよ」と言いたがる傾向 */
  doubter: number;
  /** 本当に持っているルールでも、使うのをためらう */
  shy: number;
  lines: Record<LineKey, string[]>;
}

export const PERSONALITIES: Personality[] = [
  {
    id: 'tome',
    name: 'トメ',
    title: 'ばあちゃん',
    blurb: '昔からのルールしか言わない（嘘はほとんどつかない）。突っ込まれると傷つく',
    liar: 0.05,
    doubter: 0.3,
    shy: 0.1,
    lines: {
      greet: ['ばあちゃんの田舎のルールでやるでね', '大富豪かね、懐かしいねえ'],
      claim: ['昔からこうやったよ', 'ばあちゃんとこではね'],
      doubt: ['そんなん聞いたことないわ', 'それは嘘やろ'],
      accept: ['そうかね', 'ほうほう'],
      caught: ['あら、ばれた', 'ばあちゃんの勘違いやったわ'],
      proved: ['ほら、ちゃんとあるやろ', '嘘なんかつかんよ'],
      wrongDoubt: ['あら、あったん', 'ごめんねえ'],
      rightDoubt: ['ほれ見たことか'],
      win: ['あがり', 'ありがとね'],
      lose: ['負けてしもた'],
      matchWin: ['ばあちゃんの勝ち'],
      matchLose: ['強いねえ。みかんお食べ'],
      pass: ['パスやね', 'ばあちゃんは出せんわ'],
    },
  },
  {
    id: 'kenji',
    name: 'ケンジ',
    title: '兄ちゃん',
    blurb: '息をするように地元ルールを言い張る。でも突っ込みにも弱い',
    liar: 0.45,
    doubter: 0.45,
    shy: 0,
    lines: {
      greet: ['俺の地元ルールでいいっすよね', 'え、8切りないとこ住んでたんすか'],
      claim: ['地元じゃ常識っすよ', 'これ全国共通っしょ'],
      doubt: ['そんなルールねえよ！', 'それどこの地元っすか'],
      accept: ['……まあ、あるか', 'うーん、通します'],
      caught: ['いや東京ではあるんすよ', 'すんませんでした'],
      proved: ['ほら〜あるじゃないすか', 'ちゃんと持ってますって'],
      wrongDoubt: ['マジであるんすか', 'うわ、あったわ'],
      rightDoubt: ['ほらね、ないっしょ', 'はい嘘〜'],
      win: ['上がりっす'],
      lose: ['うわ、負けた'],
      matchWin: ['地元ルールの勝ちっすね'],
      matchLose: ['……地元に帰ります'],
      pass: ['パスで', 'ここは様子見っす'],
    },
  },
  {
    id: 'shigeru',
    name: 'シゲル',
    title: 'おとん',
    blurb: '嘘は大勝負でしかつかない。人の言うことはまず疑う',
    liar: 0.2,
    doubter: 0.7,
    shy: 0.25,
    lines: {
      greet: ['ルールはな、言ったもん勝ちや', 'お父さんの地元のルールでいくぞ'],
      claim: ['これはな、昔からある', '知らんのか'],
      doubt: ['そんなルールはない', '嘘をつくな'],
      accept: ['……ふん、ええやろ', '通したる'],
      caught: ['……ちょっと風呂入ってくる', 'む、今のはなしや'],
      proved: ['だから言うたやろ', 'お父さんは嘘はつかん'],
      wrongDoubt: ['……あったんか', 'ぬう'],
      rightDoubt: ['ほれみい', 'お父さんの目はごまかせん'],
      win: ['上がりや'],
      lose: ['くっ'],
      matchWin: ['まだまだやな'],
      matchLose: ['……今日はこのへんにしといたる'],
      pass: ['パスや', '……'],
    },
  },
];
