// Cart-Pole Neuroevolution demo.
// Standard CartPole-v1 dynamics solved with the in-repo neuroevolution lib.

import Run from '../../Run.js';

// ---------- Physics ----------
const GRAVITY = 9.8;
const M_CART = 1.0;
const M_POLE = 0.1;
const TOTAL_M = M_CART + M_POLE;
const POLE_LEN = 0.5;       // half-length, gym convention
const POLE_MASS_LEN = M_POLE * POLE_LEN;
const FORCE_MAG = 10.0;
const DT = 0.02;
const THETA_LIMIT = 12 * Math.PI / 180; // 0.2094
const X_LIMIT = 2.4;
const MAX_STEPS = 3000;
const PX_PER_M = 240; // visualization scale (approx half canvas / x_limit*1.5)

function stepPhysics(state, action) {
  // action: +1 right, -1 left
  const force = action > 0 ? FORCE_MAG : -FORCE_MAG;
  const cosT = Math.cos(state.theta);
  const sinT = Math.sin(state.theta);

  // OpenAI gym CartPole equations
  const temp = (force + POLE_MASS_LEN * state.thetaDot * state.thetaDot * sinT) / TOTAL_M;
  const thetaAcc = (GRAVITY * sinT - cosT * temp) /
    (POLE_LEN * (4.0 / 3.0 - (M_POLE * cosT * cosT) / TOTAL_M));
  const xAcc = temp - POLE_MASS_LEN * thetaAcc * cosT / TOTAL_M;

  // Euler integration (gym uses semi-implicit but Euler is the original)
  state.x += DT * state.xDot;
  state.xDot += DT * xAcc;
  state.theta += DT * state.thetaDot;
  state.thetaDot += DT * thetaAcc;
}

function newCart() {
  return {
    // small random initial perturbation, like gym
    x: (Math.random() - 0.5) * 0.1,
    xDot: (Math.random() - 0.5) * 0.1,
    theta: (Math.random() - 0.5) * 0.1,
    thetaDot: (Math.random() - 0.5) * 0.1,
    alive: true,
    steps: 0,
  };
}

function isTerminal(state) {
  return Math.abs(state.x) > X_LIMIT
    || Math.abs(state.theta) > THETA_LIMIT
    || state.steps >= MAX_STEPS;
}

// ---------- UI references ----------
const arena = document.getElementById('arena');
const actx = arena.getContext('2d');
const netCanvas = document.getElementById('netCanvas');
const nctx = netCanvas.getContext('2d');
const chart = document.getElementById('chart');
const cctx = chart.getContext('2d');

const sGen = document.getElementById('sGen');
const sAlive = document.getElementById('sAlive');
const sBestEver = document.getElementById('sBestEver');
const sCurBest = document.getElementById('sCurBest');
const sSuccess = document.getElementById('sSuccess');
const sAvg = document.getElementById('sAvg');

const btnPause = document.getElementById('btnPause');
const btnReset = document.getElementById('btnReset');
const speedButtons = {
  1: document.getElementById('speed1'),
  5: document.getElementById('speed5'),
  25: document.getElementById('speed25'),
};

// Slider params: initial values mirror what we want at startup
const sliderIds = ['population','mutationRate','mutationRange','crossoverRate','fromPrevious','newRandom','numberOfChildren'];
const sliderState = {};
for (const id of sliderIds) {
  const el = document.getElementById(id);
  const valEl = document.getElementById('v' + id);
  sliderState[id] = parseFloat(el.value);
  const fmt = (id === 'population' || id === 'numberOfChildren')
    ? (v) => String(Math.round(v))
    : (v) => Number(v).toFixed(2);
  valEl.textContent = fmt(sliderState[id]);
  el.addEventListener('input', () => {
    const v = parseFloat(el.value);
    sliderState[id] = (id === 'population' || id === 'numberOfChildren') ? Math.round(v) : v;
    valEl.textContent = fmt(sliderState[id]);
  });
}

// Speed
let speed = 1;
function setSpeed(s) {
  speed = s;
  for (const k of Object.keys(speedButtons)) {
    speedButtons[k].classList.toggle('active', Number(k) === s);
  }
}
speedButtons[1].addEventListener('click', () => setSpeed(1));
speedButtons[5].addEventListener('click', () => setSpeed(5));
speedButtons[25].addEventListener('click', () => setSpeed(25));

// Pause
let paused = false;
btnPause.addEventListener('click', () => {
  paused = !paused;
  btnPause.textContent = paused ? 'Resume' : 'Pause';
});

// ---------- Evolution setup ----------
let run, networks, carts, generation, bestEverScore, bestEverNetwork;
let currentBest, currentAlive, lastGenAvg, successCount, lastGenSuccess;
let history; // {best, avg}[]
let stepsThisGen;

function applySlidersToConfig() {
  // Run constructor mutates the imported config singleton.
  // We pass a fresh overrides object each generation so any slider changes apply.
  return {
    networkSetup: { input: 4, hidden: [4], output: 1 },
    population: sliderState.population,
    mutationRate: sliderState.mutationRate,
    mutationRange: sliderState.mutationRange,
    crossoverRate: sliderState.crossoverRate,
    fromPrevious: sliderState.fromPrevious,
    newRandom: sliderState.newRandom,
    numberOfChildren: sliderState.numberOfChildren,
  };
}

function buildRun() {
  run = new Run(applySlidersToConfig());
}

function startGeneration() {
  // Push slider changes into the singleton config every generation
  // by constructing a tiny throwaway Run object (it merges into config),
  // but we want to keep history of generations, so just mutate via a Run wrapper.
  // Simpler: import config? — it's the same module instance, so any new Run() merges.
  new Run(applySlidersToConfig());

  networks = run.nextGeneration();
  carts = networks.map(() => newCart());
  generation += 1;
  stepsThisGen = 0;
  currentBest = 0;
  successCount = 0;
}

function reset() {
  buildRun();
  generation = 0;
  bestEverScore = 0;
  bestEverNetwork = null;
  currentBest = 0;
  currentAlive = 0;
  lastGenAvg = 0;
  lastGenSuccess = 0;
  successCount = 0;
  history = [];
  startGeneration();
}

btnReset.addEventListener('click', () => {
  reset();
});

// ---------- Rendering ----------
function drawArena() {
  const W = arena.width, H = arena.height;
  actx.fillStyle = '#0a0d11';
  actx.fillRect(0, 0, W, H);

  // ground line
  const groundY = 300;
  actx.strokeStyle = '#2a313c';
  actx.lineWidth = 1;
  actx.beginPath();
  actx.moveTo(0, groundY);
  actx.lineTo(W, groundY);
  actx.stroke();

  // x-limit markers
  const cx = W / 2;
  actx.strokeStyle = '#3a2222';
  actx.setLineDash([4, 4]);
  actx.beginPath();
  actx.moveTo(cx - X_LIMIT * PX_PER_M, groundY - 80);
  actx.lineTo(cx - X_LIMIT * PX_PER_M, groundY + 20);
  actx.moveTo(cx + X_LIMIT * PX_PER_M, groundY - 80);
  actx.lineTo(cx + X_LIMIT * PX_PER_M, groundY + 20);
  actx.stroke();
  actx.setLineDash([]);

  // Find the best alive cart for highlighting
  let bestIdx = -1, bestSteps = -1;
  for (let i = 0; i < carts.length; i++) {
    if (carts[i].alive && carts[i].steps > bestSteps) {
      bestSteps = carts[i].steps;
      bestIdx = i;
    }
  }
  if (bestIdx === -1) {
    // none alive — pick top scoring overall
    for (let i = 0; i < carts.length; i++) {
      if (carts[i].steps > bestSteps) {
        bestSteps = carts[i].steps;
        bestIdx = i;
      }
    }
  }

  // Draw all alive carts faintly overlapping (single shared track)
  for (let i = 0; i < carts.length; i++) {
    const c = carts[i];
    if (!c.alive) continue;
    drawCart(c, groundY, cx, false, 0.18);
  }
  // Highlight best on top
  if (bestIdx >= 0) {
    drawCart(carts[bestIdx], groundY, cx, true, 1.0);
  }
}

function drawCart(state, groundY, cx, isBest, alpha) {
  const cartW = 60, cartH = 30;
  const x = cx + state.x * PX_PER_M;
  const cartTop = groundY - cartH;
  const poleLenPx = 120;

  actx.globalAlpha = alpha;

  // wheels
  actx.fillStyle = isBest ? '#222' : '#181818';
  actx.beginPath();
  actx.arc(x - cartW / 2 + 10, groundY, 5, 0, Math.PI * 2);
  actx.arc(x + cartW / 2 - 10, groundY, 5, 0, Math.PI * 2);
  actx.fill();

  // cart body
  actx.fillStyle = isBest ? '#3a4150' : '#2a313c';
  actx.fillRect(x - cartW / 2, cartTop, cartW, cartH);
  actx.strokeStyle = isBest ? '#f6c945' : '#444b56';
  actx.lineWidth = isBest ? 2 : 1;
  actx.strokeRect(x - cartW / 2, cartTop, cartW, cartH);

  // pole
  const px = x + Math.sin(state.theta) * poleLenPx;
  const py = cartTop - Math.cos(state.theta) * poleLenPx;
  actx.lineWidth = isBest ? 6 : 4;
  actx.strokeStyle = isBest ? '#f6c945' : '#7a8290';
  actx.lineCap = 'round';
  actx.beginPath();
  actx.moveTo(x, cartTop);
  actx.lineTo(px, py);
  actx.stroke();

  // pivot
  actx.fillStyle = isBest ? '#f6c945' : '#9ba3b0';
  actx.beginPath();
  actx.arc(x, cartTop, 3, 0, Math.PI * 2);
  actx.fill();

  actx.globalAlpha = 1;
}

function drawChart() {
  const W = chart.width, H = chart.height;
  cctx.fillStyle = '#0a0d11';
  cctx.fillRect(0, 0, W, H);
  cctx.strokeStyle = '#2a313c';
  cctx.lineWidth = 1;
  cctx.strokeRect(0.5, 0.5, W - 1, H - 1);

  if (history.length < 1) return;

  let max = 10;
  for (const h of history) {
    if (h.best > max) max = h.best;
  }
  // round up
  max = Math.ceil(max / 100) * 100;
  if (max < 10) max = 10;

  // gridlines
  cctx.strokeStyle = '#1a2028';
  for (let i = 1; i < 4; i++) {
    const y = (H * i) / 4;
    cctx.beginPath();
    cctx.moveTo(0, y);
    cctx.lineTo(W, y);
    cctx.stroke();
  }

  function plot(key, color) {
    cctx.strokeStyle = color;
    cctx.lineWidth = 1.5;
    cctx.beginPath();
    for (let i = 0; i < history.length; i++) {
      const x = (i / Math.max(history.length - 1, 1)) * (W - 4) + 2;
      const y = H - 2 - (history[i][key] / max) * (H - 4);
      if (i === 0) cctx.moveTo(x, y);
      else cctx.lineTo(x, y);
    }
    cctx.stroke();
  }
  plot('avg', '#8b949e');
  plot('best', '#f6c945');

  // y-max label
  cctx.fillStyle = '#8b949e';
  cctx.font = '10px monospace';
  cctx.fillText(`max ${max}`, 4, 11);
  cctx.fillText(`gen ${generation}`, W - 50, H - 4);
}

function drawNetwork(network) {
  const W = netCanvas.width, H = netCanvas.height;
  nctx.fillStyle = '#0a0d11';
  nctx.fillRect(0, 0, W, H);

  if (!network) {
    nctx.fillStyle = '#8b949e';
    nctx.font = '12px monospace';
    nctx.fillText('No network yet', 12, 20);
    return;
  }

  const layers = network.layers;
  const padX = 80, padY = 30;
  const usableW = W - padX * 2;
  const usableH = H - padY * 2;

  // Compute neuron positions
  const positions = layers.map((layer, li) => {
    const x = padX + (layers.length === 1 ? 0 : (li * usableW) / (layers.length - 1));
    const n = layer.neurons.length;
    return layer.neurons.map((_, ni) => {
      const y = padY + (n === 1 ? usableH / 2 : (ni * usableH) / (n - 1));
      return { x, y };
    });
  });

  // edges
  for (let li = 1; li < layers.length; li++) {
    const layer = layers[li];
    const prev = layers[li - 1];
    for (let ni = 0; ni < layer.neurons.length; ni++) {
      const neuron = layer.neurons[ni];
      const to = positions[li][ni];
      for (let pi = 0; pi < prev.neurons.length; pi++) {
        const w = neuron.weights[pi];
        const from = positions[li - 1][pi];
        const intensity = Math.min(1, Math.abs(w));
        const color = w >= 0
          ? `rgba(63, 185, 80, ${0.25 + 0.6 * intensity})`
          : `rgba(248, 81, 73, ${0.25 + 0.6 * intensity})`;
        nctx.strokeStyle = color;
        nctx.lineWidth = 0.5 + intensity * 3.5;
        nctx.beginPath();
        nctx.moveTo(from.x, from.y);
        nctx.lineTo(to.x, to.y);
        nctx.stroke();
      }
    }
  }

  // neurons
  for (let li = 0; li < layers.length; li++) {
    const layer = layers[li];
    for (let ni = 0; ni < layer.neurons.length; ni++) {
      const p = positions[li][ni];
      const v = Math.max(0, Math.min(1, layer.neurons[ni].value));
      const lum = Math.floor(40 + v * 200);
      nctx.fillStyle = `rgb(${lum},${lum},${Math.floor(lum * 0.6 + 40)})`;
      nctx.strokeStyle = '#444b56';
      nctx.lineWidth = 1;
      nctx.beginPath();
      nctx.arc(p.x, p.y, 12, 0, Math.PI * 2);
      nctx.fill();
      nctx.stroke();

      nctx.fillStyle = '#0a0d11';
      nctx.font = 'bold 10px monospace';
      nctx.textAlign = 'center';
      nctx.textBaseline = 'middle';
      nctx.fillText(v.toFixed(2), p.x, p.y);
    }
  }

  // labels
  nctx.fillStyle = '#e6edf3';
  nctx.font = '12px -apple-system, sans-serif';
  nctx.textAlign = 'right';
  nctx.textBaseline = 'middle';
  const inputLabels = ['x', 'ẋ', 'θ', 'θ̇'];
  for (let i = 0; i < positions[0].length; i++) {
    nctx.fillText(inputLabels[i] || `in${i}`, positions[0][i].x - 18, positions[0][i].y);
  }
  const outLayer = positions[positions.length - 1];
  nctx.textAlign = 'left';
  for (let i = 0; i < outLayer.length; i++) {
    nctx.fillText('force', outLayer[i].x + 18, outLayer[i].y);
  }
}

// ---------- Main loop ----------
function tickOnce() {
  let alive = 0, best = 0;
  for (let i = 0; i < carts.length; i++) {
    const c = carts[i];
    if (!c.alive) {
      if (c.steps > best) best = c.steps;
      continue;
    }
    const inputs = [
      c.x / 2.4,
      c.xDot / 3,
      c.theta / 0.21,
      c.thetaDot / 3,
    ];
    const out = networks[i].compute(inputs);
    const action = out[0] > 0.5 ? 1 : -1;
    stepPhysics(c, action);
    c.steps += 1;
    if (isTerminal(c)) {
      c.alive = false;
      run.networkScore(networks[i], c.steps);
      if (c.steps >= MAX_STEPS) successCount += 1;
    } else {
      alive += 1;
    }
    if (c.steps > best) best = c.steps;
  }
  currentAlive = alive;
  currentBest = best;
  if (best > bestEverScore) {
    bestEverScore = best;
  }
  stepsThisGen += 1;

  if (alive === 0) {
    finishGeneration();
  }
}

function finishGeneration() {
  // Compute average
  let sum = 0;
  for (const c of carts) sum += c.steps;
  lastGenAvg = sum / carts.length;
  lastGenSuccess = successCount;

  // Track best network of this generation for viz
  let bestIdx = 0, bestScore = -1;
  for (let i = 0; i < carts.length; i++) {
    if (carts[i].steps > bestScore) {
      bestScore = carts[i].steps;
      bestIdx = i;
    }
  }
  bestEverNetwork = networks[bestIdx]; // keep latest "best of gen" for viz refresh

  history.push({ gen: generation, best: bestScore, avg: lastGenAvg });
  if (history.length > 240) history.shift();

  startGeneration();
}

function updateStats() {
  sGen.textContent = generation;
  sAlive.textContent = currentAlive;
  sBestEver.textContent = bestEverScore;
  sCurBest.textContent = currentBest;
  const last = history[history.length - 1];
  const succ = last ? (lastGenSuccess / Math.max(carts.length, 1)) * 100 : 0;
  sSuccess.textContent = succ.toFixed(0) + '%';
  sAvg.textContent = (last ? last.avg : 0).toFixed(1);

  // Expose for tests
  window.bestEverScore = bestEverScore;
  window.generation = generation;
  window.currentAlive = currentAlive;
}

function frame() {
  if (!paused) {
    for (let s = 0; s < speed; s++) {
      tickOnce();
    }
  }
  drawArena();
  // Pick the currently-best alive (or last best) for viz
  let vizNet = bestEverNetwork;
  let bestSteps = -1;
  for (let i = 0; i < carts.length; i++) {
    if (carts[i].alive && carts[i].steps > bestSteps) {
      bestSteps = carts[i].steps;
      vizNet = networks[i];
    }
  }
  drawNetwork(vizNet);
  drawChart();
  updateStats();
  requestAnimationFrame(frame);
}

reset();
requestAnimationFrame(frame);

// expose for testing harness
window.__pole = {
  setSpeed,
  togglePause: () => btnPause.click(),
  reset,
};
