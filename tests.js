const assert = require('assert');
const fs = require('fs');
const path = require('path');
const R = require('./pwa/recipe.js');
const {
  BREW_RATIO,
  ICE_PERCENT,
  MAX_BATCH_GRAMS,
  COLS,
  ROWS,
  recipeFor,
  boardLines,
  wrapQuote,
  justifyLine,
  centerLine,
  spokenSummary,
  QUOTES,
  dayOfYear,
  quoteOfToday
} = R;

// Layout comes from recipe.js, the same functions app.js renders with.
const GAP_COLS = new Set(R.GAP_COLS);
function layoutLine(line) {
  return justifyLine(line)
    .map((ch, c) => (GAP_COLS.has(c) ? '·' : ch))
    .join('');
}

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  ok - ${name}`);
}

console.log('recipe.js — shared logic (the code app.js ships)');

test('constants match the hard-coded recipe', () => {
  assert.strictEqual(BREW_RATIO, 15);
  assert.strictEqual(ICE_PERCENT, 40);
  assert.strictEqual(MAX_BATCH_GRAMS, 1000);
  assert.strictEqual(COLS, 11);
  assert.strictEqual(ROWS, 4);
});

test('30g @ 1:15, 40% ice → 270 hot / 180 ice / 450 total', () => {
  const r = recipeFor(30);
  assert.strictEqual(r.valid, true);
  assert.strictEqual(r.hot, 270);
  assert.strictEqual(r.ice, 180);
  assert.strictEqual(r.total, 450);
  assert.strictEqual(r.warning, false);
});

test('20g → 180/120/300', () => {
  const r = recipeFor(20);
  assert.strictEqual(r.hot, 180);
  assert.strictEqual(r.ice, 120);
  assert.strictEqual(r.total, 300);
});

test('60g (max slider) → 540/360/900, no warning', () => {
  const r = recipeFor(60);
  assert.strictEqual(r.hot, 540);
  assert.strictEqual(r.ice, 360);
  assert.strictEqual(r.total, 900);
  assert.strictEqual(r.warning, false);
});

test('15g (min slider) → 135/90/225', () => {
  const r = recipeFor(15);
  assert.strictEqual(r.hot, 135);
  assert.strictEqual(r.ice, 90);
  assert.strictEqual(r.total, 225);
});

test('70g → 1050 total, warning true (1L cap)', () => {
  const r = recipeFor(70);
  assert.strictEqual(r.total, 1050);
  assert.strictEqual(r.warning, true);
});

test('invalid inputs (0, negative, NaN, undefined) → invalid', () => {
  for (const bad of [0, -5, NaN, undefined]) {
    const r = recipeFor(bad);
    assert.strictEqual(r.valid, false);
    assert.strictEqual(r.hot, null);
    assert.strictEqual(r.ice, null);
    assert.strictEqual(r.total, null);
    assert.strictEqual(r.warning, false);
  }
});

console.log('boardLines — 4-row recipe board layout (11 cols, gaps at 5 & 7)');

test('boardLines returns 4 lines (DOSE/HOT/ICE/TOTL)', () => {
  const lines = boardLines(30);
  assert.strictEqual(lines.length, ROWS);
  assert.strictEqual(lines[0], 'DOSE \u{1FAD8}30G');
  assert.strictEqual(lines[1], 'HOT ♨270㎖');
  assert.strictEqual(lines[2], 'ICE ❄180G');
  assert.strictEqual(lines[3], 'TOTL \u{1F964}450㎖');
});

test('dose row: label, coffee-bean glyph (U+1FAD8), 2-unit value + G unit', () => {
  // D O S E · \u{1FAD8} · ␣ 3 0 G  (glyph pinned to col 5; value right-aligned
  // in the 5-wide cols 7..11 zone)
  assert.strictEqual(layoutLine('DOSE \u{1FAD8}30G'), 'DOSE·\u{1FAD8}· 30G');
});

test('HOT row: 3-char label, ♨, 3-unit value + ㎖ unit (U+3396)', () => {
  // H O T · ♨ · 2 7 0 ㎖  (4-char value+unit right-aligns in the 5-wide
  // cols 7..11 zone; the ㎖ unit lands on col 10, a real tile)
  assert.strictEqual(layoutLine('HOT ♨270㎖'), 'HOT ·♨·270㎖');
});

test('TOTL row: 4-char label, U+1F964, 3-unit value + ㎖ unit', () => {
  // T O T L · \u{1F964} · 4 5 0 ㎖  (unit on col 10, the last visible tile)
  assert.strictEqual(layoutLine('TOTL \u{1F964}450㎖'), 'TOTL·\u{1F964}·450㎖');
});

test('all board lines fit 11 columns (no truncation)', () => {
  for (const g of [15, 20, 30, 40, 60]) {
    for (const line of boardLines(g)) {
      assert.ok(Array.from(line).length <= COLS, `line too wide: ${line}`);
    }
  }
});

console.log('wrapQuote — 11×4 quote board fitting');

test('short quote wraps to 2 lines, padded to 4', () => {
  const lines = wrapQuote('But first, coffee');
  assert.strictEqual(lines.length, ROWS);
  assert.strictEqual(lines[0], 'BUT FIRST,');
  assert.strictEqual(lines[1], 'COFFEE');
  assert.strictEqual(lines[2], ' ');
  assert.strictEqual(lines[3], ' ');
});

test('long quote → truncated with ellipsis on final line', () => {
  const lines = wrapQuote('The ideal life is books and coffee and nothing else at all really');
  assert.strictEqual(lines.length, ROWS);
  assert.strictEqual(lines[ROWS - 1].slice(-1), '…');
  for (const l of lines) assert.ok(l.length <= COLS);
});

test('layout: every board line is exactly 11 cells, gap columns blank', () => {
  for (const g of [15, 22, 30, 45, 60]) {
    for (const line of boardLines(g)) {
      const cells = justifyLine(line);
      assert.strictEqual(cells.length, COLS, line);
      for (const c of R.GAP_COLS) assert.strictEqual(cells[c], ' ', `gap col ${c} in "${line}"`);
      assert.ok(/[G㎖]$/.test(cells[10]), `unit must land on col 11 for "${line}"`);
    }
  }
});

test('centerLine centres and clips to the grid', () => {
  assert.strictEqual(centerLine('AB', 6).join(''), '  AB  ');
  assert.strictEqual(centerLine('ABCDEFGHIJKLMNO').length, COLS);
});

test('wrapQuote hard-splits a word longer than the board', () => {
  const lines = wrapQuote('Never underestimate a cup');
  assert.deepStrictEqual(lines, ['NEVER', 'UNDERESTIM-', 'ATE A CUP', ' ']);
});

console.log('quotes — every daily quote fits the board');

test('all quotes fit 11×4 with no truncation and no overlong line', () => {
  assert.ok(QUOTES.length > 0);
  for (const q of QUOTES) {
    const lines = wrapQuote(q.text);
    assert.strictEqual(lines.length, ROWS, q.text);
    for (const l of lines) assert.ok(l.length <= COLS, `line too wide in "${q.text}": ${l}`);
    assert.ok(!lines.join('').includes('…'), `truncated: ${q.text}`);
  }
});

test('no duplicate quotes', () => {
  const texts = QUOTES.map(q => q.text.toLowerCase());
  assert.strictEqual(new Set(texts).size, texts.length);
});

test('dayOfYear rolls over at local midnight, even right after a DST change', () => {
  assert.strictEqual(dayOfYear(new Date(2026, 0, 1, 0, 0)), 1);
  assert.strictEqual(dayOfYear(new Date(2026, 11, 31, 23, 59)), 365);
  // 00:30 and 23:30 on the same date must agree (any timezone, incl. DST days).
  for (const [m, d] of [[2, 8], [2, 9], [2, 10], [10, 1], [10, 2], [10, 3]]) {
    assert.strictEqual(dayOfYear(new Date(2026, m, d, 0, 30)), dayOfYear(new Date(2026, m, d, 23, 30)));
    assert.strictEqual(dayOfYear(new Date(2026, m, d + 1, 0, 30)), dayOfYear(new Date(2026, m, d, 23, 30)) + 1);
  }
  assert.ok(QUOTES.includes(quoteOfToday(new Date(2026, 5, 15))));
});

test('spokenSummary reads the recipe in words', () => {
  assert.strictEqual(spokenSummary(30),
    'Dose 30 grams. Hot water 270 milliliters. Ice 180 grams. Total 450 milliliters.');
});

// ── Release hygiene ─────────────────────────────────────────────
// The version must stay in sync across the four shipped places, or
// update detection / cache-busting breaks silently.
const readPwa = f => fs.readFileSync(path.join(__dirname, 'pwa', f), 'utf8');
const vJs = readPwa('version.js').match(/APP_VERSION\s*=\s*'([^']+)'/)?.[1] || '';
const vJson = JSON.parse(readPwa('version.json')).version || '';
const vHtml = [...readPwa('index.html').matchAll(/\?v=([^\s"']+)/g)].map(m => m[1]);
const vSw = readPwa('sw.js').match(/CACHE_NAME\s*=\s*'([^']+)'/)?.[1] || '';

console.log('release hygiene — version in sync across the shipped files');

test('version in pwa/version.js is valid semver', () => {
  assert.match(vJs, /^\d+\.\d+\.\d+$/, `pwa/version.js: got "${vJs}"`);
});

test('pwa/version.json .version matches version.js', () => {
  assert.strictEqual(vJson, vJs);
});

test('index.html ?v= cache-busters match version.js (at least 4 tags)', () => {
  assert.ok(vHtml.length >= 4, `expected at least 4 ?v= tags, found ${vHtml.length}`);
  for (const v of vHtml) assert.strictEqual(v, vJs);
});

test('sw.js CACHE_NAME is exactly coffee-ratio-v<version>', () => {
  assert.strictEqual(vSw, `coffee-ratio-v${vJs}`);
});

test('sw.js precaches every local css/js file index.html loads', () => {
  const swSrc = readPwa('sw.js');
  const listed = [...swSrc.match(/ASSETS_TO_CACHE\s*=\s*\[([\s\S]*?)\]/)[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
  const html = readPwa('index.html');
  const used = [...html.matchAll(/(?:src|href)="([^"?]+\.(?:js|css))(?:\?[^"]*)?"/g)].map(m => m[1]);
  assert.ok(used.length >= 4);
  for (const f of used) assert.ok(listed.includes(f), `${f} is loaded by index.html but not precached`);
});

test('sw.js matches cached files ignoring ?v= (offline fallback)', () => {
  assert.match(readPwa('sw.js'), /ignoreSearch:\s*true/);
});

console.log(`\nAll ${passed} tests passed!`);
