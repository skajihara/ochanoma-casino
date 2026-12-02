// CPUの性格。数値で打ち筋を変え、セリフで笑わせる。

export type LineKey =
  | 'greet'
  | 'bet'
  | 'raise'
  | 'call'
  | 'check'
  | 'fold'
  | 'flick'
  | 'scribble'
  | 'sawYou'
  | 'gotSeen'
  | 'blackout'
  | 'win'
  | 'lose'
  | 'bluffWin'
  | 'matchWin'
  | 'matchLose'
  /** マジックの文字がテカって、偽物だと見抜いた */
  | 'markerSeen'
  /** ハッタリが勝負でばれた */
  | 'caught'
  /** 電球が付け替えられた */
  | 'relight'
  /** 場が大きくなった */
  | 'bigPot';

export interface Personality {
  id: 'tome' | 'kenji' | 'shigeru';
  name: string;
  title: string;
  blurb: string;
  /** 考える時間 [s] */
  think: [number, number];
  /** 強気さ。ベット・レイズの基準が下がる */
  aggression: number;
  /** ハッタリの頻度 */
  bluff: number;
  /** 慎重さ。コールの基準が上がる */
  caution: number;
  /** 電球を弾いて相手の札を見ようとする頻度 */
  flickiness: number;
  /** マジックを使う頻度 */
  inkUse: number;
  /** 2つの数字が見えたとき、小さい方を本物と疑う度合い（0.5で中立） */
  suspectLow: number;
  /**
   * 考える時間に出る癖（プレイヤーが読むためのもの）
   * fastWhenStrong：強い札ほど即決／slowWhenStrong：強い札ほどじっくり／chattyWhenBluff：ハッタリのときは早口で即決
   */
  tell: 'fastWhenStrong' | 'slowWhenStrong' | 'chattyWhenBluff';
  lines: Record<LineKey, string[]>;
}

export const PERSONALITIES: Personality[] = [
  {
    id: 'tome',
    name: 'トメ',
    title: 'ばあちゃん',
    blurb: '慎重で嘘は少ない。いい札のときほど、じっくり考える。',
    think: [2.2, 4.5],
    aggression: 0.15,
    bluff: 0.06,
    caution: 0.55,
    flickiness: 0.3,
    inkUse: 0.2,
    suspectLow: 0.5,
    tell: 'slowWhenStrong',
    lines: {
      greet: ['お手柔らかにねえ', 'ばあちゃん、目は悪いけど札はよう見えるよ'],
      bet: ['ちょっとだけ乗せようかね', 'これくらいなら、ええかね'],
      raise: ['あらあら、ばあちゃんも乗るよ', 'まだまだ若いもんには負けんよ'],
      call: ['付き合うよ', 'はいはい'],
      check: ['様子見しようかね', 'お茶でも飲もうかね'],
      fold: ['やめとこ。お茶がおいしいわ', 'ばあちゃん、無理はせんのよ'],
      flick: ['電球がほこりかぶっとるねえ', 'よいしょ'],
      scribble: ['ちょっと書き物をね', 'メモ、メモ'],
      sawYou: ['あら……見えちゃった', 'ばあちゃん、老眼でも見えるのよ'],
      gotSeen: ['あらやだ、見えた？', 'のぞかんといてよ'],
      blackout: ['あら、真っ暗', 'じいさん、電球！'],
      win: ['あらまあ', 'ありがとねえ'],
      lose: ['あらあら', 'お小遣いあげたと思えばええね'],
      bluffWin: ['ばあちゃんにも、嘘くらいつけるのよ'],
      matchWin: ['また遊びにおいでね'],
      matchLose: ['強いねえ。羊羹お食べ'],
      markerSeen: ['その字だけ、てかてかしとるねえ', 'マジックの字は光るんよ。ばあちゃん知っとる'],
      caught: ['あらまあ、ばれてしもた', 'ばあちゃんの嘘は下手やねえ'],
      relight: ['あら、明るい', '店主さん、ありがとねえ'],
      bigPot: ['あらあら、大ごとになってきたねえ', 'お茶がこぼれそうやわ'],
    },
  },
  {
    id: 'kenji',
    name: 'ケンジ',
    title: '兄ちゃん',
    blurb: 'ハッタリ屋。電球もマジックも惜しまない。嘘をつくときは口数が増える。',
    think: [1.0, 3.2],
    aggression: 0.55,
    bluff: 0.42,
    caution: 0.1,
    flickiness: 0.85,
    inkUse: 0.9,
    suspectLow: 0.62,
    tell: 'chattyWhenBluff',
    lines: {
      greet: ['俺、こういうの負けたことないんで', 'よろしくっす。手加減しないっすよ'],
      bet: ['乗せとくわ', 'いっとこか'],
      raise: ['上乗せ！ビビった？', 'まだまだいくでしょ'],
      call: ['受けるよ', 'はいはい、見せてもらいましょ'],
      check: ['ステイで', 'とりあえず回すわ'],
      fold: ['今日はこのくらいにしといたるわ', 'あー、ないわ'],
      flick: ['ほい、ほいっと', '電球チェーック'],
      scribble: ['サインの練習っす', 'へへ、芸術作品'],
      sawYou: ['はい見えたー', 'その札、透けてるっすよ'],
      gotSeen: ['見たっしょ今！', 'ちょ、見ないで！'],
      blackout: ['停電！？', '雰囲気出てきた'],
      win: ['ほらね', 'いただきっす'],
      lose: ['は？今のなし', 'ちょっと待って'],
      bluffWin: ['ブタでしたー！', '信じた？信じちゃった？'],
      matchWin: ['だから言ったじゃん'],
      matchLose: ['……次は本気出すわ'],
      markerSeen: ['その数字、テカってるっすよ', '油性マジック、光るんすよねえ'],
      caught: ['いや今のは、作戦っす', 'うわ、ばれた'],
      relight: ['明るっ', 'おっちゃん仕事早っ'],
      bigPot: ['盛り上がってきたっすねえ', 'これ負けたら晩飯抜きっすわ'],
    },
  },
  {
    id: 'shigeru',
    name: 'シゲル',
    title: 'おとん',
    blurb: '短気で強気。いい札だと考える前に手が出る。',
    think: [0.4, 1.3],
    aggression: 0.8,
    bluff: 0.25,
    caution: 0.0,
    flickiness: 0.55,
    inkUse: 0.5,
    suspectLow: 0.45,
    tell: 'fastWhenStrong',
    lines: {
      greet: ['よっしゃ、来い！', '晩酌前の一勝負や'],
      bet: ['乗せたる！', 'どや！'],
      raise: ['上や上！', 'なめとったらあかんで'],
      call: ['受けたる', 'よっしゃ見せてみい'],
      check: ['……回したる', 'ほれ'],
      fold: ['今日は酒がまずいわ', 'ちっ'],
      flick: ['おりゃ', 'えいっ'],
      scribble: ['字がきたないのは生まれつきや'],
      sawYou: ['見えとるで', 'ははあ、なるほどな'],
      gotSeen: ['見たな！？', 'こら、見るな'],
      blackout: ['母さん、電球！', 'また切れよった'],
      win: ['どや！', 'よっしゃあ！'],
      lose: ['なんでや！', 'ぐぬぬ'],
      bluffWin: ['ハッタリも実力のうちや'],
      matchWin: ['まだまだ若いもんには負けへん'],
      matchLose: ['……風呂入ってくる'],
      markerSeen: ['その字、光っとるやないか', 'マジックの跡、丸見えや'],
      caught: ['くっ……読まれとったか', 'ハッタリはやめや、やめ'],
      relight: ['おう、明るなった', '店主、ええ仕事や'],
      bigPot: ['大勝負や！', '母さんには内緒やで'],
    },
  },
];
