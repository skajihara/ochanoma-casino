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
