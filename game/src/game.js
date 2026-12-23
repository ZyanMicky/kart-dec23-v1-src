'use strict';
/* SOLARIS HARBOR GP — an original 8-kart sunset grand prix.
   One static file, no network, no libraries: canvas 2D, a closed Catmull-Rom harbour
   circuit, 7 AI rivals, item crates (rocket / starburst / shield / magnet / oil /
   triple boost), drift-boosts, boost pads, gold stars, a live minimap + leaderboard,
   procedural WebAudio, menu / pause / podium, and ?shot= staged states for screenshots. */
const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
const W = 1280, H = 720;
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot') || '';
let SEED = parseInt(params.get('seed') || '7', 10) || 7;

/* ---------- deterministic rng ---------- */
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
let rng = mulberry32(SEED);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
function angDiff(a, b) { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; }
function fmtTime(t) {
  if (!isFinite(t)) return '--:--.-';
  const m = Math.floor(t / 60), s = t - m * 60;
  return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
}

/* ---------- the circuit: a closed spline around a sunset island ---------- */
const CTRL = [
  [0, -980], [620, -900], [1080, -560], [940, -60], [1180, 380], [820, 760],
  [300, 640], [-80, 940], [-640, 860], [-980, 420], [-720, -60], [-1080, -520], [-560, -900],
];
const ROAD_W = 196;                 // asphalt width in world px
const SAMPLES = 720;
const PTS = [];                     // {x,y,tx,ty} centreline, evenly indexed
(function buildTrack() {
  const n = CTRL.length;
  const per = Math.floor(SAMPLES / n);
  for (let i = 0; i < n; i++) {
    const p0 = CTRL[(i - 1 + n) % n], p1 = CTRL[i], p2 = CTRL[(i + 1) % n], p3 = CTRL[(i + 2) % n];
    for (let j = 0; j < per; j++) {
      const t = j / per, t2 = t * t, t3 = t2 * t;
      const x = 0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
      const y = 0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
      PTS.push({ x, y, tx: 0, ty: 1 });
    }
  }
  for (let i = 0; i < PTS.length; i++) {
    const a = PTS[(i - 1 + PTS.length) % PTS.length], b = PTS[(i + 1) % PTS.length];
    const dx = b.x - a.x, dy = b.y - a.y, m = Math.hypot(dx, dy) || 1;
    PTS[i].tx = dx / m; PTS[i].ty = dy / m;
  }
})();
const NPT = PTS.length;
let TRACK_LEN = 0;
for (let i = 0; i < NPT; i++) {
  const a = PTS[i], b = PTS[(i + 1) % NPT];
  TRACK_LEN += Math.hypot(b.x - a.x, b.y - a.y);
}
const ptAt = (idx, off = 0) => {
  const p = PTS[((Math.round(idx) % NPT) + NPT) % NPT];
  return { x: p.x - p.ty * off, y: p.y + p.tx * off, tx: p.tx, ty: p.ty };
};

/* scenery, placed once with its own seed so every visit sees the same island */
const decoRng = mulberry32(20261223);
const TREES = [], ROCKS = [], FLOWERS = [], BOATS = [], LAMPS = [];
(function scatter() {
  const farFromRoad = (x, y, d) => {
    for (let i = 0; i < NPT; i += 4) {
      const dx = PTS[i].x - x, dy = PTS[i].y - y;
      if (dx * dx + dy * dy < d * d) return false;
    }
    return true;
  };
  for (let i = 0; i < NPT; i += 9) {
    for (const side of [-1, 1]) {
      if (decoRng() < 0.42) continue;
      const off = side * (ROAD_W / 2 + 74 + decoRng() * 120);
      const p = ptAt(i + decoRng() * 6, off);
      if (!farFromRoad(p.x, p.y, ROAD_W / 2 + 58)) continue;
      const r = decoRng();
      if (r < 0.62) TREES.push({ x: p.x, y: p.y, s: 0.75 + decoRng() * 0.85, hue: decoRng() });
      else if (r < 0.8) ROCKS.push({ x: p.x, y: p.y, s: 0.6 + decoRng(), a: decoRng() * 6.28 });
      else FLOWERS.push({ x: p.x, y: p.y, s: 0.7 + decoRng(), c: ['#ff5d8f', '#ffd166', '#c77dff', '#ff9770'][Math.floor(decoRng() * 4)] });
    }
  }
  for (let i = 0; i < NPT; i += 36) {
    const p = ptAt(i, (i / 36) % 2 ? ROAD_W / 2 + 20 : -ROAD_W / 2 - 20);
    LAMPS.push(p);
  }
  const boatSpots = [[-1500, -300], [1520, 120], [-420, 1420], [900, -1350], [-1420, 760], [1560, -760]];
  for (const [x, y] of boatSpots) BOATS.push({ x, y, a: decoRng() * 6.28, c: ['#e63946', '#118ab2', '#ffd166', '#06d6a0'][Math.floor(decoRng() * 4)] });
})();

/* item crates, boost pads and gold stars live at fixed progress fractions */
const CRATE_ROWS = [0.16, 0.40, 0.63, 0.86];
const PAD_ROWS = [0.28, 0.52, 0.76];
const STAR_ROWS = [0.07, 0.22, 0.34, 0.47, 0.58, 0.70, 0.81, 0.93];
let crates = [], pads = [], stars = [];
function layoutPickups() {
  crates = [];
  for (const f of CRATE_ROWS) for (const off of [-56, 0, 56]) {
    const p = ptAt(f * NPT, off);
    crates.push({ x: p.x, y: p.y, off, frac: f, taken: 0, spin: rng() * 6.28 });
  }
  pads = PAD_ROWS.map((f) => { const p = ptAt(f * NPT, 0); return { x: p.x, y: p.y, a: Math.atan2(p.ty, p.tx), frac: f }; });
  stars = [];
  for (const f of STAR_ROWS) for (const off of [-38, 38]) {
    const p = ptAt(f * NPT, off);
    stars.push({ x: p.x, y: p.y, taken: false, spin: rng() * 6.28 });
  }
}

/* ---------- racers ---------- */
const ROSTER = [
  { name: 'YOU',   body: '#e63946', trim: '#ffd166', helmet: '#fff3b0', skill: 1.0 },
  { name: 'MIRA',  body: '#118ab2', trim: '#caf0f8', helmet: '#ffffff', skill: 1.0 },
  { name: 'KOBO',  body: '#06d6a0', trim: '#073b4c', helmet: '#ffd166', skill: 0.995 },
  { name: 'SABLE', body: '#7b2cbf', trim: '#e0aaff', helmet: '#10002b', skill: 1.005 },
  { name: 'PIKO',  body: '#ffb703', trim: '#9a4a00', helmet: '#e63946', skill: 0.985 },
  { name: 'NOVA',  body: '#ef476f', trim: '#ffe5ec', helmet: '#118ab2', skill: 0.998 },
  { name: 'TAMO',  body: '#2a9d8f', trim: '#e9f5db', helmet: '#f4a261', skill: 0.978 },
  { name: 'JUNO',  body: '#4361ee', trim: '#b8f7ff', helmet: '#ffd60a', skill: 0.99 },
];
const ITEMS = {
  rocket: { icon: '🚀', label: 'ROCKET' },
  star:   { icon: '⭐', label: 'STARBURST' },
  shield: { icon: '🛡', label: 'AEGIS SHIELD' },
  magnet: { icon: '🧲', label: 'MAGNET' },
  oil:    { icon: '🛢', label: 'OIL SLICK' },
  boost:  { icon: '🔥', label: 'TRIPLE BOOST' },
};
const TOTAL_LAPS = 3;
let karts = [], projectiles = [], slicks = [], particles = [], skids = [], floaters = [];
let state = 'menu';            // menu | countdown | race | paused | finished
let raceTime = 0, countdown = 0, lastCount = 4, banner = '', bannerT = 0;
let cam = { x: 0, y: 0, zoom: 0.9, shake: 0 };
let finishOrder = [], playerFinishTime = 0;
const keys = {};
let mouseSteer = 0, mouseDown = false;

function makeKart(i) {
  const r = ROSTER[i];
  // grid: two columns behind the start line, player in P4 so the opening is a fight
  const slot = [3, 0, 1, 2, 4, 5, 6, 7][i];
  const row = Math.floor(slot / 2), col = slot % 2;
  const idx = NPT - 14 - row * 11;
  const off = col === 0 ? -46 : 46;
  const p = ptAt(idx, off);
  return {
    i, name: r.name, body: r.body, trim: r.trim, helmet: r.helmet, skill: r.skill,
    isPlayer: i === 0, x: p.x, y: p.y, a: Math.atan2(p.ty, p.tx), vx: 0, vy: 0,
    speed: 0, idx, prog: idx - NPT - slot * 0.01, lap: 1, pos: slot + 1, dist: 0,
    item: null, itemT: 0, boostT: 0, starT: 0, shieldT: 0, magnetT: 0, spinT: 0,
    drift: 0, driftDir: 0, offroad: false, coins: 0, finished: false, finishT: 0,
    lane: off, laneT: rng() * 4, aiUseT: 2 + rng() * 4, wheel: 0, bestLap: Infinity, lapStart: 0,
  };
}
function resetRace(seed) {
  SEED = seed; rng = mulberry32(seed);
  layoutPickups();
  karts = ROSTER.map((_, i) => makeKart(i));
  projectiles = []; slicks = []; particles = []; skids = []; floaters = [];
  raceTime = 0; finishOrder = []; playerFinishTime = 0;
  banner = ''; bannerT = 0;
  updatePositions();
  const p = karts[0];
  cam.x = p.x; cam.y = p.y; cam.zoom = 0.92; cam.shake = 0;
}
function progressOf(k) { return k.prog; }   // unwrapped centreline index; start line = 0, lap = NPT
function updatePositions() {
  const sorted = [...karts].sort((a, b) => {
    if (a.finished && b.finished) return a.finishT - b.finishT;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return progressOf(b) - progressOf(a);
  });
  sorted.forEach((k, i) => { k.pos = i + 1; });
  return sorted;
}
function rollItem(k) {
  // rubber-band loot: leaders get defence, trailers get the big guns
  const r = rng();
  if (k.pos <= 2) return r < 0.34 ? 'oil' : r < 0.62 ? 'shield' : r < 0.84 ? 'boost' : 'magnet';
  if (k.pos <= 5) return r < 0.30 ? 'rocket' : r < 0.52 ? 'boost' : r < 0.70 ? 'magnet' : r < 0.86 ? 'shield' : 'oil';
  return r < 0.34 ? 'star' : r < 0.62 ? 'rocket' : r < 0.82 ? 'boost' : 'magnet';
}

/* ---------- audio: tiny procedural WebAudio, started on first gesture ---------- */
let AC = null, engineOsc = null, engineGain = null;
function audioInit() {
  if (AC) { if (AC.state === 'suspended') AC.resume(); return; }
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    engineOsc = AC.createOscillator(); engineOsc.type = 'sawtooth'; engineOsc.frequency.value = 60;
    const filt = AC.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 420;
    engineGain = AC.createGain(); engineGain.gain.value = 0;
    engineOsc.connect(filt).connect(engineGain).connect(AC.destination);
    engineOsc.start();
  } catch (e) { AC = null; }
}
function beep(freq, dur = 0.12, type = 'square', vol = 0.06, when = 0) {
  if (!AC) return;
  const t = AC.currentTime + when;
  const o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(AC.destination); o.start(t); o.stop(t + dur + 0.02);
}
const sfx = {
  count: (go) => beep(go ? 880 : 440, go ? 0.5 : 0.18, 'square', 0.09),
  pickup: () => { beep(660, 0.09); beep(990, 0.12, 'square', 0.06, 0.07); },
  coin: () => beep(1320, 0.08, 'sine', 0.05),
  boost: () => { beep(220, 0.3, 'sawtooth', 0.05); beep(440, 0.3, 'sawtooth', 0.04, 0.05); },
  hit: () => beep(140, 0.25, 'sawtooth', 0.09),
  rocket: () => beep(1180, 0.2, 'sawtooth', 0.04),
  lap: () => { beep(784, 0.12); beep(1047, 0.2, 'square', 0.07, 0.1); },
  fanfare: () => [523, 659, 784, 1047, 784, 1047].forEach((f, i) => beep(f, 0.22, 'square', 0.08, i * 0.14)),
};

/* ---------- particles & floating labels ---------- */
function puff(x, y, n, color, spd = 60, life = 0.6, size = 5) {
  for (let i = 0; i < n; i++) {
    const a = rng() * 6.283, v = spd * (0.3 + rng());
    particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: 0, life: life * (0.6 + rng() * 0.8), color, size: size * (0.6 + rng()) });
  }
}
function floater(x, y, text, color = '#ffd166') {
  floaters.push({ x, y, text, color, t: 0 });
}

/* ---------- items in action ---------- */
function useItem(k) {
  if (!k.item || k.finished || state !== 'race') return;
  const item = k.item; k.item = null;
  if (item === 'boost') { k.boostT = Math.max(k.boostT, 2.4); puff(k.x, k.y, 22, '#ffb703', 120, 0.5, 6); if (k.isPlayer) sfx.boost(); }
  else if (item === 'star') { k.starT = 5; k.boostT = Math.max(k.boostT, 4.2); puff(k.x, k.y, 30, '#ffe66d', 140, 0.8, 6); if (k.isPlayer) sfx.boost(); }
  else if (item === 'shield') { k.shieldT = 9; if (k.isPlayer) sfx.pickup(); }
  else if (item === 'magnet') { k.magnetT = 6; if (k.isPlayer) sfx.pickup(); }
  else if (item === 'oil') {
    slicks.push({ x: k.x - Math.cos(k.a) * 34, y: k.y - Math.sin(k.a) * 34, t: 0, owner: k.i });
    floater(k.x, k.y - 30, '🛢 OIL!', '#e0aaff');
  } else if (item === 'rocket') {
    const ahead = [...karts].filter((o) => o !== k && !o.finished && progressOf(o) > progressOf(k))
      .sort((a, b) => progressOf(a) - progressOf(b))[0];
    projectiles.push({
      x: k.x + Math.cos(k.a) * 30, y: k.y + Math.sin(k.a) * 30,
      a: k.a, speed: 560, owner: k.i, target: ahead ? ahead.i : -1, t: 0,
    });
    puff(k.x, k.y, 14, '#ff9770', 90, 0.4, 5);
    if (k.isPlayer) sfx.rocket();
  }
  if (k.isPlayer) floater(k.x, k.y - 44, ITEMS[item].icon + ' ' + ITEMS[item].label + '!', '#ffffff');
}
function hitKart(k, byStar) {
  if (k.finished || k.spinT > 0) return;
  if (k.starT > 0) return;
  if (k.shieldT > 0 && !byStar) {
    k.shieldT = 0; floater(k.x, k.y - 40, '🛡 BLOCKED!', '#8ecae6'); puff(k.x, k.y, 18, '#8ecae6', 110, 0.5, 5);
    if (k.isPlayer) sfx.pickup();
    return;
  }
  k.spinT = 1.15; k.boostT = 0;
  puff(k.x, k.y, 26, '#ffffff', 130, 0.7, 6);
  floater(k.x, k.y - 42, '💫 SPUN OUT!', '#ff8fa3');
  if (k.isPlayer) { sfx.hit(); cam.shake = Math.max(cam.shake, 7); }
}

/* ---------- driving model ---------- */
function nearestIdx(k) {
  let best = k.idx, bestD = Infinity;
  for (let d = -46; d <= 46; d++) {
    const i = ((k.idx + d) % NPT + NPT) % NPT;
    const dx = PTS[i].x - k.x, dy = PTS[i].y - k.y, dd = dx * dx + dy * dy;
    if (dd < bestD) { bestD = dd; best = i; }
  }
  let delta = best - k.idx;
  if (delta > NPT / 2) delta -= NPT;
  if (delta < -NPT / 2) delta += NPT;
  k.idx = best;
  k.prog += delta;
  return Math.sqrt(bestD);
}
function driveKart(k, input, dt) {
  const centreDist = nearestIdx(k);
  k.offroad = centreDist > ROAD_W / 2 - 6;
  if (k.spinT > 0) {
    k.spinT -= dt;
    k.a += dt * 11;
    k.speed = Math.max(0, k.speed - 340 * dt);
  } else {
    const maxBase = (k.isPlayer ? 372 : 352 * k.skill);
    let maxSpeed = maxBase;
    if (k.boostT > 0) maxSpeed = 512;
    else if (k.offroad) maxSpeed = 168;
    if (k.magnetT > 0 && !k.isPlayer) maxSpeed *= 0.86;   // magnet drags rivals near the holder (applied below too)
    if (input.gas) k.speed += (k.boostT > 0 ? 430 : 300) * dt;
    else if (input.brake) k.speed -= (k.speed > 12 ? 460 : 190) * dt;
    else k.speed -= 62 * dt;                              // engine braking / coast
    k.speed -= k.speed * (k.offroad ? 0.55 : 0.16) * dt; // drag
    k.speed = clamp(k.speed, -92, maxSpeed);
    if (!input.gas && k.speed < 0 && !input.brake) k.speed = Math.min(0, k.speed + 200 * dt);
    const steerAuthority = clamp(Math.abs(k.speed) / 150, 0, 1) * (k.speed < 0 ? -1 : 1);
    const drifting = input.drift && Math.abs(input.steer) > 0.1 && k.speed > 190;
    if (drifting) {
      if (k.driftDir === 0) k.driftDir = Math.sign(input.steer);
      k.drift = Math.min(1.6, k.drift + dt);
      k.a += k.driftDir * 2.55 * steerAuthority * dt;
      if (rng() < 0.75) puff(k.x - Math.cos(k.a) * 16, k.y - Math.sin(k.a) * 16, 2, k.drift > 0.85 ? '#4cc9f0' : '#e9ecef', 42, 0.45, 5);
      skids.push({ x: k.x - Math.cos(k.a) * 14, y: k.y - Math.sin(k.a) * 14, a: k.a, t: 0 });
      if (skids.length > 900) skids.splice(0, skids.length - 900);
    } else {
      if (k.drift > 0.45) {                              // release: mini-turbo
        k.boostT = Math.max(k.boostT, k.drift > 1.05 ? 1.25 : 0.65);
        puff(k.x, k.y, 16, '#4cc9f0', 100, 0.45, 5);
        if (k.isPlayer) { sfx.boost(); floater(k.x, k.y - 42, '💨 DRIFT BOOST!', '#4cc9f0'); }
      }
      k.drift = 0; k.driftDir = 0;
      k.a += input.steer * 2.35 * steerAuthority * dt;
    }
  }
  k.boostT = Math.max(0, k.boostT - dt);
  k.starT = Math.max(0, k.starT - dt);
  k.shieldT = Math.max(0, k.shieldT - dt);
  k.magnetT = Math.max(0, k.magnetT - dt);
  if (k.boostT > 0 && rng() < 0.9) {
    particles.push({ x: k.x - Math.cos(k.a) * 24, y: k.y - Math.sin(k.a) * 24,
      vx: -Math.cos(k.a) * 130, vy: -Math.sin(k.a) * 130, t: 0, life: 0.32,
      color: k.starT > 0 ? '#ffe66d' : '#ff8500', size: 7 });
  }
  if (k.starT > 0 && rng() < 0.6) puff(k.x, k.y, 1, '#fff3b0', 30, 0.5, 6);
  k.vx = Math.cos(k.a) * k.speed;
  k.vy = Math.sin(k.a) * k.speed;
  k.x += k.vx * dt;
  k.y += k.vy * dt;
  k.wheel += k.speed * dt * 0.05;
  k.dist += Math.abs(k.speed) * dt;
  // soft island barrier: never let a kart sail off into the harbour.
  // Scraping it slides the kart along the edge (heading eased toward the track
  // tangent, mild speed loss) instead of trapping it nose-first in the wall.
  const d2 = nearestIdx(k);
  if (d2 > ROAD_W / 2 + 150) {
    const c = PTS[k.idx];
    const dx = k.x - c.x, dy = k.y - c.y, m = Math.hypot(dx, dy) || 1;
    k.x = c.x + (dx / m) * (ROAD_W / 2 + 150);
    k.y = c.y + (dy / m) * (ROAD_W / 2 + 150);
    const tangent = Math.atan2(c.ty, c.tx);
    const along = Math.abs(angDiff(k.a, tangent)) < Math.PI / 2 ? tangent : tangent + Math.PI;
    k.a += clamp(angDiff(along, k.a), -2.4 * dt, 2.4 * dt);
    k.speed *= Math.max(0, 1 - 1.6 * dt);
    if (rng() < 0.5) puff(k.x, k.y, 2, '#ffd166', 60, 0.35, 4);
  }
  // laps: prog crosses multiples of NPT
  const lapNow = clamp(Math.floor(k.prog / NPT) + 1, 1, TOTAL_LAPS + 1);
  if (lapNow > k.lap) {
    const lapTime = raceTime - k.lapStart;
    if (k.lap >= 1 && lapTime > 5) k.bestLap = Math.min(k.bestLap, lapTime);
    k.lapStart = raceTime;
    k.lap = lapNow;
    for (const s of stars) s.taken = false;               // stars refresh each lap
    if (k.isPlayer && lapNow <= TOTAL_LAPS) {
      banner = lapNow === TOTAL_LAPS ? '🏁 FINAL LAP!' : 'LAP ' + lapNow + ' / ' + TOTAL_LAPS;
      bannerT = 2.2; sfx.lap();
    }
    if (lapNow > TOTAL_LAPS && !k.finished) {
      k.finished = true; k.finishT = raceTime;
      finishOrder.push(k);
      puff(k.x, k.y, 60, '#ffd166', 220, 1.1, 6);
      puff(k.x, k.y, 40, k.body, 180, 1.0, 6);
      if (k.isPlayer) onPlayerFinish();
      else floater(k.x, k.y - 48, '🏁 ' + k.name + ' FINISHED!', '#ffffff');
    }
  }
}

function aiInput(k, dt) {
  k.laneT -= dt;
  if (k.laneT <= 0) { k.laneT = 2.2 + rng() * 3.4; k.lane = (rng() * 2 - 1) * 58; }
  // aim at a point ahead on the centreline, offset to the kart's lane;
  // swerve toward a crate when empty-handed and one is close ahead
  let look = 15 + Math.abs(k.speed) * 0.045;
  let lane = k.lane;
  if (!k.item) {
    for (const c of crates) {
      if (c.taken > 0) continue;
      let dIdx = c.frac * NPT - ((k.prog % NPT) + NPT) % NPT;
      if (dIdx < -NPT / 2) dIdx += NPT;
      if (dIdx > 4 && dIdx < 42) { lane = c.off; look = Math.max(look, dIdx); break; }
    }
  }
  const target = ptAt(k.idx + look, lane);
  const want = Math.atan2(target.y - k.y, target.x - k.x);
  const diff = angDiff(want, k.a);
  // slow for curvature ahead
  const t0 = PTS[k.idx], t1 = PTS[(k.idx + 26) % NPT];
  const curve = Math.abs(angDiff(Math.atan2(t1.ty, t1.tx), Math.atan2(t0.ty, t0.tx)));
  let targetSpeed = 358 * k.skill * (1 - clamp(curve * 0.46, 0, 0.36));
  // gentle rubber-banding keeps the pack — and the fight — together
  const gap = progressOf(karts[0]) - progressOf(k);
  if (!k.isPlayer) targetSpeed *= clamp(1 + gap * 0.0011, 0.93, 1.10);
  if (k.boostT > 0) targetSpeed = 512;
  // item use with a human-ish delay
  if (k.item) {
    k.aiUseT -= dt;
    if (k.aiUseT <= 0) { useItem(k); k.aiUseT = 2.5 + rng() * 4; }
  }
  return {
    gas: k.speed < targetSpeed,
    brake: k.speed > targetSpeed + 46 && Math.abs(diff) > 0.35,
    steer: clamp(diff * 2.1, -1, 1),
    drift: Math.abs(diff) > 0.62 && k.speed > 250,
  };
}
function playerInput() {
  let steer = 0;
  if (keys.ArrowLeft || keys.KeyA) steer -= 1;
  if (keys.ArrowRight || keys.KeyD) steer += 1;
  if (mouseDown) steer += mouseSteer;
  return {
    gas: !!(keys.ArrowUp || keys.KeyW),
    brake: !!(keys.ArrowDown || keys.KeyS),
    steer: clamp(steer, -1, 1),
    drift: !!(keys.ShiftLeft || keys.ShiftRight),
  };
}

function stepRace(dt, autopilot = false) {
  raceTime += dt;
  for (const k of karts) {
    if (k.finished) { // victory cruise: keep rolling gently so the podium scene stays alive
      const inp = aiInput(k, dt); inp.gas = k.speed < 190; inp.brake = false; inp.drift = false;
      driveKart(k, inp, dt);
      continue;
    }
    const inp = (k.isPlayer && !autopilot) ? playerInput() : aiInput(k, dt);
    if (k.isPlayer && autopilot) { inp.gas = true; }
    driveKart(k, inp, dt);
  }
  // kart-vs-kart: shove apart, star karts spin whoever they touch
  for (let i = 0; i < karts.length; i++) for (let j = i + 1; j < karts.length; j++) {
    const a = karts[i], b = karts[j];
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
    if (d > 0 && d < 44) {
      const push = (44 - d) / 2, ux = dx / d, uy = dy / d;
      a.x -= ux * push; a.y -= uy * push; b.x += ux * push; b.y += uy * push;
      if (a.starT > 0) hitKart(b, true);
      if (b.starT > 0) hitKart(a, true);
    }
  }
  // magnet: holder drags nearby rivals and reels in stars
  for (const k of karts) {
    if (k.magnetT <= 0) continue;
    for (const o of karts) {
      if (o === k || o.finished) continue;
      const d = Math.hypot(o.x - k.x, o.y - k.y);
      if (d < 300 && progressOf(o) > progressOf(k)) o.speed = Math.min(o.speed, 235);
    }
    for (const s of stars) {
      if (s.taken) continue;
      const dx = k.x - s.x, dy = k.y - s.y, d = Math.hypot(dx, dy);
      if (d < 260 && d > 4) { s.x += (dx / d) * 260 * dt; s.y += (dy / d) * 260 * dt; }
    }
  }
  // pickups
  for (const c of crates) {
    c.taken = Math.max(0, c.taken - dt);
    c.spin += dt * 2.4;
    if (c.taken > 0) continue;
    for (const k of karts) {
      if (k.finished || k.item) continue;
      if (Math.hypot(k.x - c.x, k.y - c.y) < 46) {
        k.item = rollItem(k); k.aiUseT = 1.6 + rng() * 3.2;
        c.taken = 6;
        puff(c.x, c.y, 20, '#4cc9f0', 110, 0.55, 6);
        floater(k.x, k.y - 46, '📦 ' + ITEMS[k.item].icon + ' ' + ITEMS[k.item].label, k.isPlayer ? '#ffd166' : '#cfe8ff');
        if (k.isPlayer) sfx.pickup();
        break;
      }
    }
  }
  for (const p of pads) for (const k of karts) {
    if (!k.finished && Math.hypot(k.x - p.x, k.y - p.y) < 52 && k.boostT < 0.4) {
      k.boostT = 1.15; puff(k.x, k.y, 14, '#4cc9f0', 90, 0.4, 5);
      if (k.isPlayer) { sfx.boost(); floater(k.x, k.y - 42, '⚡ BOOST PAD!', '#4cc9f0'); }
    }
  }
  for (const s of stars) {
    s.spin += dt * 3;
    if (s.taken) continue;
    for (const k of karts) {
      if (!k.finished && Math.hypot(k.x - s.x, k.y - s.y) < 40) {
        s.taken = true; k.coins++;
        k.boostT = Math.max(k.boostT, 0.45);
        puff(s.x, s.y, 12, '#ffd60a', 80, 0.45, 5);
        if (k.isPlayer) { sfx.coin(); floater(k.x, k.y - 40, '★ +1', '#ffd60a'); }
        break;
      }
    }
  }
  // rockets home on the kart ahead
  for (const r of projectiles) {
    r.t += dt;
    const tgt = karts[r.target];
    if (tgt && !tgt.finished) {
      const want = Math.atan2(tgt.y - r.y, tgt.x - r.x);
      r.a += clamp(angDiff(want, r.a), -2.6 * dt, 2.6 * dt);
    }
    r.x += Math.cos(r.a) * r.speed * dt;
    r.y += Math.sin(r.a) * r.speed * dt;
    particles.push({ x: r.x, y: r.y, vx: 0, vy: 0, t: 0, life: 0.3, color: '#ffb703', size: 6 });
    for (const k of karts) {
      if (k.i === r.owner || k.finished) continue;
      if (Math.hypot(k.x - r.x, k.y - r.y) < 40) {
        hitKart(k, false);
        puff(r.x, r.y, 34, '#ff8500', 170, 0.7, 7);
        r.t = 99;
        break;
      }
    }
  }
  projectiles = projectiles.filter((r) => r.t < 6);
  for (const s of slicks) {
    s.t += dt;
    for (const k of karts) {
      if (k.i === s.owner && s.t < 1.2) continue;
      if (!k.finished && Math.hypot(k.x - s.x, k.y - s.y) < 34) hitKart(k, false);
    }
  }
  slicks = slicks.filter((s) => s.t < 14);
  for (const p of particles) { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.94; p.vy *= 0.94; }
  particles = particles.filter((p) => p.t < p.life);
  for (const s of skids) s.t += dt;
  skids = skids.filter((s) => s.t < 7);
  for (const f of floaters) { f.t += dt; f.y -= 34 * dt; }
  floaters = floaters.filter((f) => f.t < 1.6);
  bannerT = Math.max(0, bannerT - dt);
  updatePositions();
}
function onPlayerFinish() {
  playerFinishTime = raceTime;
  state = 'finished';
  const p = karts[0];
  // settle the rest of the order by progress for the results table
  const rest = karts.filter((k) => !k.finished).sort((a, b) => progressOf(b) - progressOf(a));
  const order = [...finishOrder, ...rest];
  order.forEach((k, i) => { k.pos = i + 1; });
  const win = p.pos === 1;
  document.getElementById('finish-title').textContent =
    win ? '🏆 You Win the Harbor Cup!' : '🏁 Finished ' + p.pos + ordinal(p.pos) + ' of 8';
  document.getElementById('finish-kicker').textContent =
    win ? 'First across the line · Solaris Harbor GP' : 'Solaris Harbor GP · Final Result';
  const medal = ['🥇', '🥈', '🥉'];
  const pod = [order[1], order[0], order[2]];
  document.getElementById('podium').innerHTML = pod.map((k, i) => {
    const place = [2, 1, 3][i];
    return `<div class="step p${place}"><div class="medal">${medal[place - 1]}</div>
      <div class="who" style="color:${place === 1 ? '#4a2400' : k.body}">${k.name}</div>
      <div>${place}${ordinal(place)}</div></div>`;
  }).join('');
  document.getElementById('results').innerHTML = order.map((k, i) =>
    `<tr class="${k.isPlayer ? 'me' : ''}"><td>${i + 1}${ordinal(i + 1)}</td>
     <td><span style="color:${k.body}">●</span> ${k.name}</td>
     <td>${k.finished ? fmtTime(k.finishT) : 'Lap ' + Math.min(k.lap, TOTAL_LAPS) + ' · ' + k.coins + '★'}</td></tr>`).join('');
  document.getElementById('finish-time').innerHTML =
    `Your time <b>${fmtTime(playerFinishTime)}</b> · best lap <b>${fmtTime(p.bestLap)}</b> · stars <b>${p.coins}★</b>`;
  document.getElementById('finish').classList.remove('hidden');
  if (win) sfx.fanfare(); else sfx.lap();
  for (let i = 0; i < 5; i++) puff(p.x + (rng() - 0.5) * 260, p.y + (rng() - 0.5) * 160, 36,
    ['#ffd166', '#ef476f', '#4cc9f0', '#06d6a0', '#c77dff'][i], 240, 1.3, 6);
}
const ordinal = (n) => (n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th');

/* ---------- rendering ---------- */
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function strokePath(off, width, style, dash) {
  ctx.beginPath();
  for (let i = 0; i <= NPT; i += 2) {
    const p = ptAt(i % NPT, off);
    if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
  }
  ctx.closePath();
  ctx.lineWidth = width; ctx.strokeStyle = style;
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.setLineDash(dash || []);
  ctx.stroke();
  ctx.setLineDash([]);
}
function drawWorld(tNow) {
  const p = karts[0];
  const lookX = p.x + Math.cos(p.a) * clamp(p.speed, 0, 420) * 0.34;
  const lookY = p.y + Math.sin(p.a) * clamp(p.speed, 0, 420) * 0.34;
  if (state !== 'menu') {
    cam.x = lerp(cam.x, lookX, 0.16);
    cam.y = lerp(cam.y, lookY, 0.16);
    cam.zoom = lerp(cam.zoom, p.boostT > 0 ? 0.80 : 0.90, 0.05);
  }
  cam.shake = Math.max(0, cam.shake - 0.35);
  const shX = (rng() - 0.5) * cam.shake, shY = (rng() - 0.5) * cam.shake;

  // harbour water: sunset gradient + drifting wave glints
  const sea = ctx.createLinearGradient(0, 0, 0, H);
  sea.addColorStop(0, '#155e8a'); sea.addColorStop(0.55, '#0e7c9c'); sea.addColorStop(1, '#0a5d7d');
  ctx.fillStyle = sea; ctx.fillRect(0, 0, W, H);

  ctx.save();
  ctx.translate(W / 2 + shX, H / 2 + shY);
  ctx.scale(cam.zoom, cam.zoom);
  ctx.translate(-cam.x, -cam.y);
  const viewR = 980 / cam.zoom;
  const inView = (x, y, m = 90) => Math.abs(x - cam.x) < viewR + m && Math.abs(y - cam.y) < viewR * 0.72 + m;

  // wave glints on a world grid
  ctx.strokeStyle = 'rgba(190,240,255,0.35)'; ctx.lineWidth = 3; ctx.lineCap = 'round';
  const gx0 = Math.floor((cam.x - viewR) / 150) * 150, gy0 = Math.floor((cam.y - viewR) / 150) * 150;
  for (let gx = gx0; gx < cam.x + viewR; gx += 150) for (let gy = gy0; gy < cam.y + viewR; gy += 150) {
    const hsh = Math.sin(gx * 12.9898 + gy * 78.233) * 43758.5453;
    const fr = hsh - Math.floor(hsh);
    const wx = gx + fr * 90, wy = gy + ((fr * 7) % 1) * 90 + Math.sin(tNow * 1.4 + fr * 9) * 4;
    ctx.beginPath(); ctx.moveTo(wx, wy); ctx.quadraticCurveTo(wx + 16, wy - 6, wx + 34, wy); ctx.stroke();
  }
  for (const b of BOATS) if (inView(b.x, b.y, 160)) drawBoat(b, tNow);

  // the island: sand apron, then grass, hugging the circuit
  strokePath(0, ROAD_W + 330, '#f2d492');
  strokePath(0, ROAD_W + 268, '#e9c46a');
  strokePath(0, ROAD_W + 208, '#57a773');
  strokePath(0, ROAD_W + 150, '#40916c');
  // mown grass stripes
  ctx.save();
  ctx.globalAlpha = 0.16;
  for (let i = 0; i < NPT; i += 18) {
    if ((i / 18) % 2) continue;
    const a = ptAt(i, 0), b = ptAt(i + 18, 0);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
    ctx.lineWidth = ROAD_W + 200; ctx.strokeStyle = '#d8f3dc'; ctx.stroke();
  }
  ctx.restore();

  for (const f of FLOWERS) if (inView(f.x, f.y)) {
    ctx.fillStyle = f.c;
    for (let i = 0; i < 5; i++) {
      const a = i / 5 * 6.283;
      ctx.beginPath(); ctx.arc(f.x + Math.cos(a) * 6 * f.s, f.y + Math.sin(a) * 6 * f.s, 4.4 * f.s, 0, 6.283); ctx.fill();
    }
    ctx.fillStyle = '#fff3b0';
    ctx.beginPath(); ctx.arc(f.x, f.y, 3.6 * f.s, 0, 6.283); ctx.fill();
  }
  for (const r of ROCKS) if (inView(r.x, r.y)) {
    ctx.save(); ctx.translate(r.x, r.y); ctx.rotate(r.a); ctx.scale(r.s, r.s);
    ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.beginPath(); ctx.ellipse(4, 7, 22, 12, 0, 0, 6.283); ctx.fill();
    ctx.fillStyle = '#8d99ae';
    ctx.beginPath(); ctx.moveTo(-20, 8); ctx.lineTo(-10, -14); ctx.lineTo(8, -18); ctx.lineTo(20, 4); ctx.lineTo(12, 12); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#b8c4d4';
    ctx.beginPath(); ctx.moveTo(-10, -14); ctx.lineTo(8, -18); ctx.lineTo(4, -2); ctx.lineTo(-12, 0); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  // kerbs: alternating red / white blocks hugging both edges
  for (let i = 0; i < NPT; i += 6) {
    const red = (i / 6) % 2 === 0;
    for (const side of [-1, 1]) {
      const a = ptAt(i, side * (ROAD_W / 2 + 7)), b = ptAt(i + 6, side * (ROAD_W / 2 + 7));
      if (!inView(a.x, a.y, 60)) continue;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
      ctx.lineWidth = 15; ctx.strokeStyle = red ? '#e63946' : '#f8f9fa'; ctx.stroke();
    }
  }
  // asphalt with a warm sunset tint, then edge lines and the dashed centre
  strokePath(0, ROAD_W, '#3d405b');
  strokePath(0, ROAD_W - 26, '#464a68');
  strokePath(ROAD_W / 2 - 5, 5, 'rgba(255,255,255,0.85)');
  strokePath(-ROAD_W / 2 + 5, 5, 'rgba(255,255,255,0.85)');
  strokePath(0, 6, 'rgba(255,209,102,0.75)', [34, 30]);

  // direction chevrons
  for (let i = 30; i < NPT; i += 60) {
    const p0 = ptAt(i, 0);
    if (!inView(p0.x, p0.y)) continue;
    ctx.save(); ctx.translate(p0.x, p0.y); ctx.rotate(Math.atan2(p0.ty, p0.tx));
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.beginPath(); ctx.moveTo(16, 0); ctx.lineTo(-8, -17); ctx.lineTo(-2, 0); ctx.lineTo(-8, 17); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  // boost pads
  for (const pad of pads) if (inView(pad.x, pad.y, 140)) {
    ctx.save(); ctx.translate(pad.x, pad.y); ctx.rotate(pad.a);
    const glow = 0.65 + Math.sin(tNow * 6) * 0.25;
    ctx.fillStyle = `rgba(20,60,90,0.85)`; rr(-46, -62, 92, 124, 14); ctx.fill();
    ctx.strokeStyle = `rgba(76,201,240,${glow})`; ctx.lineWidth = 4; rr(-46, -62, 92, 124, 14); ctx.stroke();
    ctx.fillStyle = `rgba(76,201,240,${glow})`;
    for (const ox of [-26, 2, 30]) {
      ctx.beginPath(); ctx.moveTo(ox + 16, 0); ctx.lineTo(ox - 12, -34); ctx.lineTo(ox - 2, 0); ctx.lineTo(ox - 12, 34); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }
  // start / finish: checkered band + gantry banners
  drawStartLine(tNow);
  // skid marks
  ctx.strokeStyle = 'rgba(20,20,30,0.4)'; ctx.lineWidth = 7; ctx.lineCap = 'round';
  for (const s of skids) {
    if (!inView(s.x, s.y, 40)) continue;
    ctx.beginPath();
    ctx.moveTo(s.x - Math.cos(s.a) * 7, s.y - Math.sin(s.a) * 7);
    ctx.lineTo(s.x + Math.cos(s.a) * 7, s.y + Math.sin(s.a) * 7);
    ctx.stroke();
  }
  // oil slicks
  for (const s of slicks) if (inView(s.x, s.y)) {
    ctx.fillStyle = 'rgba(24,16,40,0.88)';
    ctx.beginPath(); ctx.ellipse(s.x, s.y, 30, 21, s.x * 0.01, 0, 6.283); ctx.fill();
    ctx.fillStyle = 'rgba(160,120,255,0.5)';
    ctx.beginPath(); ctx.ellipse(s.x - 8, s.y - 5, 13, 7, -0.5, 0, 6.283); ctx.fill();
    ctx.font = '17px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('🛢', s.x, s.y + 6);
  }
  // gold stars
  for (const s of stars) if (!s.taken && inView(s.x, s.y)) drawStar(s.x, s.y + Math.sin(tNow * 3 + s.spin) * 4, 17, s.spin, '#ffd60a', '#e07b00');
  // item crates: glowing spinning cubes — the pickup checklist, unmissable
  for (const c of crates) if (c.taken <= 0 && inView(c.x, c.y, 120)) drawCrate(c, tNow);
  // lamps
  for (const l of LAMPS) if (inView(l.x, l.y)) {
    ctx.fillStyle = '#264653'; ctx.beginPath(); ctx.arc(l.x, l.y, 5, 0, 6.283); ctx.fill();
    const g = ctx.createRadialGradient(l.x, l.y, 2, l.x, l.y, 22);
    g.addColorStop(0, 'rgba(255,220,150,0.55)'); g.addColorStop(1, 'rgba(255,220,150,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(l.x, l.y, 22, 0, 6.283); ctx.fill();
  }
  drawGrandstand(tNow);
  drawLighthouse(tNow);
  for (const tr of TREES) if (inView(tr.x, tr.y, 120)) drawTree(tr, tNow);
  // rockets
  for (const r of projectiles) {
    ctx.save(); ctx.translate(r.x, r.y); ctx.rotate(r.a);
    ctx.font = '34px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('🚀', 0, 0);
    ctx.restore();
  }
  // karts, sorted so lower ones overlap naturally
  const sorted = [...karts].sort((a, b) => a.y - b.y);
  for (const k of sorted) drawKart(k, tNow);
  // particles + floaters
  for (const pt of particles) {
    ctx.globalAlpha = clamp(1 - pt.t / pt.life, 0, 1);
    ctx.fillStyle = pt.color;
    ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.size * (1 - pt.t / pt.life * 0.5), 0, 6.283); ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = 'center';
  for (const f of floaters) {
    ctx.globalAlpha = clamp(1.6 - f.t, 0, 1);
    ctx.font = '900 21px "Trebuchet MS", sans-serif';
    ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(10,14,36,0.85)';
    ctx.strokeText(f.text, f.x, f.y);
    ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, f.y);
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  // sunset vignette wash
  const vg = ctx.createRadialGradient(W / 2, H * 0.42, H * 0.36, W / 2, H / 2, H * 0.95);
  vg.addColorStop(0, 'rgba(255,150,80,0)');
  vg.addColorStop(1, 'rgba(40,16,60,0.34)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
}
function drawStar(x, y, r, rot, fill, edge) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 ? r * 0.48 : r, a = i / 10 * 6.283 - Math.PI / 2;
    if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
    else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
  }
  ctx.closePath();
  ctx.fillStyle = fill; ctx.fill();
  ctx.lineWidth = 2.5; ctx.strokeStyle = edge; ctx.stroke();
  ctx.restore();
}
function drawCrate(c, tNow) {
  const bob = Math.sin(tNow * 3.2 + c.spin) * 5;
  ctx.save(); ctx.translate(c.x, c.y + bob);
  const g = ctx.createRadialGradient(0, 0, 4, 0, 0, 52);
  g.addColorStop(0, 'rgba(76,201,240,0.55)'); g.addColorStop(1, 'rgba(76,201,240,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 52, 0, 6.283); ctx.fill();
  ctx.rotate(Math.sin(c.spin) * 0.22);
  const grad = ctx.createLinearGradient(-24, -24, 24, 24);
  grad.addColorStop(0, '#90e0ff'); grad.addColorStop(0.5, '#4361ee'); grad.addColorStop(1, '#7209b7');
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  rr(-23, -14, 48, 48, 10); ctx.fill();
  ctx.fillStyle = grad; rr(-24, -24, 48, 48, 10); ctx.fill();
  ctx.lineWidth = 3.5; ctx.strokeStyle = '#ffffff'; rr(-24, -24, 48, 48, 10); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(-24, 0); ctx.lineTo(24, 0); ctx.moveTo(0, -24); ctx.lineTo(0, 24); ctx.stroke();
  ctx.font = '900 32px "Trebuchet MS", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffd60a'; ctx.strokeStyle = 'rgba(60,30,0,0.8)'; ctx.lineWidth = 4;
  ctx.strokeText('?', 0, 2); ctx.fillText('?', 0, 2);
  ctx.restore();
  ctx.font = '900 13px "Trebuchet MS", sans-serif'; ctx.textAlign = 'center';
  ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(10,14,36,0.8)';
  ctx.strokeText('ITEM', c.x, c.y + 44 + bob);
  ctx.fillStyle = '#aee9ff'; ctx.fillText('ITEM', c.x, c.y + 44 + bob);
}
function drawStartLine(tNow) {
  const c = ptAt(0, 0);
  ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(Math.atan2(c.ty, c.tx));
  const sq = 16.3;
  for (let row = 0; row < 3; row++) for (let col = 0; col < 12; col++) {
    ctx.fillStyle = (row + col) % 2 ? '#14141c' : '#ffffff';
    ctx.fillRect(-24 + row * sq, -ROAD_W / 2 + col * sq, sq, sq);
  }
  ctx.restore();
  // gantry: two posts + banner across the line
  const a = ptAt(0, -ROAD_W / 2 - 26), b = ptAt(0, ROAD_W / 2 + 26);
  ctx.strokeStyle = '#264653'; ctx.lineWidth = 13; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  for (const e of [a, b]) {
    ctx.fillStyle = '#e63946'; ctx.beginPath(); ctx.arc(e.x, e.y, 15, 0, 6.283); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(e.x, e.y, 8, 0, 6.283); ctx.fill();
  }
  ctx.save();
  ctx.translate(c.x, c.y);
  ctx.rotate(Math.atan2(c.ty, c.tx) + Math.PI / 2);
  ctx.font = '900 27px "Trebuchet MS", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineWidth = 7; ctx.strokeStyle = 'rgba(16,20,48,0.92)';
  const label = '🏁 FINISH 🏁';
  ctx.strokeText(label, 0, 0);
  ctx.fillStyle = '#ffd166'; ctx.fillText(label, 0, 0);
  ctx.restore();
}
function drawGrandstand(tNow) {
  const base = ptAt(NPT - 40, -ROAD_W / 2 - 196);
  ctx.save(); ctx.translate(base.x, base.y); ctx.rotate(Math.atan2(base.ty, base.tx));
  ctx.fillStyle = 'rgba(0,0,0,0.22)'; rr(-168, -52, 348, 118, 14); ctx.fill();
  ctx.fillStyle = '#f1fa8c'; rr(-176, -64, 348, 118, 14); ctx.fill();
  ctx.fillStyle = '#e63946'; rr(-176, -64, 348, 30, 14); ctx.fill();
  ctx.font = '900 21px "Trebuchet MS", sans-serif'; ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff'; ctx.fillText('★ SOLARIS GRANDSTAND ★', 0, -42);
  const crowd = mulberry32(99);
  for (let row = 0; row < 4; row++) for (let i = 0; i < 34; i++) {
    ctx.fillStyle = ['#ef476f', '#118ab2', '#ffd166', '#06d6a0', '#c77dff', '#ffffff'][Math.floor(crowd() * 6)];
    const bobY = Math.sin(tNow * 5 + i * 1.7 + row) * 2.2;
    ctx.beginPath(); ctx.arc(-160 + i * 9.6, -16 + row * 17 + bobY, 4.6, 0, 6.283); ctx.fill();
  }
  ctx.restore();
}
function drawLighthouse(tNow) {
  const p = ptAt(Math.floor(NPT * 0.55), -ROAD_W / 2 - 210);
  ctx.save(); ctx.translate(p.x, p.y);
  ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.beginPath(); ctx.ellipse(8, 44, 44, 18, 0, 0, 6.283); ctx.fill();
  for (let i = 0; i < 5; i++) {
    ctx.fillStyle = i % 2 ? '#ffffff' : '#e63946';
    const wTop = 17 - i * 1.6, wBot = 19 - i * 1.6, y = 42 - i * 19;
    ctx.beginPath(); ctx.moveTo(-wBot, y); ctx.lineTo(wBot, y); ctx.lineTo(wTop, y - 19); ctx.lineTo(-wTop, y - 19); ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = '#264653'; rr(-13, -72, 26, 20, 4); ctx.fill();
  const beam = ctx.createRadialGradient(0, -62, 2, 0, -62, 60);
  beam.addColorStop(0, 'rgba(255,240,180,0.95)'); beam.addColorStop(1, 'rgba(255,240,180,0)');
  ctx.fillStyle = beam; ctx.beginPath(); ctx.arc(0, -62, 60, 0, 6.283); ctx.fill();
  ctx.fillStyle = '#ffe66d'; ctx.beginPath(); ctx.arc(0, -62, 8, 0, 6.283); ctx.fill();
  ctx.restore();
}
function drawTree(tr, tNow) {
  const sway = Math.sin(tNow * 1.6 + tr.x * 0.01) * 2;
  ctx.save(); ctx.translate(tr.x, tr.y); ctx.scale(tr.s, tr.s);
  ctx.fillStyle = 'rgba(0,0,0,0.20)';
  ctx.beginPath(); ctx.ellipse(10, 12, 30, 15, 0.4, 0, 6.283); ctx.fill();
  ctx.strokeStyle = '#7f5539'; ctx.lineWidth = 7; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, 10); ctx.quadraticCurveTo(sway, -8, sway * 1.6, -24); ctx.stroke();
  const greens = tr.hue < 0.5 ? ['#1b7a43', '#2a9d5c', '#57cc7a'] : ['#0f766e', '#14b8a6', '#5eead4'];
  const blobs = [[0, -38, 27], [-19, -26, 20], [19, -27, 21], [-8, -50, 19], [11, -49, 18]];
  blobs.forEach(([x, y, r], i) => {
    ctx.fillStyle = greens[i % 3];
    ctx.beginPath(); ctx.arc(x + sway, y, r, 0, 6.283); ctx.fill();
  });
  ctx.fillStyle = 'rgba(255,209,102,0.9)';
  for (let i = 0; i < 4; i++) {
    ctx.beginPath(); ctx.arc(Math.sin(tr.x + i * 2.4) * 18 + sway, -36 + Math.cos(tr.y + i * 1.9) * 15, 3.4, 0, 6.283); ctx.fill();
  }
  ctx.restore();
}
function drawBoat(b, tNow) {
  ctx.save(); ctx.translate(b.x, b.y + Math.sin(tNow * 1.3 + b.x) * 5); ctx.rotate(b.a);
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath(); ctx.ellipse(0, 14, 52, 13, 0, 0, 6.283); ctx.fill();
  ctx.fillStyle = b.c;
  ctx.beginPath(); ctx.moveTo(-46, 0); ctx.lineTo(46, 0); ctx.lineTo(30, 17); ctx.lineTo(-30, 17); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.moveTo(2, -4); ctx.lineTo(2, -52); ctx.lineTo(34, -4); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#ffd166';
  ctx.beginPath(); ctx.moveTo(-3, -4); ctx.lineTo(-3, -42); ctx.lineTo(-26, -4); ctx.closePath(); ctx.fill();
  ctx.restore();
}

function drawKart(k, tNow) {
  ctx.save(); ctx.translate(k.x, k.y);
  // shadow + status rings under the kart
  ctx.fillStyle = 'rgba(0,0,0,0.30)';
  ctx.beginPath(); ctx.ellipse(4, 9, 30, 17, k.a, 0, 6.283); ctx.fill();
  if (k.shieldT > 0) {
    ctx.strokeStyle = 'rgba(142,202,230,0.9)'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(0, 0, 40 + Math.sin(tNow * 6) * 3, 0, 6.283); ctx.stroke();
    ctx.fillStyle = 'rgba(142,202,230,0.16)';
    ctx.beginPath(); ctx.arc(0, 0, 40, 0, 6.283); ctx.fill();
  }
  if (k.magnetT > 0) {
    ctx.strokeStyle = 'rgba(199,125,255,0.55)'; ctx.lineWidth = 3; ctx.setLineDash([9, 8]);
    ctx.beginPath(); ctx.arc(0, 0, 56 + Math.sin(tNow * 4) * 6, tNow * 2, tNow * 2 + 6.283); ctx.stroke();
    ctx.setLineDash([]);
  }
  if (k.isPlayer) {   // unmissable player marker
    const bob = Math.sin(tNow * 5) * 3;
    ctx.fillStyle = '#ffd60a'; ctx.strokeStyle = 'rgba(90,50,0,0.9)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, -46 + bob); ctx.lineTo(-11, -64 + bob); ctx.lineTo(11, -64 + bob); ctx.closePath();
    ctx.fill(); ctx.stroke();
  }
  ctx.rotate(k.a);
  const lean = clamp(k.driftDir * 0.16, -0.16, 0.16);
  ctx.rotate(lean);
  // wheels
  ctx.fillStyle = '#17171f';
  for (const [wx, wy] of [[15, -17], [15, 17], [-16, -18], [-16, 18]]) {
    rr(wx - 8, wy - 5.5, 16, 11, 4); ctx.fill();
    ctx.fillStyle = '#e9ecef';
    ctx.beginPath(); ctx.arc(wx, wy, 3.2, 0, 6.283); ctx.fill();
    ctx.fillStyle = '#17171f';
  }
  // rear wing
  ctx.fillStyle = k.trim; rr(-27, -21, 9, 42, 4); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 2; rr(-27, -21, 9, 42, 4); ctx.stroke();
  // body shell with a glossy gradient
  const grad = ctx.createLinearGradient(0, -19, 0, 19);
  grad.addColorStop(0, '#ffffff'); grad.addColorStop(0.22, k.body); grad.addColorStop(1, k.body);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(30, 0);
  ctx.quadraticCurveTo(28, -15, 10, -17);
  ctx.lineTo(-18, -16);
  ctx.quadraticCurveTo(-27, -10, -27, 0);
  ctx.quadraticCurveTo(-27, 10, -18, 16);
  ctx.lineTo(10, 17);
  ctx.quadraticCurveTo(28, 15, 30, 0);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.4)'; ctx.lineWidth = 2.4; ctx.stroke();
  // nose stripe + number roundel
  ctx.fillStyle = k.trim;
  ctx.beginPath(); ctx.moveTo(30, 0); ctx.quadraticCurveTo(20, -7, 8, -6); ctx.lineTo(8, 6); ctx.quadraticCurveTo(20, 7, 30, 0); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(17, 0, 8.5, 0, 6.283); ctx.fill();
  ctx.fillStyle = '#14141c'; ctx.font = '900 12px "Trebuchet MS", sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(String(k.i + 1), 17, 0.5);
  // seat, driver suit, helmet with visor
  ctx.fillStyle = '#22223b'; rr(-17, -11, 20, 22, 7); ctx.fill();
  ctx.fillStyle = k.body; ctx.beginPath(); ctx.arc(-6, 0, 10.5, 0, 6.283); ctx.fill();
  ctx.fillStyle = k.helmet; ctx.beginPath(); ctx.arc(-3, 0, 9.5, 0, 6.283); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(-3, 0, 9.5, 0, 6.283); ctx.stroke();
  ctx.fillStyle = '#12355b';
  ctx.beginPath(); ctx.ellipse(2.5, 0, 5.5, 7.5, 0, 0, 6.283); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.beginPath(); ctx.ellipse(4, -3, 2.4, 3.4, 0.5, 0, 6.283); ctx.fill();
  // exhaust flames on boost
  if (k.boostT > 0) {
    const fl = 16 + Math.sin(tNow * 42 + k.i) * 7;
    const fg = ctx.createLinearGradient(-26, 0, -26 - fl - 16, 0);
    fg.addColorStop(0, '#fff3b0'); fg.addColorStop(0.45, '#ff8500'); fg.addColorStop(1, 'rgba(230,57,70,0)');
    ctx.fillStyle = fg;
    for (const oy of [-8, 8]) {
      ctx.beginPath(); ctx.moveTo(-25, oy - 5); ctx.lineTo(-25 - fl - 16, oy); ctx.lineTo(-25, oy + 5); ctx.closePath(); ctx.fill();
    }
  }
  if (k.spinT > 0) {
    ctx.rotate(-k.a);
    ctx.font = '22px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('💫', 0, -30);
  }
  ctx.restore();
  // name plate
  ctx.font = '900 14px "Trebuchet MS", sans-serif'; ctx.textAlign = 'center';
  ctx.lineWidth = 4.5; ctx.strokeStyle = 'rgba(10,14,36,0.85)';
  const label = (k.isPlayer ? '▼ YOU · P' : k.name + ' · P') + k.pos;
  ctx.strokeText(label, k.x, k.y + 42);
  ctx.fillStyle = k.isPlayer ? '#ffd60a' : '#ffffff';
  ctx.fillText(label, k.x, k.y + 42);
}

/* ---------- HUD ---------- */
function panel(x, y, w, h, alpha = 0.78) {
  ctx.fillStyle = `rgba(10,16,40,${alpha})`;
  rr(x, y, w, h, 16); ctx.fill();
  ctx.strokeStyle = 'rgba(255,209,102,0.75)'; ctx.lineWidth = 2.4; rr(x, y, w, h, 16); ctx.stroke();
}
function drawHUD(tNow) {
  const p = karts[0];
  ctx.textBaseline = 'alphabetic';
  // LAP + POS, top-left, big enough to read at thumbnail size
  panel(18, 16, 300, 104);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffd166'; ctx.font = '900 19px "Trebuchet MS", sans-serif';
  ctx.fillText('🏁 LAP', 36, 48);
  ctx.fillStyle = '#ffffff'; ctx.font = '900 52px "Trebuchet MS", sans-serif';
  ctx.fillText(Math.min(p.lap, TOTAL_LAPS) + ' / ' + TOTAL_LAPS, 34, 104);
  ctx.fillStyle = '#ffd166'; ctx.font = '900 19px "Trebuchet MS", sans-serif';
  ctx.fillText('POSITION', 196, 48);
  ctx.fillStyle = p.pos === 1 ? '#7bf1a8' : '#ffffff';
  ctx.font = '900 52px "Trebuchet MS", sans-serif';
  ctx.fillText(p.pos + ordinal(p.pos), 194, 104);
  // race clock, top-centre
  panel(W / 2 - 118, 16, 236, 66);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd166'; ctx.font = '900 16px "Trebuchet MS", sans-serif';
  ctx.fillText('⏱ RACE TIME', W / 2, 40);
  ctx.fillStyle = '#ffffff'; ctx.font = '900 34px "Trebuchet MS", sans-serif';
  ctx.fillText(fmtTime(raceTime), W / 2, 74);
  // live leaderboard, top-right
  const order = updatePositions();
  panel(W - 238, 16, 220, 34 + order.length * 27);
  ctx.textAlign = 'left'; ctx.fillStyle = '#ffd166';
  ctx.font = '900 16px "Trebuchet MS", sans-serif';
  ctx.fillText('🏆 STANDINGS', W - 218, 42);
  order.forEach((k, i) => {
    const y = 70 + i * 27;
    if (k.isPlayer) { ctx.fillStyle = 'rgba(255,214,10,0.22)'; rr(W - 228, y - 19, 200, 25, 8); ctx.fill(); }
    ctx.fillStyle = k.body; ctx.beginPath(); ctx.arc(W - 206, y - 6, 8, 0, 6.283); ctx.fill();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = k.isPlayer ? '#ffd60a' : '#ffffff';
    ctx.font = '900 17px "Trebuchet MS", sans-serif';
    ctx.fillText((i + 1) + '  ' + k.name, W - 190, y);
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.font = '800 14px "Trebuchet MS", sans-serif';
    ctx.fillText(k.finished ? '🏁' : 'L' + Math.min(k.lap, TOTAL_LAPS), W - 40, y);
    ctx.textAlign = 'left';
  });
  // minimap, bottom-left
  const mx = 18, my = H - 218, mw = 252, mh = 200;
  panel(mx, my, mw, mh, 0.72);
  ctx.fillStyle = '#ffd166'; ctx.font = '900 14px "Trebuchet MS", sans-serif'; ctx.textAlign = 'left';
  ctx.fillText('🗺 SOLARIS HARBOR', mx + 14, my + 24);
  const sx = (x) => mx + mw / 2 + x * 0.080, sy = (y) => my + mh / 2 + 20 + y * 0.080;
  ctx.beginPath();
  for (let i = 0; i <= NPT; i += 6) {
    const q = PTS[i % NPT];
    if (i === 0) ctx.moveTo(sx(q.x), sy(q.y)); else ctx.lineTo(sx(q.x), sy(q.y));
  }
  ctx.closePath();
  ctx.lineWidth = 13; ctx.strokeStyle = '#e9c46a'; ctx.stroke();
  ctx.lineWidth = 8; ctx.strokeStyle = '#464a68'; ctx.stroke();
  const s0 = PTS[0];
  ctx.fillStyle = '#ffffff'; ctx.fillRect(sx(s0.x) - 5, sy(s0.y) - 5, 10, 10);
  ctx.fillStyle = '#14141c'; ctx.fillRect(sx(s0.x), sy(s0.y) - 5, 5, 5); ctx.fillRect(sx(s0.x) - 5, sy(s0.y), 5, 5);
  for (const k of karts) {
    ctx.fillStyle = k.body;
    ctx.beginPath(); ctx.arc(sx(k.x), sy(k.y), k.isPlayer ? 7.5 : 5.5, 0, 6.283); ctx.fill();
    ctx.strokeStyle = k.isPlayer ? '#ffd60a' : '#ffffff'; ctx.lineWidth = k.isPlayer ? 3 : 1.8; ctx.stroke();
  }
  // item slot + speed, bottom-right
  panel(W - 322, H - 138, 304, 120);
  ctx.fillStyle = '#ffd166'; ctx.font = '900 15px "Trebuchet MS", sans-serif'; ctx.textAlign = 'left';
  ctx.fillText('📦 ITEM  [SPACE]', W - 302, H - 108);
  const kmh = Math.round(Math.abs(p.speed) * 0.42);
  ctx.textAlign = 'right';
  ctx.fillStyle = p.boostT > 0 ? '#4cc9f0' : '#ffffff';
  ctx.font = '900 27px "Trebuchet MS", sans-serif';
  ctx.fillText(kmh + ' km/h', W - 36, H - 106);
  ctx.textAlign = 'left';
  const slotPulse = p.item ? 1 + Math.sin(tNow * 6) * 0.04 : 1;
  ctx.save(); ctx.translate(W - 262, H - 62); ctx.scale(slotPulse, slotPulse);
  ctx.fillStyle = p.item ? 'rgba(67,97,238,0.9)' : 'rgba(255,255,255,0.10)';
  rr(-34, -34, 68, 68, 14); ctx.fill();
  ctx.strokeStyle = p.item ? '#ffd60a' : 'rgba(255,255,255,0.4)'; ctx.lineWidth = 3.4; rr(-34, -34, 68, 68, 14); ctx.stroke();
  ctx.font = '40px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(p.item ? ITEMS[p.item].icon : '·', 0, 3);
  ctx.restore();
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#ffffff'; ctx.font = '900 18px "Trebuchet MS", sans-serif'; ctx.textAlign = 'left';
  ctx.fillText(p.item ? ITEMS[p.item].label : 'Grab a crate!', W - 214, H - 84);
  ctx.fillStyle = '#ffd60a'; ctx.font = '900 17px "Trebuchet MS", sans-serif';
  ctx.fillText('★ ' + p.coins + ' stars collected', W - 214, H - 52);
  if (p.drift > 0.1) {
    ctx.fillStyle = 'rgba(255,255,255,0.25)'; rr(W - 214, H - 32, 178, 10, 5); ctx.fill();
    ctx.fillStyle = p.drift > 1.05 ? '#4cc9f0' : '#ffd166';
    rr(W - 214, H - 32, 178 * clamp(p.drift / 1.3, 0, 1), 10, 5); ctx.fill();
  }
  // centre banner (lap calls, final lap)
  if (bannerT > 0 && state === 'race') {
    ctx.globalAlpha = clamp(bannerT, 0, 1);
    ctx.textAlign = 'center';
    ctx.font = 'italic 900 64px "Trebuchet MS", sans-serif';
    ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(16,20,48,0.9)';
    ctx.strokeText(banner, W / 2, 196);
    ctx.fillStyle = '#ffd60a'; ctx.fillText(banner, W / 2, 196);
    ctx.globalAlpha = 1;
  }
  if (state === 'countdown') {
    const n = Math.ceil(countdown);
    ctx.textAlign = 'center';
    ctx.font = 'italic 900 104px "Trebuchet MS", sans-serif';
    ctx.lineWidth = 14; ctx.strokeStyle = 'rgba(16,20,48,0.92)';
    const label = countdown <= 0.55 ? 'GO!' : String(n);
    ctx.strokeText(label, W / 2, 212);
    ctx.fillStyle = countdown <= 0.55 ? '#7bf1a8' : '#ffd60a';
    ctx.fillText(label, W / 2, 212);
    ctx.font = '900 25px "Trebuchet MS", sans-serif';
    ctx.lineWidth = 6; ctx.strokeText('🏁 8 KARTS · 3 LAPS · FIRST ACROSS THE LINE WINS 🏁', W / 2, 252);
    ctx.fillStyle = '#ffffff';
    ctx.fillText('🏁 8 KARTS · 3 LAPS · FIRST ACROSS THE LINE WINS 🏁', W / 2, 252);
  }
  if (p.offroad && state === 'race' && p.speed > 60) {
    ctx.textAlign = 'center'; ctx.font = '900 20px "Trebuchet MS", sans-serif';
    ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(16,20,48,0.85)';
    ctx.strokeText('🌿 OFF-ROAD — SLOW!', W / 2, H - 34);
    ctx.fillStyle = '#ffb703'; ctx.fillText('🌿 OFF-ROAD — SLOW!', W / 2, H - 34);
  }
}

/* ---------- flow ---------- */
const $ = (id) => document.getElementById(id);
function show(id) {
  for (const o of ['menu', 'how', 'pause', 'finish']) $(o).classList.toggle('hidden', o !== id);
  if (!id) for (const o of ['menu', 'how', 'pause', 'finish']) $(o).classList.add('hidden');
}
function startRace(seed = (Math.random() * 1e9) | 0) {
  audioInit();
  resetRace(seed);
  state = 'countdown';
  countdown = 3.55; lastCount = 4;
  show(null);
}
function toMenu() {
  resetRace(SEED);
  state = 'menu';
  // menu backdrop: slow orbit over the start grid
  cam.x = karts[0].x; cam.y = karts[0].y; cam.zoom = 0.72;
  show('menu');
}
$('btn-start').onclick = () => startRace();
$('btn-how').onclick = () => { audioInit(); show('how'); };
$('btn-how-back').onclick = () => show('menu');
$('btn-how-start').onclick = () => startRace();
$('btn-resume').onclick = () => { state = 'race'; show(null); };
$('btn-restart2').onclick = () => startRace();
$('btn-again').onclick = () => startRace();

addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  keys[e.code] = true;
  audioInit();
  if (e.code === 'Space' && state === 'race') useItem(karts[0]);
  if (e.code === 'Enter' && (state === 'menu' || state === 'finished')) startRace();
  if (e.code === 'KeyP') {
    if (state === 'race') { state = 'paused'; show('pause'); }
    else if (state === 'paused') { state = 'race'; show(null); }
  }
  if (e.code === 'KeyR' && state !== 'menu') startRace();
  if (e.code === 'KeyM') toMenu();
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
cv.addEventListener('pointerdown', (e) => {
  audioInit();
  const r = cv.getBoundingClientRect();
  const fx = (e.clientX - r.left) / r.width;
  mouseDown = true;
  mouseSteer = fx < 0.42 ? -1 : fx > 0.58 ? 1 : 0;
  if (state === 'race' && mouseSteer === 0) useItem(karts[0]);
});
addEventListener('pointerup', () => { mouseDown = false; mouseSteer = 0; });

/* ---------- staged states for screenshots (?shot=grid|race|item|finish) ----------
   Each one really simulates the race with an autopilot player, then freezes on a
   frame that shows the checklist: track, grid, item pickup, lap counter, finish. */
function simulate(seconds, autopilot = true) {
  const dt = 1 / 60;
  for (let t = 0; t < seconds; t += dt) stepRace(dt, autopilot);
}
function setupShot(mode) {
  resetRace(SEED);
  show(null);
  if (mode === 'grid') {
    state = 'countdown'; countdown = 2.6;
    cam.x = karts[0].x + 60; cam.y = karts[0].y - 30; cam.zoom = 0.86;
  } else if (mode === 'race') {
    // scan the deterministic sim for the most alive frame — lap 2, rivals in shot,
    // an item-crate row coming up — then re-simulate to exactly that moment
    state = 'race';
    let bestT = 26, bestScore = -1;
    for (let t = 0; t < 52; t += 0.25) {
      simulate(0.25);
      const p = karts[0];
      if (p.lap < 2 || p.finished) continue;
      const frac = (((p.prog % NPT) + NPT) % NPT) / NPT;
      const nearCrates = CRATE_ROWS.some((f) => { let d = f - frac; if (d < -0.5) d += 1; return d > 0.01 && d < 0.09; });
      const rivalsNear = karts.filter((k) => !k.isPlayer && Math.hypot(k.x - p.x, k.y - p.y) < 620).length;
      const score = rivalsNear * 3 + (nearCrates ? 4 : 0) + (p.item ? 1 : 0) + (p.pos <= 3 ? 1 : 0);
      if (score > bestScore) { bestScore = score; bestT = raceTime; }
    }
    resetRace(SEED); state = 'race'; show(null);
    simulate(bestT);
    const p = karts[0];
    if (!p.item) p.item = 'rocket';     // held item, ready in the slot
    banner = 'LAP ' + Math.min(p.lap, TOTAL_LAPS) + ' / ' + TOTAL_LAPS;
    bannerT = 2;
    cam.x = p.x; cam.y = p.y; cam.zoom = 0.88;
  } else if (mode === 'item') {
    // scan for a clean, fast approach to a crate row with rivals around, then
    // re-simulate to that moment and fire a rocket with the crates in frame
    state = 'race';
    let bestT = 12, bestScore = -1;
    for (let t = 0; t < 34; t += 0.2) {
      simulate(0.2);
      const p = karts[0];
      if (p.finished || p.offroad || p.speed < 240 || p.spinT > 0) continue;
      const frac = (((p.prog % NPT) + NPT) % NPT) / NPT;
      const crateGap = Math.min(...CRATE_ROWS.map((f) => { let d = f - frac; if (d < -0.5) d += 1; return d; }));
      if (crateGap < 0.015 || crateGap > 0.075) continue;
      const rivalsNear = karts.filter((k) => !k.isPlayer && Math.hypot(k.x - p.x, k.y - p.y) < 560).length;
      const score = rivalsNear * 3 + (p.pos <= 4 ? 2 : 0) - Math.abs(crateGap - 0.045) * 40;
      if (score > bestScore) { bestScore = score; bestT = raceTime; }
    }
    resetRace(SEED); state = 'race'; show(null);
    simulate(bestT);
    const p = karts[0];
    p.item = 'rocket';
    useItem(p);                          // rocket away, crates ahead in frame
    simulate(0.45);
    if (!p.item) p.item = 'shield';
    floater(p.x, p.y - 62, '📦 ITEM CRATES AHEAD!', '#aee9ff');
    cam.x = p.x; cam.y = p.y; cam.zoom = 0.88;
  } else if (mode === 'finish') {
    // the checklist frame: crossing the line FIRST. Scan nearby seeds of the real
    // simulation for a race the autopilot hero wins, and freeze just after it.
    let p = karts[0];
    for (let s = 0; s < 16; s++) {
      resetRace(SEED + s); state = 'race'; show(null);
      let guard = 0;
      while (!karts[0].finished && guard++ < 60 * 110) stepRace(1 / 60, true);
      p = karts[0];
      if (p.finished && p.pos === 1) break;
    }
    simulate(0.8);                       // confetti + victory cruise beside the podium
    cam.x = p.x + 300; cam.y = p.y; cam.zoom = 0.88;   // hero + finish line left of panel
  } else {
    toMenu();
    simulate(0.01);
    state = 'menu';
  }
  updatePositions();
}

/* ---------- main loop ---------- */
let lastT = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.05, (now - lastT) / 1000);
  lastT = now;
  const tNow = now / 1000;
  if (SHOT) { drawWorld(tNow); if (state !== 'menu') drawHUD(tNow); return; }
  if (state === 'countdown') {
    countdown -= dt;
    const n = Math.ceil(countdown);
    if (n !== lastCount && n >= 1) { lastCount = n; sfx.count(false); }
    if (countdown <= 0.55 && lastCount !== 0) { lastCount = 0; sfx.count(true); }
    if (countdown <= 0) { state = 'race'; banner = 'GO! 🏁'; bannerT = 1.1; }
    // karts rev on the grid
    for (const k of karts) if (rng() < 0.3) puff(k.x - Math.cos(k.a) * 26, k.y - Math.sin(k.a) * 26, 1, '#e9ecef', 26, 0.5, 5);
    for (const pt of particles) { pt.t += dt; pt.x += pt.vx * dt; pt.y += pt.vy * dt; }
    particles = particles.filter((pt) => pt.t < pt.life);
  } else if (state === 'race' || state === 'finished') {
    // fixed-step physics for stable handling at any refresh rate
    let acc = dt;
    while (acc > 0) { const h = Math.min(acc, 1 / 60); stepRace(h, false); acc -= h; }
  } else if (state === 'menu') {
    cam.x = karts[0].x + Math.sin(tNow * 0.11) * 260;
    cam.y = karts[0].y + Math.cos(tNow * 0.09) * 180;
    cam.zoom = 0.74;
  }
  if (AC && engineGain) {
    const p = karts[0];
    const target = (state === 'race' || state === 'countdown') ? 0.016 + Math.abs(p.speed) / 512 * 0.03 : 0;
    engineGain.gain.setTargetAtTime(target, AC.currentTime, 0.09);
    engineOsc.frequency.setTargetAtTime(55 + Math.abs(p.speed) * 0.42 + (p.boostT > 0 ? 38 : 0), AC.currentTime, 0.06);
  }
  drawWorld(tNow);
  if (state !== 'menu') drawHUD(tNow);
}

/* ---------- test hooks (used by the headless playtest; harmless in play) ---------- */
window.__kart = {
  get state() { return state; },
  get karts() { return karts; },
  get raceTime() { return raceTime; },
  trackLen: TRACK_LEN, npt: NPT,
  start: (seed) => { resetRace(seed); state = 'race'; show(null); },
  step: (seconds, autopilot = true) => simulate(seconds, autopilot),
  useItem: () => useItem(karts[0]),
  give: (item) => { karts[0].item = item; },
  snapshot: () => karts.map((k) => ({
    name: k.name, pos: k.pos, lap: k.lap, prog: Math.round(k.prog),
    x: Math.round(k.x), y: Math.round(k.y), item: k.item, coins: k.coins,
    finished: k.finished, speed: Math.round(k.speed),
  })),
  crates: () => crates.map((c) => ({ frac: c.frac, taken: c.taken > 0 })),
  // steering hint for scripted playtests: -1/0/1 toward a point ahead on the line
  steerHint: () => {
    const k = karts[0], t = ptAt(k.idx + 16, 0);
    const diff = angDiff(Math.atan2(t.y - k.y, t.x - k.x), k.a);
    return diff < -0.06 ? -1 : diff > 0.06 ? 1 : 0;
  },
};

if (SHOT) setupShot(SHOT);
else toMenu();
requestAnimationFrame(frame);
