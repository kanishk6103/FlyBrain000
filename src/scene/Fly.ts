/**
 * The fly's body: NeuroMechFly (flygym) meshes assembled from the MJCF body tree in rig.json.
 * MuJoCo frame (x fwd, y left, z up) is converted to the fly frame used everywhere else
 * (x forward, y up, z right). Hovers at `home`, banks away on escape, recovers on a spring.
 */
import * as THREE from 'three';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { LAYER_FLY } from '../core/types';

export const BODY_LENGTH = 2.8; // mm — one "body length" in the UI
export const FLY_RADIUS = 1.0;

interface RigNode { name: string; parent: string | null; pos: number[]; quat: number[]; mesh: string | null; mirror: boolean }
interface Rig { mesh_scale: number; nodes: RigNode[] }

// Neutral standing pose from flygym (degrees; yaw, pitch, roll). Right legs mirror yaw/roll.
const POSE: Record<string, [number, number, number]> = {
  LFCoxa: [-17, 19, 33], LMCoxa: [-10, 8, 87], LHCoxa: [3, 24, 134],
  LFFemur: [0, -139, -15], LMFemur: [0, -139, 15], LHFemur: [0, -111, 4],
  LFTibia: [0, 78, 0], LMTibia: [0, 103, 0], LHTibia: [0, 101, 0],
  LFTarsus1: [0, -10, 0], LMTarsus1: [0, -20, 0], LHTarsus1: [0, -5, 0],
};
for (const k of Object.keys(POSE)) { const [y, p, r] = POSE[k]; POSE['R' + k.slice(1)] = [-y, p, -r]; }
for (const leg of ['LF', 'LM', 'LH', 'RF', 'RM', 'RH']) for (let i = 2; i <= 5; i++) POSE[`${leg}Tarsus${i}`] = [0, -5, 0];

export class Fly {
  readonly group = new THREE.Group();            // fly frame; position = current body position
  readonly home = new THREE.Vector3(0, 0, 0);
  readonly velocity = new THREE.Vector3();
  private mujoco = new THREE.Group();            // MuJoCo frame inside the fly frame
  private wings: { node: THREE.Object3D; sign: number; ghosts: THREE.Object3D[] }[] = [];
  private eyeMats: THREE.MeshPhysicalMaterial[] = [];
  private bodyMat!: THREE.MeshPhysicalMaterial;
  private tumble = new THREE.Vector3();
  private bank = 0; private pitch = 0; private t = 0; private hitGlow = 0;
  escapeFlash = 0;
  /** 0..1 from the brain: while a loom is still present the fly holds its escape position instead of drifting home. */
  threat = 0;
  /** Long-mode evasion from the brain: lean away along `evadeDir` in proportion to `alert`. */
  alert = 0; evadeDir: THREE.Vector3 | null = null;
  private threatSmooth = 0;

  constructor() {
    this.mujoco.rotation.x = -Math.PI / 2;      // (x, y, z)_mujoco -> (x, z, -y)_three
    this.group.add(this.mujoco);
  }

  async load(onProgress?: (msg: string) => void) {
    const rig: Rig = await (await fetch('/assets/fly/rig.json')).json();
    const loader = new STLLoader();
    const files = [...new Set(rig.nodes.map(n => n.mesh).filter((m): m is string => !!m))];
    const geos = new Map<string, THREE.BufferGeometry>();
    let done = 0;
    await Promise.all(files.map(async f => {
      const g = await loader.loadAsync(`/assets/fly/meshes/${f}`); g.computeVertexNormals(); geos.set(f, g);
      onProgress?.(`Assembling fly body… ${++done}/${files.length}`);
    }));

    this.bodyMat = new THREE.MeshPhysicalMaterial({ color: 0x3b2716, roughness: 0.5, metalness: 0.05, clearcoat: 0.55, clearcoatRoughness: 0.35, sheen: 0.4, sheenColor: new THREE.Color(0xc99a52), sheenRoughness: 0.6 });
    const abdomenMat = this.bodyMat.clone(); abdomenMat.color.set(0x6b4a2a);
    const wingMat = new THREE.MeshPhysicalMaterial({ color: 0xdbe9ff, roughness: 0.12, metalness: 0, transparent: true, opacity: 0.42, side: THREE.DoubleSide, iridescence: 1, iridescenceIOR: 1.35, iridescenceThicknessRange: [120, 480], depthWrite: false, clearcoat: 1 });

    const nodes = new Map<string, THREE.Object3D>();
    for (const n of rig.nodes) {
      const o = new THREE.Object3D(); o.name = n.name;
      o.position.set(n.pos[0], n.pos[1], n.pos[2]);
      o.quaternion.set(n.quat[1], n.quat[2], n.quat[3], n.quat[0]);
      if (n.name === 'Thorax') o.position.set(0, 0, 0);
      const pose = POSE[n.name];
      if (pose) { const [y, p, r] = pose.map(THREE.MathUtils.degToRad); o.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(r, p, y, 'ZYX'))); }
      if (n.mesh) {
        let mat: THREE.Material = this.bodyMat;
        if (/Eye/.test(n.name)) { const m = new THREE.MeshPhysicalMaterial({ color: 0xa8141c, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.15, emissive: 0x3a0207, emissiveIntensity: 0.8 }); this.eyeMats.push(m); mat = m; }
        else if (/Wing/.test(n.name)) mat = wingMat;
        else if (/^A\d/.test(n.name)) mat = abdomenMat;
        const mesh = new THREE.Mesh(geos.get(n.mesh)!, mat);
        const s = rig.mesh_scale; mesh.scale.set(s, n.mirror ? -s : s, s);
        mesh.layers.set(LAYER_FLY); o.add(mesh);
        if (/Wing/.test(n.name)) {
          const ghostMat = wingMat.clone(); ghostMat.opacity = 0.1;
          const ghosts = [1, 2].map(() => { const g = mesh.clone(); g.material = ghostMat; g.layers.set(LAYER_FLY); return g; });
          const holders = ghosts.map(g => { const h = new THREE.Object3D(); h.add(g); return h; });
          this.wings.push({ node: o, sign: n.name[0] === 'L' ? -1 : 1, ghosts: holders });
          holders.forEach(h => { h.position.copy(o.position); h.quaternion.copy(o.quaternion); });
        }
      }
      nodes.set(n.name, o);
      (n.parent ? nodes.get(n.parent)! : this.mujoco).add(o);
    }
    for (const w of this.wings) w.ghosts.forEach(h => w.node.parent!.add(h));
    this.group.position.copy(this.home);
  }

  /** Bank away along `dirWorld` (unit vector, world frame). */
  escape(dirWorld: THREE.Vector3, strength: number) {
    this.velocity.addScaledVector(dirWorld, 95 + 30 * strength);
    this.escapeFlash = 1;
  }

  /** Knocked by an asteroid travelling along `vel`. */
  hit(vel: THREE.Vector3) {
    this.velocity.addScaledVector(vel.clone().normalize(), 26);
    this.tumble.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(14);
    this.hitGlow = 1;
  }

  reset() { this.group.position.copy(this.home); this.velocity.set(0, 0, 0); this.tumble.set(0, 0, 0); this.group.quaternion.identity(); }

  update(dt: number) {
    this.t += dt;
    const p = this.group.position, v = this.velocity;
    // spring back home, damped — but not while the brain still sees a threat
    this.threatSmooth += (this.threat - this.threatSmooth) * Math.min(1, 8 * dt);
    v.addScaledVector(this.home.clone().sub(p), 26 * (1 - 0.9 * this.threatSmooth) * dt);
    if (this.alert > 0 && this.evadeDir) v.addScaledVector(this.evadeDir, 28 * this.alert * dt); // long-mode lean
    v.multiplyScalar(Math.exp(-9 * dt));
    p.addScaledVector(v, dt);
    // hover bob
    const bob = 0.12 * Math.sin(this.t * 2.1) + 0.05 * Math.sin(this.t * 5.3);
    // bank into lateral velocity (z = fly's right), pitch with vertical velocity
    const targetBank = THREE.MathUtils.clamp(-v.z / 45, -1.2, 1.2);
    const targetPitch = THREE.MathUtils.clamp(v.y / 60, -0.6, 0.6) - 0.15;
    this.bank += (targetBank - this.bank) * Math.min(1, 12 * dt);
    this.pitch += (targetPitch - this.pitch) * Math.min(1, 8 * dt);
    const e = new THREE.Euler(this.bank, 0, this.pitch + 0.02 * Math.sin(this.t * 1.7), 'XYZ');
    this.group.quaternion.setFromEuler(e);
    if (this.tumble.lengthSq() > 1e-4) {
      this.group.rotateX(this.tumble.x * dt); this.group.rotateY(this.tumble.y * dt); this.group.rotateZ(this.tumble.z * dt);
      this.tumble.multiplyScalar(Math.exp(-3 * dt));
    }
    this.mujoco.position.y = bob;
    // wings: ~200 Hz stroke rendered as a main wing plus two phase-shifted ghosts
    const phase = this.t * 2 * Math.PI * 26, amp = 0.7;
    for (const w of this.wings) {
      w.node.rotation.z = w.sign * amp * Math.sin(phase);
      w.ghosts[0].rotation.z = w.sign * amp * 0.9;
      w.ghosts[1].rotation.z = -w.sign * amp * 0.9;
    }
    this.hitGlow = Math.max(0, this.hitGlow - dt * 3); this.escapeFlash = Math.max(0, this.escapeFlash - dt * 3);
    this.bodyMat.emissive.setRGB(this.hitGlow * 0.25, this.hitGlow * 0.02, 0);
    for (const m of this.eyeMats) m.emissiveIntensity = 0.8 + this.escapeFlash * 4;
  }

  /** World-space position of the head, where the eye samples from. */
  eyePosition(out = new THREE.Vector3()) { return out.set(0.9, 0.1, 0).applyQuaternion(this.group.quaternion).add(this.group.position); }
}
