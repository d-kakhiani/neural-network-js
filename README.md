# neural-network-js

A tiny **neuroevolution** library: feedforward neural networks evolved via a genetic algorithm. No backprop, no gradients — just population, mutation, crossover, and selection.

## Why neuroevolution?

When you don't have labeled data — only a *score* per attempt (game, simulation, control task) — you can't backprop. Instead you breed networks: keep the best, mutate the survivors, repeat. Slower than gradient descent but stupidly simple, embarrassingly parallel, and works on non-differentiable problems.

## Architecture

```
  inputs        hidden layer(s)        outputs
   ◯─┐                                  ┌─◯
   ◯─┼──► ◯─┬─► ◯ ──┐             ┌─►   ├─◯
   ◯─┘     │   ◯ ───┴─► … ────────┘     └─◯
           └─► ◯
```

Each neuron has:
- `weights[]` — one per input from the previous layer
- `bias` — constant offset added before activation
- activation `σ(x) = 1 / (1 + e⁻ˣ)` (sigmoid)

A *genome* = the flat array of all weights + biases. Evolution operates on these arrays.

## Configuration cheat-sheet

| Knob | Default | What happens if you turn it up | What happens if you turn it down |
|---|---|---|---|
| `population` | 60 | More parallel exploration, slower per generation | Fewer attempts per gen, faster but less diverse |
| `fromPrevious` | 0.2 | Strong elitism — keeps best unchanged. Risk: premature convergence | Weak memory of past wins; fitness can regress |
| `newRandom` | 0.1 | More random networks injected each gen → high diversity, slow convergence | Less diversity; can get stuck in local optima |
| `crossoverRate` | 0.5 | Per-gene chance of inheriting from parent B during breeding | Children mostly clone parent A |
| `mutationRate` | 0.08 | Per-gene chance to perturb. Too high → noise drowns signal | Too low → frozen population, no exploration |
| `mutationRange` | 0.4 | Magnitude of each mutation. High = big leaps (escape local optima but overshoot) | Small = fine tuning |
| `numberOfChildren` | 1 | Each parent pair makes more kids (less parent diversity per gen) | More distinct parent pairings |

### Per-demo overrides

Each demo only overrides what's special about its problem:

| Demo | Override | Why |
|---|---|---|
| Flappy | — | baseline (canonical reference) |
| Cars | `population: 80`, `mutationRate: 0.12` | dead-end pitfalls reward larger pop + more exploration |
| Foragers | `mutationRate: 0.12` | exploration problem rewards trying new movement |
| CartPole | `mutationRange: 0.25` | fine motor control — big mutations destroy a working policy |
| Snake | `population: 80` | long-horizon problem benefits from more samples |
| Compare | intentional A vs B contrast | `Aggressive` (high mut) vs `Gentle` (high elitism) |

> **Sum rule:** `fromPrevious + newRandom + (breeding share)` must equal 1. The breeding share is implicit — whatever's left after elites + random.

### Intuition map

```
          high mutation
                 ▲
                 │   chaos
                 │   (no convergence)
                 │
   low elitism ──┼── high elitism
                 │
                 │   premature
                 │   convergence
                 ▼
          low mutation
```

Sweet spot: enough mutation to keep exploring, enough elitism to lock in wins.

## Quick API

```js
import Run from './Run.js';

const run = new Run({
  networkSetup: { input: 3, hidden: [5], output: 1 },
  population: 50,
  mutationRate: 0.1,
});

while (true) {
  const generation = run.nextGeneration();        // Network[]
  for (const network of generation) {
    const score = playOneEpisode(network);         // your sim
    run.networkScore(network, score);
  }
}
```

Inside `playOneEpisode`, call `network.compute(inputs)` to get the output array.

## Live demos

Four worlds, same library — each tests a different shape of problem so you can *see* how the parameters behave in different contexts.

```
cd neural-network-js
python3 -m http.server 8000
# open http://localhost:8000/examples/
```

| Demo | Problem shape | Inputs | Output | What it teaches |
|---|---|---|---|---|
| **Flappy** | Reflex / timing | 3 | 1 (jump) | Sparse decisions, binary action |
| **Cars** | Continuous control | 5 (rays) | 2 (steer + throttle) | Spatial reasoning from sensors |
| **Foragers** | Multi-target navigation | 4 (food + predator vectors) | 2 (vx, vy) | Trade-off between conflicting drives |
| **Pole** | Inverted-pendulum balance | 4 (cart/pole state) | 1 (force ±) | Classic control benchmark |

Each demo has live sliders for every config knob, a fitness chart over generations, and a network visualization showing weights and live activations. Drag a slider during training to feel what it does.

## What was fixed in 0.2.0

- Falsy config overrides (e.g. `mutationRate: 0`) were silently ignored — fixed.
- Memory pruning kept the *oldest* generations and dropped the newest — flipped.
- Parents were picked uniformly at random with no fitness bias — replaced with tournament selection.
- Population overshoot when `numberOfChildren > 1` — bounded.
- Neurons had no bias term, severely limiting expressiveness — added bias (backward-compatible: missing biases default to 0).
- Dead code removed.

## License

MIT
