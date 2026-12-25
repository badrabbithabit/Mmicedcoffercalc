const assert = require('assert');
const fs = require('fs');
const path = require('path');
const R = require('./pwa/recipe.js');
const T = require('./pwa/themes.js');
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
const {
  STORAGE_KEY,
  DEFAULT_THEME,
  VU_BARS,
  THEMES,
  resolveTheme,
  getTheme,
  vuLevelFor
} = T;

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
  assert.strictEqual(MAX_BATCH_GRAMS, 1250);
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

test('60g → 540/360/900, no warning', () => {
  const r = recipeFor(60);
  assert.strictEqual(r.hot, 540);
  assert.strictEqual(r.ice, 360);
  assert.strictEqual(r.total, 900);
  assert.strictEqual(r.warning, false);
});

test('66g → 594/396/990, no warning', () => {
  const r = recipeFor(66);
  assert.strictEqual(r.hot, 594);
  assert.strictEqual(r.ice, 396);
  assert.strictEqual(r.total, 990);
  assert.strictEqual(r.warning, false);
});

test('67g → 603/402/1005, no warning (under the 1.25 L cap)', () => {
  const r = recipeFor(67);
  assert.strictEqual(r.hot, 603);
  assert.strictEqual(r.ice, 402);
  assert.strictEqual(r.total, 1005);
  assert.strictEqual(r.warning, false);
});

test('15g (min slider) → 135/90/225', () => {
  const r = recipeFor(15);
  assert.strictEqual(r.hot, 135);
  assert.strictEqual(r.ice, 90);
  assert.strictEqual(r.total, 225);
});

test('83g → 747/498/1245, no warning (largest dose under the cap)', () => {
  const r = recipeFor(83);
  assert.strictEqual(r.hot, 747);
  assert.strictEqual(r.ice, 498);
  assert.strictEqual(r.total, 1245);
  assert.strictEqual(r.warning, false);
});

test('84g (max slider, 1.25 L) → 756/504/1260, warning true (1.25L cap)', () => {
  const r = recipeFor(84);
  assert.strictEqual(r.hot, 756);
  assert.strictEqual(r.ice, 504);
  assert.strictEqual(r.total, 1260);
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
  for (const g of [15, 20, 30, 40, 60, 67, 83, 84]) {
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
  for (const g of [15, 22, 30, 45, 60, 67, 83, 84]) {
    for (const line of boardLines(g)) {
      const cells = justifyLine(line);
      assert.strictEqual(cells.length, COLS, line);
      for (const c of R.GAP_COLS) assert.strictEqual(cells[c], ' ', `gap col ${c} in "${line}"`);
      assert.ok(/[G㎖L]$/.test(cells[10]), `unit must land on col 11 for "${line}"`);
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

console.log('themes.js — theme registry & VU meter mapping');

test('THEMES registers split-flap (default) and ep-bc1', () => {
  const ids = THEMES.map(t => t.id);
  assert.strictEqual(DEFAULT_THEME, 'split-flap');
  assert.ok(ids.includes('split-flap'));
  assert.ok(ids.includes('ep-bc1'));
  assert.strictEqual(STORAGE_KEY, 'brh-theme');
  assert.strictEqual(VU_BARS, 6);
});

test('resolveTheme accepts known ids and falls back to DEFAULT_THEME', () => {
  assert.strictEqual(resolveTheme('split-flap'), 'split-flap');
  assert.strictEqual(resolveTheme('ep-bc1'), 'ep-bc1');
  assert.strictEqual(resolveTheme('unknown'), DEFAULT_THEME);
  assert.strictEqual(resolveTheme(''), DEFAULT_THEME);
  assert.strictEqual(resolveTheme(null), DEFAULT_THEME);
  assert.strictEqual(resolveTheme(undefined), DEFAULT_THEME);
});

test('getTheme returns valid metadata for every theme', () => {
  for (const t of THEMES) {
    const resolved = getTheme(t.id);
    assert.strictEqual(resolved.id, t.id);
    assert.match(resolved.themeColor, /^#[0-9a-fA-F]{6}$/);
    assert.ok(resolved.scrambleMode === 'split-flap' || resolved.scrambleMode === 'led');
    assert.ok(Array.isArray(resolved.scrambleColors) && resolved.scrambleColors.length > 0);
    assert.ok(Array.isArray(resolved.accentColors) && resolved.accentColors.length > 0);
  }
});

test('vuLevelFor maps grounds 15..84 to 1..6 and handles out-of-range / invalid', () => {
  assert.strictEqual(vuLevelFor(15), 1);
  assert.strictEqual(vuLevelFor(30), 2);
  assert.strictEqual(vuLevelFor(84), 6);
  assert.strictEqual(vuLevelFor(5), 1);
  assert.strictEqual(vuLevelFor(90), 6);
  for (const bad of [0, -5, NaN, undefined]) {
    assert.strictEqual(vuLevelFor(bad), 0);
  }
});

test('index.html exposes theme switcher buttons and styles.css defines ep-bc1', () => {
  const html = fs.readFileSync(path.join(__dirname, 'pwa', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, 'pwa', 'styles.css'), 'utf8');
  for (const t of THEMES) {
    assert.ok(html.includes(`data-theme-choice="${t.id}"`), `missing toggle for ${t.id}`);
  }
  assert.ok(css.includes('data-theme="ep-bc1"'), 'missing ep-bc1 theme CSS');
});

// "No button that does nothing": the BC-1 plate must not print fake I/O
// legends or mount hardware, and every key it does ship must carry the
// data attribute app.js wires it with.
test('BC-1 panel has no decorative pseudo-controls', () => {
  const html = fs.readFileSync(path.join(__dirname, 'pwa', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, 'pwa', 'app.js'), 'utf8');
  for (const dead of ['bc-strip', 'bc-mount', 'bc-pip', 'bc-corner', 'bc-platter', 'bc-knob', 'bc-carafe', 'bc-foot']) {
    assert.ok(!html.includes(dead), `retired chassis hardware still present: ${dead}`);
  }
  const keys = [...html.matchAll(/<button[^>]*class="[^"]*bc-key[^"]*"[^>]*>/g)].map((m) => m[0]);
  assert.strictEqual(keys.length, 15, `expected 10 digits + CLR/-1/+1/DEFAULT/ENTER, found ${keys.length}`);
  for (const key of keys) {
    assert.ok(/data-bc-(digit|fn)=/.test(key), `BC-1 key has no action wired: ${key}`);
  }
  // every function key has a case in deckAction
  for (const fn of new Set(keys.map((k) => (k.match(/data-bc-fn="([a-z]+)"/) || [])[1]).filter(Boolean))) {
    assert.ok(app.includes(`case '${fn}':`), `data-bc-fn="${fn}" is not handled in app.js`);
  }
});

// The keypad follows a phone layout: 1-2-3 on the top row, 0 at the bottom.
test('BC-1 keypad is in phone order', () => {
  const html = fs.readFileSync(path.join(__dirname, 'pwa', 'index.html'), 'utf8');
  const digits = [...html.matchAll(/data-bc-digit="(\d)"/g)].map((m) => m[1]).join('');
  assert.strictEqual(digits, '1234567890');
});

// The inspo's readout is 7-segment, so the digit table has to be right
// or the panel shows wrong numbers in a font nobody can misread.
test('themes.sevenSeg lights the correct bars', () => {
  // sevenSeg returns one bar-code per character, in SEVEN_SEG_ORDER terms
  const bars = (d) => 'abcdefg'.split('').filter((k) => T.sevenSeg(d)[0].includes(k)).join('');
  assert.strictEqual(bars('0'), 'abcdef');
  assert.strictEqual(bars('1'), 'bc');
  assert.strictEqual(bars('3'), 'abcdg');
  assert.strictEqual(bars('4'), 'bcfg');
  assert.strictEqual(bars('8'), 'abcdefg');
  // unsupported characters light nothing rather than drawing a wrong glyph;
  // a dash is the middle bar, which is what a real 7-segment module does
  assert.strictEqual(T.sevenSeg('-')[0], 'g');
  assert.strictEqual(T.sevenSeg(' ')[0], '');
  assert.strictEqual(T.sevenSeg('').length, 0);
  assert.deepStrictEqual(T.sevenSeg('450'), ['bcfg', 'acdfg', 'abcdef']);
});

test('batchBars lights the BATCH meter against the 1.25 L max', () => {
  assert.strictEqual(T.batchBars(450, 1250, 8), 3);   // 30 g default
  assert.strictEqual(T.batchBars(225, 1250, 8), 1);   // 15 g minimum
  assert.strictEqual(T.batchBars(1250, 1250, 8), 8);
  assert.strictEqual(T.batchBars(1260, 1250, 8), 8);  // over-batch pins full
  assert.strictEqual(T.batchBars(10, 1250, 8), 1);    // any real batch shows
  for (const bad of [[0, 1250], [-5, 1250], [NaN, 1250], [500, 0], [500, 1250, 0]]) {
    assert.strictEqual(T.batchBars(...bad), 0);
  }
});

// The BC-1 readout is a VFD: one glass window per value, the name printed
// on the plate above it, DOSE and HOT sharing the large top row.
test('BC-1 VFD readout is wired end to end', () => {
  const html = fs.readFileSync(path.join(__dirname, 'pwa', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, 'pwa', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, 'pwa', 'styles.css'), 'utf8');

  const ids = [...html.matchAll(/class="bc-digits" id="(bc-v-[a-z]+)"/g)].map((m) => m[1]);
  assert.deepStrictEqual(ids, ['bc-v-dose', 'bc-v-hot', 'bc-v-ice', 'bc-v-totl']);
  for (const id of ids) assert.ok(app.includes(`'${id}'`), `app.js never paints #${id}`);
  assert.ok(html.includes('id="bc-meter"') && app.includes("'bc-meter'"), 'BATCH meter not wired');
  assert.ok(/batchBars\(r\.total/.test(app), 'BATCH meter is not driven by the batch total');

  // DOSE and HOT are the two large windows (same size, same row)
  const large = [...html.matchAll(/<div class="bc-cell bc-cell-lg">\s*<span class="bc-silk">([A-Z]+)/g)].map((m) => m[1]);
  assert.deepStrictEqual(large, ['DOSE', 'HOT']);
  // labels are printed on the plate: one rule-underlined silk per window
  assert.strictEqual((html.match(/<span class="bc-silk">/g) || []).length, 7, '5 window labels + SET DOSE + DOSE FADER');
  assert.ok(/\.bc-silk \{[^}]*border-bottom: 1px solid/.test(css), 'silkscreen labels have no underline rule');
  // the old red LED strip is gone
  for (const dead of ['bc-ledbar', 'bc-led7', 'bc-field', 'renderLed(', 'bc-quotemod', 'setQuoteLed']) {
    assert.ok(!html.includes(dead) && !app.includes(dead) && !css.includes(dead), `stale LED strip code: ${dead}`);
  }
  // typed digits show (blinking) in the DOSE window until ENTER
  assert.ok(/renderVfd\(vfdFields\.dose, entry\.padStart/.test(app), 'keypad entry is not shown in the DOSE window');
});

// The quote is retired in this theme; the slider survives as the fader.
test('BC-1 hides the quote and keeps the slider as a fader with a printed scale', () => {
  const html = fs.readFileSync(path.join(__dirname, 'pwa', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, 'pwa', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, 'pwa', 'styles.css'), 'utf8');
  assert.ok(/html\[data-theme="ep-bc1"\] \.panel-quote,/.test(css), 'quote panel is not hidden in BC-1');
  assert.ok(html.includes('id="grounds-slider"'), 'slider missing');
  assert.ok(html.includes('id="bc-scale-ticks"') && /function buildFaderScale\(/.test(app), 'fader scale not built');
  assert.ok(/html\[data-theme="ep-bc1"\] \.slider::-webkit-slider-thumb/.test(css), 'fader cap not styled');
});

// The user asked for the CUE memories and transport keys gone: nothing in
// the panel may be a button without a job, and nothing may reference rows
// that no longer exist.
test('BC-1 has no CUE or transport row', () => {
  const html = fs.readFileSync(path.join(__dirname, 'pwa', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, 'pwa', 'styles.css'), 'utf8');
  for (const gone of ['bc-cue-row', 'bc-transport', 'bc-key-cue', 'bc-key-jog', 'bc-key-play', 'data-bc-preset']) {
    assert.ok(!html.includes(gone), `${gone} markup came back`);
    assert.ok(!css.includes(gone), `${gone} styling came back`);
  }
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
