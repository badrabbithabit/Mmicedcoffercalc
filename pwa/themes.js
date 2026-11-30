/**
 * themes.js — visual theme registry and hardware VU level mapping.
 *
 * Shared by the PWA (app.js) and the Node test suite (tests.js) so theme
 * resolution and VU meter math stay tested and single-source.
 *
 * UMD: loads as a classic script in the browser (window.Themes) and as a
 * CommonJS module in Node. No DOM dependencies.
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.Themes = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const STORAGE_KEY = 'brh-theme';
  const DEFAULT_THEME = 'split-flap';
  const VU_BARS = 6;

  // `layout` drives the JS side of the theme, not just colors:
  //   'flap'    — mechanical split-flap board, every cell scrambles
  //   'chassis' — EP/BC-1 hardware panel: the recipe grid reads as a
  //              lit LED display, so the printed row labels (cols 1-4)
  //              never scramble or flip; only lit segments animate.
  const THEMES = [
    {
      id: 'split-flap',
      label: 'FLAP',
      themeColor: '#000000',
      layout: 'flap',
      scrambleMode: 'split-flap',
      scrambleColors: ['#00AAFF', '#00FFCC', '#AA00FF', '#FF2D00', '#FFCC00', '#FFFFFF'],
      accentColors: ['#00FF7F', '#FF4D00', '#AA00FF', '#00AAFF', '#00FFCC']
    },
    {
      id: 'ep-bc1',
      label: 'BC-1',
      themeColor: '#c9cacb',
      layout: 'chassis',
      scrambleMode: 'led',
      scrambleColors: ['#ff2a1a', '#ff551a', '#c91810', '#ff7a1a', '#ff2a1a'],
      accentColors: ['#ff2a1a']
    }
  ];

  const THEME_MAP = new Map(THEMES.map((t) => [t.id, t]));

  /** Return a valid theme id, falling back to DEFAULT_THEME. */
  function resolveTheme(candidate) {
    return typeof candidate === 'string' && THEME_MAP.has(candidate)
      ? candidate
      : DEFAULT_THEME;
  }

  /** Return the theme descriptor object for a given theme id. */
  function getTheme(id) {
    return THEME_MAP.get(resolveTheme(id));
  }

  // ── BC-1 hardware deck: pure helpers ─────────────────────────
  // The BC-1 theme adds a phone-order keypad (digits, CLR, ±1 g,
  // DEFAULT 30, ENTER) on top of the slider. All the number handling
  // lives here so the tests can exercise it.
  const ENTRY_MAX_DIGITS = 3;

  /** Round to an integer inside [min..max]; invalid input falls back to min. */
  function clampGrounds(value, min = 15, max = 67) {
    const n = Math.round(Number(value));
    if (!Number.isFinite(n)) return min;
    return Math.min(max, Math.max(min, n));
  }

  /** Step a dose by delta; with wrap the ends fold back into range. */
  function stepGrounds(value, delta, min = 15, max = 67, wrap = false) {
    let n = clampGrounds(value, min, max) + Math.round(delta);
    if (wrap) {
      if (n > max) n = min + (n - max) - 1;
      else if (n < min) n = max - (min - n) + 1;
    }
    return clampGrounds(n, min, max);
  }

  /** Append a keypad digit to the entry buffer (max 3 digits, no leading zeros). */
  function pushEntry(entry, digit, maxDigits = ENTRY_MAX_DIGITS) {
    const d = String(digit).slice(0, 1);
    const cur = String(entry == null ? '' : entry).replace(/\D/g, '');
    if (!/^[0-9]$/.test(d)) return cur.slice(0, maxDigits);
    let next = (cur + d).replace(/^0+(?=\d)/, '');
    if (next.length > maxDigits) next = next.slice(-maxDigits);
    return next;
  }

  /** Entry buffer -> dose clamped into [min..max]; null when empty/garbage. */
  function entryToGrounds(entry, min = 15, max = 67) {
    const s = String(entry == null ? '' : entry).trim();
    if (!/^[0-9]+$/.test(s)) return null;
    return clampGrounds(parseInt(s, 10), min, max);
  }

  /** Zero-padded 3-digit LED readout text (030, 450, …). */
  function pad3(value) {
    const n = Math.round(Number(value));
    const s = Number.isFinite(n) ? String(Math.abs(n)) : '0';
    return s.padStart(3, '0').slice(-3);
  }

  /**
   * Seven-segment encoding for the BC-1 VFD readout. Segment layout:
   *   aaa       a = top, b = top-right, c = bottom-right, d = bottom,
   *  f   b     e = bottom-left, f = top-left, g = middle.
   *  g   c     A dash is the middle bar only; space / unsupported chars
   *  e   d     light nothing (app.js keeps unlit segments faintly
   *   ddd      visible, exactly like a real VFD).
   */
  const SEVEN_SEG = {
    '0': 'abcdef', '1': 'bc', '2': 'abdeg', '3': 'abcdg', '4': 'bcfg',
    '5': 'acdfg', '6': 'acdefg', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg',
    '-': 'g', ' ': ''
  };
  const SEVEN_SEG_ORDER = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];

  /** Segments to light for one character ('' when it has no glyph). */
  function segmentsFor(char) {
    const ch = String(char);
    return SEVEN_SEG[ch] || '';
  }

  /** Encode a whole readout string, e.g. '450' -> ['ab','abdeg','abcdefg']. */
  function sevenSeg(text) {
    return String(text).split('').map(segmentsFor);
  }

  /**
   * BATCH bar meter on the BC-1 VFD: how many of `bars` segments to light
   * for a batch of `total` against `maxBatch`. Any real batch lights at
   * least one bar; an over-batch pins the meter full; invalid = dark.
   */
  function batchBars(total, maxBatch, bars = 8) {
    const t = Number(total), max = Number(maxBatch), n = Math.floor(Number(bars));
    if (![t, max, n].every(Number.isFinite) || t <= 0 || max <= 0 || n < 1) return 0;
    return Math.min(n, Math.max(1, Math.round((t / max) * n)));
  }

  /** Map grounds weight (min..max) to an integer VU bar count (1..bars, or 0 if invalid). */
  function vuLevelFor(grounds, bars = VU_BARS, min = 15, max = 67) {
    if (!Number.isFinite(grounds) || grounds <= 0 || !Number.isFinite(bars) || bars < 1) {
      return 0;
    }
    const count = Math.floor(bars);
    if (count === 1 || max <= min) return 1;
    const clamped = Math.min(max, Math.max(min, grounds));
    return 1 + Math.round(((clamped - min) / (max - min)) * (count - 1));
  }

  return {
    STORAGE_KEY,
    DEFAULT_THEME,
    VU_BARS,
    ENTRY_MAX_DIGITS,
    THEMES,
    resolveTheme,
    getTheme,
    vuLevelFor,
    clampGrounds,
    stepGrounds,
    pushEntry,
    entryToGrounds,
    pad3,
    batchBars,
    SEVEN_SEG,
    SEVEN_SEG_ORDER,
    segmentsFor,
    sevenSeg
  };
});
