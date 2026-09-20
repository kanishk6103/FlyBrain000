// Throw from a clicked spot and log the brain/fly timeline: node tools/timeline.mjs [x] [y] [samples] [out.png]
import { chromium } from 'playwright';
const [x = '560', y = '300', samples = '40', out = 'shots/timeline.png'] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
page.on('pageerror', e => console.log('[pageerror]', e.message));
await page.goto('http://localhost:5173/'); await page.waitForTimeout(7000);
for (const k of (process.env.KEYS ?? '').split(',').filter(Boolean)) await page.keyboard.press(k);
await page.mouse.click(+x, +y);
let shot = false;
for (let i = 0; i < +samples; i++) {
  const s = await page.evaluate(() => {
    const F = window.__fly; const a = F.brain.activity; const p = F.fly.group.position;
    let maxL = 0, maxC = 0; for (const e of a.eyes) { for (const v of e.LPLC2) maxL = Math.max(maxL, v); for (const v of e.LC4) maxC = Math.max(maxC, v); }
    const d = F.field.list.map(o => o.mesh.position.distanceTo(p).toFixed(1)).join(',');
    return { gf: +a.gf.toFixed(2), maxL: +maxL.toFixed(2), maxC: +maxC.toFixed(2), threat: a.threatDir?.map(v => +v.toFixed(2)), dist: d, fly: [p.x, p.y, p.z].map(v => +v.toFixed(2)), dodges: F.stats.dodges, hits: F.stats.hits, rt: F.stats.rt };
  });
  console.log(i, JSON.stringify(s));
  if (!shot && s.gf > +(process.env.SHOT_GF ?? 0.6)) { await page.screenshot({ path: out }); shot = true; }
  if (s.dist === '' && i > 3) break;
  await page.waitForTimeout(350);
}
if (!shot) await page.screenshot({ path: out });
await browser.close();
