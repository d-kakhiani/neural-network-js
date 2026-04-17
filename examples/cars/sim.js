import Run from '../../Run.js';
import libConfig from '../../config.js';

// ----- World constants -----
const W = 800, H = 500;
const OUTER = { x1: 50, y1: 50, x2: 750, y2: 450, r: 60 };
const INNER = { x1: 180, y1: 150, x2: 620, y2: 350, r: 40 };
const RAY_ANGLES = [-Math.PI / 2, -Math.PI / 4, 0, Math.PI / 4, Math.PI / 2];
const RAY_MAX = 150;
const MAX_FRAMES_NO_CP = 180;
const STEER = 0.08;
const THROTTLE = 3;

// ----- Track helpers -----
// Point inside an axis-aligned rectangle whose corners are rounded with radius r.
function insideRoundedRect(px, py, rect) {
  const { x1, y1, x2, y2, r } = rect;
  if (px < x1 || px > x2 || py < y1 || py > y2) return false;
  // Test the four corner cutouts
  const corners = [
    { cx: x1 + r, cy: y1 + r, qx: x1, qy: y1 },
    { cx: x2 - r, cy: y1 + r, qx: x2, qy: y1 },
    { cx: x1 + r, cy: y2 - r, qx: x1, qy: y2 },
    { cx: x2 - r, cy: y2 - r, qx: x2, qy: y2 },
  ];
  for (const c of corners) {
    // is the point in the corner's "outside" region?
    const inX = (c.qx === x1) ? (px < c.cx) : (px > c.cx);
    const inY = (c.qy === y1) ? (py < c.cy) : (py > c.cy);
    if (inX && inY) {
      const dx = px - c.cx, dy = py - c.cy;
      if (dx * dx + dy * dy > r * r) return false;
    }
  }
  return true;
}

function onTrack(x, y) {
  return insideRoundedRect(x, y, OUTER) && !insideRoundedRect(x, y, INNER);
}

// Cast a ray from (x,y) along angle a and return distance until off-track or RAY_MAX.
function castRay(x, y, a) {
  const step = 4;
  let d = 0;
  const dx = Math.cos(a), dy = Math.sin(a);
  while (d < RAY_MAX) {
    d += step;
    const nx = x + dx * d, ny = y + dy * d;
    if (!onTrack(nx, ny)) return d;
  }
  return RAY_MAX;
}

// ----- Centerline + checkpoints -----
// Build a closed centerline by walking the midline of the ring; a simple
// parametric curve around the racetrack does the job.
function buildCheckpoints(n = 16) {
  const pts = [];
  // Centerline of an annular rounded-rect: center point between outer/inner
  // Use parametric angle around the loop (clockwise starting from top-middle).
  const mid = {
    cx: (OUTER.x1 + OUTER.x2) / 2,
    cy: (OUTER.y1 + OUTER.y2) / 2,
    rx: ((OUTER.x2 - OUTER.x1) + (INNER.x2 - INNER.x1)) / 4,
    ry: ((OUTER.y2 - OUTER.y1) + (INNER.y2 - INNER.y1)) / 4,
  };
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2 - Math.PI / 2;
    pts.push({ x: mid.cx + Math.cos(t) * mid.rx, y: mid.cy + Math.sin(t) * mid.ry });
  }
  return pts;
}

const CHECKPOINTS = buildCheckpoints(16);
// Start position: at the first checkpoint, heading tangent (clockwise -> +x at top)
const START = { x: CHECKPOINTS[0].x, y: CHECKPOINTS[0].y, theta: 0 };

// ----- Car -----
class Car {
  constructor(network) {
    this.net = network;
    this.reset();
  }
  reset() {
    this.x = START.x;
    this.y = START.y;
    this.theta = START.theta;
    this.speed = 0;
    this.alive = true;
    this.cpIndex = 1; // next checkpoint to hit (start sits at CHECKPOINTS[0])
    this.cpCount = 0;
    this.framesSinceCp = 0;
    this.distance = 0;
    this.rays = [1, 1, 1, 1, 1];
  }
  step() {
    if (!this.alive) return;
    // sense
    this.rays = RAY_ANGLES.map(off => castRay(this.x, this.y, this.theta + off) / RAY_MAX);
    const out = this.net.compute(this.rays);
    const steer = (out[0] - 0.5) * STEER;
    const throttle = out[1] * THROTTLE;
    this.theta += steer;
    this.speed = throttle;
    this.x += Math.cos(this.theta) * this.speed;
    this.y += Math.sin(this.theta) * this.speed;
    this.distance += this.speed;

    // wall?
    if (!onTrack(this.x, this.y)) {
      this.alive = false;
      return;
    }
    // checkpoint?
    const cp = CHECKPOINTS[this.cpIndex];
    const dx = this.x - cp.x, dy = this.y - cp.y;
    if (dx * dx + dy * dy < 40 * 40) {
      this.cpIndex = (this.cpIndex + 1) % CHECKPOINTS.length;
      this.cpCount += 1;
      this.framesSinceCp = 0;
    } else {
      this.framesSinceCp += 1;
      if (this.framesSinceCp > MAX_FRAMES_NO_CP) this.alive = false;
    }
  }
  score() {
    return this.cpCount * 10 + this.distance * 0.01;
  }
}

// ----- Evolution driver -----
// Cars: bigger population (more chances to find a path past the first turn)
// and slightly higher mutationRate (control problem with many dead-end traps).
const config = {
  networkSetup: { input: 5, hidden: [6], output: 2 },
  population: 80,
  mutationRate: 0.12,
  mutationRange: 0.40,
  crossoverRate: 0.50,
  fromPrevious: 0.20,
  newRandom: 0.10,
  numberOfChildren: 1,
};

const run = new Run(config);
let networks = run.nextGeneration();
let cars = networks.map(n => new Car(n));
let generation = 1;
let bestEverScore = 0;
let bestEverCps = 0;
let history = []; // {best, avg}

window.bestEverScore = 0;

// ----- UI bindings -----
const sliders = ['population','mutationRate','mutationRange','crossoverRate','fromPrevious','newRandom','numberOfChildren'];
const pendingConfig = {};
for (const id of sliders) {
  const el = document.getElementById(id);
  const val = document.getElementById(id + '_v');
  const fmt = (v) => (id === 'population' || id === 'numberOfChildren') ? String(v) : Number(v).toFixed(2);
  val.textContent = fmt(el.value);
  el.addEventListener('input', () => {
    val.textContent = fmt(el.value);
    pendingConfig[id] = (id === 'population' || id === 'numberOfChildren') ? parseInt(el.value, 10) : parseFloat(el.value);
  });
}

let speedMul = 5;
let paused = false;
function setSpeed(s) {
  speedMul = s;
  for (const id of ['speed1','speed5','speed25']) {
    document.getElementById(id).classList.remove('active');
  }
  document.getElementById('speed' + s).classList.add('active');
}
document.getElementById('speed1').addEventListener('click', () => setSpeed(1));
document.getElementById('speed5').addEventListener('click', () => setSpeed(5));
document.getElementById('speed25').addEventListener('click', () => setSpeed(25));
document.getElementById('pause').addEventListener('click', (e) => {
  paused = !paused;
  e.target.textContent = paused ? 'Resume' : 'Pause';
});

// ----- Simulation loop -----
function simStep() {
  let alive = 0;
  let curBest = 0;
  let curBestCar = null;
  for (const c of cars) {
    c.step();
    if (c.alive) alive += 1;
    const s = c.score();
    if (s > curBest) { curBest = s; curBestCar = c; }
  }
  if (curBest > bestEverScore) bestEverScore = curBest;
  if (curBestCar && curBestCar.cpCount > bestEverCps) bestEverCps = curBestCar.cpCount;
  window.bestEverScore = bestEverScore;
  return { alive, curBest, curBestCar };
}

function endGeneration() {
  // Score every network and request next generation
  let bestScore = 0, sum = 0;
  for (const c of cars) {
    const s = c.score();
    sum += s;
    if (s > bestScore) bestScore = s;
    run.networkScore(c.net, s);
  }
  history.push({ best: bestScore, avg: sum / Math.max(cars.length, 1) });
  if (history.length > 200) history.shift();

  // Apply pending slider config to the live config singleton.
  for (const k of Object.keys(pendingConfig)) {
    if (k in libConfig) libConfig[k] = pendingConfig[k];
    delete pendingConfig[k];
  }

  networks = run.nextGeneration();
  cars = networks.map(n => new Car(n));
  generation += 1;
}

// ----- Rendering -----
const wctx = document.getElementById('world').getContext('2d');
const cctx = document.getElementById('chart').getContext('2d');
const nctx = document.getElementById('net').getContext('2d');

function drawTrack() {
  wctx.clearRect(0, 0, W, H);
  // outer fill
  wctx.fillStyle = '#13202a';
  roundedRect(wctx, OUTER); wctx.fill();
  // inner cutout (background color)
  wctx.fillStyle = '#0a0d12';
  roundedRect(wctx, INNER); wctx.fill();
  // outline
  wctx.strokeStyle = '#384654';
  wctx.lineWidth = 2;
  roundedRect(wctx, OUTER); wctx.stroke();
  roundedRect(wctx, INNER); wctx.stroke();
  // checkpoints (faint)
  wctx.fillStyle = 'rgba(255,210,63,0.15)';
  for (const cp of CHECKPOINTS) {
    wctx.beginPath();
    wctx.arc(cp.x, cp.y, 4, 0, Math.PI * 2);
    wctx.fill();
  }
}

function roundedRect(ctx, rect) {
  const { x1, y1, x2, y2, r } = rect;
  ctx.beginPath();
  ctx.moveTo(x1 + r, y1);
  ctx.lineTo(x2 - r, y1);
  ctx.arcTo(x2, y1, x2, y1 + r, r);
  ctx.lineTo(x2, y2 - r);
  ctx.arcTo(x2, y2, x2 - r, y2, r);
  ctx.lineTo(x1 + r, y2);
  ctx.arcTo(x1, y2, x1, y2 - r, r);
  ctx.lineTo(x1, y1 + r);
  ctx.arcTo(x1, y1, x1 + r, y1, r);
  ctx.closePath();
}

function drawCar(car, color) {
  wctx.save();
  wctx.translate(car.x, car.y);
  wctx.rotate(car.theta);
  wctx.fillStyle = color;
  wctx.fillRect(-7, -4, 14, 8);
  wctx.fillStyle = '#fff';
  wctx.fillRect(3, -4, 4, 8);
  wctx.restore();
}

function drawRays(car) {
  wctx.strokeStyle = 'rgba(255,210,63,0.5)';
  wctx.lineWidth = 1;
  for (let i = 0; i < RAY_ANGLES.length; i++) {
    const a = car.theta + RAY_ANGLES[i];
    const d = car.rays[i] * RAY_MAX;
    wctx.beginPath();
    wctx.moveTo(car.x, car.y);
    wctx.lineTo(car.x + Math.cos(a) * d, car.y + Math.sin(a) * d);
    wctx.stroke();
  }
}

function drawChart() {
  cctx.clearRect(0, 0, 200, 120);
  cctx.fillStyle = '#0a0d12';
  cctx.fillRect(0, 0, 200, 120);
  if (history.length < 2) return;
  let max = 1;
  for (const h of history) { if (h.best > max) max = h.best; }
  const xStep = 200 / Math.max(history.length - 1, 1);
  // grid
  cctx.strokeStyle = '#1f2630';
  cctx.lineWidth = 1;
  for (let y = 0; y < 120; y += 30) {
    cctx.beginPath(); cctx.moveTo(0, y); cctx.lineTo(200, y); cctx.stroke();
  }
  // avg line
  cctx.strokeStyle = '#8b949e';
  cctx.beginPath();
  history.forEach((h, i) => {
    const x = i * xStep;
    const y = 120 - (h.avg / max) * 115;
    if (i === 0) cctx.moveTo(x, y); else cctx.lineTo(x, y);
  });
  cctx.stroke();
  // best line
  cctx.strokeStyle = '#ffd23f';
  cctx.lineWidth = 2;
  cctx.beginPath();
  history.forEach((h, i) => {
    const x = i * xStep;
    const y = 120 - (h.best / max) * 115;
    if (i === 0) cctx.moveTo(x, y); else cctx.lineTo(x, y);
  });
  cctx.stroke();
  // label
  cctx.fillStyle = '#8b949e';
  cctx.font = '10px monospace';
  cctx.fillText('max ' + max.toFixed(1), 4, 12);
}

function drawNetwork(car) {
  const NW = 800, NH = 220;
  nctx.clearRect(0, 0, NW, NH);
  nctx.fillStyle = '#0a0d12';
  nctx.fillRect(0, 0, NW, NH);
  if (!car || !car.net || !car.net.layers) return;
  const layers = car.net.layers;
  const colCount = layers.length;
  const colW = NW / (colCount + 1);
  const inputLabels = ['ray-90', 'ray-45', 'ray 0', 'ray+45', 'ray+90'];
  const outputLabels = ['steer', 'throttle'];
  // compute neuron positions
  const positions = layers.map((layer, li) => {
    const x = colW * (li + 1);
    const n = layer.neurons.length;
    const gap = NH / (n + 1);
    return layer.neurons.map((_, ni) => ({ x, y: gap * (ni + 1) }));
  });
  // edges
  for (let li = 1; li < layers.length; li++) {
    const layer = layers[li];
    for (let ni = 0; ni < layer.neurons.length; ni++) {
      const neuron = layer.neurons[ni];
      const dst = positions[li][ni];
      for (let wi = 0; wi < neuron.weights.length; wi++) {
        const w = neuron.weights[wi];
        const src = positions[li - 1][wi];
        nctx.strokeStyle = w >= 0 ? `rgba(63,185,80,${Math.min(1, Math.abs(w))})` : `rgba(248,81,73,${Math.min(1, Math.abs(w))})`;
        nctx.lineWidth = Math.min(3, Math.abs(w) * 2);
        nctx.beginPath();
        nctx.moveTo(src.x, src.y);
        nctx.lineTo(dst.x, dst.y);
        nctx.stroke();
      }
    }
  }
  // nodes
  for (let li = 0; li < layers.length; li++) {
    const layer = layers[li];
    for (let ni = 0; ni < layer.neurons.length; ni++) {
      const v = layer.neurons[ni].value;
      const p = positions[li][ni];
      const brightness = Math.max(0, Math.min(1, v));
      nctx.fillStyle = `rgb(${Math.round(40 + brightness * 215)},${Math.round(40 + brightness * 215)},${Math.round(40 + brightness * 100)})`;
      nctx.strokeStyle = '#30363d';
      nctx.lineWidth = 1;
      nctx.beginPath();
      nctx.arc(p.x, p.y, 11, 0, Math.PI * 2);
      nctx.fill();
      nctx.stroke();
    }
  }
  // labels
  nctx.fillStyle = '#8b949e';
  nctx.font = '11px monospace';
  for (let i = 0; i < inputLabels.length && i < positions[0].length; i++) {
    const p = positions[0][i];
    nctx.textAlign = 'right';
    nctx.fillText(inputLabels[i], p.x - 16, p.y + 4);
  }
  const last = positions[positions.length - 1];
  for (let i = 0; i < outputLabels.length && i < last.length; i++) {
    const p = last[i];
    nctx.textAlign = 'left';
    nctx.fillText(outputLabels[i], p.x + 16, p.y + 4);
  }
}

// ----- Stats DOM -----
const sGen = document.getElementById('s_gen');
const sAlive = document.getElementById('s_alive');
const sBestEver = document.getElementById('s_bestever');
const sCurBest = document.getElementById('s_curbest');

// ----- Main loop -----
function frame() {
  if (!paused) {
    let alive = 0, curBest = 0, curBestCar = null;
    for (let i = 0; i < speedMul; i++) {
      const r = simStep();
      alive = r.alive; curBest = r.curBest; curBestCar = r.curBestCar;
      if (alive === 0) {
        endGeneration();
        break;
      }
    }
    // re-find best for rendering after possibly rolling generation
    curBestCar = null; curBest = 0;
    for (const c of cars) {
      const s = c.score();
      if (s > curBest) { curBest = s; curBestCar = c; }
    }
    drawTrack();
    for (const c of cars) {
      if (c.alive && c !== curBestCar) drawCar(c, 'rgba(120,160,200,0.7)');
    }
    if (curBestCar) {
      drawRays(curBestCar);
      drawCar(curBestCar, '#ffd23f');
    }
    drawChart();
    drawNetwork(curBestCar);
    sGen.textContent = generation;
    sAlive.textContent = cars.filter(c => c.alive).length;
    sBestEver.textContent = bestEverCps;
    sCurBest.textContent = curBest.toFixed(1);
  }
  requestAnimationFrame(frame);
}

drawTrack();
frame();
