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
  vuLevelFor,
  carafeFill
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

test('67g (max slider, 1 L) → 603/402/1005, warning true (1L cap)', () => {
  const r = recipeFor(67);
  assert.strictEqual(r.hot, 603);
  assert.strictEqual(r.ice, 402);
  assert.strictEqual(r.total, 1005);
  assert.strictEqual(r.warning, true);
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
  for (const g of [15, 20, 30, 40, 60, 66, 67]) {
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
  for (const g of [15, 22, 30, 45, 60, 66, 67]) {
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

test('vuLevelFor maps grounds 15..67 to 1..6 and handles out-of-range / invalid', () => {
  assert.strictEqual(vuLevelFor(15), 1);
  assert.strictEqual(vuLevelFor(30), 2);
  assert.strictEqual(vuLevelFor(67), 6);
  assert.strictEqual(vuLevelFor(5), 1);
  assert.strictEqual(vuLevelFor(90), 6);
  for (const bad of [0, -5, NaN, undefined]) {
    assert.strictEqual(vuLevelFor(bad), 0);
  }
});

// The BC-1 level meter is the batch carafe: fill = total output against
// the max batch, split where the hot brew stops and the ice band starts.
test('carafeFill splits the batch into hot + ice bands of the carafe', () => {
  const r = recipeFor(30); // 450 ml total, 270 hot / 180 ice of a 1000 ml batch
  assert.strictEqual(r.total, 450);
  assert.deepEqual(carafeFill(r.total, r.hot, 1000), { fill: 45, hot: 27, ice: 18 });
  // hot + ice always reconstruct the fill, whatever the ratio
  for (const g of [15, 30, 45, 60, 66, 67]) {
    const rec = recipeFor(g);
    const c = carafeFill(rec.total, rec.hot, 1000);
    assert.ok(Math.abs(c.hot + c.ice - c.fill) < 0.02, `bands must sum to fill (${g} g)`);
    assert.ok(c.fill > 0 && c.fill <= 100);
  }
  // over-batch pins the gauge full instead of overflowing it
  assert.deepEqual(carafeFill(1400, 840, 1000), { fill: 100, hot: 60, ice: 40 });
  // invalid / empty batch = empty carafe
  for (const bad of [[null, null, 1000], [0, 0, 1000], [-5, -5, 1000], [NaN, 1, 1000], [500, 300, 0]]) {
    assert.deepEqual(carafeFill(...bad), { fill: 0, hot: 0, ice: 0 });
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

// "No button that does nothing": the BC-1 chassis must not print fake I/O
// legends or mount hardware, and every key it does ship must carry the
// data attribute app.js wires it with.
test('BC-1 panel has no decorative pseudo-controls', () => {
  const html = fs.readFileSync(path.join(__dirname, 'pwa', 'index.html'), 'utf8');
  for (const dead of ['bc-strip', 'bc-mount', 'bc-pip']) {
    assert.ok(!html.includes(dead), `fake chassis hardware still present: ${dead}`);
  }
  const keys = [...html.matchAll(/<button[^>]*class="[^"]*bc-key[^"]*"[^>]*>/g)].map((m) => m[0]);
  assert.ok(keys.length >= 12, `expected a full keypad + transport row, found ${keys.length}`);
  for (const key of keys) {
    assert.ok(
      /data-bc-(digit|fn|preset)=/.test(key),
      `BC-1 key has no action wired: ${key}`
    );
  }
  // the carafe gauge is the level meter, so it needs its fill element
  assert.ok(html.includes('id="bc-carafe"') && html.includes('bc-carafe-fill'), 'missing carafe gauge');
});

// The inspo's readout is 7-segment LED, so the digit table has to be right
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

// The daily quote prints on the same 7-segment module as the readouts, so
// the alphabet has to exist - and two letters may never light the same bars.
test('seven-segment alphabet spells every quote without ambiguity', () => {
  const glyphs = {};
  for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
    const g = [...T.segmentsFor(ch)].sort().join('');
    assert.ok(g, `letter ${ch} has no glyph`);
    if (glyphs[g]) assert.fail(`${ch} and ${glyphs[g]} light the same bars`);
    glyphs[g] = ch;
  }
  // every character in the quote pool maps to something. Space and the
  // apostrophe are deliberate gaps (a 7-segment module has no tick).
  const charset = new Set();
  QUOTES.forEach((q) => q.text.toUpperCase().split('').forEach((c) => charset.add(c)));
  const unmapped = [...charset].filter((c) => T.segmentsFor(c) === '' && c !== ' ' && c !== "'");
  assert.deepStrictEqual(unmapped, [], 'quote characters with no glyph');
  // . and , use the decimal-point bar, which app.js builds into a readout
  // only when its text asks for it - the dose strip never grows a stray dot
  assert.strictEqual(T.segmentsFor('.'), T.SEVEN_SEG_DOT);
  assert.strictEqual(T.segmentsFor(','), T.SEVEN_SEG_DOT);
  assert.strictEqual(T.SEVEN_SEG_DOT, 'h');
  // lowercase resolves through the uppercase table
  assert.strictEqual(T.segmentsFor('s'), T.segmentsFor('S'));
});

test('BC-1 prints the quote on the LED module, right-justified on the pad column', () => {
  const html = fs.readFileSync(path.join(__dirname, 'pwa', 'index.html'), 'utf-8');
  const app = fs.readFileSync(path.join(__dirname, 'pwa', 'app.js'), 'utf-8');
  const css = fs.readFileSync(path.join(__dirname, 'pwa', 'styles.css'), 'utf-8');

  assert.ok(/class="bc-quotemod"/.test(html) && /id="bc-quote-led"/.test(html), 'LED quote module missing from the markup');
  assert.ok(/function setQuoteLed\(/.test(app), 'app.js has no LED quote renderer');
  assert.ok(/setQuoteLed\(wrapQuote\(/.test(app), 'the LED quote is never fed wrapQuote lines');
  assert.ok(/bcQuoteLedEl = document.getElementById\('bc-quote-led'\)/.test(app), 'LED quote element never looked up');

  // the split-flap DATA window is retired in this theme, along with its styling
  assert.ok(/html\[data-theme="ep-bc1"\] #quote-board \{ display: none; \}/.test(css), 'DATA board not hidden');
  for (const dead of ['quote-board::before', 'quote-board::after', 'quote-board .tile-front']) {
    assert.ok(!css.includes(dead), `dead DATA-window styling left behind: ${dead}`);
  }
  // the module exists only in BC-1
  assert.ok(/\.bc-quotemod,\r?\n\.bc-pad \{ display: none; \}/.test(css), 'quote module is not hidden by default');

  // one width knob drives both modules, and both pin to the same right edge
  const quoteRule = css.match(/html\[data-theme="ep-bc1"\] \.panel-quote \{[^}]*\}/);
  assert.ok(quoteRule, 'no BC-1 rule for .panel-quote');
  assert.ok(/margin-left: auto/.test(quoteRule[0]), 'quote is not right-justified');
  assert.ok(/margin-right: 0\.85rem/.test(quoteRule[0]), 'quote does not pin to the pad plate margin');
  assert.ok(/--bc-pad-w/.test(quoteRule[0]), 'quote width does not follow the pad knob');
  assert.ok(/\.s7-h \{/.test(css), 'no geometry for the decimal-point bar');
});

test('BC-1 LED strip is wired end to end', () => {
  const html = fs.readFileSync(path.join(__dirname, 'pwa', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, 'pwa', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, 'pwa', 'styles.css'), 'utf8');

  const ids = [...html.matchAll(/class="bc-led7" id="(bc-7-[a-z]+)"/g)].map((m) => m[1]);
  assert.strictEqual(ids.length, 5, `expected 5 LED fields (4 main + 1 mini), found ${ids.length}`);
  // the ratio field was removed by the user - it never changed, so it read
  // as decoration rather than as a measurement
  assert.ok(!html.includes('bc-7-ratio'), 'ratio field came back');
  for (const id of ids) {
    assert.ok(app.includes(`'${id}'`), `app.js never paints #${id}`);
  }
  // the armed dose uses the same 7-segment module as the strip
  assert.ok(/class="bc-led7 bc-led7-entry" id="bc-entry"/.test(html), 'dose entry is not a 7-segment module');
  assert.ok(/renderLed\(bcEntryEl/.test(app), 'app.js does not render the dose entry as segments');
  // all seven bars need geometry, and the platter must have a spin state
  for (const bar of ['a', 'b', 'c', 'd', 'e', 'f', 'g']) {
    const lit = css.includes(`.s7-${bar} {`) || css.includes(`.s7-${bar},`);
    assert.ok(lit, `no CSS geometry for segment ${bar}`);
  }
  assert.ok(css.includes('.bc-platter.is-spinning'), 'platter has no spin state');
  assert.ok(app.includes("'is-spinning'"), 'app.js never spins the platter');

  // readout chrome removed when the strip replaced it must stay removed
  for (const dead of ['bc-readouts', 'bc-readout-carafe', 'bc-silk-stack', 'bc-disc-clamp']) {
    assert.ok(!html.includes(dead) && !css.includes(dead), `stale readout chrome: ${dead}`);
  }
  // one smoked window, fields only on the glass, names printed on the plate
  assert.ok(/class="bc-ledbar"/.test(html), 'LED strip missing');
  // 5 strip field names + the carafe's MAX 1 L + the quote module's print
  assert.strictEqual((html.match(/class="bc-field-label"/g) || []).length, 7, 'expected 5 field names + MAX 1 L + the quote print');
  const labelRule = css.match(/\.bc-field-label \{[^}]*\}/);
  assert.ok(labelRule && /top: calc\(100%/.test(labelRule[0]), 'field labels are not printed below the glass');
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
