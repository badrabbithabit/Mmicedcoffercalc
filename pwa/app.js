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
 */

(() => {
  'use strict';

  // ── Shared pure logic (recipe.js & themes.js) ─────────────────
  const {
    recipeFor, boardLines, wrapQuote, justifyLine, centerLine, spokenSummary, quoteOfToday,
    COLS, ROWS, GAP_COLS, STATIC_CHARS
  } = window.Recipe;
  const {
    STORAGE_KEY, VU_BARS, resolveTheme, getTheme, vuLevelFor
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
  function createTile(col = 0, gapCols = null) {
    const el = document.createElement('div');
    el.className = 'tile';
    const isGapCol = gapCols ? gapCols.has(col) : false;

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

        // A newer setLines() cancelled our previous wave; this call is
        // part of the replacement wave and must not start on top of it.
        if (pendingFlip) return false;

        if (activeFlips >= MAX_QUEUED_FLIPS) return false;

        clearScramble();
        pendingFlip = true;

        const commit = () => {
          const blank = isGapCol && target === ' ';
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
  function makeBoard(zoneEl, gridEl, cols, rows, accentIndexStart, justify, gapCols = null, initialVu = 3) {
    gridEl.style.setProperty('--grid-cols', cols);
    gridEl.style.setProperty('--grid-rows', rows);

    const tiles = [];
    // What the DOM actually shows right now. Tiles that are mid-flip
    // still display their OLD char, so a new cascade must start from
    // this grid — comparing against the target would double-start.
    const displayedGrid = [];
    for (let r = 0; r < rows; r++) {
      const row = [];
      for (let c = 0; c < cols; c++) {
        const t = createTile(c, gapCols);
        t.set(' ');
        gridEl.appendChild(t.el);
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

    return { setLines, setVuLevel, syncTheme, rows };
  }

  // ── DOM refs ─────────────────────────────────────────────────
  const groundsSlider = document.getElementById('grounds-slider');
  const groundsDisplay = document.getElementById('grounds-display');
  const warningEl = document.getElementById('warning');
  const warningText = document.getElementById('warning-text');
  const quoteSourceEl = document.getElementById('quote-source');
  const spindleEl = document.getElementById('bc1-spindle');
  const themeColorMeta = document.getElementById('theme-color-meta');
  const themeBtns = Array.from(document.querySelectorAll('.theme-btn[data-theme-choice]'));
  // Screen-reader text. The tile grids are aria-hidden (they scramble
  // random characters while flipping), so these carry the real content.
  const boardSummaryEl = document.getElementById('flipboard-summary');
  const quoteSummaryEl = document.getElementById('quote-summary');

  currentGrounds = parseInt(groundsSlider.value, 10) || 30;
  const SLIDER_MIN = parseInt(groundsSlider.min, 10) || 15;
  const SLIDER_MAX = parseInt(groundsSlider.max, 10) || 60;

  const board = makeBoard(
    document.getElementById('flipboard'),
    document.getElementById('tile-grid'),
    COLS,
    ROWS,
    0,
    'justify',
    new Set(GAP_COLS),
    vuLevelFor(currentGrounds)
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

  let spindleTimer = null;
  function pulseSpindle() {
    if (!spindleEl || prefersReducedMotion || currentThemeId !== 'ep-bc1') return;
    if (spindleTimer) clearTimeout(spindleTimer);
    spindleEl.classList.remove('is-spinning');
    void spindleEl.offsetWidth;
    spindleEl.classList.add('is-spinning');
    spindleTimer = setTimeout(() => {
      spindleEl.classList.remove('is-spinning');
      spindleTimer = null;
    }, 750);
  }

  function updateSliderTrack(grounds) {
    const pct = Math.max(0, Math.min(100, ((grounds - SLIDER_MIN) / (SLIDER_MAX - SLIDER_MIN)) * 100));
    groundsSlider.style.setProperty('--slider-pct', `${pct}%`);
  }

  function readSavedTheme() {
    try {
      return localStorage.getItem(STORAGE_KEY);
    } catch (_) {
      return null;
    }
  }

  function setTheme(themeId, { persist = true, pulse = false } = {}) {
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
    if (pulse) pulseSpindle();
  }

  // ── Core calculation ─────────────────────────────────────────
  function applyRecipe(grounds) {
    setBoard(boardLines(grounds));
    if (boardSummaryEl) boardSummaryEl.textContent = spokenSummary(grounds);
    pulseSpindle();
  }

  let boardDebounce = null;
  function calculate() {
    const grounds = parseInt(groundsSlider.value, 10);
    currentGrounds = Number.isFinite(grounds) ? grounds : 30;
    updateSliderTrack(currentGrounds);
    board.setVuLevel(vuLevelFor(grounds));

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
    const today = quoteOfToday();
    setQuoteSource(today.source);
    applyRecipe(grounds);
    setQuoteBoard(wrapQuote(today.text));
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
  themeBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      setTheme(btn.dataset.themeChoice, { persist: true, pulse: true });
    });
  });
  groundsSlider.addEventListener('input', calculate);
  groundsSlider.addEventListener('change', flushBoard);
  setTheme(readSavedTheme() || document.documentElement.dataset.theme, { persist: false, pulse: false });
  updateSliderTrack(currentGrounds);
  runResetAnimation();
})();
