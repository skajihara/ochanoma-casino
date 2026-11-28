// 各ゲームのビルド済みHTML（dist/index.html）を play/<ゲーム名>.html に集める
import { copyFileSync, existsSync, readdirSync } from 'node:fs';
for (const g of readdirSync('games')) {
  const src = `games/${g}/dist/index.html`;
  if (existsSync(src)) {
    copyFileSync(src, `play/${g}.html`);
    console.log(`play/${g}.html`);
  }
}
