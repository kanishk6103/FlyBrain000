/**
 * The Drosophila looming-escape pathway, rebuilt column by column, one optic lobe per eye:
 *
 *   R1-6 photoreceptors  → log compression + slow adaptation
 *   L1 / L2 lamina       → ON / OFF half-wave split (Mi1/Tm3 and Tm1/Tm2 inputs)
 *   T4 / T5              → Hassenstein–Reichardt correlators along the three hex axes,
 *                          four direction-selective subtypes each
 *   LPLC2                → radial-motion opponency: outward motion excites, inward inhibits
 *                          (Klapoetke et al. 2017)
 *   LC4                  → expansion velocity: rate of growth of contrast area (Ache et al. 2019)
 *   DNp01 (Giant Fiber)  → leaky integrator of both lobes' LPLC2 + LC4, weighted by their FlyWire
 *                          synapse counts onto DNp01; a spike is an escape, banked away from the loom
 *                          (Card & Dickinson 2008; Muijres et al. 2014)
 *
 * The wiring is real; the dynamics are a compact hand-built model, not a spiking simulation.
 * Frames are split into fixed substeps so the filters are frame-rate independent.
 */
import * as hex from '../core/hex';
import type { BrainActivity, BrainInput, EyeActivity, FlyBrain, LocalEscape } from '../core/types';

const N = hex.N;
const relu = (v: number) => (v > 0 ? v : 0);

interface LoomUnit { cx: number; cy: number; cols: Int16Array; w: Float32Array; rx: Float32Array; ry: Float32Array; sector: Int8Array; rimW: number }

export interface CircuitWeights { lplc2ToGF: number; lc4ToGF: number }
export interface LobeParams { tauAdapt: number; tauDelay: number; tauLoom: number; tauArea: number; onsetThreshold: number }
export interface LobeDrive { sumL: number; sumC: number; maxL: number; maxC: number; weight: number; cx: number; cy: number }

/** 91 loom-unit centres on a 3-column sub-lattice (≈ the ~100 LPLC2 cells per hemisphere), Gaussian RFs. */
function buildLoomUnits(): LoomUnit[] {
  const RF = 5 * Math.sqrt(3), sigma = RF * 0.5, units: LoomUnit[] = [];
  for (let r = -5; r <= 5; r++) for (let q = Math.max(-5, -r - 5); q <= Math.min(5, -r + 5); q++) {
    const cx = Math.sqrt(3) * (3 * q + 1.5 * r), cy = 4.5 * r;
    const cols: number[] = [], w: number[] = [], rx: number[] = [], ry: number[] = [], sector: number[] = [];
    for (let i = 0; i < N; i++) {
      const dx = hex.xy[i * 2] - cx, dy = hex.xy[i * 2 + 1] - cy, d = Math.hypot(dx, dy);
      if (d < 0.5 || d > RF) continue;
      cols.push(i); w.push(Math.exp(-(d * d) / (2 * sigma * sigma))); rx.push(dx / d); ry.push(dy / d);
      sector.push(Math.floor((Math.atan2(dy, dx) + Math.PI + 1e-6) / (Math.PI / 2)) % 4); // 4 quadrants around the centre
    }
    // Objects sliding INTO the eye at its rim look like half-looms to rim units; LC4 there is down-weighted.
    const rimW = Math.min(1, Math.max(0, (0.92 - Math.hypot(cx, cy) / hex.R_MAX) / 0.18));
    units.push({ cx, cy, cols: Int16Array.from(cols), w: Float32Array.from(w), rx: Float32Array.from(rx), ry: Float32Array.from(ry), sector: Int8Array.from(sector), rimW });
  }
  return units;
}
const UNITS = buildLoomUnits();

/** One optic lobe: retina → lamina → T4/T5 → LPLC2/LC4 over one eye's 721 columns. */
export class OpticLobe {
  readonly activity: EyeActivity;
  private Rslow = new Float32Array(N);
  private ONlp = new Float32Array(N);
  private OFFlp = new Float32Array(N);
  private areaPrev = new Float32Array(UNITS.length);
  private areaPrimed = false;

  /** `frontSign` is the disc-x direction that points toward the fly's front (+1 or -1), so T4a is front→back on both sides. */
  constructor(readonly fovDeg: number, readonly yawDeg: number, readonly frontSign: number, private params: LobeParams) {
    const loomXY = new Float32Array(UNITS.length * 2);
    UNITS.forEach((u, k) => { loomXY[k * 2] = u.cx; loomXY[k * 2 + 1] = u.cy; });
    this.activity = {
      R: new Float32Array(N), ON: new Float32Array(N), OFF: new Float32Array(N), motion: new Float32Array(N * 2),
      T4: [0, 1, 2, 3].map(() => new Float32Array(N)), T5: [0, 1, 2, 3].map(() => new Float32Array(N)),
      LPLC2: new Float32Array(UNITS.length), LC4: new Float32Array(UNITS.length), loomXY, loomCenter: null, level: 0,
    };
  }

  prime(lum: Float32Array) { for (let i = 0; i < N; i++) this.Rslow[i] = Math.log1p(20 * lum[i]) / Math.log(21); }

  reset() {
    this.Rslow.fill(0); this.ONlp.fill(0); this.OFFlp.fill(0); this.areaPrev.fill(0); this.areaPrimed = false;
    const a = this.activity;
    a.R.fill(0); a.ON.fill(0); a.OFF.fill(0); a.motion.fill(0); a.LPLC2.fill(0); a.LC4.fill(0);
    a.T4.forEach(x => x.fill(0)); a.T5.forEach(x => x.fill(0)); a.loomCenter = null; a.level = 0;
  }

  /** Fly-local 3D direction of a point in this eye's disc. */
  direction(x: number, y: number, out: number[] = [0, 0, 0]) { return hex.dirFromDisc(x, y, this.fovDeg, this.yawDeg, out) as number[]; }

  step(lum: Float32Array, dtc: number): LobeDrive {
    const a = this.activity, p = this.params;
    const kAd = dtc / (p.tauAdapt + dtc), kDl = dtc / (p.tauDelay + dtc), kLo = dtc / (p.tauLoom + dtc), kAr = dtc / (p.tauArea + dtc);
    const { R, ON, OFF, motion, T4, T5, LPLC2, LC4 } = a, fs = this.frontSign;

    // Retina + lamina: log photoreceptors, slow adaptation, ON/OFF split.
    let rsum = 0;
    for (let i = 0; i < N; i++) {
      const r = Math.log1p(20 * lum[i]) / Math.log(21);
      R[i] = r; rsum += r;
      const hp = r - this.Rslow[i];
      this.Rslow[i] += (r - this.Rslow[i]) * kAd;
      const g = 6 * hp;
      ON[i] = relu(g); OFF[i] = relu(-g);
    }

    // T4/T5: opponent Reichardt correlators along the 3 hex axes → local motion vector per column.
    const ONlp = this.ONlp, OFFlp = this.OFFlp;
    for (let i = 0; i < N; i++) {
      let vxOn = 0, vyOn = 0, vxOff = 0, vyOff = 0;
      for (let k = 0; k < 3; k++) {
        const j = hex.neighbors[i * 6 + k];
        if (j < 0) continue;
        const mOn = ONlp[i] * ON[j] - ON[i] * ONlp[j];
        const mOff = OFFlp[i] * OFF[j] - OFF[i] * OFFlp[j];
        const [ax, ay] = hex.axisDir[k];
        vxOn += mOn * ax; vyOn += mOn * ay; vxOff += mOff * ax; vyOff += mOff * ay;
      }
      vxOn *= 2 / 3; vyOn *= 2 / 3; vxOff *= 2 / 3; vyOff *= 2 / 3;
      motion[i * 2] = vxOn + vxOff; motion[i * 2 + 1] = vyOn + vyOff;
      T4[0][i] = relu(-fs * vxOn); T4[1][i] = relu(fs * vxOn); T4[2][i] = relu(vyOn); T4[3][i] = relu(-vyOn);
      T5[0][i] = relu(-fs * vxOff); T5[1][i] = relu(fs * vxOff); T5[2][i] = relu(vyOff); T5[3][i] = relu(-vyOff);
    }
    let active = 0;
    for (let i = 0; i < N; i++) { ONlp[i] += (ON[i] - ONlp[i]) * kDl; OFFlp[i] += (OFF[i] - OFFlp[i]) * kDl; if (ON[i] + OFF[i] > 0.6) active++; }
    // Wide-field inhibition: change across most of the eye is not an object (flicker, self-motion, noise).
    const gate = Math.min(1, Math.max(0, (0.45 - active / N) / 0.15)), rmean = rsum / N;

    // LPLC2 (radial opponency) and LC4 (expansion velocity of a low-passed contrast area) per receptive field.
    let sumL = 0, sumC = 0, maxL = 0, maxC = 0, cxw = 0, cyw = 0, ww = 0;
    for (let k = 0; k < UNITS.length; k++) {
      const u = UNITS[k];
      let o0 = 0, o1 = 0, o2 = 0, o3 = 0, inw = 0, area = 0;
      for (let n = 0; n < u.cols.length; n++) {
        const c = u.cols[n], w = u.w[n];
        const rad = motion[c * 2] * u.rx[n] + motion[c * 2 + 1] * u.ry[n];
        if (rad > 0) { const s = u.sector[n]; if (s === 0) o0 += rad * w; else if (s === 1) o1 += rad * w; else if (s === 2) o2 += rad * w; else o3 += rad * w; }
        else inw -= rad * w;
        const dev = Math.abs(R[c] - rmean) - 0.06;      // object pixels: columns that differ from the eye's mean
        if (dev > 0) area += dev * w;
      }
      // LPLC2: expansion means outward motion in ALL quadrants at once (geometric mean = soft AND), inward inhibits.
      const and4 = Math.pow(o0 * o1 * o2 * o3, 0.25);
      LPLC2[k] += (relu(and4 - 0.5 * inw) * 2 * gate - LPLC2[k]) * kLo;
      // LC4: expansion velocity = growth rate of the object's (low-passed) angular area, only where the
      // T4/T5 field reports net outward motion — an object sliding INTO the field moves inward and is ignored.
      const outSum = o0 + o1 + o2 + o3, gateDir = Math.max(0, (outSum - inw) / (outSum + inw + 1e-3));
      const prev = this.areaPrimed ? this.areaPrev[k] : area, smoothed = prev + (area - prev) * kAr;
      this.areaPrev[k] = smoothed;
      LC4[k] += (relu((smoothed - prev) / dtc) * 0.05 * gate * gateDir * u.rimW - LC4[k]) * kLo;
      const l = LPLC2[k], c = LC4[k];
      sumL += l; sumC += c; if (l > maxL) maxL = l; if (c > maxC) maxC = c;
      const w2 = l * l + c * c; cxw += u.cx * w2; cyw += u.cy * w2; ww += w2;
    }
    this.areaPrimed = true;
    const level = Math.max(maxL, maxC);
    a.level = Math.min(1, level / (p.onsetThreshold * 10));
    a.loomCenter = ww > 1e-6 && level > p.onsetThreshold * 0.5 ? [cxw / ww, cyw / ww] : null;
    return { sumL, sumC, maxL, maxC, weight: a.loomCenter ? ww : 0, cx: cxw / (ww || 1), cy: cyw / (ww || 1) };
  }
}

export class EscapeCircuitBrain implements FlyBrain {
  readonly name = 'FlyWire escape circuit';
  gain = 1;
  params: LobeParams = { tauAdapt: 0.7, tauDelay: 0.045, tauLoom: 0.025, tauArea: 0.045, onsetThreshold: 0.1 };
  tauGF = 0.03; gfThreshold = 1; refractory = 1.2;
  /** Long-mode escape starts leaning away once the GF membrane passes this fraction of threshold. */
  alertStart = 0.3;
  /** Fixed integration step (s). */
  maxStep = 0.008;
  private baseGain = 1.1;
  readonly lobes: OpticLobe[];
  readonly activity: BrainActivity;
  private gf = 0; private refractoryLeft = 0; private t = 0; private loomOnset = -1; private quiet = 0;
  private lastSide = 1; private primed = false;
  private tmp = [0, 0, 0];
  private pending: { side: number; up: number; fwd: number } | null = null; private calm = 0;

  constructor(public weights: CircuitWeights = { lplc2ToGF: 1, lc4ToGF: 1 }, readonly fovDeg = 170, readonly eyeYawDeg = 65) {
    // Left eye looks left (+yaw about +y); its disc +x points toward the front. Mirror for the right eye.
    this.lobes = [new OpticLobe(fovDeg, +eyeYawDeg, +1, this.params), new OpticLobe(fovDeg, -eyeYawDeg, -1, this.params)];
    this.activity = { eyes: this.lobes.map(l => l.activity), gf: 0, gfSpike: false, threatDir: null, threatEye: -1, alert: 0, evadeDir: null };
  }

  reset() {
    this.lobes.forEach(l => l.reset());
    const a = this.activity;
    this.gf = 0; this.refractoryLeft = 0; this.loomOnset = -1; this.primed = false;
    a.gf = 0; a.gfSpike = false; a.threatDir = null; a.threatEye = -1; a.alert = 0; a.evadeDir = null; this.pending = null;
  }

  step({ lum, dt }: BrainInput): LocalEscape | null {
    const total = Math.min(Math.max(dt, 1e-4), 0.1);
    if (!this.primed) {
      // Prime the adaptation baselines so the first frame is not one giant ON flash; hold the GF for 1 s.
      this.lobes.forEach((l, e) => l.prime(lum[e]));
      this.refractoryLeft = 1; this.primed = true;
    }
    const sub = Math.max(1, Math.ceil(total / this.maxStep)), h = total / sub;
    let cmd: LocalEscape | null = null, spiked = false;
    for (let s = 0; s < sub; s++) { const c = this.substep(lum, h); if (c) cmd = c; spiked ||= this.activity.gfSpike; }
    this.activity.gfSpike = spiked;
    return cmd;
  }

  private substep(lum: Float32Array[], dtc: number): LocalEscape | null {
    const a = this.activity, p = this.params;
    this.t += dtc;
    let sumL = 0, sumC = 0, level = 0, tx = 0, ty = 0, tz = 0, wsum = 0, bestEye = -1, bestW = 0;
    for (let e = 0; e < this.lobes.length; e++) {
      const d = this.lobes[e].step(lum[e], dtc);
      sumL += d.sumL; sumC += d.sumC; level = Math.max(level, d.maxL, d.maxC);
      if (d.weight > 0) {
        const v = this.lobes[e].direction(d.cx, d.cy, this.tmp);
        tx += v[0] * d.weight; ty += v[1] * d.weight; tz += v[2] * d.weight; wsum += d.weight;
        if (d.weight > bestW) { bestW = d.weight; bestEye = e; }
      }
    }
    if (wsum > 1e-6) { const l = Math.hypot(tx, ty, tz) || 1; a.threatDir = [tx / l, ty / l, tz / l]; } else a.threatDir = null;
    a.threatEye = bestEye;

    // Giant Fiber: bilateral LPLC2 + LC4 input, weighted by FlyWire synapse counts onto DNp01.
    const wl = this.weights.lplc2ToGF, wc = this.weights.lc4ToGF, wn = 2 / (wl + wc);
    const drive = (wl * sumL + wc * sumC) * wn * this.baseGain * this.gain;
    this.gf += (drive - this.gf) * dtc / (this.tauGF + dtc);
    if (level > p.onsetThreshold) { if (this.loomOnset < 0) this.loomOnset = this.t; this.quiet = 0; }
    else if ((this.quiet += dtc) > 0.4) this.loomOnset = -1;

    this.refractoryLeft = Math.max(0, this.refractoryLeft - dtc);
    a.gf = Math.min(1.5, this.gf / this.gfThreshold);
    a.gfSpike = false;

    // Long mode: as the membrane climbs, prepare an evasion side and start leaning away (von Reyn et al. 2014).
    a.alert = this.refractoryLeft > 0 ? 0 : Math.min(1, Math.max(0, (a.gf - this.alertStart) / (1 - this.alertStart)));
    if (a.alert > 0 && a.threatDir) {
      if (!this.pending) this.pending = this.prepare(a.threatDir);
      a.evadeDir = this.evadeDir(a.threatDir, this.pending); this.calm = 0;
    } else { a.evadeDir = null; if ((this.calm += dtc) > 0.6) this.pending = null; }

    if (this.gf > this.gfThreshold && this.refractoryLeft === 0) {
      a.gfSpike = true;
      this.refractoryLeft = this.refractory;
      const latency = this.loomOnset >= 0 ? (this.t - this.loomOnset) * 1000 : 0;
      const t = a.threatDir ?? [1, 0, 0];
      const cmd: LocalEscape = { dir: this.evadeDir(t, this.pending ?? this.prepare(t)), strength: Math.min(1, this.gf / this.gfThreshold), latencyMs: latency };
      this.gf = 0; this.loomOnset = -1; this.pending = null; a.alert = 0; a.evadeDir = null;
      return cmd;
    }
    return null;
  }

  /** Pick the evasion side away from the loom (random for head-on), plus a little upward and fore/aft variation. */
  private prepare(t: number[]) {
    const side = Math.abs(t[2]) > 0.2 ? -Math.sign(t[2]) : (this.lastSide = -this.lastSide);
    return { side, up: 0.15 + 0.45 * Math.random(), fwd: (Math.random() - 0.35) * 0.8 };
  }

  /** Bank away across the approach line, with a small retreat component. */
  private evadeDir(t: number[], p: { side: number; up: number; fwd: number }): [number, number, number] {
    let ex = p.fwd, ey = p.up, ez = p.side;                            // z is the fly's right
    const d = ex * t[0] + ey * t[1] + ez * t[2];
    ex -= t[0] * d; ey -= t[1] * d; ez -= t[2] * d;                   // remove the along-threat part
    let l = Math.hypot(ex, ey, ez) || 1; ex /= l; ey /= l; ez /= l;
    ex -= 0.3 * t[0]; ey -= 0.3 * t[1]; ez -= 0.3 * t[2];             // and retreat a little
    l = Math.hypot(ex, ey, ez) || 1;
    return [ex / l, ey / l, ez / l];
  }


}
