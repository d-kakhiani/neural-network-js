// Flappy-Bird-style neuroevolution demo.
// Uses neural-network-js (../../Run.js) to evolve a population of small networks
// that learn to flap through scrolling pipes.

import Run from '../../Run.js';
import configRef from '../../config.js';

// ---------- World constants ----------
const W = 800, H = 500;
const BIRD_X = 120;
const GRAVITY = 0.4;
const FLAP_VY = -7;
const PIPE_SPACING = 220;
const PIPE_SCROLL = 2.5;
const GAP_HEIGHT = 130;
const GAP_MIN = 80, GAP_MAX = 350;
const PIPE_WIDTH = 60;
const BIRD_R = 10;

// ---------- DOM ----------
const worldCanvas = document.getElementById('world');
const ctx = worldCanvas.getContext('2d');
const chartCanvas = document.getElementById('chart');
const cctx = chartCanvas.getContext('2d');
const netCanvas = document.getElementById('netviz');
const nctx = netCanvas.getContext('2d');

const stat = (id) => document.getElementById(id);
const sGen = stat('s-gen');
const sAlive = stat('s-alive');
const sCur = stat('s-cur');
const sGenBest = stat('s-genbest');
const sBestEver = stat('s-besteever');
const pendingEl = stat('pending');

// ---------- Initial config ----------
// Flappy uses the library baseline — small simple problem, defaults work well.
const initialConfig = {
  networkSetup: { input: 3, hidden: [5], output: 1 },
  population: 60,
  mutationRate: 0.08,
  mutationRange: 0.40,
  crossoverRate: 0.50,
  fromPrevious: 0.20,
  newRandom: 0.10,
  numberOfChildren: 1,
};

const run = new Run(initialConfig);

// Pending overrides apply at next generation boundary.
let pendingOverrides = {};
let liveConfig = { ...initialConfig };

// ---------- UI bindings (sliders) ----------
const sliders = [
  ['c-pop',  'v-pop',  'population',       (v)=>parseInt(v),   (v)=>String(v)],
  ['c-mr',   'v-mr',   'mutationRate',     parseFloat,         (v)=>v.toFixed(2)],
  ['c-mrng', 'v-mrng', 'mutationRange',    parseFloat,         (v)=>v.toFixed(2)],
  ['c-cr',   'v-cr',   'crossoverRate',    parseFloat,         (v)=>v.toFixed(2)],
  ['c-fp',   'v-fp',   'fromPrevious',     parseFloat,         (v)=>v.toFixed(2)],
  ['c-nr',   'v-nr',   'newRandom',        parseFloat,         (v)=>v.toFixed(2)],
  ['c-nc',   'v-nc',   'numberOfChildren', (v)=>parseInt(v),   (v)=>String(v)],
];

function updatePendingDisplay() {
  const keys = Object.keys(pendingOverrides);
  if (keys.length === 0) {
    pendingEl.classList.remove('flag');
    pendingEl.textContent = '';
  } else {
    pendingEl.classList.add('flag');
    pendingEl.textContent = 'Pending (next gen): ' + keys.join(', ');
  }
}

for (const [inputId, valId, key, parse, fmt] of sliders) {
  const input = document.getElementById(inputId);
  const valEl = document.getElementById(valId);
  valEl.textContent = fmt(parse(input.value));
  input.addEventListener('input', () => {
    const v = parse(input.value);
    valEl.textContent = fmt(v);
    if (v !== liveConfig[key]) {
      pendingOverrides[key] = v;
    } else {
      delete pendingOverrides[key];
    }
    updatePendingDisplay();
  });
}

// ---------- Speed / pause ----------
let speed = 1;        // simulation steps per RAF
let paused = false;
const speedButtons = {
  1:  document.getElementById('b-1x'),
  5:  document.getElementById('b-5x'),
  25: document.getElementById('b-25x'),
};
function setSpeed(s) {
  speed = s;
  for (const k of Object.keys(speedButtons)) {
    speedButtons[k].classList.toggle('active', Number(k) === s);
  }
}
speedButtons[1].addEventListener('click', () => setSpeed(1));
speedButtons[5].addEventListener('click', () => setSpeed(5));
speedButtons[25].addEventListener('click', () => setSpeed(25));

const pauseBtn = document.getElementById('b-pause');
pauseBtn.addEventListener('click', () => {
  paused = !paused;
  pauseBtn.textContent = paused ? 'Resume' : 'Pause';
});

// Expose for tests
window.setSpeed = setSpeed;

// ---------- Game state ----------
let generation = 0;
let networks = [];
let birds = [];   // parallel array of bird objects
let pipes = [];
let frame = 0;
let aliveCount = 0;
let bestEverScore = 0;
let lastGenBest = 0;
let currentBest = 0;
let history = []; // [{gen, best, avg}]

window.bestEverScore = 0;

function spawnPipe(x) {
  const gapY = GAP_MIN + Math.random() * (GAP_MAX - GAP_MIN);
  pipes.push({ x, gapY, passed: false });
}

function resetWorld() {
  pipes = [];
  // Pre-populate scrolling pipes so birds always have something ahead.
  for (let i = 0; i < 5; i++) {
    spawnPipe(W + i * PIPE_SPACING);
  }
  frame = 0;
}

function startGeneration() {
  // Apply pending overrides to the singleton via Run constructor merge.
  if (Object.keys(pendingOverrides).length > 0) {
    // Run merges into the same config singleton; just instantiate again.
    // (We don't need a *new* Run; mutating existing Evolution would lose history.)
    // Easiest: directly reuse by passing overrides through `new Run(...)`?
    // That would create a NEW evolution, losing genome history. Instead patch the config directly.
    Object.assign(liveConfig, pendingOverrides);
    // Update config singleton via Run's same mechanism: import config and set.
    for (const [k, v] of Object.entries(pendingOverrides)) {
      configRef[k] = v;
    }
    pendingOverrides = {};
    updatePendingDisplay();
  }

  networks = run.nextGeneration();
  birds = networks.map((net) => ({
    net,
    y: H / 2,
    vy: 0,
    score: 0,
    alive: true,
  }));
  aliveCount = birds.length;
  generation++;
  resetWorld();
  currentBest = 0;
  sGen.textContent = String(generation);
}

// (configRef imported at top — used to live-mutate the config singleton.)

function step() {
  frame++;

  // Spawn new pipes as old ones move off-screen.
  pipes = pipes.filter(p => p.x > -PIPE_WIDTH);
  while (pipes.length < 6) {
    const lastX = pipes.length ? pipes[pipes.length - 1].x : W;
    spawnPipe(lastX + PIPE_SPACING);
  }
  for (const p of pipes) p.x -= PIPE_SCROLL;

  // Find next pipe (first whose right edge is >= bird x).
  let nextPipe = null;
  for (const p of pipes) {
    if (p.x + PIPE_WIDTH >= BIRD_X) { nextPipe = p; break; }
  }
  if (!nextPipe) nextPipe = pipes[0];

  for (const b of birds) {
    if (!b.alive) continue;
    const gapTopY = nextPipe.gapY;
    const inputs = [
      (nextPipe.x - BIRD_X) / 400,
      (b.y - gapTopY) / 250,
      b.vy / 10,
    ];
    const out = b.net.compute(inputs);
    if (out[0] > 0.5) b.vy = FLAP_VY;
    b.vy += GRAVITY;
    b.y += b.vy;

    b.score += 1;

    // Collisions
    if (b.y - BIRD_R < 0 || b.y + BIRD_R > H) {
      die(b);
      continue;
    }
    if (b.y < gapTopY || b.y > gapTopY + GAP_HEIGHT) {
      // outside vertical gap: collide if horizontally inside pipe column
      if (BIRD_X + BIRD_R > nextPipe.x && BIRD_X - BIRD_R < nextPipe.x + PIPE_WIDTH) {
        die(b);
        continue;
      }
    }
  }

  // Mark pipes as passed (global, once any alive bird passes).
  for (const p of pipes) {
    if (!p.passed && p.x + PIPE_WIDTH < BIRD_X) {
      p.passed = true;
      for (const b of birds) {
        if (b.alive) b.score += 50;
      }
    }
  }

  // Update current best
  let cb = 0;
  for (const b of birds) if (b.alive && b.score > cb) cb = b.score;
  currentBest = cb;
  if (cb > bestEverScore) {
    bestEverScore = cb;
    window.bestEverScore = bestEverScore;
  }
}

function die(b) {
  if (!b.alive) return;
  b.alive = false;
  aliveCount--;
  run.networkScore(b.net, b.score);
}

function endGeneration() {
  const scores = birds.map(b => b.score);
  const best = scores.reduce((a, c) => Math.max(a, c), 0);
  const avg = scores.reduce((a, c) => a + c, 0) / Math.max(1, scores.length);
  lastGenBest = best;
  history.push({ gen: generation, best, avg });
  if (history.length > 500) history.shift();
}

// ---------- Rendering ----------
function findBestAliveBird() {
  let best = null;
  for (const b of birds) {
    if (!b.alive) continue;
    if (!best || b.score > best.score) best = b;
  }
  // fallback: any bird
  if (!best && birds.length) best = birds[0];
  return best;
}

function render() {
  ctx.clearRect(0, 0, W, H);

  // background grid
  ctx.fillStyle = '#0a0f17';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#141c27';
  ctx.lineWidth = 1;
  for (let x = 0; x < W; x += 40) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
  }
  for (let y = 0; y < H; y += 40) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
  }

  // pipes
  ctx.fillStyle = '#2ea043';
  ctx.strokeStyle = '#3fb950';
  ctx.lineWidth = 2;
  for (const p of pipes) {
    ctx.fillRect(p.x, 0, PIPE_WIDTH, p.gapY);
    ctx.fillRect(p.x, p.gapY + GAP_HEIGHT, PIPE_WIDTH, H - (p.gapY + GAP_HEIGHT));
    ctx.strokeRect(p.x + 0.5, 0.5, PIPE_WIDTH - 1, p.gapY - 1);
    ctx.strokeRect(p.x + 0.5, p.gapY + GAP_HEIGHT + 0.5, PIPE_WIDTH - 1, H - (p.gapY + GAP_HEIGHT) - 1);
  }

  // birds
  const bestBird = findBestAliveBird();
  for (const b of birds) {
    if (!b.alive) continue;
    ctx.beginPath();
    ctx.arc(BIRD_X, b.y, BIRD_R, 0, Math.PI * 2);
    if (b === bestBird) {
      ctx.fillStyle = 'rgba(255, 212, 59, 0.85)';
      ctx.fill();
      ctx.strokeStyle = '#ffd43b';
      ctx.lineWidth = 3;
      ctx.stroke();
    } else {
      ctx.fillStyle = 'rgba(88, 166, 255, 0.35)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(88, 166, 255, 0.6)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  // hud overlay
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.font = '12px monospace';
  ctx.fillText(`gen ${generation}  alive ${aliveCount}/${birds.length}  best ${currentBest}`, 10, 18);

  renderChart();
  if (bestBird) renderNetwork(bestBird.net);
}

function renderChart() {
  const w = chartCanvas.width, h = chartCanvas.height;
  cctx.clearRect(0, 0, w, h);
  cctx.fillStyle = '#0a0f17';
  cctx.fillRect(0, 0, w, h);

  const padL = 24, padR = 6, padT = 6, padB = 16;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  // axes
  cctx.strokeStyle = '#30363d';
  cctx.lineWidth = 1;
  cctx.beginPath();
  cctx.moveTo(padL, padT); cctx.lineTo(padL, padT + plotH); cctx.lineTo(padL + plotW, padT + plotH);
  cctx.stroke();

  if (history.length === 0) return;
  const maxBest = Math.max(10, ...history.map(p => p.best));
  const maxGen = Math.max(1, history[history.length - 1].gen);
  const minGen = history[0].gen;

  // ticks (Y)
  cctx.fillStyle = '#8b949e';
  cctx.font = '9px monospace';
  for (let i = 0; i <= 4; i++) {
    const y = padT + plotH - (i / 4) * plotH;
    const v = Math.round((i / 4) * maxBest);
    cctx.strokeStyle = '#1c2330';
    cctx.beginPath(); cctx.moveTo(padL, y); cctx.lineTo(padL + plotW, y); cctx.stroke();
    cctx.fillText(String(v), 2, y + 3);
  }
  // ticks (X)
  for (let i = 0; i <= 4; i++) {
    const t = i / 4;
    const x = padL + t * plotW;
    const g = Math.round(minGen + t * (maxGen - minGen));
    cctx.fillText(String(g), x - 4, h - 4);
  }

  const xOf = (g) => padL + ((g - minGen) / Math.max(1, maxGen - minGen)) * plotW;
  const yOf = (v) => padT + plotH - (v / maxBest) * plotH;

  // avg line
  cctx.strokeStyle = '#888';
  cctx.lineWidth = 1.5;
  cctx.beginPath();
  history.forEach((p, i) => {
    const x = xOf(p.gen), y = yOf(p.avg);
    if (i === 0) cctx.moveTo(x, y); else cctx.lineTo(x, y);
  });
  cctx.stroke();

  // best line
  cctx.strokeStyle = '#ffd43b';
  cctx.lineWidth = 1.8;
  cctx.beginPath();
  history.forEach((p, i) => {
    const x = xOf(p.gen), y = yOf(p.best);
    if (i === 0) cctx.moveTo(x, y); else cctx.lineTo(x, y);
  });
  cctx.stroke();
}

function renderNetwork(net) {
  const w = netCanvas.width, h = netCanvas.height;
  nctx.clearRect(0, 0, w, h);
  nctx.fillStyle = '#0a0f17';
  nctx.fillRect(0, 0, w, h);

  const layers = net.layers;
  const padX = 30, padY = 20;
  const cols = layers.length;
  const colXs = layers.map((_, i) => padX + (i / Math.max(1, cols - 1)) * (w - padX * 2));

  // positions for neurons
  const positions = layers.map((layer, ci) => {
    const n = layer.neurons.length;
    return layer.neurons.map((_, ni) => {
      const y = n === 1 ? h / 2 : padY + (ni / (n - 1)) * (h - padY * 2);
      return { x: colXs[ci], y };
    });
  });

  // edges
  for (let li = 1; li < layers.length; li++) {
    const prev = layers[li - 1].neurons;
    const cur = layers[li].neurons;
    for (let ni = 0; ni < cur.length; ni++) {
      const neuron = cur[ni];
      const wts = neuron.weights || [];
      for (let pi = 0; pi < prev.length; pi++) {
        const wt = wts[pi] || 0;
        const a = positions[li - 1][pi];
        const b = positions[li][ni];
        const mag = Math.min(3, Math.abs(wt) * 1.5 + 0.2);
        nctx.lineWidth = mag;
        nctx.strokeStyle = wt >= 0
          ? `rgba(63,185,80,${Math.min(1, 0.25 + Math.abs(wt) * 0.6)})`
          : `rgba(248,81,73,${Math.min(1, 0.25 + Math.abs(wt) * 0.6)})`;
        nctx.beginPath();
        nctx.moveTo(a.x, a.y);
        nctx.lineTo(b.x, b.y);
        nctx.stroke();
      }
    }
  }

  // neurons
  for (let li = 0; li < layers.length; li++) {
    const neurons = layers[li].neurons;
    for (let ni = 0; ni < neurons.length; ni++) {
      const { x, y } = positions[li][ni];
      const v = neurons[ni].value || 0;
      const clamped = Math.max(0, Math.min(1, v));
      const r = 9;
      nctx.beginPath();
      nctx.arc(x, y, r, 0, Math.PI * 2);
      const shade = Math.round(40 + clamped * 200);
      nctx.fillStyle = `rgb(${shade},${shade},${Math.min(255, shade + 20)})`;
      nctx.fill();
      nctx.strokeStyle = '#30363d';
      nctx.lineWidth = 1;
      nctx.stroke();
    }
  }

  // labels
  nctx.fillStyle = '#8b949e';
  nctx.font = '9px monospace';
  const labels = ['in', ...layers.slice(1, -1).map((_, i) => `h${i}`), 'out'];
  for (let i = 0; i < layers.length; i++) {
    nctx.fillText(labels[i] || '', colXs[i] - 6, h - 4);
  }
}

// ---------- Main loop ----------
function tick() {
  if (!paused) {
    for (let i = 0; i < speed; i++) {
      if (aliveCount === 0) {
        endGeneration();
        startGeneration();
        break;
      }
      step();
    }
  }

  // Render every RAF (skip every-other only to keep UI responsive at high speed:
  // actually requirement says when speed > 1 we may skip rendering frames.
  // We'll just render once per RAF, regardless of how many sim steps ran.)
  render();

  // stats
  sAlive.textContent = `${aliveCount}/${birds.length}`;
  sCur.textContent = String(currentBest);
  sGenBest.textContent = String(lastGenBest);
  sBestEver.textContent = String(bestEverScore);

  requestAnimationFrame(tick);
}

// Kick off the very first generation.
startGeneration();
requestAnimationFrame(tick);

// Expose a tiny test API
window.__sim = {
  get generation() { return generation; },
  get bestEver() { return bestEverScore; },
  get currentBest() { return currentBest; },
  get alive() { return aliveCount; },
  get history() { return history.slice(); },
  setSpeed,
};
