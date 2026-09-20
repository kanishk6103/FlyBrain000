import type * as THREE from 'three';

export interface BrainInput {
  /** One 721-luminance array per eye (left, right), in [0, 1], hex.ts column order. */
  lum: Float32Array[];
  /** Simulation timestep in seconds (already time-scaled). */
  dt: number;
}

/** One optic lobe's live state, exposed as typed-array views (no per-frame copies). */
export interface EyeActivity {
  R: Float32Array;          // photoreceptors (R1-6), 721
  ON: Float32Array;         // L1 → Mi1/Tm3 ON pathway, 721
  OFF: Float32Array;        // L2 → Tm1/Tm2 OFF pathway, 721
  motion: Float32Array;     // local motion vectors (vx, vy) per column, 721*2
  T4: Float32Array[];       // 4 direction-selective ON subtypes: a front→back, b back→front, c up, d down
  T5: Float32Array[];       // 4 OFF subtypes, same order
  LPLC2: Float32Array;      // loom detectors, one per unit
  LC4: Float32Array;        // size / expansion-velocity detectors, one per unit
  loomXY: Float32Array;     // unit centres in this eye's disc coordinates, units*2
  loomCenter: [number, number] | null;
  level: number;            // loom evidence 0..1 (for UI)
}

export interface BrainActivity {
  eyes: EyeActivity[];      // [left, right]
  gf: number;               // Giant Fiber membrane, 0..1 = threshold
  gfSpike: boolean;
  threatDir: [number, number, number] | null; // fly-local unit vector toward the loom
  threatEye: number;        // eye with the strongest loom evidence, or -1
  /** Long-mode escape: 0..1 as the GF membrane climbs toward threshold; the fly starts leaning away early. */
  alert: number;
  /** Fly-local direction of the prepared evasion (shared by the long-mode drift and the GF dart). */
  evadeDir: [number, number, number] | null;
}

/** An escape command in the FLY'S local frame (x forward, y up, z right). */
export interface LocalEscape {
  dir: [number, number, number];
  strength: number;
  latencyMs: number;
}

export interface FlyBrain {
  readonly name: string;
  readonly activity: BrainActivity;
  gain: number;
  step(input: BrainInput): LocalEscape | null;
  reset(): void;
}

/** A swappable world. The asteroid arena is the first; more can be added later. */
export interface Environment {
  readonly name: string;
  build(scene: THREE.Scene, renderer: THREE.WebGLRenderer): Promise<void>;
  update(dt: number, elapsed: number): void;
  /** Optional: point the environment's backdrop at a subject (the fly) so it stays legible against it. */
  focus?(point: THREE.Vector3 | null, camera: THREE.PerspectiveCamera): void;
  dispose(): void;
}

export const LAYER_WORLD = 0;  // seen by the fly's eyes and the main camera
export const LAYER_FLY = 1;    // the fly's own body: hidden from its eyes
export const LAYER_FX = 2;     // markers/effects/dust: main camera only
