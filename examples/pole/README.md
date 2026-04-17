# Cart-Pole Neuroevolution

Classic CartPole-v1 control benchmark, balanced by a population of tiny
feed-forward networks evolved with the in-repo neuroevolution lib.

## Run

```sh
cd /tmp/neural-network-js
python3 -m http.server 8104
```

Open http://localhost:8104/examples/pole/.

## What's going on

- 50 carts share the same track. Each is driven by its own 4-4-1 network.
- Inputs: `[x/2.4, ẋ/3, θ/0.21, θ̇/3]`. Output: push right if `>0.5`, else left.
- Force is bang-bang (+/-10 N). Episode ends at |θ|>12 deg, |x|>2.4 m, or 3000 steps.
- Score = frames alive. Sliders apply at the start of each new generation.

UI: best alive cart is highlighted yellow, fitness-history chart shows best
(yellow) and average (gray), and the network panel renders edges colored by
sign and weighted by magnitude.
