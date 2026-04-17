# Foragers

Self-contained neuroevolution demo. Creatures with tiny 4-6-2 neural networks
learn to seek green food while avoiding red predators.

## Run

```
cd /tmp/neural-network-js
python3 -m http.server 8103
# open http://localhost:8103/examples/foragers/
```

No build step; ES modules + canvas only.

## Wiring

- Inputs (4): unit-vector to nearest food (Δx, Δy) and to nearest predator (Δx, Δy).
- Outputs (2): `vx = (out0-0.5)*4`, `vy = (out1-0.5)*4` px/frame.
- Score: `foodEaten * 10 - timesCaught * 5`. Predator hits have a 60-frame
  cooldown. Generation = 1800 frames.

## UI

- Sliders for population, mutation rate/range, crossover, elites, random
  injection, children-per-parent. Apply on next generation.
- Speed: 1x / 5x / 25x, pause/resume.
- Mini fitness chart (best yellow, avg gray).
- Live network viz of the current best creature (edge color = sign,
  thickness = magnitude, neuron brightness = activation).
