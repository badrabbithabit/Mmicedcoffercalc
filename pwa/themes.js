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

  const THEMES = [
    {
      id: 'split-flap',
      label: 'FLAP',
      themeColor: '#000000',
      scrambleMode: 'split-flap',
      scrambleColors: ['#00AAFF', '#00FFCC', '#AA00FF', '#FF2D00', '#FFCC00', '#FFFFFF'],
      accentColors: ['#00FF7F', '#FF4D00', '#AA00FF', '#00AAFF', '#00FFCC']
    },
    {
      id: 'ep-bc1',
      label: 'BC-1',
      themeColor: '#d4d4d0',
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

  /** Map grounds weight (min..max) to an integer VU bar count (1..bars, or 0 if invalid). */
  function vuLevelFor(grounds, bars = VU_BARS, min = 15, max = 60) {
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
    THEMES,
    resolveTheme,
    getTheme,
    vuLevelFor
  };
});
