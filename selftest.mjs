// Headless logic selftest: stubs the DOM/canvas, loads the real game script,
// and drives full simulated races. Run: node selftest.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const noop = () => {};
const ctxStub = new Proxy({}, {
  get: (t, k) => (k === 'createLinearGradient' || k === 'createRadialGradient'
    ? () => ({ addColorStop: noop }) : noop),
  set: () => true,
});
function el() {
  return {
    getContext: () => ctxStub, classList: { add: noop, remove: noop, toggle: noop },
    style: {}, innerHTML: '', textContent: '', onclick: null,
    addEventListener: noop, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }),
  };
}
const elements = {};
const sandbox = {
  console, performance, URLSearchParams, Math, JSON,
  location: { search: '?seed=7' },
  document: { getElementById: (id) => (elements[id] ??= el()) },
  addEventListener: noop,
  requestAnimationFrame: noop,
};
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(readFileSync(new URL('./game/src/game.js', import.meta.url), 'utf8'), sandbox);
const K = sandbox.__kart;
let fails = 0;
const check = (name, ok, extra = '') => {
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (extra ? ' — ' + extra : ''));
  if (!ok) fails++;
};

check('track built', K.npt >= 600 && K.trackLen > 5000, `samples=${K.npt} len=${Math.round(K.trackLen)}px`);
check('12 item crates in 4 rows', K.crates().length === 12);

// determinism: same seed, same race, bit-for-bit positions
K.start(42); K.step(20);
const runA = JSON.stringify(K.snapshot());
K.start(42); K.step(20);
check('deterministic seed 42 @20s', JSON.stringify(K.snapshot()) === runA);
K.start(43); K.step(20);
check('different seed diverges', JSON.stringify(K.snapshot()) !== runA);

// full race: laps advance, someone finishes, order is complete
K.start(7);
let sawLap2 = false, sawItem = false, guard = 0;
while (!K.karts[0].finished && guard++ < 40) {
  K.step(3);
  if (K.karts[0].lap >= 2) sawLap2 = true;
  if (K.karts.some((k) => k.item || k.coins > 0)) sawItem = true;
}
const snap = K.snapshot();
check('player reaches lap 2+', sawLap2);
check('items/stars get picked up', sawItem, 'coins=' + snap.map((s) => s.coins).join(','));
check('player finishes 3 laps', K.karts[0].finished, `t=${K.raceTime.toFixed(1)}s pos=${snap[0].pos}`);
check('positions 1..8 unique', new Set(snap.map((s) => s.pos)).size === 8,
  snap.map((s) => `${s.name}:P${s.pos}/L${s.lap}`).join(' '));
check('race duration sane (45-120s)', K.raceTime > 45 && K.raceTime < 120, K.raceTime.toFixed(1) + 's');

// every item type can be fired without error
for (const item of ['rocket', 'star', 'shield', 'magnet', 'oil', 'boost']) {
  K.start(11); K.step(6); K.give(item); K.useItem(); K.step(2);
  check('item fires: ' + item, true);
}
// rocket actually spins a rival over a few tries
let spun = false;
for (let seed = 1; seed <= 8 && !spun; seed++) {
  K.start(seed); K.step(8); K.give('rocket'); K.useItem();
  for (let t = 0; t < 30 && !spun; t++) { K.step(0.1); if (K.karts.some((k) => !k.isPlayer && k.spinT > 0)) spun = true; }
}
check('rocket can spin a rival', spun);

console.log(fails === 0 ? 'ALL PASS' : fails + ' FAILURES');
process.exit(fails ? 1 : 0);
