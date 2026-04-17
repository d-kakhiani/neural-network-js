# Snake — neuroevolution

Classic arcade Snake. Each generation, 80 neural-network brains play a full game in the background; the fittest one is then replayed on the canvas at watchable speed. Repeat. The snake gets smarter every generation.

## Network

- **Inputs (7):** food Δx, food Δy (normalized), danger straight / left / right, current heading x / y.
- **Outputs (3):** turn-left · go-straight · turn-right (argmax).
- **Architecture:** 7 → 10 → 3.

## Fitness

`apples × 100 + steps`. Steps are also rewarded slightly so longer-lived snakes beat short-lived ones at the same apple count.

## Controls

- Speed buttons change replay speed only — background simulation is always full-tilt.
- Skip ⏭ jumps to the end of the current replay so the next generation starts immediately.
- Sliders apply at the next generation.
