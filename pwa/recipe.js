/**
 * recipe.js — pure coffee-ratio math + split-flap line formatting.
 *
 * Shared by the PWA (app.js) and the Node test suite (tests.js) so the
 * tests exercise the EXACT code that ships, not a copy of it.
 *
 * UMD: loads as a classic script in the browser (window.Recipe) and as a
 * CommonJS module in Node. No DOM dependencies.
 *
 * Also holds the board layout (justifyLine/centerLine), the quote list
 * and quote-of-the-day, and the screen-reader summary, so all of it is
 * covered by tests.
 *
 * ── Formula (hard-coded Japanese Iced Coffee) ───────────────────
 * totalWater  = grounds × 15
 * hotWater    = totalWater × 0.60
 * ice         = totalWater × 0.40
 * totalOutput = hotWater + ice
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.Recipe = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ── Formula constants ────────────────────────────────────────
  const BREW_RATIO = 15;    // 1:15 total liquid per gram of grounds
  const ICE_PERCENT = 40;   // 40% ice / 60% hot water split
  // Moccamaster KBG (non-insulated, glass carafe) capacity: 1.25 L /
  // 40 oz reservoir + carafe → 1250 g max total output.
  const MAX_BATCH_GRAMS = 1250;

  // Board layout shared by the PWA and the tests.
  const COLS = 11;
  const ROWS = 4;
  // 0-based columns rendered as no-tile gaps (the flipboard "space").
  const GAP_COLS = [4, 6];
  // Static (non-flipboard) tiles — emoji and the unit letter.
  const STATIC_CHARS = ['\u{1FAD8}', '♨', '❄', '\u{1F964}', '㎖'];

  // One recipe for a given grounds weight. Invalid input → null values
  // (the UI renders "—" and the tests assert null).
  function recipeFor(grounds) {
    if (!Number.isFinite(grounds) || grounds <= 0) {
      return { valid: false, grounds: null, hot: null, ice: null, total: null, warning: false };
    }
    const totalWater = grounds * BREW_RATIO;
    const hot = totalWater * ((100 - ICE_PERCENT) / 100);
    const ice = totalWater * (ICE_PERCENT / 100);
    const total = hot + ice;
    return {
      valid: true,
      grounds: Math.round(grounds),
      hot: Math.round(hot),
      ice: Math.round(ice),
      total: Math.round(total),
      warning: total > MAX_BATCH_GRAMS
    };
  }

  // The four recipe board lines: DOSE / HOT / ICE / TOTL.
  // Layout (11 cols, gaps at 5 & 7, 1-based):
  //   DOSE 🫘 30G    | cols 1..5 label, col 6 emoji, cols 7..11 value+unit
  //   TOTL \u{1F964} 450㎖ | same layout, unit ㎖ (U+3396, ml)
  function boardLines(grounds) {
    const r = recipeFor(grounds);
    if (!r.valid) {
      return ['DOSE \u{1FAD8} —G', 'HOT ♨ —㎖', 'ICE ❄ —G', 'TOTL \u{1F964} —㎖'];
    }
    const totl = r.total >= 1000
      ? `${(r.total / 1000).toFixed(1)}L`
      : `${r.total}㎖`;
    return [
      `DOSE \u{1FAD8}${r.grounds}G`,
      `HOT ♨${r.hot}㎖`,
      `ICE ❄${r.ice}G`,
      `TOTL \u{1F964}${totl}`
    ];
  }

  // Fit a quote onto the quote board's fixed COLS×ROWS grid:
  // longest line ≤ COLS chars, up to ROWS lines. A word longer than a
  // line is hard-split with a hyphen. If the quote still needs more
  // lines, the final line is truncated with "…" so nothing is ever
  // silently cut off.
  function wrapQuote(quote) {
    const words = [];
    for (let w of String(quote).toUpperCase().split(' ').filter(Boolean)) {
      while (w.length > COLS) {
        words.push(w.slice(0, COLS - 1) + '-');
        w = w.slice(COLS - 1);
      }
      words.push(w);
    }
    const lines = [];
    let line = '';
    for (const w of words) {
      if (line && line.length + 1 + w.length > COLS) {
        lines.push(line);
        line = w;
      } else {
        line = line ? line + ' ' + w : w;
      }
    }
    if (line) lines.push(line);

    if (lines.length > ROWS) {
      const kept = lines.slice(0, ROWS);
      kept[ROWS - 1] = kept[ROWS - 1].slice(0, COLS - 1).trimEnd() + '…';
      lines.length = 0;
      lines.push(...kept);
    }

    while (lines.length < ROWS) lines.push(' ');
    return lines.slice(0, ROWS);
  }

  // ── Board layout ─────────────────────────────────────────────
  // Pad or cut an array of cells to exactly `cols`.
  function fit(cells, cols) {
    return cells.length >= cols
      ? cells.slice(0, cols)
      : cells.concat(Array(cols - cells.length).fill(' '));
  }

  // Data row "LABEL EMOJI VALUE" → cells. Chars are Unicode code
  // points, so a 2-unit emoji still counts as ONE cell.
  //   cols 1..5  → LABEL (left-aligned)
  //   col  6     → EMOJI (pinned for every row)
  //   cols 7..11 → VALUE (digits + unit), right-aligned so the unit
  //                lands on col 10, never the no-tile gap col 11.
  function justifyLine(line, cols = COLS) {
    const chars = Array.from(String(line).toUpperCase());
    const spIdx = chars.indexOf(' ');
    if (spIdx <= 0) return fit(chars, cols);
    const label = chars.slice(0, spIdx);
    const emoji = chars.slice(spIdx + 1, spIdx + 2);
    const value = chars.slice(spIdx + 2);
    return fit(label.concat(
      Array(Math.max(0, 5 - label.length)).fill(' '),
      emoji,
      Array(Math.max(0, 5 - value.length)).fill(' '),
      value), cols);
  }

  // Centre a line of text on the board (used by the quote board).
  function centerLine(line, cols = COLS) {
    const chars = Array.from(String(line).toUpperCase());
    const pad = Math.max(0, cols - chars.length);
    const left = Math.floor(pad / 2);
    return fit(Array(left).fill(' ').concat(chars), cols);
  }

  // Plain-language version of the board for screen readers (the
  // tile grid itself is aria-hidden because it scrambles while flipping).
  function spokenSummary(grounds) {
    const r = recipeFor(grounds);
    if (!r.valid) return 'No valid recipe.';
    return `Dose ${r.grounds} grams. Hot water ${r.hot} milliliters. ` +
      `Ice ${r.ice} grams. Total ${r.total} milliliters.`;
  }

  // ── Daily quote ──────────────────────────────────────────────
  // Short quotes that fit the 11×4 board (tests enforce it). Only
  // attribute a quote when the source is verified; otherwise 'Unknown'.
  const QUOTES = [
    { text: 'I like big coffee and I cannot lie', source: 'Unknown' },
    { text: 'Coffee is a language in itself', source: 'Unknown' },
    { text: 'Coffee first, then problems', source: 'Unknown' },
    { text: 'Life begins after coffee', source: 'Unknown' },
    { text: 'Coffee: the elixir of life', source: 'Unknown' },
    { text: 'Good coffee is only a cup away', source: 'Unknown' },
    { text: 'Coffee is my therapy', source: 'Unknown' },
    { text: 'No coffee, no show', source: 'Unknown' },
    { text: 'But first, coffee', source: 'Unknown' },
    { text: 'The ideal life is books and coffee', source: 'Unknown' },
    { text: 'May your coffee be strong', source: 'Unknown' },
    { text: 'Coffee is a hug for your stomach', source: 'Unknown' },
    { text: 'Life is too short for bad coffee', source: 'Unknown' },
    { text: 'Rise and grind', source: 'Unknown' },
    { text: 'Death before decaf', source: 'Unknown' },
    { text: 'Decaf is just sadness', source: 'Unknown' },
    { text: 'Espresso yourself', source: 'Unknown' },
    { text: 'Where there is coffee, there is hope', source: 'Unknown' },
    { text: 'Coffee is a hug in a mug', source: 'Unknown' },
    { text: 'A yawn is a silent scream for coffee', source: 'Unknown' },
    { text: 'Humanity runs on coffee', source: 'Unknown' },
    { text: 'Stay strong, drink coffee', source: 'Unknown' },
    { text: 'Keep calm and drink coffee', source: 'Unknown' },
    { text: 'Coffee: because adulting is hard', source: 'Unknown' },
    { text: 'Coffee is always a good idea', source: 'Unknown' },
    { text: 'Good ideas start with coffee', source: 'Unknown' },
    { text: 'Coffee makes mornings possible', source: 'Unknown' },
    { text: 'Today is sponsored by coffee', source: 'Unknown' },
    { text: 'Fear no bean', source: 'Unknown' },
    { text: 'Trust me, you can dance after coffee', source: 'Unknown' },
    { text: 'Brew-tiful day ahead', source: 'Unknown' },
    { text: 'Sip happens', source: 'Unknown' },
    { text: 'Coffee, because murder is wrong', source: 'Unknown' },
    { text: 'Hot coffee, cold morning, warm heart', source: 'Unknown' },
    { text: 'Coffee brings people together', source: 'Unknown' },
    { text: 'Better latte than never', source: 'Unknown' },
    { text: 'Everything is better with coffee', source: 'Unknown' },
    { text: 'The best things in life are brewed', source: 'Unknown' },
    { text: 'Wake up and smell the coffee', source: 'Unknown' },
    { text: 'Coffee is my love language', source: 'Unknown' },
    { text: 'Espresso now, panic later', source: 'Unknown' },
    { text: 'I drink coffee for your protection', source: 'Unknown' },
    { text: 'Coffee: a hug from the inside', source: 'Unknown' },
    { text: 'Slow down and enjoy your coffee', source: 'Unknown' },
    { text: 'Grind now, sip later', source: 'Unknown' },
    { text: 'One cup at a time', source: 'Unknown' },
    { text: 'Small sips, big days', source: 'Unknown' },
    { text: 'Good days start with great coffee', source: 'Unknown' },
    { text: 'Coffee is a daily ritual', source: 'Unknown' },
    { text: 'Dream big, brew bigger', source: 'Unknown' },
    { text: 'Mondays are better with coffee', source: 'Unknown' },
    { text: 'Strong coffee, stronger you', source: 'Unknown' },
    { text: 'Drink coffee, be awesome', source: 'Unknown' },
    { text: 'Coffee is the fuel of ideas', source: 'Unknown' },
    { text: 'Blessed are the coffee makers', source: 'Unknown' },
    { text: 'Coffee, the sweet smell of morning', source: 'Unknown' },
    { text: 'Coffee, the ultimate wake-up call', source: 'Unknown' },
    { text: 'Never doubt a good cup of coffee', source: 'Unknown' },
    { text: 'Let all things be done with coffee', source: 'Unknown' },
    { text: 'Calm mind, full cup', source: 'Unknown' },
    { text: 'Stir the cup, start the day', source: 'Unknown' },
    { text: 'Brewed with care, sipped with joy', source: 'Unknown' },
    { text: 'Pour. Sip. Repeat.', source: 'Unknown' },
    { text: 'The aroma of coffee is a promise', source: 'Unknown' },
    { text: 'Coffee is a warm blanket in a cup', source: 'Unknown' },
    { text: 'Make today a good brew', source: 'Unknown' },
  ];

  // Day of the year from the LOCAL calendar date. Computed in UTC so
  // daylight-saving shifts can't move the rollover off midnight.
  function dayOfYear(date) {
    const d = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
    return Math.round((d - Date.UTC(date.getFullYear(), 0, 0)) / 86400000);
  }

  function quoteOfToday(date = new Date()) {
    return QUOTES[dayOfYear(date) % QUOTES.length];
  }

  return {
    BREW_RATIO,
    ICE_PERCENT,
    MAX_BATCH_GRAMS,
    COLS,
    ROWS,
    GAP_COLS,
    STATIC_CHARS,
    recipeFor,
    boardLines,
    wrapQuote,
    justifyLine,
    centerLine,
    spokenSummary,
    QUOTES,
    dayOfYear,
    quoteOfToday
  };
});
