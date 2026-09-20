// Throw from a screen point, wait until the asteroid is gone, then print the page's per-frame log near the fly.
// node tools/framelog.mjs [x] [y] [maxWallMs]   env: KEYS=v,s
import { chromium } from 'playwright';
const [x = '1000', y = '250', maxWall = '60000'] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
page.on('pageerror', e => console.log('[pageerror]', e.message));
await page.goto('http://localhost:5173/'); await page.waitForTimeout(7000);
for (const k of (process.env.KEYS ?? '').split(',').filter(Boolean)) await page.keyboard.press(k);
await page.evaluate(() => { window.__fly.log.length = 0; });
await page.mouse.click(+x, +y);
const t0 = Date.now();
while (Date.now() - t0 < +maxWall) { await page.waitForTimeout(400); const n = await page.evaluate(() => window.__fly.field.list.length); if (n === 0) break; }
const rows = await page.evaluate(() => window.__fly.log);
console.log('t      gf    maxL  maxC  dist  |fly|  hits  dodges spike tx    ty    tz    eye');
for (const r of rows) if (r[4] < 30 || r[8]) console.log(r.map((v, i) => String(v).padEnd(i === 0 ? 7 : 6)).join(''));
const last = rows[rows.length - 1]; console.log('RESULT hits', last[6], 'dodges', last[7], 'frames', rows.length, 'sim s', last[0] - rows[0][0]);
await browser.close();
