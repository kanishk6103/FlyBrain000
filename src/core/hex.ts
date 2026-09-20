/**
 * The 721-column hexagonal retina lattice (15 rings), shared with tools/build_brain_data.py —
 * the cell ORDER here must match the Python enumeration exactly (row-major in r, then q).
 * Disc coordinates: x = azimuth (right positive), y = elevation (up positive).
 */
export const RING = 15;
export const N = 1 + 3 * RING * (RING + 1); // 721
export const R_MAX = RING * Math.sqrt(3);   // circumradius of the lattice in layout units

/** Six axial neighbour steps; direction k and k+3 are opposites. */
export const AXES: readonly (readonly [number, number])[] = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];

export const cellQ = new Int8Array(N);
export const cellR = new Int8Array(N);
/** 2D layout position of every cell, interleaved (x, y). */
export const xy = new Float32Array(N * 2);

const lookup = new Map<number, number>();
const key = (q: number, r: number) => (q + 64) * 256 + (r + 64);
{
  let i = 0;
  for (let r = -RING; r <= RING; r++) {
    for (let q = Math.max(-RING, -r - RING); q <= Math.min(RING, -r + RING); q++) {
      cellQ[i] = q; cellR[i] = r;
      xy[i * 2] = Math.sqrt(3) * (q + r / 2);
      xy[i * 2 + 1] = 1.5 * r;
      lookup.set(key(q, r), i);
      i++;
    }
  }
}

export const indexOf = (q: number, r: number): number => lookup.get(key(q, r)) ?? -1;

/** neighbours[i*6 + k] = index of the neighbour of cell i along AXES[k], or -1 at the rim. */
export const neighbors = new Int16Array(N * 6);
for (let i = 0; i < N; i++)
  for (let k = 0; k < 6; k++) neighbors[i * 6 + k] = indexOf(cellQ[i] + AXES[k][0], cellR[i] + AXES[k][1]);

/** Unit 2D direction of each axial step in layout space. */
export const axisDir: readonly (readonly [number, number])[] = AXES.map(([dq, dr]) => {
  const x = Math.sqrt(3) * (dq + dr / 2), y = 1.5 * dr, l = Math.hypot(x, y);
  return [x / l, y / l] as const;
});

/**
 * Fly-local unit view direction for a disc position of one eye, equidistant fisheye:
 * fly frame is x forward, y up, z right. The disc rim maps to fov/2 off the eye's optical axis,
 * which is the forward axis yawed by `yawDeg` about +y (positive = toward the fly's left).
 */
export function dirFromDisc(x: number, y: number, fovDeg: number, yawDeg = 0, out: Float32Array | number[] = [0, 0, 0], o = 0) {
  const rho = Math.min(1, Math.hypot(x, y) / R_MAX);
  const theta = rho * fovDeg * Math.PI / 360, phi = Math.atan2(y, x), s = Math.sin(theta);
  const fx = Math.cos(theta), fy = s * Math.sin(phi), fz = s * Math.cos(phi);
  const a = yawDeg * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
  out[o] = fx * ca + fz * sa; out[o + 1] = fy; out[o + 2] = -fx * sa + fz * ca;
  return out;
}

/** All 721 view directions of one eye, interleaved xyz, fly-local. */
export function viewDirections(fovDeg: number, yawDeg = 0): Float32Array {
  const out = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) dirFromDisc(xy[i * 2], xy[i * 2 + 1], fovDeg, yawDeg, out, i * 3);
  return out;
}
