/**
 * Click-to-throw: the asteroid spawns where you clicked, `distance` from the fly, and flies at
 * the fly's current position. Drags are left to the orbit controls.
 */
import * as THREE from 'three';

export interface ThrowParams { speed: number; distance: number; radius: number }
export interface Pickable { position: THREE.Vector3; radius: number; ref: unknown }

export class Thrower {
  private down: { x: number; y: number; t: number } | null = null;
  private ray = new THREE.Raycaster();
  onThrow: ((from: THREE.Vector3, target: THREE.Vector3) => void) | null = null;
  /** Clicking a pickable selects it instead of throwing. */
  pickables: (() => Pickable[]) | null = null;
  onSelect: ((ref: unknown) => void) | null = null;
  private sphere = new THREE.Sphere();
  params: ThrowParams = { speed: 70, distance: 126, radius: 2 };

  constructor(private canvas: HTMLCanvasElement, private camera: THREE.Camera, private flyPos: () => THREE.Vector3) {
    canvas.addEventListener('pointerdown', e => { if (e.button === 0) this.down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
    canvas.addEventListener('pointerup', e => {
      const d = this.down; this.down = null;
      if (!d || e.button !== 0 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5 || performance.now() - d.t > 500) return;
      const picked = this.pick(e.clientX, e.clientY);
      if (picked) this.onSelect?.(picked.ref); else this.throwAt(e.clientX, e.clientY);
    });
    canvas.addEventListener('pointermove', e => { canvas.style.cursor = this.pick(e.clientX, e.clientY) ? 'pointer' : 'crosshair'; });
  }

  private setRay(clientX: number, clientY: number) {
    const r = this.canvas.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1), this.camera);
  }

  /** Nearest pickable whose bounding sphere the click ray crosses. */
  pick(clientX: number, clientY: number): Pickable | null {
    if (!this.pickables) return null;
    this.setRay(clientX, clientY);
    let best: Pickable | null = null, bd = Infinity;
    for (const p of this.pickables()) {
      this.sphere.set(p.position, p.radius);
      const hit = this.ray.ray.intersectSphere(this.sphere, this.tmpHit);
      if (hit) { const d = hit.distanceTo(this.ray.ray.origin); if (d < bd) { bd = d; best = p; } }
    }
    return best;
  }
  private tmpHit = new THREE.Vector3();

  /** Spawn on the sphere of radius `distance` around the fly, along the click ray (far side). */
  throwAt(clientX: number, clientY: number) {
    this.setRay(clientX, clientY);
    const C = this.flyPos(), D = this.params.distance, o = this.ray.ray.origin, d = this.ray.ray.direction;
    const oc = o.clone().sub(C), b = oc.dot(d), c = oc.lengthSq() - D * D, disc = b * b - c;
    let from: THREE.Vector3;
    if (disc >= 0) { const t = -b + Math.sqrt(disc); from = o.clone().addScaledVector(d, t > 0 ? t : -b - Math.sqrt(disc)); }
    else { const tc = -b; from = o.clone().addScaledVector(d, tc).sub(C).normalize().multiplyScalar(D).add(C); }
    this.onThrow?.(from, C.clone());
  }

  /** Random direction, biased to the fly's frontal field so the eye usually sees it coming. */
  throwRandom() {
    const C = this.flyPos();
    const dir = new THREE.Vector3().randomDirection();
    if (Math.random() < 0.8 && dir.x < -0.4) dir.x = -dir.x;
    this.onThrow?.(C.clone().addScaledVector(dir, this.params.distance), C.clone());
  }
}
