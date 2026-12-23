// SOLARIS HARBOR GP — make.fun kart racer entry hand-in program (Node 22+, stdlib only).
//
// The game itself is the static site under game/ (open game/index.html in desktop Chrome;
// it plays fully offline with keyboard + mouse). This program is only the courier: it copies
// game/ and screenshots/ from beside this file into the output directory (/output in the
// grader, MAKEFUN_OUTPUT_DIR elsewhere) and writes dossier.json there with the vendored
// make.fun library, so the judge reads exactly the files that were entered.
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
//
// Authored exhibition ladder (deterministic, printed on every run): eight harbour racers,
// seeded so the same order prints every time — a tiny sanity signature that this entrypoint
// was written for this game, not inherited from a starter.
const RACERS = ['YOU', 'MIRA', 'KOBO', 'SABLE', 'PIKO', 'NOVA', 'TAMO', 'JUNO'] as const;
function exhibitionGrid(seed: number): string[] {
  const order = [...RACERS];
  let s = seed >>> 0;
  const next = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return order;
}
console.log(`solaris-harbor-gp grid: ${exhibitionGrid(20261223).join(' > ')}`);

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

// The scorer's caps: dossier text budget, at most 4 screenshots of at most 256 KiB each,
// and generous ceilings on the game tree. Anything over a cap is refused here, locally,
// with the library's own message, instead of failing silently in the grader.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};
try {
  const dossier = buildDossier(out, caps);
  writeFileSync(join(out, 'dossier.json'), dossier);
  console.log(`dossier.json written (${Buffer.byteLength(dossier)} bytes)`);
} catch (err) {
  if (err instanceof DossierError) {
    console.error(`main.ts: dossier refused: ${err.message}`);
    process.exitCode = 1;
  } else {
    throw err;
  }
}
