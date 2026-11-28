// 各ゲームのビルド済みHTML（games/<名前>/dist/index.html）を play/<名前>.html に、
// 入口ページ（launcher/index.html）を play/index.html に集める
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
mkdirSync('play', { recursive: true });
copyFileSync('launcher/index.html', 'play/index.html');
console.log('play/index.html');
for (const g of readdirSync('games')) {
  const src = `games/${g}/dist/index.html`;
  if (existsSync(src)) {
    copyFileSync(src, `play/${g}.html`);
    console.log(`play/${g}.html`);
  }
}
