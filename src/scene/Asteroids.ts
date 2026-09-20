/**
 * Asteroids: real NASA shape models (Bennu, Toutatis, Geographos, Golevka, Kleopatra) plus
 * procedural rocks, all with object-space triplanar PBR (ambientCG CC0) since the shape models
 * have no UVs. Motion is kinematic: straight line at the launch speed, tumbling.
 */
import * as THREE from 'three';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SimplexNoise } from 'three/examples/jsm/math/SimplexNoise.js';
import { LAYER_FX, LAYER_WORLD } from '../core/types';

interface TexSet { color: THREE.Texture; normal: THREE.Texture; rough: THREE.Texture; ao: THREE.Texture }

export interface Asteroid { mesh: THREE.Mesh; vel: THREE.Vector3; spin: THREE.Vector3; radius: number; age: number; spawnDist: number; passed: boolean }

function triplanarMaterial(set: TexSet, texScale: number) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0 });
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, { uColor: { value: set.color }, uNormal: { value: set.normal }, uRough: { value: set.rough }, uAO: { value: set.ao }, uTexScale: { value: texScale } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObjPos; varying vec3 vObjNormal; varying mat3 vObjToView;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObjPos = position; vObjNormal = normal; vObjToView = normalMatrix;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vObjPos; varying vec3 vObjNormal; varying mat3 vObjToView;
        uniform sampler2D uColor; uniform sampler2D uNormal; uniform sampler2D uRough; uniform sampler2D uAO; uniform float uTexScale;
        vec3 triW(vec3 n) { vec3 w = pow(abs(n), vec3(4.0)); return w / (w.x + w.y + w.z); }
        vec4 tri(sampler2D t, vec3 p, vec3 w) { p *= uTexScale; return texture2D(t, p.zy) * w.x + texture2D(t, p.xz) * w.y + texture2D(t, p.xy) * w.z; }`)
      .replace('#include <map_fragment>', 'vec3 triw = triW(normalize(vObjNormal)); diffuseColor.rgb *= tri(uColor, vObjPos, triw).rgb * 1.35;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness * (0.55 + 0.45 * tri(uRough, vObjPos, triw).g);')
      .replace('#include <normal_fragment_maps>', `{
        vec3 n = normalize(vObjNormal); vec3 p = vObjPos * uTexScale;
        vec3 tx = texture2D(uNormal, p.zy).xyz * 2.0 - 1.0, ty = texture2D(uNormal, p.xz).xyz * 2.0 - 1.0, tz = texture2D(uNormal, p.xy).xyz * 2.0 - 1.0;
        tx = vec3(tx.xy + n.zy, abs(tx.z) * n.x); ty = vec3(ty.xy + n.xz, abs(ty.z) * n.y); tz = vec3(tz.xy + n.xy, abs(tz.z) * n.z);
        vec3 objN = normalize(tx.zyx * triw.x + ty.xzy * triw.y + tz.xyz * triw.z);
        normal = normalize(vObjToView * objN);
      }`)
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= mix(1.0, tri(uAO, vObjPos, triw).r, 0.8);');
  };
  mat.customProgramCacheKey = () => 'asteroid-triplanar';
  return mat;
}

/** Centre a geometry and scale it to unit bounding radius. */
function normalize(g: THREE.BufferGeometry) {
  g.computeBoundingSphere(); const bs = g.boundingSphere!;
  g.translate(-bs.center.x, -bs.center.y, -bs.center.z); g.scale(1 / bs.radius, 1 / bs.radius, 1 / bs.radius);
  g.computeVertexNormals(); g.computeBoundingSphere(); return g;
}

function proceduralRock(seed: number) {
  const noise = new SimplexNoise({ random: (() => { let s = seed; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; })() });
  const g = new THREE.IcosahedronGeometry(1, 5), p = g.attributes.position as THREE.BufferAttribute, v = new THREE.Vector3();
  const sx = 0.7 + Math.random() * 0.6, sy = 0.7 + Math.random() * 0.6, sz = 0.7 + Math.random() * 0.6;
  const craters = Array.from({ length: 6 }, () => ({ c: new THREE.Vector3().randomDirection(), r: 0.25 + Math.random() * 0.35, d: 0.08 + Math.random() * 0.12 }));
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    let d = 1 + 0.28 * noise.noise3d(v.x * 1.1, v.y * 1.1, v.z * 1.1) + 0.11 * noise.noise3d(v.x * 2.7, v.y * 2.7, v.z * 2.7) + 0.05 * noise.noise3d(v.x * 6, v.y * 6, v.z * 6);
    for (const c of craters) { const a = v.angleTo(c.c); if (a < c.r) { const t = a / c.r; d -= c.d * (1 - t * t) * (1 - t * t); } }
    v.multiplyScalar(d); v.set(v.x * sx, v.y * sy, v.z * sz); p.setXYZ(i, v.x, v.y, v.z);
  }
  return normalize(g);
}

export class AsteroidField {
  readonly group = new THREE.Group();
  readonly list: Asteroid[] = [];
  private geos: THREE.BufferGeometry[] = [];
  private mats: THREE.MeshStandardMaterial[] = [];
  private markers: { mesh: THREE.Mesh; age: number }[] = [];
  private markerGeo = new THREE.RingGeometry(0.7, 1, 48);

  async load(onProgress?: (msg: string) => void) {
    const tl = new THREE.TextureLoader();
    const tex = async (p: string, srgb = false) => { const t = await tl.loadAsync(p); t.wrapS = t.wrapT = THREE.RepeatWrapping; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
    for (const id of ['Rock030', 'Rock035', 'Rock051']) {
      const b = `/assets/tex/${id}`;
      const [color, normal, rough, ao] = await Promise.all([tex(`${b}/color.jpg`, true), tex(`${b}/normal.jpg`), tex(`${b}/rough.jpg`), tex(`${b}/ao.jpg`)]);
      this.mats.push(triplanarMaterial({ color, normal, rough, ao }, 0.9));
      onProgress?.(`Rock textures… ${id}`);
    }
    const stl = new STLLoader();
    const shapes = ['toutatis', 'geographos', 'golevka', 'kleopatra'];
    await Promise.all(shapes.map(async s => { const g = await stl.loadAsync(`/assets/asteroids/${s}.stl`); this.geos.push(normalize(mergeVertices(g, 1e-6))); onProgress?.(`Asteroid ${s}`); }));
    try {
      const gltf = await new GLTFLoader().loadAsync('/assets/asteroids/bennu.glb');
      gltf.scene.traverse(o => { if ((o as THREE.Mesh).isMesh) this.geos.push(normalize(((o as THREE.Mesh).geometry as THREE.BufferGeometry).clone())); });
    } catch (e) { console.warn('bennu.glb failed', e); }
    for (let i = 0; i < 4; i++) this.geos.push(proceduralRock(17 + i * 101));
  }

  /** Launch from `from` toward `target` at `speed` (units/s); `radius` in units. */
  launch(from: THREE.Vector3, target: THREE.Vector3, speed: number, radius: number) {
    const geo = this.geos[Math.floor(Math.random() * this.geos.length)], mat = this.mats[Math.floor(Math.random() * this.mats.length)];
    const mesh = new THREE.Mesh(geo, mat); mesh.layers.set(LAYER_WORLD);
    mesh.position.copy(from); mesh.scale.setScalar(radius * 0.02);
    mesh.quaternion.random();
    const vel = target.clone().sub(from).normalize().multiplyScalar(speed);
    const spin = new THREE.Vector3().randomDirection().multiplyScalar(0.3 + Math.random() * 1.6);
    const a: Asteroid = { mesh, vel, spin, radius, age: 0, spawnDist: from.distanceTo(target), passed: false };
    this.list.push(a); this.group.add(mesh);
    const marker = new THREE.Mesh(this.markerGeo, new THREE.MeshBasicMaterial({ color: 0x3ee6ff, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
    marker.position.copy(from); marker.scale.setScalar(radius * 1.5); marker.layers.set(LAYER_FX);
    this.markers.push({ mesh: marker, age: 0 }); this.group.add(marker);
    return a;
  }

  /** Advance; returns hits and clean passes this frame. */
  update(dt: number, flyPos: THREE.Vector3, flyRadius: number, camera: THREE.Camera) {
    const hits: Asteroid[] = [], passes: Asteroid[] = [];
    for (let i = this.list.length - 1; i >= 0; i--) {
      const a = this.list[i]; a.age += dt;
      const grow = Math.min(1, a.age / 0.45); a.mesh.scale.setScalar(a.radius * (0.02 + 0.98 * grow * grow));
      a.mesh.position.addScaledVector(a.vel, dt);
      a.mesh.rotateOnWorldAxis(a.spin.clone().normalize(), a.spin.length() * dt);
      const rel = a.mesh.position.clone().sub(flyPos), dist = rel.length();
      if (dist < a.radius * 0.8 + flyRadius) { hits.push(a); this.remove(i); continue; }
      if (!a.passed && rel.dot(a.vel) > 0 && dist > a.radius + flyRadius + 1) { a.passed = true; passes.push(a); }
      if (dist > a.spawnDist * 1.8 + 40 || a.age > 30) this.remove(i);
    }
    for (let i = this.markers.length - 1; i >= 0; i--) {
      const m = this.markers[i]; m.age += dt;
      m.mesh.lookAt(camera.position); m.mesh.scale.multiplyScalar(1 + 2.5 * dt);
      (m.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.9 - m.age * 1.4);
      if (m.age > 0.7) { this.group.remove(m.mesh); (m.mesh.material as THREE.Material).dispose(); this.markers.splice(i, 1); }
    }
    return { hits, passes };
  }

  private remove(i: number) { const a = this.list[i]; this.group.remove(a.mesh); this.list.splice(i, 1); }
  clear() { while (this.list.length) this.remove(this.list.length - 1); }
}
