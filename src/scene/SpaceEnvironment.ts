/** Deep-space arena: a clean point-sprite starfield, neutral studio environment for PBR, key/fill lights, local dust. */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { LAYER_FX, type Environment } from '../core/types';

const STAR_COLORS = [[0.67, 0.75, 1.0], [0.81, 0.85, 1.0], [1.0, 1.0, 1.0], [1.0, 0.96, 0.88], [1.0, 0.85, 0.66]];

export class SpaceEnvironment implements Environment {
  readonly name = 'deep space';
  private group = new THREE.Group();
  private dust!: THREE.Points;
  private backdrop!: THREE.ShaderMaterial;
  private focusGoal = new THREE.Vector2();
  private ndc = new THREE.Vector3();
  private envTex: THREE.Texture | null = null;

  async build(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
    scene.background = new THREE.Color(0x030409);
    const pmrem = new THREE.PMREMGenerator(renderer);
    this.envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture; pmrem.dispose();
    scene.environment = this.envTex; scene.environmentIntensity = 0.28;

    // Backdrop: a cool pool of light that sits behind the fly so its silhouette — dark wings,
    // thin legs — reads against something instead of dissolving into black. LAYER_FX, so only the
    // main camera sees it: the retinas keep looking at the plain dark sky above and the brain's
    // input is unchanged. Vignetted back to black under the UI panels.
    this.backdrop = new THREE.ShaderMaterial({
      uniforms: { uFocus: { value: new THREE.Vector2() }, uAspect: { value: 16 / 9 } },
      vertexShader: `varying vec2 vNdc; void main(){ vNdc = position.xy; gl_Position = vec4(position.xy, 1.0, 1.0); }`,
      fragmentShader: `
        uniform vec2 uFocus; uniform float uAspect; varying vec2 vNdc;
        void main(){
          vec2 p = (vNdc - uFocus) * vec2(uAspect, 1.0);
          float pool = exp(-dot(p, p) * 0.75);                          // wide wash behind the fly
          float core = exp(-length(p) * 4.0);                           // a little denser right at it
          float vig = 1.0 - smoothstep(0.55, 1.35, length(vNdc * vec2(uAspect, 1.0)) * 0.62);
          vec3 col = vec3(0.004, 0.007, 0.018)
                   + vec3(0.075, 0.125, 0.205) * pool * vig
                   + vec3(0.020, 0.040, 0.065) * core * vig;
          col += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.545) - 0.5) / 255.0; // debanding
          gl_FragColor = vec4(col, 1.0);
        }`,
      depthTest: false, depthWrite: false,
    });
    const bg = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.backdrop);
    bg.frustumCulled = false; bg.renderOrder = -1000; bg.layers.set(LAYER_FX); this.group.add(bg);

    // Stars: static point sprites on a far sphere. Static means they adapt away in the fly's eye.
    const n = 6500, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u), R = 3500;
      pos[i * 3] = R * r * Math.cos(th); pos[i * 3 + 1] = R * u; pos[i * 3 + 2] = R * r * Math.sin(th);
      const c = STAR_COLORS[Math.floor(Math.pow(Math.random(), 1.4) * STAR_COLORS.length)], b = 0.25 + Math.pow(Math.random(), 3) * 0.6;
      col[i * 3] = c[0] * b; col[i * 3 + 1] = c[1] * b; col[i * 3 + 2] = c[2] * b;
      size[i] = Math.random() < 0.04 ? 2.2 + Math.random() * 1.4 : 0.9 + Math.random() * 0.9;
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); sg.setAttribute('aColor', new THREE.BufferAttribute(col, 3)); sg.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    const stars = new THREE.Points(sg, new THREE.ShaderMaterial({
      uniforms: { uPR: { value: renderer.getPixelRatio() } },
      vertexShader: `attribute vec3 aColor; attribute float aSize; varying vec3 vC; uniform float uPR;
        void main(){ vC = aColor; gl_PointSize = aSize * uPR; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `varying vec3 vC; void main(){ float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; gl_FragColor = vec4(vC, smoothstep(0.5, 0.05, d)); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.group.add(stars);

    const sunDir = new THREE.Vector3(0.45, 0.55, 0.7).normalize();
    const sun = new THREE.DirectionalLight(0xfff1dc, 4.2); sun.position.copy(sunDir).multiplyScalar(200); this.group.add(sun);
    this.group.add(new THREE.HemisphereLight(0x6f7fff, 0x2a1810, 1.0));
    const lamp = new THREE.PointLight(0xfff1dc, 380, 120, 2); lamp.position.set(0, 2.5, 0); this.group.add(lamp); // reveals incoming rocks
    const rim = new THREE.DirectionalLight(0x8fb4ff, 1.4); rim.position.set(-60, 30, -80); this.group.add(rim);

    // Local dust for motion parallax around the fly — main camera only.
    const dn = 1400, dp = new Float32Array(dn * 3);
    for (let i = 0; i < dn; i++) { const r = 22 + Math.pow(Math.random(), 0.6) * 100, th = Math.random() * Math.PI * 2, ph = Math.acos(2 * Math.random() - 1); dp[i * 3] = r * Math.sin(ph) * Math.cos(th); dp[i * 3 + 1] = r * Math.sin(ph) * Math.sin(th) * 0.6; dp[i * 3 + 2] = r * Math.cos(ph); }
    const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(dp, 3));
    this.dust = new THREE.Points(dg, new THREE.PointsMaterial({ color: 0x9fb4d8, size: 0.11, transparent: true, opacity: 0.45, depthWrite: false, sizeAttenuation: true }));
    this.dust.layers.set(LAYER_FX); this.group.add(this.dust);
    scene.add(this.group);
  }

  /** Keep the backdrop's light pool behind `point` (the fly), so it reads against it wherever it darts. */
  focus(point: THREE.Vector3 | null, camera: THREE.PerspectiveCamera) {
    this.backdrop.uniforms.uAspect.value = camera.aspect;
    if (!point) return this.focusGoal.set(0, 0);
    this.ndc.copy(point).project(camera);
    if (this.ndc.z > 1) return this.focusGoal.set(0, 0); // behind the camera: fall back to centre
    this.focusGoal.set(THREE.MathUtils.clamp(this.ndc.x, -0.85, 0.85), THREE.MathUtils.clamp(this.ndc.y, -0.85, 0.85));
  }

  update(dt: number, elapsed: number) {
    this.dust.rotation.y = elapsed * 0.006;
    (this.backdrop.uniforms.uFocus.value as THREE.Vector2).lerp(this.focusGoal, 1 - Math.exp(-6 * dt)); // keeps up with a dart
  }

  dispose() { this.group.parent?.remove(this.group); this.envTex?.dispose(); }
}
