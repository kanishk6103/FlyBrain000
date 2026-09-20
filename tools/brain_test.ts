/**
 * Synthetic-stimulus verification of the escape circuit, independent of rendering.
 *   npx tsx tools/brain_test.ts
 * Looms from several directions must trigger the Giant Fiber before impact with a correct threat
 * direction; translation, recession, flicker, noise, idle and the rear blind spot must not.
 */
import { EscapeCircuitBrain } from '../src/brain/FlyBrain';
import * as hex from '../src/core/hex';

const FOV = 170, YAW = 65, N = hex.N, DT = 1 / 60;
const DIRS = [hex.viewDirections(FOV, +YAW), hex.viewDirections(FOV, -YAW)];
const BG = 0.04, OBJ = 0.45;

const unit = (az: number, el: number): [number, number, number] => {
  // fly frame: x forward, y up, z right; az > 0 = right, el > 0 = up
  const a = az * Math.PI / 180, e = el * Math.PI / 180;
  return [Math.cos(e) * Math.cos(a), Math.sin(e), Math.cos(e) * Math.sin(a)];
};

/** Paint a disc of angular radius `radDeg` around `dir` on both retinas (soft 3° edge). */
function paint(lum: Float32Array[], dir: [number, number, number], radDeg: number, obj = OBJ, bg = BG) {
  for (let e = 0; e < 2; e++) {
    const D = DIRS[e], L = lum[e];
    for (let i = 0; i < N; i++) {
      const c = Math.min(1, Math.max(-1, D[i * 3] * dir[0] + D[i * 3 + 1] * dir[1] + D[i * 3 + 2] * dir[2]));
      const ang = Math.acos(c) * 180 / Math.PI;
      const cov = Math.min(1, Math.max(0, (radDeg + 1.5 - ang) / 3));
      L[i] = bg + (obj - bg) * cov;
    }
  }
}

interface Result { name: string; peakGF: number; spikes: number; firstSpike?: { t: number; dist?: number; tti?: number; threat: number[]; escape: number[]; latencyMs: number }; note?: string }

function run(name: string, seconds: number, frame: (t: number, lum: Float32Array[]) => number | undefined, expectSpike: boolean, threatDir?: [number, number, number]): Result {
  const brain = new EscapeCircuitBrain({ lplc2ToGF: 844, lc4ToGF: 757 }, FOV, YAW);
  const lum = [new Float32Array(N).fill(BG), new Float32Array(N).fill(BG)];
  let peak = 0, spikes = 0; const res: Result = { name, peakGF: 0, spikes: 0 };
  for (let t = 0; t < seconds; t += DT) {
    const dist = frame(t, lum);
    const cmd = brain.step({ lum, dt: DT });
    peak = Math.max(peak, brain.activity.gf);
    if (cmd) {
      spikes++;
      if (!res.firstSpike) res.firstSpike = { t: +t.toFixed(2), dist: dist === undefined ? undefined : +dist.toFixed(1), threat: (brain.activity.threatDir ?? [0, 0, 0]).map(v => +v.toFixed(2)), escape: cmd.dir.map(v => +v.toFixed(2)), latencyMs: +cmd.latencyMs.toFixed(0) };
    }
  }
  res.peakGF = +peak.toFixed(2); res.spikes = spikes;
  let ok = expectSpike ? spikes > 0 : spikes === 0;
  if (ok && expectSpike && threatDir && res.firstSpike) {
    const th = res.firstSpike.threat, dot = th[0] * threatDir[0] + th[1] * threatDir[1] + th[2] * threatDir[2];
    const esc = res.firstSpike.escape, along = Math.abs(esc[0] * threatDir[0] + esc[1] * threatDir[1] + esc[2] * threatDir[2]);
    res.note = `threat·truth=${dot.toFixed(2)} |escape·threat|=${along.toFixed(2)}`;
    ok = dot > 0.85 && along < 0.6;
  }
  res.note = `${ok ? 'PASS' : 'FAIL'} ${res.note ?? ''}`;
  return res;
}

/** Object of physical radius R approaching at speed v from distance d0 along `dir`; returns distance. */
const loom = (dir: [number, number, number], v: number, d0 = 110, R = 2.8) => (t: number, lum: Float32Array[]) => {
  const d = Math.max(0.5, d0 - v * t);
  paint(lum, dir, Math.atan(R / d) * 180 / Math.PI);
  return d;
};

const results: Result[] = [];
for (const [label, az, el] of [['left', -90, 0], ['front', 0, 0], ['front-right-high', 45, 30], ['right-rear', 130, -10], ['above', 0, 80]] as const) {
  for (const v of [20, 34, 60]) {
    const dir = unit(az, el), r = run(`loom ${label} @${v}u/s`, 110 / v + 0.2, loom(dir, v), true, dir);
    if (r.firstSpike?.dist !== undefined) r.firstSpike.tti = +(r.firstSpike.dist / v).toFixed(2);
    results.push(r);
  }
}
results.push(run('loom rear (blind spot, until 8u)', (110 - 8) / 34, loom(unit(180, 0), 34), false));
results.push(run('translate 12° disc, -60°→+60° in 2 s', 2.5, (t, lum) => { paint(lum, unit(-60 + 120 * Math.min(1, t / 2), 0), 12); return undefined; }, false));
results.push(run('recede from 5 to 60', 3, (t, lum) => { const d = 5 + 25 * t; paint(lum, unit(-60, 0), Math.atan(2.8 / d) * 180 / Math.PI); return undefined; }, false));
results.push(run('full-field flicker 5 Hz', 3, (t, lum) => { const v = 0.06 + 0.06 * (Math.sin(t * 2 * Math.PI * 5) > 0 ? 1 : 0); lum[0].fill(v); lum[1].fill(v); return undefined; }, false));
results.push(run('per-column noise ±8%', 3, (_t, lum) => { for (const L of lum) for (let i = 0; i < N; i++) L[i] = BG * (1 + (Math.random() - 0.5) * 0.16); return undefined; }, false));
results.push(run('idle', 3, () => undefined, false));
results.push(run('static bright disc 20° (no motion)', 3, (_t, lum) => { paint(lum, unit(-60, 0), 20); return undefined; }, false));

const pad = (s: unknown, n: number) => String(s).padEnd(n);
console.log(pad('scenario', 36) + pad('peakGF', 8) + pad('spikes', 7) + pad('t_spike', 8) + pad('dist', 6) + pad('tti_s', 7) + pad('rt_ms', 7) + 'verdict');
for (const r of results) console.log(pad(r.name, 36) + pad(r.peakGF, 8) + pad(r.spikes, 7) + pad(r.firstSpike?.t ?? '-', 8) + pad(r.firstSpike?.dist ?? '-', 6) + pad(r.firstSpike?.tti ?? '-', 7) + pad(r.firstSpike?.latencyMs ?? '-', 7) + r.note);
const fails = results.filter(r => r.note?.startsWith('FAIL')).length;
console.log(`\n${results.length - fails}/${results.length} passed`);
process.exit(fails ? 1 : 0);
