// Foragers - neuroevolution demo
// Creatures (4-input, 6-hidden, 2-output networks) learn to seek green food
// pellets while avoiding red predators. Uses the project's Run/Evolution stack.

import Run from '../../Run.js';
import config from '../../config.js';

// ---------- Configuration ----------
const W = 800, H = 500;
const FRAMES_PER_GEN = 1800;       // ~30s @ 60fps
const NUM_FOOD = 30;
const NUM_PREDATORS = 3;
const FOOD_RADIUS = 8;
const PRED_RADIUS = 14;
const PRED_COOLDOWN = 60;
const FOOD_REWARD = 10;
const PRED_PENALTY = 5;

// Foragers: slightly higher mutationRate than baseline (0.12 vs 0.08) — exploration
// problem rewards trying new movement strategies more aggressively.
const PARAM_SPEC = [
  { key: 'population',        label: 'population',        min: 20,   max: 150, step: 1,    val: 60   },
  { key: 'mutationRate',      label: 'mutationRate',      min: 0,    max: 1,   step: 0.01, val: 0.12 },
  { key: 'mutationRange',     label: 'mutationRange',     min: 0,    max: 2,   step: 0.01, val: 0.4  },
  { key: 'crossoverRate',     label: 'crossoverRate',     min: 0,    max: 1,   step: 0.01, val: 0.5  },
  { key: 'fromPrevious',      label: 'fromPrevious',      min: 0,    max: 0.5, step: 0.01, val: 0.2  },
  { key: 'newRandom',         label: 'newRandom',         min: 0,    max: 0.5, step: 0.01, val: 0.1  },
  { key: 'numberOfChildren',  label: 'numberOfChildren',  min: 1,    max: 5,   step: 1,    val: 1    },
];

// ---------- DOM ----------
const worldCanvas = document.getElementById('world');
const wctx = worldCanvas.getContext('2d');
const chartCanvas = document.getElementById('chart');
const cctx = chartCanvas.getContext('2d');
const netCanvas = document.getElementById('netviz');
const nctx = netCanvas.getContext('2d');

const elGen = document.getElementById('s-gen');
const elAlive = document.getElementById('s-alive');
const elBestEver = document.getElementById('s-best-ever');
const elBestNow = document.getElementById('s-best-now');
const elFood = document.getElementById('s-food');
const elFrame = document.getElementById('s-frame');

// ---------- Sliders ----------
const params = {};
const controlsEl = document.getElementById('controls');
for (const spec of PARAM_SPEC) {
  params[spec.key] = spec.val;
  const wrap = document.createElement('label');
  const name = document.createElement('span');
  name.className = 'lbl-name';
  name.textContent = spec.label;
  const val = document.createElement('span');
  val.className = 'lbl-val';
  val.textContent = formatVal(spec.val, spec.step);
  const input = document.createElement('input');
  input.type = 'range';
  input.min = spec.min; input.max = spec.max; input.step = spec.step;
  input.value = spec.val;
  input.addEventListener('input', () => {
    const v = spec.step >= 1 ? parseInt(input.value, 10) : parseFloat(input.value);
    params[spec.key] = v;
    val.textContent = formatVal(v, spec.step);
  });
  wrap.appendChild(name);
  wrap.appendChild(val);
  wrap.appendChild(input);
  controlsEl.appendChild(wrap);
}
function formatVal(v, step) {
  if (step >= 1) return String(v|0);
  return Number(v).toFixed(2);
}

// ---------- Speed / Pause ----------
let speed = 1;
let paused = false;
const speedButtons = {
  1: document.getElementById('btn-1x'),
  5: document.getElementById('btn-5x'),
  25: document.getElementById('btn-25x'),
};
for (const [s, btn] of Object.entries(speedButtons)) {
  btn.addEventListener('click', () => {
    speed = parseInt(s, 10);
    for (const b of Object.values(speedButtons)) b.classList.remove('active');
    btn.classList.add('active');
  });
}
const pauseBtn = document.getElementById('btn-pause');
pauseBtn.addEventListener('click', () => {
  paused = !paused;
  pauseBtn.textContent = paused ? 'Resume' : 'Pause';
  pauseBtn.classList.toggle('active', paused);
});

// ---------- World state ----------
let run = null;
let networks = [];
let creatures = [];
let foods = [];
let predators = [];
let generation = 0;
let frameInGen = 0;
let bestEver = 0;
let bestEverNetwork = null;
let history = []; // { gen, best, avg }

window.bestEverScore = 0;

function rand(a, b) { return a + Math.random() * (b - a); }

function spawnFood() {
  return { x: rand(20, W - 20), y: rand(20, H - 20) };
}
function resetWorld() {
  foods = Array.from({ length: NUM_FOOD }, spawnFood);
  predators = Array.from({ length: NUM_PREDATORS }, () => ({
    x: rand(40, W - 40),
    y: rand(40, H - 40),
    vx: rand(-1, 1),
    vy: rand(-1, 1),
  }));
}

function newCreature(network, idx) {
  return {
    network,
    idx,
    x: rand(50, W - 50),
    y: rand(50, H - 50),
    score: 0,
    foodEaten: 0,
    timesCaught: 0,
    cooldown: 0,
  };
}

function syncConfig() {
  for (const k of Object.keys(params)) {
    config[k] = params[k];
  }
  // Network shape is fixed for this demo:
  config.networkSetup = { input: 4, hidden: [6], output: 2 };
}

// ---------- Initial population ----------
function startNewGeneration() {
  syncConfig();
  if (!run) {
    run = new Run({
      networkSetup: { input: 4, hidden: [6], output: 2 },
      population: params.population,
      mutationRate: params.mutationRate,
      mutationRange: params.mutationRange,
      crossoverRate: params.crossoverRate,
      fromPrevious: params.fromPrevious,
      newRandom: params.newRandom,
      numberOfChildren: params.numberOfChildren,
    });
  }
  networks = run.nextGeneration();
  creatures = networks.map((n, i) => newCreature(n, i));
  resetWorld();
  generation += 1;
  frameInGen = 0;
}

// ---------- Sense / step ----------
function nearest(x, y, arr) {
  let best = null, bestD2 = Infinity;
  for (const o of arr) {
    const dx = o.x - x, dy = o.y - y;
    const d2 = dx*dx + dy*dy;
    if (d2 < bestD2) { bestD2 = d2; best = o; }
  }
  return { obj: best, d2: bestD2 };
}

function senseInputs(c) {
  const f = nearest(c.x, c.y, foods);
  const p = nearest(c.x, c.y, predators);
  let fdx = 0, fdy = 0, pdx = 0, pdy = 0;
  if (f.obj) {
    const d = Math.sqrt(f.d2) || 1;
    fdx = (f.obj.x - c.x) / d;
    fdy = (f.obj.y - c.y) / d;
  }
  if (p.obj) {
    const d = Math.sqrt(p.d2) || 1;
    pdx = (p.obj.x - c.x) / d;
    pdy = (p.obj.y - c.y) / d;
  }
  return [fdx, fdy, pdx, pdy];
}

function stepCreature(c) {
  const inputs = senseInputs(c);
  const out = c.network.compute(inputs);
  const vx = (out[0] - 0.5) * 4;
  const vy = (out[1] - 0.5) * 4;
  c.x = Math.max(0, Math.min(W, c.x + vx));
  c.y = Math.max(0, Math.min(H, c.y + vy));

  // Eat food
  for (let i = 0; i < foods.length; i++) {
    const dx = foods[i].x - c.x, dy = foods[i].y - c.y;
    if (dx*dx + dy*dy < FOOD_RADIUS * FOOD_RADIUS) {
      c.score += FOOD_REWARD;
      c.foodEaten++;
      foods[i] = spawnFood();
      break;
    }
  }
  // Predator hit
  if (c.cooldown > 0) c.cooldown--;
  if (c.cooldown === 0) {
    for (const p of predators) {
      const dx = p.x - c.x, dy = p.y - c.y;
      if (dx*dx + dy*dy < PRED_RADIUS * PRED_RADIUS) {
        c.score -= PRED_PENALTY;
        c.timesCaught++;
        c.cooldown = PRED_COOLDOWN;
        break;
      }
    }
  }
}

function stepPredators() {
  for (const p of predators) {
    // momentum random walk
    p.vx += rand(-0.15, 0.15);
    p.vy += rand(-0.15, 0.15);
    const sp = Math.hypot(p.vx, p.vy) || 1;
    if (sp > 1) { p.vx /= sp; p.vy /= sp; }
    p.x += p.vx;
    p.y += p.vy;
    if (p.x < 0 || p.x > W) { p.vx *= -1; p.x = Math.max(0, Math.min(W, p.x)); }
    if (p.y < 0 || p.y > H) { p.vy *= -1; p.y = Math.max(0, Math.min(H, p.y)); }
  }
}

function step() {
  stepPredators();
  for (const c of creatures) stepCreature(c);
  frameInGen++;
  if (frameInGen >= FRAMES_PER_GEN) finishGeneration();
}

function finishGeneration() {
  // Submit scores, then start fresh
  let best = -Infinity, sum = 0, bestC = null;
  for (const c of creatures) {
    run.networkScore(c.network, c.score);
    if (c.score > best) { best = c.score; bestC = c; }
    sum += c.score;
  }
  const avg = sum / creatures.length;
  history.push({ gen: generation, best, avg });
  if (history.length > 200) history.shift();
  if (best > bestEver) {
    bestEver = best;
    window.bestEverScore = bestEver;
    if (bestC) bestEverNetwork = bestC.network;
  }
  startNewGeneration();
}

// ---------- Rendering ----------
function drawWorld() {
  wctx.fillStyle = '#07090d';
  wctx.fillRect(0, 0, W, H);

  // food
  wctx.fillStyle = '#3fb950';
  for (const f of foods) {
    wctx.beginPath();
    wctx.arc(f.x, f.y, 4, 0, Math.PI * 2);
    wctx.fill();
  }

  // predators
  wctx.fillStyle = '#f85149';
  for (const p of predators) {
    wctx.beginPath();
    wctx.moveTo(p.x, p.y - 9);
    wctx.lineTo(p.x - 8, p.y + 7);
    wctx.lineTo(p.x + 8, p.y + 7);
    wctx.closePath();
    wctx.fill();
    // hit radius
    wctx.strokeStyle = 'rgba(248,81,73,0.18)';
    wctx.beginPath();
    wctx.arc(p.x, p.y, PRED_RADIUS, 0, Math.PI * 2);
    wctx.stroke();
  }

  // creatures, best in yellow
  let bestC = null, bestS = -Infinity;
  for (const c of creatures) if (c.score > bestS) { bestS = c.score; bestC = c; }

  for (const c of creatures) {
    if (c === bestC) continue;
    wctx.fillStyle = '#58a6ff';
    wctx.beginPath();
    wctx.arc(c.x, c.y, 3, 0, Math.PI * 2);
    wctx.fill();
  }
  if (bestC) {
    wctx.fillStyle = '#ffd23f';
    wctx.beginPath();
    wctx.arc(bestC.x, bestC.y, 5, 0, Math.PI * 2);
    wctx.fill();
    wctx.strokeStyle = 'rgba(255,210,63,0.4)';
    wctx.beginPath();
    wctx.arc(bestC.x, bestC.y, 9, 0, Math.PI * 2);
    wctx.stroke();
  }
}

function drawChart() {
  const w = chartCanvas.width, h = chartCanvas.height;
  cctx.fillStyle = '#0a0d12';
  cctx.fillRect(0, 0, w, h);
  // axis baseline
  cctx.strokeStyle = '#2a313c';
  cctx.beginPath(); cctx.moveTo(0, h - 10); cctx.lineTo(w, h - 10); cctx.stroke();

  if (history.length === 0) return;
  let lo = Infinity, hi = -Infinity;
  for (const p of history) { if (p.best > hi) hi = p.best; if (p.avg < lo) lo = p.avg; }
  if (lo > 0) lo = 0;
  if (hi < 1) hi = 1;
  const span = hi - lo;
  const xs = (i) => (i / Math.max(history.length - 1, 1)) * (w - 4) + 2;
  const ys = (v) => (h - 12) - ((v - lo) / span) * (h - 18);

  // avg
  cctx.strokeStyle = '#8b949e';
  cctx.lineWidth = 1.2;
  cctx.beginPath();
  history.forEach((p, i) => {
    const x = xs(i), y = ys(p.avg);
    if (i === 0) cctx.moveTo(x, y); else cctx.lineTo(x, y);
  });
  cctx.stroke();

  // best
  cctx.strokeStyle = '#ffd23f';
  cctx.lineWidth = 1.4;
  cctx.beginPath();
  history.forEach((p, i) => {
    const x = xs(i), y = ys(p.best);
    if (i === 0) cctx.moveTo(x, y); else cctx.lineTo(x, y);
  });
  cctx.stroke();

  cctx.fillStyle = '#8b949e';
  cctx.font = '10px monospace';
  cctx.fillText('best', 4, 12);
  cctx.fillStyle = '#ffd23f';
  cctx.fillText(String(Math.round(hi)), w - 28, 12);
}

const INPUT_LABELS = ['foodΔx', 'foodΔy', 'predΔx', 'predΔy'];
const OUTPUT_LABELS = ['vx', 'vy'];

function drawNetwork() {
  const w = netCanvas.width, h = netCanvas.height;
  nctx.fillStyle = '#0a0d12';
  nctx.fillRect(0, 0, w, h);

  // Pick currently best alive creature's network
  let bestC = null, bestS = -Infinity;
  for (const c of creatures) if (c.score > bestS) { bestS = c.score; bestC = c; }
  const network = bestC ? bestC.network : (bestEverNetwork || (networks[0] || null));
  if (!network) return;

  const padX = 60, padY = 16;
  const layers = network.layers;
  const colXs = layers.map((_, i) => padX + i * ((w - padX * 2) / (layers.length - 1)));
  // y positions per layer
  const positions = layers.map((layer, li) => {
    const n = layer.neurons.length;
    return layer.neurons.map((_, i) => padY + (h - padY * 2) * (n === 1 ? 0.5 : i / (n - 1)));
  });

  // Edges
  for (let li = 1; li < layers.length; li++) {
    const layer = layers[li];
    const prev = layers[li - 1];
    for (let j = 0; j < layer.neurons.length; j++) {
      const neuron = layer.neurons[j];
      for (let k = 0; k < prev.neurons.length; k++) {
        const w_ = neuron.weights[k];
        const mag = Math.min(Math.abs(w_), 3);
        nctx.strokeStyle = w_ >= 0
          ? `rgba(63, 185, 80, ${0.25 + 0.5 * (mag / 3)})`
          : `rgba(248, 81, 73, ${0.25 + 0.5 * (mag / 3)})`;
        nctx.lineWidth = 0.4 + mag * 0.9;
        nctx.beginPath();
        nctx.moveTo(colXs[li - 1], positions[li - 1][k]);
        nctx.lineTo(colXs[li], positions[li][j]);
        nctx.stroke();
      }
    }
  }

  // Neurons
  for (let li = 0; li < layers.length; li++) {
    const layer = layers[li];
    for (let j = 0; j < layer.neurons.length; j++) {
      const v = layer.neurons[j].value || 0;
      // value range varies (input may be -1..1, hidden/output 0..1 sigmoid)
      const norm = li === 0 ? (v + 1) / 2 : v;
      const bright = Math.max(0, Math.min(1, norm));
      const r = Math.round(40 + 215 * bright);
      const g = Math.round(40 + 180 * bright);
      const b = Math.round(60 + 60 * bright);
      nctx.fillStyle = `rgb(${r},${g},${b})`;
      nctx.strokeStyle = '#2a313c';
      nctx.lineWidth = 1;
      nctx.beginPath();
      nctx.arc(colXs[li], positions[li][j], 7, 0, Math.PI * 2);
      nctx.fill();
      nctx.stroke();
    }
  }

  // Labels
  nctx.fillStyle = '#8b949e';
  nctx.font = '10px monospace';
  nctx.textAlign = 'right';
  for (let i = 0; i < INPUT_LABELS.length && i < layers[0].neurons.length; i++) {
    nctx.fillText(INPUT_LABELS[i], colXs[0] - 10, positions[0][i] + 3);
  }
  nctx.textAlign = 'left';
  const last = layers.length - 1;
  for (let i = 0; i < OUTPUT_LABELS.length && i < layers[last].neurons.length; i++) {
    nctx.fillText(OUTPUT_LABELS[i], colXs[last] + 10, positions[last][i] + 3);
  }
  nctx.textAlign = 'left';
  nctx.fillStyle = '#8b949e';
  nctx.fillText(`gen ${generation}  best ${Math.round(bestS)}`, 4, h - 4);
}

function updateStats() {
  let alive = creatures.length;
  let bestS = -Infinity;
  for (const c of creatures) if (c.score > bestS) bestS = c.score;
  if (bestS === -Infinity) bestS = 0;
  elGen.textContent = generation;
  elAlive.textContent = alive;
  elBestEver.textContent = Math.round(bestEver);
  elBestNow.textContent = Math.round(bestS);
  elFood.textContent = foods.length;
  elFrame.textContent = frameInGen;
}

// ---------- Main loop ----------
function frame() {
  if (!paused) {
    for (let i = 0; i < speed; i++) step();
  }
  drawWorld();
  drawChart();
  drawNetwork();
  updateStats();
  requestAnimationFrame(frame);
}

// Boot
startNewGeneration();
requestAnimationFrame(frame);

// Expose for debug / tests
window.foragers = {
  get state() { return { generation, frameInGen, bestEver, alive: creatures.length, foods: foods.length }; },
  setSpeed(s) { speed = s; },
  togglePause() { pauseBtn.click(); },
};
