# Flappy Neuroevolution

Self-contained interactive demo. A population of small feed-forward
networks (3-5-1) is evolved by `neural-network-js` to flap through
scrolling pipes.

## Run

From the repo root:

```
python3 -m http.server 8101
```

Then open <http://localhost:8101/examples/flappy/>.

## What you see

- **Left**: 800x500 canvas, all alive birds at once. Best bird is
  highlighted yellow.
- **Right**:
  - Live stats (generation, alive count, current/last/best-ever fitness).
  - Pause/Resume + 1x / 5x / 25x speed buttons.
  - Sliders bound to the live evolution config (population, mutation
    rate/range, crossover, fromPrevious, newRandom, numberOfChildren).
    Changes apply at the next generation.
  - Mini fitness chart (best = yellow, average = gray).
  - Live network diagram of the best bird (red = negative weights,
    green = positive, neuron brightness = activation).

## Inputs / output

3 normalized inputs:

1. `(nextPipeX - birdX) / 400`
2. `(birdY - gapTopY) / 250`
3. `birdVy / 10`

1 output: flap if `> 0.5`.

Score: +1 per frame survived, +50 per pipe passed.

## Files

- `index.html` - layout and styling
- `sim.js` - simulation, evolution loop, rendering
