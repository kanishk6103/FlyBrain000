/** The fly's-eye view: two 721-ommatidia retinas (left, right) with T4/T5, LC4, LPLC2 and Giant Fiber overlays. */
import * as hex from '../core/hex';
import type { BrainActivity, EyeActivity } from '../core/types';

export class EyePanel {
  showVectors = false;
  private ctx: CanvasRenderingContext2D;
  private dpr = Math.min(devicePixelRatio, 2);
  private w = 360; private h = 200;
  private motNorm = [0.05, 0.05]; private loomNorm = [0.5, 0.5]; private lc4Norm = [0.3, 0.3];
  private flashAge = 9;
  private unitHex = new Path2D();

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + k * Math.PI / 3, x = Math.cos(a), y = Math.sin(a); k ? this.unitHex.lineTo(x, y) : this.unitHex.moveTo(x, y); }
    this.unitHex.closePath();
    new ResizeObserver(() => this.resize()).observe(canvas); this.resize();
  }

  private resize() {
    this.w = this.canvas.clientWidth || 360; this.h = this.canvas.clientHeight || 200;
    this.canvas.width = this.w * this.dpr; this.canvas.height = this.h * this.dpr;
  }

  draw(a: BrainActivity, dt: number) {
    const { ctx, dpr, w, h } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    const s = Math.min(w / 2, h) * 0.40 / hex.R_MAX, cy = h / 2 + 4;
    const centers = [w * 0.25, w * 0.75];
    a.eyes.forEach((eye, e) => this.drawEye(eye, e, centers[e], cy, s));
    // Giant Fiber spike: a ring flashes out of both retinas
    if (a.gfSpike) this.flashAge = 0;
    if ((this.flashAge += dt) < 0.5) {
      const t = this.flashAge / 0.5, r = hex.R_MAX * s * (0.15 + 0.95 * t);
      ctx.strokeStyle = `rgba(255,77,94,${1 - t})`; ctx.lineWidth = 4 * (1 - t) + 1;
      for (const cx of centers) { ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke(); }
    }
    ctx.fillStyle = 'rgba(140,152,178,0.9)'; ctx.font = '10px ui-monospace, "SF Mono", Menlo, monospace'; ctx.textAlign = 'center';
    ctx.fillText('LEFT EYE', centers[0], 11); ctx.fillText('RIGHT EYE', centers[1], 11);
    ctx.fillStyle = 'rgba(140,152,178,0.6)'; ctx.fillText('front', w / 2, cy + 3);
    ctx.textAlign = 'left'; ctx.fillText('rear', 6, cy + 3); ctx.textAlign = 'right'; ctx.fillText('rear', w - 6, cy + 3);
  }

  private drawEye(a: EyeActivity, e: number, cx: number, cy: number, s: number) {
    const { ctx, dpr } = this;
    for (let i = 0; i < hex.N; i++) {
      const l = Math.min(1, Math.pow(a.R[i], 0.8) * 1.05), x = cx + hex.xy[i * 2] * s, y = cy - hex.xy[i * 2 + 1] * s;
      ctx.setTransform(dpr * s * 0.96, 0, 0, dpr * s * 0.96, dpr * x, dpr * y);
      ctx.fillStyle = `rgb(${(14 + l * 216) | 0},${(18 + l * 222) | 0},${(28 + l * 227) | 0})`;
      ctx.fill(this.unitHex);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // T4/T5 motion vectors
    let maxMag = 0;
    for (let i = 0; i < hex.N; i++) maxMag = Math.max(maxMag, Math.hypot(a.motion[i * 2], a.motion[i * 2 + 1]));
    this.motNorm[e] = Math.max(this.motNorm[e] * 0.98, maxMag, 0.05);
    if (this.showVectors) {
      ctx.lineWidth = 1.2; ctx.lineCap = 'round';
      for (let i = 0; i < hex.N; i++) {
        const vx = a.motion[i * 2] / this.motNorm[e], vy = a.motion[i * 2 + 1] / this.motNorm[e], m = Math.hypot(vx, vy);
        if (m < 0.08) continue;
        const x = cx + hex.xy[i * 2] * s, y = cy - hex.xy[i * 2 + 1] * s, k = s * 2.2 / Math.max(1, m);
        ctx.strokeStyle = `rgba(62,230,255,${Math.min(1, m)})`; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + vx * k, y - vy * k); ctx.stroke();
      }
    }
    // LC4 (size / expansion velocity), then LPLC2 (radial loom)
    const glow = (vals: Float32Array, norm: number, rgb: string, radius: number, alpha: number) => {
      for (let k = 0; k < vals.length; k++) {
        const v = vals[k] / norm; if (v < 0.07) continue;
        const x = cx + a.loomXY[k * 2] * s, y = cy - a.loomXY[k * 2 + 1] * s, r = s * radius;
        const g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgba(${rgb},${alpha * Math.min(1, v)})`); g.addColorStop(1, `rgba(${rgb},0)`);
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      }
    };
    let maxC = 0, maxL = 0;
    for (let k = 0; k < a.LC4.length; k++) { maxC = Math.max(maxC, a.LC4[k]); maxL = Math.max(maxL, a.LPLC2[k]); }
    this.lc4Norm[e] = Math.max(this.lc4Norm[e] * 0.985, maxC, 0.3); this.loomNorm[e] = Math.max(this.loomNorm[e] * 0.985, maxL, 0.5);
    glow(a.LC4, this.lc4Norm[e], '255,143,61', 3.2, 0.5); glow(a.LPLC2, this.loomNorm[e], '255,179,64', 4.2, 0.7);
    if (a.loomCenter) {
      const x = cx + a.loomCenter[0] * s, y = cy - a.loomCenter[1] * s;
      ctx.strokeStyle = 'rgba(255,179,64,0.9)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, s * 1.6, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x - s * 3, y); ctx.lineTo(x + s * 3, y); ctx.moveTo(x, y - s * 3); ctx.lineTo(x, y + s * 3); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(160,190,255,0.14)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(cx, cy, hex.R_MAX * s * 1.03, 0, Math.PI * 2); ctx.stroke();
  }
}
