// =====================================================================
// Compare Configs - Side-by-side neuroevolution race on Flappy Bird.
//
// Two independent `Run` instances (A and B) attack the SAME Flappy task
// with DIFFERENT hyperparameters so the user can SEE which converges faster.
//
// ---------------------------------------------------------------------
// SINGLETON-CONFIG WORKAROUND  <-- READ THIS BEFORE EDITING.
// ---------------------------------------------------------------------
// `../../config.js` exports a single mutable object. `Run`, `Evolution`,
// `Generation`, `Network`, `Genome` all import that *same* object at module
// load and read from it during operations (e.g. mutationRate inside
// `generateNextGeneration`, population inside `initialGeneration`).
//
// Because of this we CANNOT have two Runs with different settings in
// flight at the same time. The workaround used here:
//
//   1. We keep two plain JS objects `paramsA` and `paramsB` describing
//      each instance's intended hyperparameters.
//   2. Before doing ANYTHING that touches the singleton on behalf of an
//      instance (calling `run.nextGeneration()` or any
//      `network.compute()` -- compute itself doesn't read config today,
//      but next-generation construction certainly does), we call
//      `applyParams(params)` which `Object.assign`s the params into the
//      imported singleton.
//   3. We never interleave operations belonging to different instances
//      inside a single `nextGeneration()` call. The simulation loop
//      runs A's generation to completion (all birds dead), then B's,
//      then breeds A's next gen, then B's next gen, and so on.
// =====================================================================

import Run from '../../Run.js';
import config from '../../config.js';

// ---------- World constants (lifted from examples/flappy/sim.js) -----
const W = 600, H = 300;            // each world is 600x300
const BIRD_X = 120;
const GRAVITY = 0.4;
const FLAP_VY = -7;
const PIPE_SPACING = 200;
const PIPE_SCROLL = 2.5;
const GAP_HEIGHT = 130;
const GAP_MIN = 50, GAP_MAX = H - GAP_HEIGHT - 30;
const PIPE_WIDTH = 50;
const BIRD_R = 8;

// ---------- Default presets -----------------------------------------
const PRESET_A = {
  // "Aggressive": big jumps, lots of churn.
  networkSetup: { input: 3, hidden: [5], output: 1 },
  population: 50,
  mutationRate: 0.40,
  mutationRange: 1.50,
  crossoverRate: 0.60,
  fromPrevious: 0.10,
  newRandom: 0.20,
  numberOfChildren: 1,
};
const PRESET_B = {
  // "Gentle": small steps, lots of elitism.
  networkSetup: { input: 3, hidden: [5], output: 1 },
  population: 50,
  mutationRate: 0.05,
  mutationRange: 0.30,
  crossoverRate: 0.50,
  fromPrevious: 0.30,
  newRandom: 0.05,
  numberOfChildren: 1,
};

// Editable param keys exposed via sliders.
const SLIDER_DEFS = [
  { key: 'population',       label: 'population',       min: 10, max: 150, step: 1,    parse: (v) => parseInt(v, 10),  fmt: (v) => String(v) },
  { key: 'mutationRate',     label: 'mutationRate',     min: 0,  max: 1,   step: 0.01, parse: parseFloat,              fmt: (v) => v.toFixed(2) },
  { key: 'mutationRange',    label: 'mutationRange',    min: 0,  max: 2,   step: 0.01, parse: parseFloat,              fmt: (v) => v.toFixed(2) },
  { key: 'crossoverRate',    label: 'crossoverRate',    min: 0,  max: 1,   step: 0.01, parse: parseFloat,              fmt: (v) => v.toFixed(2) },
  { key: 'fromPrevious',     label: 'fromPrevious',     min: 0,  max: 0.5, step: 0.01, parse: parseFloat,              fmt: (v) => v.toFixed(2) },
  { key: 'newRandom',        label: 'newRandom',        min: 0,  max: 0.5, step: 0.01, parse: parseFloat,              fmt: (v) => v.toFixed(2) },
  { key: 'numberOfChildren', label: 'numberOfChildren', min: 1,  max: 5,   step: 1,    parse: (v) => parseInt(v, 10),  fmt: (v) => String(v) },
];

// ---------- Singleton helper ----------------------------------------
function applyParams(params) {
  // Copy every known key into the imported config singleton.
  for (const k of Object.keys(params)) {
    config[k] = params[k];
  }
}

// ---------- Per-instance state --------------------------------------
function makeInstance(name, color, preset, canvas) {
  return {
    name,
    color,
    canvas,
    ctx: canvas.getContext('2d'),
    params: { ...preset },
    pendingOverrides: {},
    run: null,            // lazily created in `reset`
    networks: [],
    birds: [],
    pipes: [],
    pipeRng: null,        // shared seed across A/B for fair comparison
    aliveCount: 0,
    frame: 0,
    currentBest: 0,
    lastGenBest: 0,
    bestEver: 0,
    history: [],          // [{gen, best, avg}, ...]
  };
}

// Tiny seeded RNG (mulberry32) so A & B see the SAME pipe layout.
function mulberry32(seed) {
  let t = seed >>> 0;
  return function () {
    t = (t + 0x6D2B79F5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- DOM ------------------------------------------------------
const worldA = document.getElementById('worldA');
const worldB = document.getElementById('worldB');
const chartCanvas = document.getElementById('chart');
const cctx = chartCanvas.getContext('2d');

const A = makeInstance('A', '#56d4ff', PRESET_A, worldA);
const B = makeInstance('B', '#ff6ad5', PRESET_B, worldB);

// Toolbar
const sGenEl = document.getElementById('s-gen');
const sAbestEl = document.getElementById('s-Abest');
const sBbestEl = document.getElementById('s-Bbest');

// Per-instance stat readouts
const statEls = {
  A: {
    alive: document.getElementById('sA-alive'),
    cur:   document.getElementById('sA-cur'),
    last:  document.getElementById('sA-last'),
    best:  document.getElementById('sA-best'),
    pending: document.getElementById('pendingA'),
  },
  B: {
    alive: document.getElementById('sB-alive'),
    cur:   document.getElementById('sB-cur'),
    last:  document.getElementById('sB-last'),
    best:  document.getElementById('sB-best'),
    pending: document.getElementById('pendingB'),
  },
};

// ---------- Slider rendering ----------------------------------------
function buildSliders(containerId, instance, statBucket) {
  const container = document.getElementById(containerId);
  container.innerHTML = '';
  for (const def of SLIDER_DEFS) {
    const row = document.createElement('div');
    row.className = 'ctrl-row';

    const label = document.createElement('label');
    label.textContent = def.label;

    const input = document.createElement('input');
    input.type = 'range';
    input.min = String(def.min);
    input.max = String(def.max);
    input.step = String(def.step);
    input.value = String(instance.params[def.key]);

    const val = document.createElement('div');
    val.className = 'val';
    val.textContent = def.fmt(def.parse(input.value));

    input.addEventListener('input', () => {
      const v = def.parse(input.value);
      val.textContent = def.fmt(v);
      if (v !== instance.params[def.key]) {
        instance.pendingOverrides[def.key] = v;
      } else {
        delete instance.pendingOverrides[def.key];
      }
      updatePendingDisplay(instance, statBucket);
    });

    row.appendChild(label);
    row.appendChild(input);
    row.appendChild(val);
    container.appendChild(row);
  }
}

function updatePendingDisplay(instance, statBucket) {
  const keys = Object.keys(instance.pendingOverrides);
  if (keys.length === 0) {
    statBucket.pending.classList.remove('flag');
    statBucket.pending.textContent = '';
  } else {
    statBucket.pending.classList.add('flag');
    statBucket.pending.textContent = 'Pending (next gen): ' + keys.join(', ');
  }
}

buildSliders('ctrlsA', A, statEls.A);
buildSliders('ctrlsB', B, statEls.B);

// ---------- Speed / pause / reset -----------------------------------
let speed = 1;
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

const resetBtn = document.getElementById('b-reset');
resetBtn.addEventListener('click', () => {
  resetAll();
});

// ---------- Lockstep generation state -------------------------------
// `generation` is the synchronous generation index shared by both runs.
// Within a single generation the loop:
//   1. ensures both A and B have a live population for this generation
//      (creating one via `nextGeneration` if needed)
//   2. steps A's world to completion (all birds dead)
//   3. steps B's world to completion
//   4. records fitness history
//   5. increments generation
let generation = 0;

// World state for the *current* generation: both A and B share the
// same pipe sequence so the comparison is fair.
let pipeSeed = 0;

function spawnPipeFromRng(rng, x) {
  const gapY = GAP_MIN + rng() * (GAP_MAX - GAP_MIN);
  return { x, gapY, passed: false };
}

function makeWorld(rng) {
  const pipes = [];
  for (let i = 0; i < 5; i++) {
    pipes.push(spawnPipeFromRng(rng, W + i * PIPE_SPACING));
  }
  return pipes;
}

function startGenerationFor(instance, sharedRng) {
  // Apply pending overrides to instance.params *before* breeding.
  if (Object.keys(instance.pendingOverrides).length > 0) {
    Object.assign(instance.params, instance.pendingOverrides);
    instance.pendingOverrides = {};
    updatePendingDisplay(instance, statEls[instance.name]);
  }

  // <<< singleton swap: this instance now owns config >>>
  applyParams(instance.params);

  if (instance.run === null) {
    // Run() merges these into config too, but we pass them to be explicit.
    instance.run = new Run(instance.params);
  }

  instance.networks = instance.run.nextGeneration();
  instance.birds = instance.networks.map((net) => ({
    net,
    y: H / 2,
    vy: 0,
    score: 0,
    alive: true,
  }));
  instance.aliveCount = instance.birds.length;
  instance.pipes = makeWorld(sharedRng);
  instance.pipeRng = sharedRng;
  instance.frame = 0;
  instance.currentBest = 0;
}

function resetAll() {
  generation = 0;
  pipeSeed = (Math.random() * 0xFFFFFFFF) >>> 0;
  A.run = null; A.history = []; A.bestEver = 0; A.lastGenBest = 0;
  B.run = null; B.history = []; B.bestEver = 0; B.lastGenBest = 0;
  beginNextGeneration();
}

function beginNextGeneration() {
  generation++;
  // Each instance gets its OWN RNG so they each generate the same
  // sequence (they share the seed). This way A and B see exactly the
  // same pipe layout this generation.
  const rngForA = mulberry32(pipeSeed + generation);
  const rngForB = mulberry32(pipeSeed + generation);
  startGenerationFor(A, rngForA);   // applyParams(A.params) inside
  startGenerationFor(B, rngForB);   // applyParams(B.params) inside
  sGenEl.textContent = String(generation);
}

// ---------- Per-instance physics step (uses singleton via compute) --
function findNextPipe(instance) {
  for (const p of instance.pipes) {
    if (p.x + PIPE_WIDTH >= BIRD_X) return p;
  }
  return instance.pipes[0];
}

function stepInstance(instance) {
  // (Note: applyParams was already called for this instance at the top
  // of the simulation tick; see `tick()` below. We never interleave a
  // sim step belonging to A with one belonging to B without re-applying.)

  instance.frame++;

  // recycle pipes
  instance.pipes = instance.pipes.filter(p => p.x > -PIPE_WIDTH);
  while (instance.pipes.length < 6) {
    const lastX = instance.pipes.length
      ? instance.pipes[instance.pipes.length - 1].x : W;
    instance.pipes.push(spawnPipeFromRng(instance.pipeRng, lastX + PIPE_SPACING));
  }
  for (const p of instance.pipes) p.x -= PIPE_SCROLL;

  const nextPipe = findNextPipe(instance);

  for (const b of instance.birds) {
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

    // collisions
    if (b.y - BIRD_R < 0 || b.y + BIRD_R > H) {
      die(instance, b);
      continue;
    }
    if (b.y < gapTopY || b.y > gapTopY + GAP_HEIGHT) {
      if (BIRD_X + BIRD_R > nextPipe.x && BIRD_X - BIRD_R < nextPipe.x + PIPE_WIDTH) {
        die(instance, b);
        continue;
      }
    }
  }

  // pipe pass bonus
  for (const p of instance.pipes) {
    if (!p.passed && p.x + PIPE_WIDTH < BIRD_X) {
      p.passed = true;
      for (const b of instance.birds) if (b.alive) b.score += 50;
    }
  }

  let cb = 0;
  for (const b of instance.birds) if (b.alive && b.score > cb) cb = b.score;
  instance.currentBest = cb;
  if (cb > instance.bestEver) instance.bestEver = cb;
}

function die(instance, b) {
  if (!b.alive) return;
  b.alive = false;
  instance.aliveCount--;
  // <<< singleton swap before calling library code on this instance >>>
  applyParams(instance.params);
  instance.run.networkScore(b.net, b.score);
}

function endGenerationFor(instance) {
  const scores = instance.birds.map(b => b.score);
  const best = scores.reduce((a, c) => Math.max(a, c), 0);
  const avg = scores.reduce((a, c) => a + c, 0) / Math.max(1, scores.length);
  instance.lastGenBest = best;
  instance.history.push({ gen: generation, best, avg });
  if (instance.history.length > 500) instance.history.shift();
}

// ---------- Rendering -----------------------------------------------
function renderWorld(instance) {
  const ctx = instance.ctx;
  ctx.clearRect(0, 0, W, H);

  // bg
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
  for (const p of instance.pipes) {
    ctx.fillRect(p.x, 0, PIPE_WIDTH, p.gapY);
    ctx.fillRect(p.x, p.gapY + GAP_HEIGHT, PIPE_WIDTH, H - (p.gapY + GAP_HEIGHT));
  }

  // best alive bird
  let bestBird = null;
  for (const b of instance.birds) {
    if (!b.alive) continue;
    if (!bestBird || b.score > bestBird.score) bestBird = b;
  }

  // birds (translucent in instance color)
  const colorRgb = instance.color === '#56d4ff' ? '86,212,255' : '255,106,213';
  for (const b of instance.birds) {
    if (!b.alive) continue;
    ctx.beginPath();
    ctx.arc(BIRD_X, b.y, BIRD_R, 0, Math.PI * 2);
    if (b === bestBird) {
      ctx.fillStyle = `rgba(${colorRgb}, 0.95)`;
      ctx.fill();
      ctx.strokeStyle = instance.color;
      ctx.lineWidth = 2;
      ctx.stroke();
    } else {
      ctx.fillStyle = `rgba(${colorRgb}, 0.25)`;
      ctx.fill();
      ctx.strokeStyle = `rgba(${colorRgb}, 0.5)`;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  // overlay
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.font = '11px monospace';
  ctx.fillText(
    `${instance.name}  gen ${generation}  alive ${instance.aliveCount}/${instance.birds.length}  cur ${instance.currentBest}`,
    8, 16
  );
}

function renderChart() {
  const w = chartCanvas.width, h = chartCanvas.height;
  cctx.clearRect(0, 0, w, h);
  cctx.fillStyle = '#0a0f17';
  cctx.fillRect(0, 0, w, h);

  const padL = 28, padR = 8, padT = 6, padB = 18;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  cctx.strokeStyle = '#30363d';
  cctx.lineWidth = 1;
  cctx.beginPath();
  cctx.moveTo(padL, padT); cctx.lineTo(padL, padT + plotH); cctx.lineTo(padL + plotW, padT + plotH);
  cctx.stroke();

  const all = A.history.concat(B.history);
  if (all.length === 0) return;

  const maxBest = Math.max(10, ...all.map(p => p.best));
  const minGen = 1;
  const maxGen = Math.max(1, generation);

  // grid + ticks
  cctx.fillStyle = '#8b949e';
  cctx.font = '9px monospace';
  for (let i = 0; i <= 4; i++) {
    const y = padT + plotH - (i / 4) * plotH;
    const v = Math.round((i / 4) * maxBest);
    cctx.strokeStyle = '#1c2330';
    cctx.beginPath(); cctx.moveTo(padL, y); cctx.lineTo(padL + plotW, y); cctx.stroke();
    cctx.fillText(String(v), 2, y + 3);
  }
  for (let i = 0; i <= 4; i++) {
    const t = i / 4;
    const x = padL + t * plotW;
    const g = Math.round(minGen + t * (maxGen - minGen));
    cctx.fillText(String(g), x - 4, h - 4);
  }

  const xOf = (g) => padL + ((g - minGen) / Math.max(1, maxGen - minGen)) * plotW;
  const yOf = (v) => padT + plotH - (v / maxBest) * plotH;

  function plotKey(history, key, color, dashed) {
    if (history.length === 0) return;
    cctx.strokeStyle = color;
    cctx.lineWidth = dashed ? 1.2 : 2;
    cctx.setLineDash(dashed ? [4, 4] : []);
    cctx.beginPath();
    history.forEach((p, i) => {
      const x = xOf(p.gen), y = yOf(p[key]);
      if (i === 0) cctx.moveTo(x, y); else cctx.lineTo(x, y);
    });
    cctx.stroke();
  }

  plotKey(A.history, 'avg',  A.color, true);
  plotKey(B.history, 'avg',  B.color, true);
  plotKey(A.history, 'best', A.color, false);
  plotKey(B.history, 'best', B.color, false);
  cctx.setLineDash([]);
}

// ---------- Main loop -----------------------------------------------
function tickInstance(instance) {
  // Singleton swap before stepping (compute() doesn't read config today,
  // but we keep the discipline visible and consistent.)
  applyParams(instance.params);
  stepInstance(instance);
}

function tick() {
  if (!paused) {
    for (let i = 0; i < speed; i++) {
      // Run A's step. If A is done, finalize A.
      if (A.aliveCount > 0) tickInstance(A);
      // Then run B's step.
      if (B.aliveCount > 0) tickInstance(B);

      // If BOTH instances are dead this generation is over.
      if (A.aliveCount === 0 && B.aliveCount === 0) {
        // End-of-generation bookkeeping per instance with proper singleton
        // swap (networkScore was already called when each bird died).
        endGenerationFor(A);
        endGenerationFor(B);
        beginNextGeneration();
        break;  // don't continue this RAF tick into the next gen too
      }
    }
  }

  renderWorld(A);
  renderWorld(B);
  renderChart();

  // stat readouts
  statEls.A.alive.textContent = `${A.aliveCount}/${A.birds.length}`;
  statEls.A.cur.textContent   = String(A.currentBest);
  statEls.A.last.textContent  = String(A.lastGenBest);
  statEls.A.best.textContent  = String(A.bestEver);

  statEls.B.alive.textContent = `${B.aliveCount}/${B.birds.length}`;
  statEls.B.cur.textContent   = String(B.currentBest);
  statEls.B.last.textContent  = String(B.lastGenBest);
  statEls.B.best.textContent  = String(B.bestEver);

  sAbestEl.textContent = String(A.bestEver);
  sBbestEl.textContent = String(B.bestEver);

  requestAnimationFrame(tick);
}

// ---------- Boot ----------------------------------------------------
resetAll();
requestAnimationFrame(tick);

// Tiny test API
window.__compare = {
  get generation() { return generation; },
  get A() { return { bestEver: A.bestEver, alive: A.aliveCount, history: A.history.slice() }; },
  get B() { return { bestEver: B.bestEver, alive: B.aliveCount, history: B.history.slice() }; },
  setSpeed,
};
