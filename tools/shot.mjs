// Headless screenshot + console capture for visual QA: node tools/shot.mjs [url] [out.png] [waitMs] [throw]
import { chromium } from 'playwright';
const [url = 'http://localhost:5173/', out = 'shots/shot.png', waitMs = '9000', mode = ''] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const logs = [];
page.on('console', m => { if (m.type() !== 'log' || /error|fail|warn/i.test(m.text())) logs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', e => logs.push(`[pageerror] ${e.message}`));
await page.goto(url);
await page.waitForTimeout(+waitMs);
for (const step of mode.split(';').filter(Boolean)) {
  const [op, ...args] = step.split(':');
  if (op === 'click') { await page.mouse.click(+args[0], +args[1]); await page.waitForTimeout(+(args[2] ?? 1200)); }
  else if (op === 'key') { await page.keyboard.press(args[0]); await page.waitForTimeout(200); }
  else if (op === 'wait') await page.waitForTimeout(+args[0]);
}
if (mode === 'throw') { for (let i = 0; i < 3; i++) { await page.keyboard.press('Space'); await page.waitForTimeout(600); } await page.waitForTimeout(1500); }
await page.screenshot({ path: out });
const stats = await page.evaluate(() => ({ loading: document.getElementById('loading')?.className, text: document.getElementById('loading-text')?.textContent, sub: document.getElementById('brain-sub')?.textContent, hud: [...document.querySelectorAll('#hud b')].map(b => b.textContent).join(' | ') }));
console.log(JSON.stringify(stats)); console.log(logs.slice(0, 30).join('\n') || '(no console errors)');
await browser.close();
