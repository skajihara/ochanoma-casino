# 裸電球ポーカー

揺れる裸電球の光が当たると手札が透ける、1対1の簡易ポーカー。ブラウザで動く（ビルド後はHTML1ファイル）。

## 開発

```
npm install
npm run dev      # 開発サーバー
npm test         # 単体テスト
npm run build    # dist/index.html を出力
SIM=1 N=40 npx vitest run scripts/sim.test.ts   # CPU同士の総当たり統計
```

## 構成（対人戦を前提にした設計）

```
src/core/   ルール本体。DOM・通信に依存しない純粋なロジック
  config.ts    調整値（すべてここに集約）
  rules.ts     状態遷移：createGame / applyAction / step（固定tick・シード乱数）
  pendulum.ts  電球の振り子と「透け具合」の計算
  view.ts      真の状態 → 席ごとの PlayerView（隠し情報をマスク）
src/match/  対戦進行
  host.ts      権威ホスト。席ごとの Controller から操作を受け、tickを進め、ビューを配る
  human.ts     ローカルの人間用 Controller
  transport.ts 通信対戦の差し込み口（RemoteController、ループバック）
src/ai/     CPU（PlayerView だけで判断する Controller）と性格
src/ui/     描画（PlayerView だけを見る）、音、画面
```

- 真の状態（相手の札・落書きの中身）を持つのはホストだけ。人間のUI・CPU・通信相手は `PlayerView` しか受け取らない
- 操作の送り主の席はホストが決める（相手が他人の席を名乗っても無効）
- 同じシード＋同じ操作列なら同じ結果（テストで確認）
- 通信対戦は、ホスト側で相手の席に `RemoteController` を置き、WebRTC等の `Transport` を実装すれば足りる。相手側のUIは現在の描画をそのまま使える

## CPUの難易度

キャラ（打ち方の個性）と難易度（腕前）は別の軸。どの難易度も、見られるのは自分の席から見える情報だけ。

| | やさしい | ふつう | つよい |
|---|---|---|---|
| 考える時間の癖 | ほぼ素直に出る | たまに崩す | 見せておいて、大きな場で逆の癖を見せる |
| 相手の記憶 | なし | 局をまたいで覚える | 覚えたうえで、読みに合わせて打ち方を変える |
| 覚えること | — | ハッタリの多さ、降りやすさ、考える時間、落書きの癖 | 左に加えて「こちらの札を見て勝負してくる人か」、電球を弾く癖 |
| 電球 | 強さを外しがち | 読みにいく | 相手の札が読めるまで待つ。相手の弾き癖まで読んで、自分が透けにくい瞬間に決める |
| ハッタリ | キャラの好み | 好み寄り | 場の大きさに釣り合う頻度。落書きで大きい数字を見せたときに仕掛け、通らない相手には打たない |

同じ相手・同じ強さで続けて遊ぶと、前の試合で覚えたことを引き継ぐ（やさしいは除く）。

難易度の検証は `tests/difficulty.test.ts`（CIで毎回実行）。基準ボット（`src/ai/bots.ts`）との勝率で、並びと強さの範囲を確かめる。詳しい数字は `SIM=1 N=120 npx vitest run scripts/eval.test.ts`（結果は /tmp/eval-poker.txt）。
