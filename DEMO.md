# FlyBrain — 3-minute demo script

**Setup before you go on:** `npm run dev`, open http://localhost:5173 full-screen, speed 14, distance 40,
size 1.5, brain ON. Orbit the camera so the fly is in profile and the planet sits lower-left.

---

**0:00 — Hook (15 s)**
> "This is a fruit fly's brain. Not a metaphor — 139,255 real neurons from the FlyWire connectome,
> and the 32,511 of them that turn *seeing* into *escaping* are lit up here, at their real coordinates.
> We wired it to a body and put it in space. Let's throw rocks at it."

**0:15 — First throw (30 s)**
Click once, side-on, at default speed. Let it play.
> "Watch the eyes — two retinas of 721 ommatidia, the fly's real lattice. The rock grows… LC4 sizes it,
> LPLC2 confirms it's expanding in every direction at once… the Giant Fiber crosses threshold — and it banks away."
Point at REACTION on the HUD: *"164 ms after the loom starts. A real fly does it in about 60."*

**0:45 — Show the circuit is doing the work (30 s)**
Press `n` (brain OFF). Throw. It gets hit. Press `n` again. Throw. It dodges.
> "Same eye, same body. The only thing we switched off was the Giant Fiber."

**1:05 — Ride along (20 s)**
Throw, then press `3` (or click the rock): you're on the asteroid, closing on the fly. Press `2`: you're in the
fly's head, watching it come. Press `1` to orbit again.
> "Same event, three seats. The retina panels are what the fly actually has to work with."

**1:15 — Slow-mo + motion vectors (30 s)**
Press `s` and `v`. Throw one.
> "In slow motion you can see what T4 and T5 neurons compute: local motion vectors. LPLC2 cells sum the
> ones pointing *outward* from a centre and subtract the ones pointing inward — that's the definition of
> something coming straight at you. Klapoetke et al., Nature 2017. We didn't invent this. We copied it."

**1:45 — Stress it (30 s)**
Speed to 50, `b` for auto barrage.
> "Crank the speed and even a fly can't keep up — the escape has a fixed latency, and physics wins."
Then drag speed back to 14 and watch the dodge count climb.

**2:15 — Why it matters (30 s)**
> "Everything you've seen runs in the browser on ~2,000 lines of code, no GPU training, no backend.
> The wiring is the real animal's: cell types, positions, synapse counts — 844 LPLC2→Giant-Fiber synapses,
> 757 from LC4, straight from `connections.csv`. Evolution did the architecture search.
> The brain sits behind one interface, so the next step is dropping in flyvis or a full spiking simulation.
> And the environment is a module — asteroids today, a kitchen tomorrow."

**2:45 — Close (15 s)**
Leave auto-barrage running at speed 14 while you take questions. The fly keeps dodging behind you.

---

## Anticipated questions

- *"Is this a real simulation of the brain?"* — The wiring is real, the dynamics are a compact model of each
  stage (see README honesty note). A whole-brain LIF sim plugs into the same interface; today's goal was a
  faithful circuit that runs at 60 fps in a browser.
- *"Why 721?"* — It's the flyvis / NeuroMechFly retina lattice: 15 rings per eye, same as the tools the community uses.
- *"How do you know it isn't just twitching?"* — `npm test`: 22 synthetic scenarios; looms fire, translation/flicker/noise/idle don't. Press `n` to switch the Giant Fiber off and watch the same throw hit.
- *"How are neurons mapped to the retina?"* — Each retinotopic cell type forms a sheet in the optic lobe; we
  project its 3D positions onto its principal plane and snap to the nearest column. Approximate, labelled as such.
- *"Reaction time?"* — Measured from loom onset (first LC4/LPLC2 activity) to the Giant Fiber spike, in
  simulation time, so slow-mo doesn't distort it.
