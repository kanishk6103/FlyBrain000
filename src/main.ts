import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { SpaceEnvironment } from './scene/SpaceEnvironment';
import { Fly, BODY_LENGTH, FLY_RADIUS } from './scene/Fly';
import { AsteroidField } from './scene/Asteroids';
import { Thrower } from './scene/Thrower';
import { CameraRig } from './scene/CameraRig';
import type { Asteroid } from './scene/Asteroids';
import { FlyEye } from './scene/FlyEye';
import { EscapeCircuitBrain } from './brain/FlyBrain';
import { BrainPanel } from './panels/BrainPanel';
import { EyePanel } from './panels/EyePanel';
import { Controls } from './ui/Controls';
import { HUD } from './ui/HUD';
import { LAYER_FLY, LAYER_FX } from './core/types';
import * as hex from './core/hex';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const EYE_FOV = 170, EYE_YAW = 65;

async function main() {
  const canvas = $<HTMLCanvasElement>('main-canvas'), loadingText = $('loading-text');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 9000);
  camera.position.set(4, 3.5, 18); camera.layers.enable(LAYER_FLY); camera.layers.enable(LAYER_FX);
  const orbit = new OrbitControls(camera, canvas);
  Object.assign(orbit, { enableDamping: true, dampingFactor: 0.08, minDistance: 4, maxDistance: 160 });

  const env = new SpaceEnvironment(), fly = new Fly(), field = new AsteroidField(), eye = new FlyEye(EYE_FOV, EYE_YAW, 128);
  const brain = new EscapeCircuitBrain(undefined, EYE_FOV, EYE_YAW);
  const brainPanel = new BrainPanel($('brain-canvas'), $('brain-legend'), $('brain-synapses'), $('brain-sub'));
  const eyePanel = new EyePanel($('eye-canvas')), ui = new Controls(), hud = new HUD();

  const say = (m: string) => { loadingText.textContent = m; };
  const [meta] = await Promise.all([
    brainPanel.load(brain.activity.eyes[0].loomXY).catch(e => { console.warn('brain data unavailable', e); $('brain-sub').textContent = 'run `npm run data` to build FlyWire data'; return null; }),
    env.build(scene, renderer), fly.load(say), field.load(say),
  ]);
  if (meta) brain.weights = { lplc2ToGF: meta.synapses['LPLC2>DNp01'] || 1, lc4ToGF: meta.synapses['LC4>DNp01'] || 1 };
  scene.add(fly.group, field.group);

  const rig = new CameraRig(camera, orbit, fly, field);
  rig.onChange = m => ui.setCamera(m, m === 'asteroid' ? 'riding the rock · esc to leave' : m === 'fly' ? 'what a camera in the fly\'s head sees' : 'click a rock to ride it');
  rig.gazeTarget = () => brain.activity.threatDir;
  const thrower = new Thrower(canvas, camera, () => fly.group.position);
  thrower.pickables = () => field.list.map(a => ({ position: a.mesh.position, radius: a.radius * 1.2, ref: a }));
  thrower.onSelect = ref => rig.set('asteroid', ref as Asteroid);
  ui.onCamera = m => { if (!rig.set(m)) ui.setCamera(rig.mode, 'throw a rock first, then press 3 or click it'); };
  thrower.onThrow = (from, target) => {
    const s = ui.settings;
    field.launch(from, target, s.speedBL * BODY_LENGTH, s.sizeBL * BODY_LENGTH * 0.5 * (0.7 + Math.random() * 0.6));
  };
  const stats = { dodges: 0, hits: 0, rt: null as number | null };
  const sync = () => { thrower.params.distance = ui.settings.distBL * BODY_LENGTH; brain.gain = ui.settings.sensitivity; eyePanel.showVectors = ui.settings.vectors; };
  ui.onChange = sync; sync();
  ui.onThrow = () => thrower.throwRandom();
  ui.onReset = () => { field.clear(); fly.reset(); brain.reset(); stats.dodges = stats.hits = 0; stats.rt = null; };

  const resize = () => { const w = canvas.clientWidth, h = canvas.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); };
  window.addEventListener('resize', resize); resize();
  $('loading').classList.add('hide');

  const log: number[][] = [];
  const timer = new THREE.Timer(), gaze = new THREE.Quaternion(), eyePos = new THREE.Vector3(), dir = new THREE.Vector3(), evade = new THREE.Vector3();
  let elapsed = 0, barrageIn = 1;
  const frame = () => {
    requestAnimationFrame(frame);
    timer.update();
    const dt = Math.min(timer.getDelta(), 0.05) * (ui.settings.slowmo ? 0.25 : 1);
    elapsed += dt;
    rig.update(dt);
    env.focus?.(rig.mode === 'fly' ? null : fly.group.position, camera); // backdrop pool follows the fly
    env.update(dt, elapsed);
    if (ui.settings.barrage && (barrageIn -= dt) <= 0) { thrower.throwRandom(); barrageIn = 0.8 + Math.random() * 1.5; }

    const { hits, passes } = field.update(dt, fly.group.position, FLY_RADIUS, camera);
    for (const h of hits) { fly.hit(h.vel); stats.hits++; hud.flash('hit', 'HIT'); }
    stats.dodges += passes.length;
    fly.update(dt);

    // see → think → act. The eyes are gaze-stabilised (real flies hold their head level).
    const lum = eye.capture(renderer, scene, fly.eyePosition(eyePos), gaze);
    const cmd = brain.step({ lum, dt });
    const A = brain.activity;
    fly.threat = A.threatDir || A.gf > 0.25 ? 1 : 0;
    fly.alert = A.alert; fly.evadeDir = A.evadeDir ? evade.set(A.evadeDir[0], A.evadeDir[1], A.evadeDir[2]) : null;
    if (cmd && ui.settings.brainOn) {
      dir.set(cmd.dir[0], cmd.dir[1], cmd.dir[2]);
      fly.escape(dir, cmd.strength); stats.rt = cmd.latencyMs; hud.flash('escape', 'ESCAPE');
    }

    hud.set(stats.rt, stats.dodges, stats.hits, field.list.length, A.gf);
    if (log.length < 20000) {
      let maxL = 0, maxC = 0, minD = 999;
      for (const e of A.eyes) for (let k = 0; k < e.LPLC2.length; k++) { if (e.LPLC2[k] > maxL) maxL = e.LPLC2[k]; if (e.LC4[k] > maxC) maxC = e.LC4[k]; }
      for (const a of field.list) minD = Math.min(minD, a.mesh.position.distanceTo(fly.group.position));
      const t = A.threatDir;
      log.push([+elapsed.toFixed(3), +A.gf.toFixed(2), +maxL.toFixed(2), +maxC.toFixed(2), +minD.toFixed(1), +fly.group.position.length().toFixed(2), stats.hits, stats.dodges, cmd ? 1 : 0, t ? +t[0].toFixed(2) : 0, t ? +t[1].toFixed(2) : 0, t ? +t[2].toFixed(2) : 0, A.threatEye]);
    }
    renderer.render(scene, camera);
    brainPanel.update(A); eyePanel.draw(A, dt);
  };
  (window as unknown as { __fly: unknown }).__fly = { brain, field, fly, stats, ui, thrower, hex, eye, env, log, rig };
  frame();
}

main().catch(e => { console.error(e); $('loading-text').textContent = `Failed to start: ${e?.message ?? e}`; });
