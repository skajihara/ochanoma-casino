# ちゃぶ台返しチンチロ

相手のサイコロが止まる前なら、ちゃぶ台を返して振り直させられるチンチロリン。3D物理（three.js + cannon-es）。

## 開発

```
npm test                                        # 単体テスト・CPU同士の通し対戦
npm run build                                   # dist/index.html
SIM=1 N=8 npx vitest run scripts/sim.test.ts --silent=false       # CPU総当たりの統計
SIM=1 N=24 npx vitest run scripts/physics.test.ts --silent=false  # 器ごとの外れ率・役の分布
```

## 構成

```
src/core/  ルール（rules）、役（yaku）、物理（physics）、席ごとのビュー（view）、共通ホストへの接続（module）
src/ai/    CPU（ビューだけで判断。転がっている目を読んで返す、相手の型の癖を読む）と性格
src/ui/    three.js の描画（ビューだけを見る）、効果音、画面
```

- 物理はホストだけが計算し、各席には位置と向きをビューで渡す。通信対戦では相手側は描画するだけ
- 公開されない情報は、押さえ込みで相手が出した型（出し合う時間が終わるまで）だけ
- 操作の送り主の席はホストが決める。押さえ込みの連打は1tickに1回までしか数えない
