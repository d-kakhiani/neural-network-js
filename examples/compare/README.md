# Compare Configs &mdash; Flappy Neuroevolution

Side-by-side demo: TWO independent neuroevolution runs solve the same
Flappy-Bird task with DIFFERENT hyperparameter configs, in lockstep, so
you can SEE which configuration converges faster.

## Run it

This example is part of the `neural-network-js` static site. Serve the
project root and visit:

    http://localhost:8000/examples/compare/

No build step, no external dependencies, just ES modules.

## What you see

- Two game canvases side-by-side (or stacked on narrow viewports).
  - Cyan = Config A &ldquo;Aggressive&rdquo;
  - Magenta = Config B &ldquo;Gentle&rdquo;
- Each canvas shows that config's full population of birds at once.
- A compact slider panel under each canvas controls THAT config's
  hyperparameters live (changes apply at the next generation boundary).
- A shared fitness chart at the bottom overlays best (solid) and avg
  (dashed) for both configs.
- Shared `Pause`, `1x` / `5x` / `25x` speed buttons, and
  `Reset both`.

## Default presets

| param            | A "Aggressive" | B "Gentle" |
| ---------------- | -------------: | ---------: |
| population       |             50 |         50 |
| mutationRate     |           0.40 |       0.05 |
| mutationRange    |           1.50 |       0.30 |
| crossoverRate    |           0.60 |       0.50 |
| fromPrevious     |           0.10 |       0.30 |
| newRandom        |           0.20 |       0.05 |
| numberOfChildren |              1 |          1 |

A explores wildly and forgets fast; B exploits cautiously and keeps
elites. Watch how their best/avg curves diverge.

## CRITICAL CAVEAT &mdash; the singleton config

`../../config.js` exports a SINGLE mutable object. `Run`, `Evolution`,
`Generation`, and `Network` all import that same object at module
load and read from it during operations. There is no per-instance
config in the library.

Consequences:

- You cannot run two `Run` instances with different settings
  truly concurrently &mdash; each would clobber the other's hyperparameters
  in the singleton.

This demo's workaround:

1. Two plain JS objects `paramsA` and `paramsB` describe each
   instance's intended hyperparameters.
2. Before any operation that touches the library on behalf of an
   instance &mdash; `run.nextGeneration()`, `run.networkScore()`, etc. &mdash;
   we call `applyParams(params)` to `Object.assign` those params into
   the imported config singleton.
3. We never interleave operations belonging to different instances
   inside a single `nextGeneration()` call. The simulation steps A's
   world, then B's world, then breeds A's next generation, then B's,
   and so on. Each `applyParams` swap happens at a clean boundary.
4. To make the comparison fair, both worlds share the same pipe
   sequence per generation (a small mulberry32 RNG seeded identically
   for A and B).

If you extend this demo to include any async / interleaved work
(workers, animation hand-offs, background fitness eval), make sure
each operation is bracketed with `applyParams(...)` for the right
instance, OR refactor the upstream library so config is no longer a
module-level singleton.

## Files

- `index.html` &mdash; markup, dark UI, slider scaffolding.
- `sim.js` &mdash; lifted Flappy game + dual training loop + chart.
- `README.md` &mdash; this file.
