import Run from '../../Run.js';
import config from '../../config.js';

const GRID = 25;
const CELL = 20;
const STARVE = 100;

const PARAMS = ['population','mutationRate','mutationRange','crossoverRate','fromPrevious','newRandom','numberOfChildren'];
// Snake: population bumped to 80 — long-horizon problem (each game can run hundreds of
// steps), more samples per gen helps find the rare network that doesn't trap itself.
const params = {
  networkSetup: { input: 7, hidden: [10], output: 3 },
  population: 80,
  mutationRate: 0.08,
  mutationRange: 0.4,
  crossoverRate: 0.5,
  fromPrevious: 0.2,
  newRandom: 0.1,
  numberOfChildren: 1,
};

const $ = id => document.getElementById(id);

function syncConfig() {
  for (const k of PARAMS) config[k] = params[k];
  config.networkSetup = params.networkSetup;
}

const turnLeft  = d => ({ x:  d.y, y: -d.x });
const turnRight = d => ({ x: -d.y, y:  d.x });

function randomEmptyCell(snake) {
  // Rejection sampling: cheap while board is mostly empty (the common case).
  // Falls back to scanning only when the snake fills most of the grid.
  if (snake.length < GRID * GRID * 0.7) {
    while (true) {
      const x = Math.floor(Math.random() * GRID);
      const y = Math.floor(Math.random() * GRID);
      let blocked = false;
      for (const s of snake) if (s.x === x && s.y === y) { blocked = true; break; }
      if (!blocked) return { x, y };
    }
  }
  const occ = new Set(snake.map(s => s.y * GRID + s.x));
  const free = [];
  for (let i = 0; i < GRID*GRID; i++) if (!occ.has(i)) free.push(i);
  if (!free.length) return { x: 0, y: 0 };
  const i = free[Math.floor(Math.random() * free.length)];
  return { x: i % GRID, y: Math.floor(i / GRID) };
}

function isDanger(snake, head, dir) {
  const nx = head.x + dir.x, ny = head.y + dir.y;
  if (nx < 0 || nx >= GRID || ny < 0 || ny >= GRID) return 1;
  for (const s of snake) if (s.x === nx && s.y === ny) return 1;
  return 0;
}

function simulateOne(network) {
  let snake = [{x:12,y:12},{x:11,y:12},{x:10,y:12}];
  let dir = { x: 1, y: 0 };
  let apple = randomEmptyCell(snake);
  let apples = 0, steps = 0, starve = 0;
  const trace = [{
    snake: snake.map(s => ({...s})),
    apple: { ...apple },
    dir: { ...dir },
    inputs: null,
    activations: null,
  }];

  while (true) {
    const head = snake[0];
    const inputs = [
      (apple.x - head.x) / GRID,
      (apple.y - head.y) / GRID,
      isDanger(snake, head, dir),
      isDanger(snake, head, turnLeft(dir)),
      isDanger(snake, head, turnRight(dir)),
      dir.x,
      dir.y,
    ];
    const out = network.compute(inputs);
    let choice = 0, maxOut = out[0];
    for (let i = 1; i < out.length; i++) if (out[i] > maxOut) { maxOut = out[i]; choice = i; }
    if (choice === 0) dir = turnLeft(dir);
    else if (choice === 2) dir = turnRight(dir);

    const newHead = { x: head.x + dir.x, y: head.y + dir.y };
    if (newHead.x < 0 || newHead.x >= GRID || newHead.y < 0 || newHead.y >= GRID) break;
    let willEat = (newHead.x === apple.x && newHead.y === apple.y);
    const body = willEat ? snake : snake.slice(0, -1);
    if (body.some(s => s.x === newHead.x && s.y === newHead.y)) break;

    snake = [newHead, ...body];
    if (willEat) {
      apples++; starve = 0;
      apple = randomEmptyCell(snake);
    } else {
      starve++;
    }
    steps++;
    if (starve > STARVE) break;
    if (steps > 2500) break;

    trace.push({
      snake: snake.map(s => ({...s})),
      apple: { ...apple },
      dir: { ...dir },
      inputs,
      activations: snapshotActivations(network),
    });
  }
  return { score: apples * 100 + steps, apples, steps, trace };
}

function snapshotActivations(network) {
  return network.layers.map(l => l.neurons.map(n => n.value));
}

let run = null;
let gen = 1;
let bestEver = 0;
let chartData = []; // [{gen, best, avg}]
let currentReplay = null; // { trace, frame, network }
let speed = 6; // cells per second
let paused = false;
let lastTickAt = 0;

function startNewGeneration() {
  syncConfig();
  if (!run) run = new Run(params);
  const networks = run.nextGeneration();
  let best = -Infinity, bestNet = null, bestTrace = null, sum = 0;
  for (const net of networks) {
    const res = simulateOne(net);
    run.networkScore(net, res.score);
    sum += res.score;
    if (res.score > best) { best = res.score; bestNet = net; bestTrace = res.trace; }
  }
  bestEver = Math.max(bestEver, best);
  chartData.push({ gen, best, avg: sum / networks.length });
  if (chartData.length > 200) chartData.shift();
  currentReplay = { trace: bestTrace, frame: 0, network: bestNet };
  gen++;
}

function tick(t) {
  if (!paused) {
    if (!currentReplay) startNewGeneration();
    const interval = 1000 / speed;
    if (t - lastTickAt >= interval) {
      lastTickAt = t;
      if (currentReplay.frame >= currentReplay.trace.length - 1) {
        startNewGeneration();
      } else {
        currentReplay.frame++;
      }
    }
  }
  draw();
  requestAnimationFrame(tick);
}

function draw() {
  drawGame();
  drawHUD();
  drawChart();
  drawBrain();
  drawStats();
}

function drawGame() {
  const c = $('game'), ctx = c.getContext('2d');
  const W = c.width, H = c.height;
  ctx.fillStyle = '#06140a';
  ctx.fillRect(0, 0, W, H);

  // grid
  ctx.strokeStyle = 'rgba(74,222,128,0.06)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= GRID; i++) {
    ctx.beginPath(); ctx.moveTo(i*CELL, 0); ctx.lineTo(i*CELL, H); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i*CELL); ctx.lineTo(W, i*CELL); ctx.stroke();
  }

  if (!currentReplay) return;
  const frame = currentReplay.trace[currentReplay.frame];
  if (!frame) return;

  // apple
  const ax = frame.apple.x * CELL, ay = frame.apple.y * CELL;
  ctx.fillStyle = '#ef4444';
  ctx.beginPath(); ctx.arc(ax + CELL/2, ay + CELL/2, CELL/2 - 3, 0, Math.PI*2); ctx.fill();
  ctx.fillStyle = '#4ade80';
  ctx.fillRect(ax + CELL/2 - 1, ay + 2, 3, 4);

  // snake
  frame.snake.forEach((seg, i) => {
    const x = seg.x * CELL, y = seg.y * CELL;
    if (i === 0) {
      ctx.fillStyle = '#86efac';
      ctx.fillRect(x + 1, y + 1, CELL - 2, CELL - 2);
      ctx.fillStyle = '#14532d';
      // eyes based on direction
      const d = frame.dir;
      const eyeOff = 4;
      const eyeR = 2;
      const eyes = d.x === 1 ? [[CELL-eyeOff, eyeOff],[CELL-eyeOff, CELL-eyeOff]]
                  : d.x === -1 ? [[eyeOff, eyeOff],[eyeOff, CELL-eyeOff]]
                  : d.y === -1 ? [[eyeOff, eyeOff],[CELL-eyeOff, eyeOff]]
                  : [[eyeOff, CELL-eyeOff],[CELL-eyeOff, CELL-eyeOff]];
      for (const [ex, ey] of eyes) {
        ctx.beginPath(); ctx.arc(x + ex, y + ey, eyeR, 0, Math.PI*2); ctx.fill();
      }
    } else {
      ctx.fillStyle = '#4ade80';
      ctx.fillRect(x + 2, y + 2, CELL - 4, CELL - 4);
      ctx.fillStyle = '#22c55e';
      ctx.fillRect(x + 5, y + 5, CELL - 10, CELL - 10);
    }
  });
}

function drawHUD() {
  const cur = currentReplay ? currentReplay.trace[currentReplay.frame] : null;
  let curApples = 0, curSteps = 0;
  if (cur) {
    curApples = cur.snake.length - 3;
    curSteps = currentReplay.frame;
  }
  $('hud').textContent = `SCORE ${String(curApples).padStart(3,'0')} · BEST ${String(bestEver).padStart(3,'0')} · GEN ${String(gen-1).padStart(3,'0')}`;
}

function drawChart() {
  const c = $('chart'), ctx = c.getContext('2d');
  const W = c.width, H = c.height;
  ctx.clearRect(0,0,W,H);
  ctx.fillStyle = '#0a0d14'; ctx.fillRect(0,0,W,H);
  if (chartData.length < 2) return;
  const maxBest = Math.max(...chartData.map(d => d.best)) || 1;
  const PAD = 6;
  const sx = i => PAD + (i / (chartData.length - 1)) * (W - PAD*2);
  const sy = v => H - PAD - (v / maxBest) * (H - PAD*2);

  ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 1.5;
  ctx.beginPath();
  chartData.forEach((d, i) => i ? ctx.lineTo(sx(i), sy(d.best)) : ctx.moveTo(sx(i), sy(d.best)));
  ctx.stroke();

  ctx.strokeStyle = '#64748b'; ctx.lineWidth = 1;
  ctx.beginPath();
  chartData.forEach((d, i) => i ? ctx.lineTo(sx(i), sy(d.avg)) : ctx.moveTo(sx(i), sy(d.avg)));
  ctx.stroke();

  ctx.fillStyle = '#94a3b8'; ctx.font = '10px ui-monospace,monospace';
  ctx.fillText(`max ${maxBest.toFixed(0)}`, 4, 12);
}

function drawBrain() {
  const c = $('brain'), ctx = c.getContext('2d');
  const W = c.width, H = c.height;
  ctx.clearRect(0,0,W,H);
  if (!currentReplay) return;
  const net = currentReplay.network;
  const frame = currentReplay.trace[currentReplay.frame];
  if (!frame || !frame.activations) return;
  const acts = frame.activations;
  const layerXs = net.layers.map((_, i) => 30 + i * (W - 60) / (net.layers.length - 1));

  // edges
  for (let li = 1; li < net.layers.length; li++) {
    const layer = net.layers[li], prev = net.layers[li-1];
    const yPrev = layerYs(prev.neurons.length, H);
    const yThis = layerYs(layer.neurons.length, H);
    layer.neurons.forEach((n, ni) => {
      n.weights.forEach((w, pi) => {
        const t = Math.min(2.5, Math.abs(w) * 1.5);
        ctx.strokeStyle = w >= 0 ? `rgba(74,222,128,${Math.min(1, Math.abs(w)/2 + 0.1)})` : `rgba(239,68,68,${Math.min(1, Math.abs(w)/2 + 0.1)})`;
        ctx.lineWidth = t;
        ctx.beginPath();
        ctx.moveTo(layerXs[li-1] + 6, yPrev[pi]);
        ctx.lineTo(layerXs[li] - 6, yThis[ni]);
        ctx.stroke();
      });
    });
  }
  // nodes
  const inLabels = ['fΔx','fΔy','dS','dL','dR','hX','hY'];
  const outLabels = ['←','↑','→'];
  for (let li = 0; li < net.layers.length; li++) {
    const ys = layerYs(net.layers[li].neurons.length, H);
    net.layers[li].neurons.forEach((n, ni) => {
      const v = acts[li][ni];
      ctx.beginPath(); ctx.arc(layerXs[li], ys[ni], 6, 0, Math.PI*2);
      ctx.fillStyle = li === 0 ? `rgba(125,211,252,${0.25 + Math.abs(v)*0.7})` : `rgba(167,139,250,${0.25 + v*0.7})`;
      ctx.fill();
      ctx.strokeStyle = '#1e293b'; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = '#cbd5e1'; ctx.font = '8px ui-monospace,monospace';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      if (li === 0 && inLabels[ni]) ctx.fillText(inLabels[ni], layerXs[li] - 18, ys[ni]);
      if (li === net.layers.length - 1 && outLabels[ni]) ctx.fillText(outLabels[ni], layerXs[li] + 16, ys[ni]);
    });
  }
}

function layerYs(n, H) {
  const top = 14, bot = H - 14;
  if (n === 1) return [(top+bot)/2];
  const s = (bot - top) / (n - 1);
  return Array.from({length: n}, (_, i) => top + s * i);
}

function drawStats() {
  const last = chartData[chartData.length - 1];
  $('stats').innerHTML = last
    ? `Generation: ${last.gen} · best gen: ${last.best.toFixed(0)} · avg: ${last.avg.toFixed(0)}<br>Best ever: ${bestEver.toFixed(0)}`
    : 'Loading…';
}

// wire controls
PARAMS.forEach(k => {
  const el = $(k);
  el.value = params[k];
  $(k+'v').textContent = params[k];
  el.addEventListener('input', () => {
    const v = parseFloat(el.value);
    params[k] = (k === 'population' || k === 'numberOfChildren') ? Math.round(v) : v;
    $(k+'v').textContent = params[k];
  });
});
document.querySelectorAll('button[data-speed]').forEach(b => {
  b.addEventListener('click', () => {
    document.querySelectorAll('button[data-speed]').forEach(x => x.classList.remove('active'));
    b.classList.add('active');
    speed = parseInt(b.dataset.speed, 10);
  });
});
$('skip').addEventListener('click', () => { if (currentReplay) currentReplay.frame = currentReplay.trace.length - 1; });
$('pause').addEventListener('click', () => {
  paused = !paused;
  $('pause').textContent = paused ? 'Resume' : 'Pause';
});

// boot
syncConfig();
requestAnimationFrame(tick);
