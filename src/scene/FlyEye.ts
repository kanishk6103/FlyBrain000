/**
 * The fly's two retinas: one cube camera at the head, sampled along 2×721 ommatidial view
 * directions (each eye an equidistant fisheye of `fovDeg`, optical axes yawed ±`yawDeg`).
 * Each ommatidium integrates over a ~5° acceptance angle via a mip-level lookup.
 * The fly's own body lives on LAYER_FLY, which the eye cameras do not see.
 */
import * as THREE from 'three';
import * as hex from '../core/hex';
import { LAYER_WORLD } from '../core/types';

const SIDE = 38; // 38*38 = 1444 texels ≥ 1442 ommatidia

export class FlyEye {
  readonly lum = [new Float32Array(hex.N), new Float32Array(hex.N)];
  private cubeRT: THREE.WebGLCubeRenderTarget;
  private cubeCam: THREE.CubeCamera;
  private sampleRT: THREE.WebGLRenderTarget;
  private sampleScene = new THREE.Scene();
  private sampleCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private material: THREE.ShaderMaterial;
  private px = new Uint8Array(SIDE * SIDE * 4);
  private rot = new THREE.Matrix4();

  constructor(public fovDeg = 170, public yawDeg = 65, cubeSize = 128) {
    this.cubeRT = new THREE.WebGLCubeRenderTarget(cubeSize, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    this.cubeCam = new THREE.CubeCamera(0.2, 6000, this.cubeRT);
    this.cubeCam.children.forEach(c => c.layers.set(LAYER_WORLD));

    const total = hex.N * 2, data = new Float32Array(total * 4);
    [hex.viewDirections(fovDeg, +yawDeg), hex.viewDirections(fovDeg, -yawDeg)].forEach((dirs, e) => {
      for (let i = 0; i < hex.N; i++) { const o = (e * hex.N + i) * 4; data[o] = dirs[i * 3]; data[o + 1] = dirs[i * 3 + 1]; data[o + 2] = dirs[i * 3 + 2]; data[o + 3] = 1; }
    });
    const dirTex = new THREE.DataTexture(data, total, 1, THREE.RGBAFormat, THREE.FloatType);
    dirTex.minFilter = dirTex.magFilter = THREE.NearestFilter;
    dirTex.needsUpdate = true;

    this.material = new THREE.ShaderMaterial({
      uniforms: { uCube: { value: this.cubeRT.texture }, uDirs: { value: dirTex }, uRot: { value: new THREE.Matrix3() }, uN: { value: total }, uSide: { value: SIDE }, uLod: { value: Math.log2(cubeSize / 32) - 0.4 } /* ~3.5° acceptance angle */ },
      vertexShader: `void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: `
        uniform samplerCube uCube; uniform sampler2D uDirs; uniform mat3 uRot; uniform float uN; uniform float uSide; uniform float uLod;
        void main() {
          float i = floor(gl_FragCoord.x) + floor(gl_FragCoord.y) * uSide;
          if (i >= uN) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
          vec3 d = uRot * texture2D(uDirs, vec2((i + 0.5) / uN, 0.5)).xyz;
          vec3 c = textureCubeLodEXT(uCube, d, uLod).rgb; // ~5 deg acceptance angle
          float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
          gl_FragColor = vec4(vec3(l), 1.0);
        }`,
      depthTest: false, depthWrite: false,
    });
    this.sampleScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material));
    this.sampleRT = new THREE.WebGLRenderTarget(SIDE, SIDE, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, stencilBuffer: false });
  }

  /** Render the world from `position` in the frame given by `quaternion`, read back both retinas. */
  capture(renderer: THREE.WebGLRenderer, scene: THREE.Scene, position: THREE.Vector3, quaternion: THREE.Quaternion) {
    const prevRT = renderer.getRenderTarget();
    this.cubeCam.position.copy(position);
    this.cubeCam.update(renderer, scene);
    this.rot.makeRotationFromQuaternion(quaternion);
    (this.material.uniforms.uRot.value as THREE.Matrix3).setFromMatrix4(this.rot);
    renderer.setRenderTarget(this.sampleRT);
    renderer.render(this.sampleScene, this.sampleCam);
    renderer.readRenderTargetPixels(this.sampleRT, 0, 0, SIDE, SIDE, this.px);
    renderer.setRenderTarget(prevRT);
    for (let e = 0; e < 2; e++) for (let i = 0; i < hex.N; i++) this.lum[e][i] = this.px[(e * hex.N + i) * 4] / 255;
    return this.lum;
  }

  dispose() { this.cubeRT.dispose(); this.sampleRT.dispose(); this.material.dispose(); }
}
