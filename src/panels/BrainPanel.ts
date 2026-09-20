/**
 * Brain Stimuli: every neuron of the escape pathway at its real FlyWire v783 coordinate, lit by the
 * model's activity for its (approximate) retinotopic column in its own eye; the rest of the brain dimmed.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import * as hex from '../core/hex';
import type { BrainActivity } from '../core/types';

export interface CircuitMeta {
  types: string[]; counts: Record<string, number>; nt: Record<string, string | null>;
  n_circuit: number; n_bg: number; bounds: { min: number[]; max: number[] }; synapses: Record<string, number>;
}

const COLORS: Record<string, string> = {
  'R1-6': '#9aa9c4', L1: '#7fd0ff', L2: '#5aa0ff', Mi1: '#62e6d2', Tm3: '#45cfb4', Mi9: '#2fb39a', Tm1: '#6ea8ff', Tm2: '#4f8cff',
  T4a: '#3ee6ff', T4b: '#26c9e3', T4c: '#17adc9', T4d: '#0f92ad', T5a: '#8d7bff', T5b: '#7a66f0', T5c: '#6753dd', T5d: '#5642c7',
  LPLC2: '#ffb340', LC4: '#ff8f3d', DNp01: '#ff4d5e',
};
const STAGES = [
  { name: 'Retina', types: ['R1-6'], color: '#9aa9c4' },
  { name: 'Lamina', types: ['L1', 'L2'], color: '#7fd0ff' },
  { name: 'Medulla', types: ['Mi1', 'Tm3', 'Mi9', 'Tm1', 'Tm2'], color: '#62e6d2', label: 'Mi1 Tm3 Mi9 Tm1 Tm2' },
  { name: 'Motion', types: ['T4a', 'T4b', 'T4c', 'T4d', 'T5a', 'T5b', 'T5c', 'T5d'], color: '#3ee6ff', label: 'T4 a–d · T5 a–d' },
  { name: 'Loom', types: ['LPLC2', 'LC4'], color: '#ffb340' },
  { name: 'Descending', types: ['DNp01'], color: '#ff4d5e', label: 'DNp01 · Giant Fiber' },
];

const fetchBuf = (u: string) => fetch(u).then(r => { if (!r.ok) throw new Error(u); return r.arrayBuffer(); });

export class BrainPanel {
  meta: CircuitMeta | null = null;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(38, 1, 1, 20000);
  private controls: OrbitControls;
  private act: THREE.BufferAttribute | null = null;
  private types!: Uint8Array; private sides!: Uint8Array; private cols!: Uint16Array; private n = 0;
  private raw!: Float32Array;
  private colToUnit = new Int16Array(hex.N);
  private norm = new Float32Array(32).fill(0.05);
  private bars: HTMLElement[] = [];
  private stageOfType: number[] = [];
  private frame = 0;

  constructor(private canvas: HTMLCanvasElement, private legendEl: HTMLElement, private synEl: HTMLElement, private subEl: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); this.renderer.setClearColor(0x000000, 0);
    this.controls = new OrbitControls(this.camera, canvas);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.08, enablePan: false, autoRotate: true, autoRotateSpeed: 0.7 });
    new ResizeObserver(() => this.resize()).observe(canvas); this.resize();
  }

  private resize() {
    const w = this.canvas.clientWidth || 300, h = this.canvas.clientHeight || 200;
    this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  async load(loomXY: Float32Array) {
    const [meta, pos, type, side, col, bg] = await Promise.all([
      fetch('/data/circuit.json').then(r => r.json() as Promise<CircuitMeta>),
      fetchBuf('/data/circuit_pos.f32'), fetchBuf('/data/circuit_type.u8'), fetchBuf('/data/circuit_side.u8'), fetchBuf('/data/circuit_col.u16'), fetchBuf('/data/bg_pos.f32'),
    ]);
    this.meta = meta; this.types = new Uint8Array(type); this.sides = new Uint8Array(side); this.cols = new Uint16Array(col);
    this.n = this.types.length; this.raw = new Float32Array(this.n);
    this.stageOfType = meta.types.map(t => STAGES.findIndex(s => s.types.includes(t)));
    const U = loomXY.length / 2;
    for (let c = 0; c < hex.N; c++) { let best = 0, bd = 1e9; for (let k = 0; k < U; k++) { const d = (hex.xy[c * 2] - loomXY[k * 2]) ** 2 + (hex.xy[c * 2 + 1] - loomXY[k * 2 + 1]) ** 2; if (d < bd) { bd = d; best = k; } } this.colToUnit[c] = best; }

    const bgGeo = new THREE.BufferGeometry(); bgGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(bg), 3));
    this.scene.add(new THREE.Points(bgGeo, new THREE.PointsMaterial({ color: 0x4a5a80, size: 1.1, sizeAttenuation: false, transparent: true, opacity: 0.3, depthWrite: false })));

    const colors = new Float32Array(this.n * 3), c = new THREE.Color();
    for (let i = 0; i < this.n; i++) { c.set(COLORS[meta.types[this.types[i]]] ?? '#ffffff'); colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b; }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    this.act = new THREE.BufferAttribute(new Float32Array(this.n), 1); this.act.setUsage(THREE.DynamicDrawUsage); geo.setAttribute('aAct', this.act);
    this.scene.add(new THREE.Points(geo, new THREE.ShaderMaterial({
      uniforms: { uPR: { value: this.renderer.getPixelRatio() } },
      vertexShader: `attribute vec3 aColor; attribute float aAct; varying vec3 vC; varying float vA; uniform float uPR;
        void main(){ vC = aColor; vA = aAct; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = (1.7 + 5.5 * aAct) * uPR * clamp(900.0 / -mv.z, 0.4, 3.0); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec3 vC; varying float vA;
        void main(){ float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; float soft = smoothstep(0.5, 0.1, d); vec3 c = mix(vC * 0.3, vC * 1.5 + vec3(0.4) * vA, vA); gl_FragColor = vec4(c, soft * (0.4 + 0.6 * vA)); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    })));

    const ext = Math.max(...meta.bounds.max.map((v, i) => v - meta.bounds.min[i]));
    this.camera.up.set(0, -1, 0); this.camera.position.set(0, -ext * 0.25, ext * 1.25); this.controls.target.set(0, 0, 0); this.controls.minDistance = ext * 0.3; this.controls.maxDistance = ext * 3;

    this.subEl.textContent = `${meta.n_circuit.toLocaleString()} of ${(meta.n_circuit + meta.n_bg).toLocaleString()} neurons`;
    this.legendEl.innerHTML = STAGES.map((st, i) => {
      const count = st.types.reduce((a, t) => a + (meta.counts[t] ?? 0), 0);
      return `<div class="stage" style="--c:${st.color}"><i></i><b>${st.name}</b><span>${st.label ?? st.types.join(' · ')}</span><div class="bar"><em id="stage-${i}"></em></div><var>${count.toLocaleString()}</var></div>`;
    }).join('');
    this.bars = STAGES.map((_, i) => document.getElementById(`stage-${i}`)!);
    const s = meta.synapses, sum = (re: RegExp) => Object.entries(s).filter(([k]) => re.test(k)).reduce((a, [, v]) => a + v, 0);
    const chip = (k: string, v: number) => `<span class="chip">${k}<b>${v.toLocaleString()}</b></span>`;
    this.synEl.innerHTML = chip('LPLC2→GF', s['LPLC2>DNp01'] ?? 0) + chip('LC4→GF', s['LC4>DNp01'] ?? 0) + chip('T4/T5→LPLC2', sum(/^T[45].>LPLC2$/)) + chip('Medulla→T4/T5', sum(/^(Mi1|Tm3|Tm1|Tm2)>T[45]/)) + chip('R1-6→L1/L2', sum(/^R1-6>L[12]$/));
    return meta;
  }

  update(a: BrainActivity) {
    if (!this.act || !this.meta) return;
    const raw = this.raw, T = this.types, S = this.sides, C = this.cols;
    const mx = new Float32Array(32), sums = new Float32Array(8), counts = new Float32Array(8);
    for (let i = 0; i < this.n; i++) {
      const t = T[i], c = C[i], side = S[i]; let v = 0;
      if (t === 18) v = a.gfSpike ? 1.5 : a.gf;
      else if (c !== 65535 && side < 2) {
        const eye = a.eyes[side];
        if (t === 0) v = eye.R[c];
        else if (t === 1 || t === 3 || t === 4 || t === 5) v = eye.ON[c];
        else if (t === 2 || t === 6 || t === 7) v = eye.OFF[c];
        else if (t < 12) v = eye.T4[t - 8][c];
        else if (t < 16) v = eye.T5[t - 12][c];
        else if (t === 16) v = eye.LPLC2[this.colToUnit[c]];
        else if (t === 17) v = eye.LC4[this.colToUnit[c]];
      }
      raw[i] = v; if (v > mx[t]) mx[t] = v;
    }
    for (let t = 0; t < 19; t++) this.norm[t] = t === 0 || t === 18 ? 1 : Math.max(this.norm[t] * 0.985, mx[t], 0.05);
    const out = this.act.array as Float32Array;
    for (let i = 0; i < this.n; i++) { const t = T[i], v = Math.min(1, raw[i] / this.norm[t]), st = this.stageOfType[t]; out[i] = v; sums[st] += v; counts[st]++; }
    this.act.needsUpdate = true;
    if ((this.frame++ & 3) === 0) for (let st = 0; st < this.bars.length; st++) {
      const mean = sums[st] / Math.max(1, counts[st]);
      this.bars[st].style.width = `${Math.round(100 * Math.min(1, st === 5 ? mean : st === 0 ? mean : mean * 3))}%`;
    }
    this.controls.update(); this.renderer.render(this.scene, this.camera);
  }
}
