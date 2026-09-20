/**
 * Three ways to watch: orbit around the fly, ride inside the fly's head, or ride an asteroid in.
 * Non-orbit modes blend smoothly toward their target pose each frame; leaving them blends back
 * to the orbit pose that was saved on the way out.
 */
import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Fly } from './Fly';
import type { Asteroid, AsteroidField } from './Asteroids';
import { LAYER_FLY } from '../core/types';

export type CamMode = 'orbit' | 'fly' | 'asteroid';

const UP = new THREE.Vector3(0, 1, 0), ORIGIN = new THREE.Vector3(), IDENTITY = new THREE.Quaternion();
const FOV: Record<CamMode, number> = { orbit: 42, fly: 110, asteroid: 62 };

export class CameraRig {
  mode: CamMode = 'orbit';
  selected: Asteroid | null = null;
  onChange: ((mode: CamMode, selected: Asteroid | null) => void) | null = null;
  /** Fly-local direction the brain currently flags as the threat; the head camera turns toward it (a head saccade). */
  gazeTarget: (() => [number, number, number] | null) | null = null;
  private gaze = new THREE.Vector3(1, 0, 0); private gazeGoal = new THREE.Vector3();
  private saved = { pos: new THREE.Vector3(4, 3.5, 18), target: new THREE.Vector3() };
  private returning = 0;
  private desiredPos = new THREE.Vector3(); private desiredQuat = new THREE.Quaternion();
  private m = new THREE.Matrix4(); private tmp = new THREE.Vector3(); private headQ = new THREE.Quaternion();

  constructor(private camera: THREE.PerspectiveCamera, private orbit: OrbitControls, private fly: Fly, private field: AsteroidField) {}

  /** Switch mode; for 'asteroid' without a pick, ride the rock nearest the fly. Returns false if impossible. */
  set(mode: CamMode, asteroid: Asteroid | null = null): boolean {
    if (mode === 'asteroid') { asteroid ??= this.nearest(); if (!asteroid) return false; }
    const wasOrbit = this.mode === 'orbit';
    if (wasOrbit && mode !== 'orbit') { this.saved.pos.copy(this.camera.position); this.saved.target.copy(this.orbit.target); }
    this.mode = mode; this.selected = mode === 'asteroid' ? asteroid : null;
    this.orbit.enabled = mode === 'orbit' && wasOrbit;
    if (mode === 'fly') this.camera.layers.disable(LAYER_FLY); else this.camera.layers.enable(LAYER_FLY);
    this.camera.fov = FOV[mode]; this.camera.near = mode === 'fly' ? 0.05 : 0.1; this.camera.updateProjectionMatrix();
    this.returning = mode === 'orbit' && !wasOrbit ? 1 : 0;
    this.onChange?.(mode, this.selected);
    return true;
  }

  nearest(): Asteroid | null {
    let best: Asteroid | null = null, bd = Infinity;
    for (const a of this.field.list) { const d = a.mesh.position.distanceTo(this.fly.group.position); if (d < bd) { bd = d; best = a; } }
    return best;
  }

  update(dt: number) {
    const k = 1 - Math.exp(-10 * dt);
    if (this.mode === 'asteroid' && (!this.selected || !this.field.list.includes(this.selected))) this.set('orbit');
    if (this.mode === 'orbit') {
      if (this.returning > 0) {
        this.returning = Math.max(0, this.returning - dt * 1.6);
        this.camera.position.lerp(this.saved.pos, k); this.orbit.target.lerp(this.saved.target, k); this.camera.lookAt(this.orbit.target);
        if (this.returning === 0) this.orbit.enabled = true;
      } else this.orbit.target.lerp(this.fly.group.position, Math.min(1, 5 * dt)); // camera follows the fly's darts
      this.orbit.update();
      return;
    }
    if (this.mode === 'fly') {
      this.fly.eyePosition(this.desiredPos);
      this.headQ.copy(this.fly.group.quaternion).slerp(IDENTITY, 0.65); // the head is gaze-stabilised: only a third of the body's bank
      const t = this.gazeTarget?.();
      this.gazeGoal.set(1, 0, 0);
      if (t) this.gazeGoal.set(t[0], t[1], t[2]).multiplyScalar(0.85).add(this.tmp.set(0.15, 0, 0)).normalize(); // look at the loom, biased forward
      this.gaze.lerp(this.gazeGoal, 1 - Math.exp(-7 * dt)).normalize();
      this.m.lookAt(ORIGIN, this.gaze, UP); this.desiredQuat.setFromRotationMatrix(this.m).premultiply(this.headQ);
    } else {
      const a = this.selected!, dir = this.tmp.copy(a.vel).normalize();
      this.desiredPos.copy(a.mesh.position).addScaledVector(dir, -(a.radius * 2.6 + 3)).addScaledVector(UP, a.radius * 0.8 + 1.2);
      this.m.lookAt(this.desiredPos, this.fly.group.position, UP); this.desiredQuat.setFromRotationMatrix(this.m);
    }
    this.camera.position.lerp(this.desiredPos, k); this.camera.quaternion.slerp(this.desiredQuat, k);
  }
}
