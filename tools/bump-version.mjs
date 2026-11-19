#!/usr/bin/env node
// Bump the app version in all four synced places at once:
//   pwa/version.js   — window.APP_VERSION (the bundled build's own version)
//   pwa/version.json — server truth, fetched no-store on every load
//   pwa/index.html   — ?v= cache-busters on the css/script tags
//   pwa/sw.js        — CACHE_NAME (so clients re-install the service worker)
//
// Usage:
//   node tools/bump-version.mjs            # patch bump: 1.0.0 -> 1.0.1
//   node tools/bump-version.mjs 2.0.0      # explicit next version
//
// Then commit the four files and push; the GitHub Pages deploy does the rest.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = f => readFileSync(join(root, f), 'utf8');
const write = (f, s) => writeFileSync(join(root, f), s);

const current = read('pwa/version.js').match(/APP_VERSION\s*=\s*'([^']+)'/)?.[1];
if (!current) {
  console.error('ERROR: could not find APP_VERSION in pwa/version.js');
  process.exit(1);
}

const bumpPatch = v => {
  const p = v.split('.').map(Number);
  while (p.length < 3) p.push(0);
  p[p.length - 1] += 1;
  return p.join('.');
};

const next = process.argv[2] || bumpPatch(current);
if (!/^\d+\.\d+\.\d+$/.test(next)) {
  console.error('ERROR: expected an X.Y.Z version, got:', next);
  process.exit(1);
}
if (next === current) {
  console.error('ERROR: new version equals current version', next);
  process.exit(1);
}

console.log(`bumping ${current} -> ${next}`);

// pwa/version.js — the bundled truth
write('pwa/version.js', read('pwa/version.js').replace(`APP_VERSION = '${current}'`, `APP_VERSION = '${next}'`));

// pwa/version.json — the server truth (also keep the "latest" field in step)
let vj = read('pwa/version.json');
vj = /"version"\s*:\s*"[^"]+"/.test(vj)
  ? vj.replace(/"version"\s*:\s*"[^"]+"/, `"version": "${next}"`)
  : vj.replace(/^(\{)/, `$1\n  "version": "${next}",`);
vj = /"latest"\s*:\s*"[^"]+"/.test(vj)
  ? vj.replace(/"latest"\s*:\s*"[^"]+"/, `"latest": "${next}"`)
  : vj;
write('pwa/version.json', vj);

// pwa/index.html — ?v= cache-busters on every css/script tag
write('pwa/index.html', read('pwa/index.html').split(`?v=${current}`).join(`?v=${next}`));

// pwa/sw.js — cache name (keeps the coffee-ratio- prefix + v marker)
const sw = read('pwa/sw.js');
if (!sw.includes(`CACHE_NAME = 'coffee-ratio-v${current}'`)) {
  console.error(`ERROR: expected CACHE_NAME = 'coffee-ratio-v${current}' in pwa/sw.js`);
  process.exit(1);
}
write('pwa/sw.js', sw.replace(`CACHE_NAME = 'coffee-ratio-v${current}'`, `CACHE_NAME = 'coffee-ratio-v${next}'`));

console.log(`done — commit pwa/version.js, pwa/version.json, pwa/index.html, pwa/sw.js and push (Pages deploys on main)`);
