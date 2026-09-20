# FlyBrain · Asteroid Dodge

A fruit fly whose brain is rebuilt from the **FlyWire v783 connectome** dodges asteroids you throw at it.
Three.js, one `npm run dev`, no backend.

```
npm install
npm run data     # optional: rebuild FlyWire binaries from ../data/raw (already committed in public/data)
npm run dev      # http://localhost:5173
```

## What you're looking at

| Panel | What it shows |
|---|---|
| **Main view** | A NeuroMechFly body hovering in a clean starfield over a soft backdrop wash that tracks the fly so its silhouette stays readable (main camera only — the retinas still see a black sky), real NASA asteroid shapes (Bennu, Toutatis, Geographos, Golevka, Kleopatra) plus procedural rocks. Click anywhere to throw from there at the fly; the camera follows the fly's darts. |
| **Brain stimuli** (top right) | All **32,511 neurons of the looming-escape pathway** at their real FlyWire 3D coordinates, lit by the model's activity; the other 106,744 neurons dimmed behind them. Real synapse counts between cell types from `connections.csv`. |
| **Fly's eyes** (below) | Two 721-ommatidia hexagonal retinas (the flyvis / flygym lattice), each a 170° fisheye with optical axes yawed ±65° — 40° binocular overlap in front, ~5.7° per ommatidium. Overlays: T4/T5 motion vectors, LC4 size, LPLC2 loom, Giant Fiber spike. |

Controls: sliders for **speed**, **launch distance**, **asteroid size** (body lengths) and escape sensitivity.
Keys: `space` throw · `b` auto barrage · `s` slow-mo · `v` motion vectors · `n` brain on/off · `r` reset.

**Cameras** (top centre, or `1` / `2` / `3`, `esc` back to orbit): **Orbit** around the fly (follows its darts) ·
**Fly's view** — an ordinary camera inside the fly's head, so you can compare what a lens sees with what the
721-ommatidia retinas see · **Asteroid POV** — click a rock (or press `3` for the nearest one) to ride it in.

## The circuit (src/brain/FlyBrain.ts)

One optic lobe per eye, both feeding a single Giant Fiber:

```
R1-6 photoreceptors ─ log compression + adaptation
  └ L1 / L2 ─────────── ON / OFF split (Mi1·Tm3 / Tm1·Tm2 inputs)
      └ T4 / T5 ──────── Hassenstein–Reichardt correlators along the 3 hex axes, 4 subtypes each
          ├ LPLC2 ────── radial opponency: outward motion in ALL four quadrants at once (soft AND),
          │              inward motion inhibits                                        (Klapoetke 2017)
          └ LC4 ──────── expansion velocity: growth rate of the object's angular area, gated by
          │              net outward T4/T5 motion so objects sliding into view don't count (Ache 2019)
          │  wide-field inhibition suppresses full-field change (flicker, self-motion, noise)
              └ DNp01 (Giant Fiber) ─ leaky integrator, inputs weighted by their FlyWire synapse
                                      counts onto DNp01 (LPLC2→GF 844, LC4→GF 757). As the membrane
                                      climbs past 30 % of threshold the fly enters the LONG escape
                                      mode — it picks a side and starts leaning away (von Reyn 2014);
                                      the spike is the SHORT mode: an explosive dart along the same
                                      line, banked away from the loom (Card & Dickinson 2008;
                                      Muijres 2014)
```

**Honesty note.** The *wiring* is real (cell types, neuron positions, synapse counts, the
retina→lobula plate→descending pathway). The *dynamics* are a compact hand-built model, not a
spiking simulation of 139k neurons. Retinotopic assignment of neurons to columns is approximated by
projecting each cell type's 3D positions onto its principal plane. The brain sits behind a
`FlyBrain` interface (`src/core/types.ts`), so a flyvis or whole-brain LIF backend can be swapped in.

## Why the fly reacts "late"

Partly the animal, partly us, and both are stated on screen. Compound-eye acuity is ~5°: a 2-BL rock 20 BL away
subtends 6° — one ommatidium — and only becomes a *loom* at 2–3 columns. Real Giant Fibers fire at 20–60° angular
size; escape is a last-moment reflex. Our retinas are 5.7°/column (two eyes of 721), so this is faithful. On our
side the filters add ~60 ms and the rendered rocks have less contrast than lab stimuli. The long-mode lean starts
well before the spike so the reaction is visible earlier; the **Escape sensitivity** slider scales the GF gain.

## Data & assets (all permissively licensed)

- FlyWire FAFB v783 Codex export — CC-BY 4.0 (Dorkenwald et al. 2024, Schlegel et al. 2024)
- NeuroMechFly v2 body meshes — flygym, Apache-2.0 (Wang-Chen et al. 2024)
- Asteroid shape models — NASA 3D Resources (public domain)
- Star map — NASA/GSFC SVS Deep Star Maps 2020, Gaia DR2 (ESA/Gaia/DPAC)
- Rock PBR textures — ambientCG, CC0

## Verification

`npm test` runs `tools/brain_test.ts`: synthetic stimuli on both retinas, no rendering. Looms from five
directions at three speeds must fire the Giant Fiber before impact with the threat direction within
1% of truth and the escape across the approach line; the rear blind spot, a translating disc, a receding
disc, full-field flicker, per-column noise, idle and a static object must stay silent. 22/22 at last run —
looms fire at 8–23 units (12–32° angular diameter, the range real GFs respond in), 0.13–1.06 s before impact.

`npm run verify` (needs the dev server) drives headless Chromium through a long idle (expect zero spikes),
throws from four directions (expect dodges) and a brain-off control (expect a hit).

## Demo & QA

- `DEMO.md` — the 3-minute script with talking points.
- `node tools/timeline.mjs x y` — throw from a screen point in headless Chromium and log GF / LPLC2 / LC4 /
  fly position per sample (software GL runs ~0.27× real time, so timings are coarse but the dynamics are exact).
- `node tools/framelog.mjs x y` — per-frame in-page log (GF, LPLC2, LC4, distance, threat direction) for one throw.
- `node tools/idle.mjs` — long idle, counts false alarms.
- `node tools/shot.mjs url out.png waitMs "key:v;click:x:y:wait"` — screenshots.
- `window.__fly` exposes brain, field, fly, stats for live poking in the console.

## Adding an environment

Implement `Environment` from `src/core/types.ts` (`build`, `update`, `dispose`, and optionally `focus`) and swap it in
`src/main.ts`. Anything on `LAYER_WORLD` is seen by the fly; put effects on `LAYER_FX`.
