// False-alarm check: load the page, throw nothing, count Giant Fiber spikes over a long idle period.
import { chromium } from 'playwright';
const wall = +(process.argv[2] ?? 40000);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
page.on('pageerror', e => console.log('[pageerror]', e.message));
await page.goto('http://localhost:5173/'); await page.waitForTimeout(6000);
await page.evaluate(() => { window.__fly.log.length = 0; });
await page.waitForTimeout(wall);
const r = await page.evaluate(() => { const L = window.__fly.log; return { frames: L.length, simSeconds: +(L[L.length - 1][0] - L[0][0]).toFixed(1), spikes: L.filter(r => r[8]).length, maxGF: Math.max(...L.map(r => r[1])), maxL: Math.max(...L.map(r => r[2])), maxC: Math.max(...L.map(r => r[3])), escapes: window.__fly.stats.rt }; });
console.log('IDLE', JSON.stringify(r));
await browser.close();
