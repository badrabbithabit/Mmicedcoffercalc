/**
 * Coffee Ratio Calculator — app.js (split-flap flipboard)
 *
 * ── Architecture ─────────────────────────────────────────────────
 * IIFE closure — zero global pollution
 * calculate() — reads slider → computes → pushes new board text
 * SplitFlapBoard / Tile — split-flap display engine (flipoff-inspired)
 * No audio. No framework, no dependencies — vanilla JS only.
 *
 * The ratio math and board line formatting live in recipe.js (UMD),
 * shared with the Node test suite so tests exercise the shipped code.
 * Theme-specific behaviour (split-flap vs. EP/BC-1 hardware panel) plus
 * all the dose-entry math lives in themes.js — also test-covered.
 */

(() => {
  'use strict';

  // ── Shared pure logic (recipe.js & themes.js) ─────────────────
  const {
    recipeFor, boardLines, wrapQuote, justifyLine, centerLine, spokenSummary, quoteOfToday,
    COLS, ROWS, GAP_COLS, STATIC_CHARS, BREW_RATIO, ICE_PERCENT, MAX_BATCH_GRAMS
  } = window.Recipe;
  const {
    STORAGE_KEY, VU_BARS, CUE_PRESETS, resolveTheme, getTheme, vuLevelFor,
    clampGrounds, stepGrounds, pushEntry, entryToGrounds, pad3, knobAngle, carafeFill,
    sevenSeg, SEVEN_SEG_ORDER, SEVEN_SEG_DOT
  } = window.Themes;

  // ── Split-flap & LED display constants ───────────────────────
  const FLIP_DURATION = 260;
  const STAGGER_DELAY = 22;
  const SCRAMBLE_INTERVAL = 70;
  const SCRAMBLES_PER_FLIP = 9;
  const LED_SCRAMBLE_INTERVAL = 45;
  const LED_SCRAMBLES_PER_FLIP = 6;
  const CHARSET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.·-: ";

  // Row glyphs (emoji) are STATIC tiles — no flip/scramble — so they
  // stay vertically centred and never jitter during a transition.
  // The unit ㎖ (ml, U+3396) is static too; it sits in the shared
  // STATIC_CHARS list from recipe.js alongside the emoji.
  const STATIC_SET = new Set(STATIC_CHARS);
  const UNIT_CHAR = '㎖';
  const EMOJI_ONLY = new Set(STATIC_CHARS.filter((c) => c !== UNIT_CHAR));
  const isEmojiChar = (ch) => EMOJI_ONLY.has(ch);
  const isStaticChar = (ch) => STATIC_SET.has(ch);
  const MAX_QUEUED_FLIPS = 48;

  const prefersReducedMotion =
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let currentThemeId = resolveTheme(document.documentElement.dataset.theme);
  let currentGrounds = 30;

  // ── Animation queue cap ──────────────────────────────────────
  // Counts every tile animation that is queued or running
  // (from the stagger-delay setTimeout until the flip settles).
  // scrambleTo() refuses to start once the cap is hit, so a fast
  // slider drag can never pile up unbounded overlapping flips.
  let activeFlips = 0;

  // ── Tile: one split-flap cell ────────────────────────────────
  // `labelCols` marks the recipe-board label zone (cols 1-4). Under the
  // EP/BC-1 chassis theme those cells are printed silkscreen, not lit
  // segments, so they are classed `cell-label` and never scramble.
  // `cell-unit` marks a value-zone cell holding the G / ㎖ unit glyph,
  // which BC-1 prints small and dim. Both classes are unstyled in the
  // split-flap theme, so it renders exactly as before.
  function createTile(col = 0, gapCols = null, labelCols = null) {
    const el = document.createElement('div');
    el.className = 'tile';
    const isGapCol = gapCols ? gapCols.has(col) : false;
    const isLabelCol = labelCols ? labelCols.has(col) : false;
    if (isLabelCol) el.classList.add('cell-label');

    const inner = document.createElement('div');
    inner.className = 'tile-inner';

    const front = document.createElement('div');
    front.className = 'tile-front';
    const frontSpan = document.createElement('span');
    front.appendChild(frontSpan);

    const back = document.createElement('div');
    back.className = 'tile-back';
    const backSpan = document.createElement('span');
    back.appendChild(backSpan);

    inner.appendChild(front);
    inner.appendChild(back);
    el.appendChild(inner);

    let currentChar = ' ';
    let scrambleTimer = null;
    let pendingFlip = false;
    const pendingTimers = [];

    const clearScramble = () => {
      if (scrambleTimer) { clearInterval(scrambleTimer); scrambleTimer = null; }
    };
    const clearPendingTimers = () => {
      pendingTimers.forEach(clearTimeout);
      pendingTimers.length = 0;
    };
    const trackTimer = (id) => { pendingTimers.push(id); };

    return {
      el,
      isLabelCol,

      // Abort whatever animation state this tile is in, mid-flight.
      // Called when a newer setLines() supersedes an in-flight wave.
      cancel() {
        clearScramble();
        clearPendingTimers();
        if (pendingFlip) {
          pendingFlip = false;
          activeFlips = Math.max(0, activeFlips - 1);
        }
        el.classList.remove('scrambling');
        inner.style.transition = '';
        inner.style.transform = '';
        front.style.backgroundColor = '';
        frontSpan.style.color = '';
        backSpan.textContent = '';
      },

      // Set a character with no animation.
      set(char) {
        this.cancel();
        currentChar = char;
        const blank = isGapCol && char === ' ';
        el.classList.toggle('cell-unit', col >= 6 && (char === 'G' || char === 'L' || char === UNIT_CHAR));
        frontSpan.textContent = blank ? '' : char;
        backSpan.textContent = '';
        front.style.backgroundColor = '';
        // cancel() resets text color, but clear again so static/emoji classes win.
        frontSpan.style.color = '';
        const staticGlyph = isStaticChar(char);
        front.classList.toggle('tile-emoji', isEmojiChar(char));
        front.classList.toggle('static-glyph', staticGlyph);
        el.classList.toggle('tile--blank', blank);
      },

      // Animate to a new character: staggered scramble + flip settle (or LED flicker).
      // Returns true if the flip was started, false if the board
      // already has MAX_QUEUED_FLIPS in flight and this one was skipped.
      scrambleTo(target, delay) {
        if (target === currentChar) return false;

        // Printed silkscreen labels on the BC-1 lens never light up or
        // flip — refuse the flip so setLines() snaps the character.
        if (isLabelCol && getTheme(currentThemeId).layout === 'chassis') return false;

        // A newer setLines() cancelled our previous wave; this call is
        // part of the replacement wave and must not start on top of it.
        if (pendingFlip) return false;

        if (activeFlips >= MAX_QUEUED_FLIPS) return false;

        clearScramble();
        pendingFlip = true;

        const commit = () => {
          const blank = isGapCol && target === ' ';
          el.classList.toggle('cell-unit', col >= 6 && (target === 'G' || target === 'L' || target === UNIT_CHAR));
          frontSpan.textContent = blank ? '' : target;
          front.style.backgroundColor = '';
          frontSpan.style.color = '';
          const staticGlyph = isStaticChar(target);
          front.classList.toggle('tile-emoji', isEmojiChar(target));
          front.classList.toggle('static-glyph', staticGlyph);
          el.classList.toggle('tile--blank', blank);
          currentChar = target;
        };

        if (prefersReducedMotion) {
          pendingFlip = false;
          commit();
          return true;
        }

        activeFlips++;
        const finish = () => {
          pendingFlip = false;
          activeFlips = Math.max(0, activeFlips - 1);
        };

        trackTimer(setTimeout(() => {
          const theme = getTheme(currentThemeId);
          el.classList.add('scrambling');
          let count = 0;

          if (theme.scrambleMode === 'led') {
            front.classList.remove('tile-emoji', 'static-glyph');
            el.classList.remove('tile--blank');
            scrambleTimer = setInterval(() => {
              const randChar = CHARSET[Math.floor(Math.random() * CHARSET.length)];
              frontSpan.textContent = randChar === ' ' ? '' : randChar;
              frontSpan.style.color = theme.scrambleColors[count % theme.scrambleColors.length];
              count++;
              if (count >= LED_SCRAMBLES_PER_FLIP) {
                clearScramble();
                commit();
                el.classList.remove('scrambling');
                finish();
              }
            }, LED_SCRAMBLE_INTERVAL);
            return;
          }

          scrambleTimer = setInterval(() => {
            const randChar = CHARSET[Math.floor(Math.random() * CHARSET.length)];
            frontSpan.textContent = randChar === ' ' ? '' : randChar;
            const color = theme.scrambleColors[count % theme.scrambleColors.length];
            front.style.backgroundColor = color;
            frontSpan.style.color = (color === '#FFFFFF' || color === '#FFCC00') ? '#111' : '';
            count++;
            if (count >= SCRAMBLES_PER_FLIP) {
              clearScramble();
              // Flip settle: hinge the card, then land on the final char.
              inner.style.transition = `transform ${FLIP_DURATION / 2}ms ease-in`;
              inner.style.transform = 'perspective(400px) rotateX(-88deg)';
              trackTimer(setTimeout(() => {
                commit();
                backSpan.textContent = target === ' ' ? '' : target;
                inner.style.transition = `transform ${FLIP_DURATION / 2}ms ease-out`;
                inner.style.transform = '';
                trackTimer(setTimeout(() => {
                  backSpan.textContent = '';
                  inner.style.transition = '';
                  el.classList.remove('scrambling');
                  finish();
                }, FLIP_DURATION / 2));
              }, FLIP_DURATION / 2));
            }
          }, SCRAMBLE_INTERVAL);
        }, delay));
        return true;
      }
    };
  }

  // ── Boards: grid of tiles + transition orchestration ─────────
  function makeBoard(zoneEl, gridEl, cols, rows, accentIndexStart, justify, gapCols = null, initialVu = 3, labelCols = null) {
    gridEl.style.setProperty('--grid-cols', cols);
    gridEl.style.setProperty('--grid-rows', rows);

    const tiles = [];
    // Row wrappers. In the split-flap theme these are `display: contents`
    // (the grid lays out exactly as if the wrapper weren't there). Under
    // the EP/BC-1 chassis theme each wrapper becomes its own separate
    // display window with the row label printed on the chassis below it —
    // so the same 4×11 grid reads as 4 independent LED readouts.
    const rowEls = [];
    // What the DOM actually shows right now. Tiles that are mid-flip
    // still display their OLD char, so a new cascade must start from
    // this grid — comparing against the target would double-start.
    const displayedGrid = [];
    for (let r = 0; r < rows; r++) {
      const rowEl = document.createElement('div');
      rowEl.className = 'tile-row';
      gridEl.appendChild(rowEl);
      rowEls.push(rowEl);
      const row = [];
      for (let c = 0; c < cols; c++) {
        const t = createTile(c, gapCols, labelCols);
        t.set(' ');
        rowEl.appendChild(t.el);
        row.push(t);
      }
      tiles.push(row);
      displayedGrid.push(new Array(cols).fill(' '));
    }

    let accentIndex = accentIndexStart;
    let vuLevel = initialVu;
    const leftBars = [];
    const rightBars = [];
    for (const [side, bucket] of [['accent-bar-left', leftBars], ['accent-bar-right', rightBars]]) {
      const bar = document.createElement('div');
      bar.className = 'accent-bar ' + side;
      for (let i = 0; i < VU_BARS; i++) {
        const seg = document.createElement('div');
        seg.className = 'accent-segment';
        bar.appendChild(seg);
        bucket.push(seg);
      }
      zoneEl.appendChild(bar);
    }
    const paintAccents = () => {
      if (currentThemeId === 'ep-bc1') {
        for (const bucket of [leftBars, rightBars]) {
          bucket.forEach((seg, i) => {
            seg.style.backgroundColor = '';
            const lit = i < vuLevel;
            seg.classList.toggle('is-lit', lit);
            seg.classList.toggle('is-peak', lit && i >= VU_BARS - 2);
          });
        }
        return;
      }
      const colors = getTheme('split-flap').accentColors;
      const color = colors[accentIndex % colors.length];
      for (const bucket of [leftBars, rightBars]) {
        bucket.forEach((seg) => {
          seg.classList.remove('is-lit', 'is-peak');
          seg.style.backgroundColor = color;
        });
      }
    };
    paintAccents();

    const formatLines = (lines) => {
      const grid = [];
      for (let r = 0; r < rows; r++) {
        const line = lines[r] || '';
        grid.push(justify === 'justify' ? justifyLine(line, cols) : centerLine(line, cols));
      }
      return grid;
    };

    // Push new text to the board. Only changed tiles animate, cascading
    // left→right, top→bottom (like a real flipboard).
    //
    // displayedGrid holds each tile's TARGET char. A tile still mid-flip
    // toward an older target is cut over by set(), which cancels its
    // timers and snaps it to the new char, so the DOM always converges
    // to the newest grid and never stacks a second wave on top.
    const setLines = (lines) => {
      const newGrid = formatLines(lines);
      // The BC-1 chassis prints the row label (the columns before the first
      // gap column) as silkscreen under its window instead of lighting it.
      if (labelCols) {
        const labelEnd = gapCols && gapCols.size ? Math.min(cols, Math.min.apply(null, Array.from(gapCols))) : 0;
        for (let r = 0; r < rows; r++) {
          rowEls[r].dataset.label = newGrid[r].slice(0, labelEnd).join('').trim();
        }
      }
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const target = newGrid[r][c];
          if (target !== displayedGrid[r][c]) {
            // Static glyphs (emoji + the ㎖ unit) snap into place
            // instantly — they must not scramble or flip.
            if (isStaticChar(target)) {
              tiles[r][c].set(target);
            } else {
              const started = tiles[r][c].scrambleTo(target, (r * cols + c) * STAGGER_DELAY);
              if (!started) tiles[r][c].set(target);
            }
        }
      }
    }
    displayedGrid.splice(0, displayedGrid.length, ...newGrid);
      accentIndex++;
      paintAccents();
    };

    const setVuLevel = (level) => {
      vuLevel = level;
      if (currentThemeId === 'ep-bc1') paintAccents();
    };

    const syncTheme = () => {
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          tiles[r][c].set(displayedGrid[r][c]);
        }
      }
      paintAccents();
    };

    // Blank the entire grid. Used by the BC-1 PLAY key to replay the
    // whole cascade from an empty display.
    const clearLines = () => {
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          tiles[r][c].set(' ');
          displayedGrid[r][c] = ' ';
        }
      }
    };

    return { setLines, clearLines, setVuLevel, syncTheme, rows };
  }

  // ── DOM refs ─────────────────────────────────────────────────
  const groundsSlider = document.getElementById('grounds-slider');
  const groundsDisplay = document.getElementById('grounds-display');
  const warningEl = document.getElementById('warning');
  const warningText = document.getElementById('warning-text');
  const quoteSourceEl = document.getElementById('quote-source');
  const themeColorMeta = document.getElementById('theme-color-meta');
  const themeBtns = Array.from(document.querySelectorAll('.theme-btn[data-theme-choice]'));
  // Screen-reader text. The tile grids are aria-hidden (they scramble
  // random characters while flipping), so these carry the real content.
  const boardSummaryEl = document.getElementById('flipboard-summary');
  const quoteSummaryEl = document.getElementById('quote-summary');
  // BC-1 prints the quote on the LED strip's module instead of on a board
  const bcQuoteLedEl = document.getElementById('bc-quote-led');

  currentGrounds = parseInt(groundsSlider.value, 10) || 30;
  const SLIDER_MIN = parseInt(groundsSlider.min, 10) || 15;
  const SLIDER_MAX = parseInt(groundsSlider.max, 10) || 67;

  // Col 1-4 of every recipe row is the printed label (justifyLine pads a
  // 5-wide label field; col 5 is the gap). BC-1 prints them, never lights them.
  const LABEL_COLS = new Set([0, 1, 2, 3]);

  const board = makeBoard(
    document.getElementById('flipboard'),
    document.getElementById('tile-grid'),
    COLS,
    ROWS,
    0,
    'justify',
    new Set(GAP_COLS),
    vuLevelFor(currentGrounds),
    LABEL_COLS
  );

  const quoteBoard = makeBoard(
    document.getElementById('quote-board'),
    document.getElementById('quote-grid'),
    COLS,
    ROWS,
    getTheme('split-flap').accentColors.length, // offset so accent colors differ from the main board
    'center',
    null,
    3
  );
  const setBoard = (lines) => board.setLines(lines);
  const setQuoteBoard = (lines) => quoteBoard.setLines(lines);

  const setQuoteSource = (source) => {
    if (!quoteSourceEl) return;
    const s = (source || '').trim();
    quoteSourceEl.textContent = s ? `— ${s}` : '';
  };

  let entry = ''; // BC-1 keypad entry buffer ('' = nothing typed)

  function updateSliderTrack(grounds) {
    const pct = Math.max(0, Math.min(100, ((grounds - SLIDER_MIN) / (SLIDER_MAX - SLIDER_MIN)) * 100));
    groundsSlider.style.setProperty('--slider-pct', `${pct}%`);
  }

  // ── EP/BC-1 hardware deck ────────────────────────────
  // The BC-1 theme bolts a physical control panel under the display.
  // Everything on it does something (there are no decorative keys or
  // fake I/O legends on this chassis):
  //   keypad 0-9 + ENTER  → type a dose (e.g. 3 · 5 · ENTER = 35 g)
  //   T O C               → TOC = load the 30 g default ("table of contents")
  //                       → O  = OK, same as ENTER · C = clear the entry
  //   CUE 1/2/3           → dose memories (15 / 30 / 60 g)
  //   |◀ ▶|               → ±1 g · JOG → +5 g, wrapping at the slider ends
  //   STOP               → clear the entry buffer
  //   PLAY               → blank the display, replay the full cascade and
  //                       latch the platter spinning (STOP unlatches it)
  //   DOSE / BATCH knobs → indicators, driven by grounds and total output
  //   carafe             → batch fill gauge (hot band + ice band)
  // They are always in the DOM (hidden in the split-flap theme), so the
  // wiring is unconditional and the split-flap theme is untouched.
  const bcEntryEl = document.getElementById('bc-entry');
  const knobDoseEl = document.getElementById('bc-knob-dose');
  const knobBatchEl = document.getElementById('bc-knob-batch');
  const carafeEl = document.getElementById('bc-carafe');
  // The BC-1 LED strip: one smoked red window of 7-segment fields, filled
  // from the same recipe values the flipboard animates.
  const ledFields = {
    dose: document.getElementById('bc-7-dose'),
    hot: document.getElementById('bc-7-hot'),
    ice: document.getElementById('bc-7-ice'),
    totl: document.getElementById('bc-7-totl'),
    batch: document.getElementById('bc-7-batch')
  };
  const platterEl = document.getElementById('bc-platter');
  let seekTimer = null;
  // Every BC-1 key declares its action in a data attribute, so the wiring
  // stays one loop (keypad + ENTER only: the panel has no transport keys).
  const deckBtns = Array.from(document.querySelectorAll('[data-bc-digit], [data-bc-fn]'));

  /** Build (or re-light) one row of 7-segment digits, e.g. '450'. */
  function renderLed(el, text) {
    if (!el) return;
    const codes = sevenSeg(text);
    // The decimal point bar only exists in readouts that use it, so the
    // dose strip never grows a stray dot. Rebuild when the bar set changes.
    const dotKey = codes.some((c) => c.indexOf(SEVEN_SEG_DOT) !== -1) ? 'dot' : '';
    const order = dotKey ? SEVEN_SEG_ORDER.concat(SEVEN_SEG_DOT) : SEVEN_SEG_ORDER;
    if (el.childElementCount !== codes.length || (el.dataset.ledBars || '') !== dotKey) {
      el.textContent = '';
      el.dataset.ledBars = dotKey;
      for (let i = 0; i < codes.length; i++) {
        const digit = document.createElement('span');
        digit.className = 'd7';
        for (const seg of order) {
          const bar = document.createElement('i');
          bar.className = `s7 s7-${seg}`;
          bar.dataset.seg = seg;
          digit.appendChild(bar);
        }
        el.appendChild(digit);
      }
    }
    Array.from(el.children).forEach((digit, i) => {
      const on = codes[i];
      Array.from(digit.children).forEach((bar) => {
        bar.classList.toggle('is-on', on.indexOf(bar.dataset.seg) !== -1);
      });
    });
  }

  /**
   * The daily quote on the same 7-segment module as the readouts (BC-1).
   * Lines come from recipe.js wrapQuote, so the quote wraps identically in
   * both formats; rows are rebuilt when the quote changes (once a day).
   */
  function setQuoteLed(lines) {
    if (!bcQuoteLedEl) return;
    // wrapQuote pads to the split-flap board's fixed row count; the LED
    // module has no fixed rows, so trailing blanks are dropped instead of
    // rendering as empty lines of ghost segments.
    const rows = lines.slice();
    while (rows.length > 1 && rows[rows.length - 1].trim() === '') rows.pop();
    while (bcQuoteLedEl.childElementCount > rows.length) {
      bcQuoteLedEl.removeChild(bcQuoteLedEl.lastChild);
    }
    while (bcQuoteLedEl.childElementCount < rows.length) {
      const row = document.createElement('div');
      row.className = 'bc-led7-line';
      bcQuoteLedEl.appendChild(row);
    }
    Array.from(bcQuoteLedEl.children).forEach((row, i) => renderLed(row, rows[i]));
  }

  /** Platter spin: a live readout of the mechanism - it turns while a new
      dose is cascading through the display, then settles. */
  function setPlatterSpinning(on) {
    if (!platterEl) return;
    platterEl.classList.toggle('is-spinning', Boolean(on));
    platterEl.setAttribute('aria-label', on ? 'Platter spinning' : 'Platter stopped');
  }

  function pulsePlatter() {
    if (!platterEl) return;
    setPlatterSpinning(true);
    clearTimeout(seekTimer);
    seekTimer = setTimeout(() => setPlatterSpinning(false), 900);
  }

  function renderHardware(grounds) {
    const r = recipeFor(grounds);
    if (bcEntryEl) {
      // The dose input uses the same 7-segment module as the strip, so the
      // armed entry reads like the rest of the panel. While nothing is
      // typed it shows the live dose.
      const pending = entryToGrounds(entry, SLIDER_MIN, SLIDER_MAX);
      renderLed(bcEntryEl, pad3(pending === null ? grounds : pending));
    }
    if (knobDoseEl) knobDoseEl.style.setProperty('--knob-angle', `${knobAngle(grounds, SLIDER_MIN, SLIDER_MAX)}deg`);
    if (knobBatchEl && r.valid) knobBatchEl.style.setProperty('--knob-angle', `${knobAngle(r.total, 0, MAX_BATCH_GRAMS)}deg`);
    // The carafe is this panel's level meter: it fills to the batch output
    // against the max batch, hot brew on the bottom and ice on top.
    if (carafeEl) {
      const g = carafeFill(r.total, r.hot, MAX_BATCH_GRAMS);
      carafeEl.style.setProperty('--fill-h', `${g.fill}%`);
      carafeEl.style.setProperty('--hot-h', `${g.hot}%`);
      carafeEl.setAttribute('aria-label', r.valid
        ? `Batch gauge: ${r.total} ml total of ${MAX_BATCH_GRAMS} ml maximum, ${r.hot} ml hot and ${r.ice} ml ice`
        : 'Batch gauge: no batch');
    }
    // LED strip fields — the dose is what the pad is arming, the rest is the
    // batch that dose produces. '-' keeps an unusable field honest.
    renderLed(ledFields.dose, pad3(grounds));
    renderLed(ledFields.hot, r.valid ? pad3(r.hot) : '---');
    renderLed(ledFields.ice, r.valid ? pad3(r.ice) : '---');
    renderLed(ledFields.totl, r.valid ? (r.total >= 1000 ? String(r.total) : pad3(r.total)) : '---');
    renderLed(ledFields.batch, r.valid
      ? pad3(Math.round((r.total / MAX_BATCH_GRAMS) * 100))
      : '---');
  }

  // Single source of truth for dose changes: the slider stays the
  // accessible control of record, the deck keys write through it.
  function setGrounds(value) {
    const v = clampGrounds(value, SLIDER_MIN, SLIDER_MAX);
    groundsSlider.value = String(v);
    currentGrounds = v;
    calculate();
    flushBoard();
    pulsePlatter();
  }

  function commitEntry() {
    const v = entryToGrounds(entry, SLIDER_MIN, SLIDER_MAX);
    entry = '';
    if (v === null) { renderHardware(currentGrounds); return; }
    setGrounds(v);
  }

  function deckAction(btn) {
    const digit = btn.dataset.bcDigit;
    if (digit) {
      entry = pushEntry(entry, digit);
      renderHardware(currentGrounds);
      return;
    }
    switch (btn.dataset.bcFn) {
      case 'enter':
      case 'ok':
        commitEntry();
        break;
      case 'clr':
        entry = '';
        renderHardware(currentGrounds);
        break;
      case 'stop':
        entry = '';
        playing = false;
        clearTimeout(seekTimer);
        setPlatterSpinning(false);
        renderHardware(currentGrounds);
        break;
      case 'toc':
        entry = '';
        setGrounds(30);
        break;
      default:
        break;
    }
  }

  function readSavedTheme() {
    try {
      const q = new URLSearchParams(location.search).get('theme');
      if (q) return q;
      return localStorage.getItem(STORAGE_KEY);
    } catch (_) {
      return null;
    }
  }

  function setTheme(themeId, { persist = true } = {}) {
    const id = resolveTheme(themeId);
    const theme = getTheme(id);
    currentThemeId = id;
    document.documentElement.dataset.theme = id;
    if (themeColorMeta) themeColorMeta.setAttribute('content', theme.themeColor);
    themeBtns.forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.themeChoice === id));
    });
    if (persist) {
      try {
        localStorage.setItem(STORAGE_KEY, id);
      } catch (_) {}
    }
    board.setVuLevel(vuLevelFor(currentGrounds));
    board.syncTheme();
    quoteBoard.syncTheme();
    renderHardware(currentGrounds);
  }

  // ── Core calculation ─────────────────────────────────────────
  function applyRecipe(grounds) {
    setBoard(boardLines(grounds));
    if (boardSummaryEl) boardSummaryEl.textContent = spokenSummary(grounds);
  }

  let boardDebounce = null;
  function calculate() {
    const grounds = parseInt(groundsSlider.value, 10);
    currentGrounds = Number.isFinite(grounds) ? grounds : 30;
    updateSliderTrack(currentGrounds);
    board.setVuLevel(vuLevelFor(grounds));
    renderHardware(grounds);

    // Update the plain controls instantly.
    const r = recipeFor(grounds);
    groundsDisplay.textContent = r.valid ? `${grounds} g` : '—';
    warningEl.hidden = !(r.valid && r.warning);
    warningText.textContent = 'Total exceeds 1 L max batch. Reduce grounds.';
    if (!r.valid) return;

    // Debounce the flipboard: slider input fires on every tick while
    // dragging, which would queue up a flip animation per value.
    // Wait for the user to pause (or release) before animating.
    if (boardDebounce) clearTimeout(boardDebounce);
    boardDebounce = setTimeout(() => {
      boardDebounce = null;
      applyRecipe(grounds);
    }, 140);
  }

  function flushBoard() {
    if (boardDebounce) {
      clearTimeout(boardDebounce);
      boardDebounce = null;
      applyRecipe(parseInt(groundsSlider.value, 10));
    }
  }

  // ── Load-time flipboard reveal ───────────────────────────────
  // Boards start blank; every tile flips in with a staggered cascade.
  // Input during the cascade is safe: setLines() cuts in-flight tiles
  // over to the newest target.
  function runResetAnimation() {
    const grounds = parseInt(groundsSlider.value, 10) || 30;
    currentGrounds = grounds;
    updateSliderTrack(grounds);
    board.setVuLevel(vuLevelFor(grounds));
    renderHardware(grounds);
    const today = quoteOfToday();
    setQuoteSource(today.source);
    applyRecipe(grounds);
    setQuoteBoard(wrapQuote(today.text));
    setQuoteLed(wrapQuote(today.text));
    if (quoteSummaryEl) quoteSummaryEl.textContent = today.text;
  }

  // ── Update check ───────────────────────────────────────────────────
  // GitHub Pages caches css/js; index.html is always fresh and carries
  // ?v= cache-busters, so a normal load picks up new builds. This covers
  // the rest: if the deployed version.json (fetched no-store, so always
  // the server truth) differs from the running bundle, offer a reload.
  function checkForUpdate() {
    fetch('version.json', { cache: 'no-store' })
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (data) {
        if (!data || !data.version || data.version === window.APP_VERSION) return;
        var banner = document.getElementById('update-banner');
        var text = document.getElementById('update-banner-text');
        var btn = document.getElementById('btn-update-reload');
        if (!banner || !text || !btn) return;
        text.textContent = 'New version available (' + data.version + ').';
        banner.hidden = false;
        btn.addEventListener('click', function () { location.reload(); });
      })
      .catch(function () { /* offline — stay silent */ });
  }
  checkForUpdate();

  // ── Wiring ───────────────────────────────────────────────────
  // BC-1 hardware deck + LED readouts.
  deckBtns.forEach((btn) => btn.addEventListener('click', () => deckAction(btn)));
  themeBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      setTheme(btn.dataset.themeChoice, { persist: true });
    });
  });
  groundsSlider.addEventListener('input', calculate);
  groundsSlider.addEventListener('change', flushBoard);
  setTheme(readSavedTheme() || document.documentElement.dataset.theme, { persist: false });
  updateSliderTrack(currentGrounds);
  runResetAnimation();
})();
