# Neuroevolution Cars

Self-driving cars learning a closed-loop track via neuroevolution.

## Run

From repo root:

```
python3 -m http.server 8102
```

Open http://localhost:8102/examples/cars/

## How

- 5 ray distances → 6 hidden neurons → 2 outputs (steer, throttle).
- Fitness = checkpoints * 10 + small distance bonus.
- A car dies on wall hit or after 180 frames without checkpoint progress.
- Sliders apply to the next generation; speed controls advance the sim 1×, 5×, or 25×.
