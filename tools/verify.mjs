// End-to-end browser verification in one session: idle false-alarm check, throws from several
// directions (expect dodges with a sensible threat direction), and a brain-off control (expect a hit).
import { chromium } from 'playwright';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
page.on('pageerror', e => console.log('[pageerror]', e.message));
await page.goto('http://localhost:5173/'); await page.waitForTimeout(6000);
const stats = () => page.evaluate(() => { const L = window.__fly.log, S = window.__fly.stats; return { frames: L.length, sim: L.length ? +(L[L.length - 1][0] - L[0][0]).toFixed(1) : 0, spikes: L.filter(r => r[8]).length, maxGF: +Math.max(0, ...L.map(r => r[1])).toFixed(2), hits: S.hits, dodges: S.dodges, rt: S.rt, spikeRows: L.filter(r => r[8]).map(r => ({ dist: r[4], threat: [r[9], r[10], r[11]], eye: r[12] })) }; });
const clearLog = () => page.evaluate(() => { window.__fly.log.length = 0; });
const waitClear = async (maxMs) => { const t0 = Date.now(); while (Date.now() - t0 < maxMs) { await page.waitForTimeout(400); if (await page.evaluate(() => window.__fly.field.list.length) === 0) return true; } return false; };

await clearLog(); await page.waitForTimeout(25000);
const idle = await stats(); console.log('IDLE   ', JSON.stringify({ sim_s: idle.sim, spikes: idle.spikes, maxGF: idle.maxGF }), idle.spikes === 0 ? 'PASS' : 'FAIL');

let prev = await stats();
for (const [label, x, y] of [['far-left', 300, 450], ['upper-right', 1000, 250], ['low-centre', 700, 780], ['upper-left', 500, 150]]) {
  await clearLog(); await page.mouse.click(x, y); await waitClear(90000);
  const s = await stats(); const dh = s.hits - prev.hits, dd = s.dodges - prev.dodges; prev = s;
  const first = s.spikeRows[0];
  console.log(`THROW ${label.padEnd(12)}`, JSON.stringify({ dodged: dd, hit: dh, spikes: s.spikes, firstSpikeDist: first?.dist, threat: first?.threat, eye: first?.eye, rt_ms: s.rt && +s.rt.toFixed(0) }), dd === 1 && dh === 0 ? 'PASS' : 'FAIL');
}
await page.keyboard.press('n'); // brain off
await clearLog(); await page.mouse.click(1000, 250); await waitClear(90000);
{ const s = await stats(); const dh = s.hits - prev.hits, dd = s.dodges - prev.dodges; console.log('BRAIN-OFF control', JSON.stringify({ dodged: dd, hit: dh, spikesSuppressed: s.spikes }), dh === 1 ? 'PASS' : 'FAIL'); }
await browser.close();
