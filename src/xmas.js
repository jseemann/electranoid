// Seemann Christmas Challenge: same block layouts as the original levels,
// recolored. Only plain blocks (values 1-10) change; they all score 25 and
// can drop pellets, so play is unchanged. Bronze (11), silver (12) and
// gold (13) keep their colors because their colors tell you how they behave.
//
// Plain block colors: 1 green, 2 red, 3 gold, 4 cyan, 5 blue, 6 dark grey,
// 7 light grey, 8 orange, 9 purple, 10 magenta.

export const THEME = 'christmas';     // set to '' for the original colors

const G = 1, R = 2, Y = 3, W = 7;     // green, red, gold, light grey ("snow")

// value maps per level (1-based level numbers), for the simple cases
const MAPS = {
  3: { 5: G, 2: R, 1: Y, 9: R },                                  // holly
  4: { 8: R, 1: G, 6: Y, 10: R, 3: G, 2: Y },                     // ribbon stripes
  5: { 3: R, 7: G, 10: Y, 4: R, 6: G, 9: R, 8: G, 1: Y, 2: R, 5: G },
  6: { 5: G, 10: R, 1: Y, 7: Y, 8: R, 2: G, 3: Y, 9: Y },          // two halves and a star
  7: { 2: R, 1: G, 8: Y, 5: R, 9: G, 10: Y },                     // stripes between the silver
  8: { 6: Y, 10: R, 7: G, 4: R, 1: G, 5: R, 8: G, 9: Y, 2: Y },    // a wrapped present
  9: { 6: R, 5: G, 2: R },                                        // wreath with a red bow
  10: { 1: R, 5: G, 2: R, 9: G, 7: Y },                           // garland rows
};

// map is 14 columns x 17 rows, stored column-major (index = col*17 + row)
export function themeLevel(level, map) {
  if (THEME !== 'christmas') return map;
  const at = (c, r) => c * 17 + r;
  const plain = v => v >= 1 && v <= 10;
  const n = level + 1;
  for (let c = 0; c < 14; c++) for (let r = 0; r < 17; r++) {
    const i = at(c, r), v = map[i];
    if (!plain(v)) continue;
    let out = v;
    if (n === 1) {
      // Christmas tree: gold star, solid green tree with a few ornaments
      // placed in mirror pairs, a trunk in the middle of a plain base row
      const ornaments = { '5,5': R, '8,5': R, '4,6': Y, '9,6': Y, '3,7': R, '10,7': R, '6,7': Y, '7,7': Y,
        '2,8': Y, '11,8': Y, '5,8': R, '8,8': R };
      if (r <= 3) out = Y;
      else if (r <= 8) out = ornaments[c + ',' + r] || G;
      else out = (c === 6 || c === 7) ? W : 6;
    } else if (n === 2) {
      // three baubles and a candy cane
      if (c <= 3 && r <= 6) out = v === 2 ? R : Y;                       // red bauble, gold middle
      else if (c >= 5 && c <= 8 && r >= 4 && r <= 10) out = v === 7 ? G : R;  // green bauble, red middle
      else if (c >= 10 && r <= 8 && (v === 5 || v === 6)) out = v === 5 ? Y : R;  // gold bauble
      else out = (c + r) % 2 ? R : W;                                    // candy cane
    } else if (MAPS[n] && MAPS[n][v]) out = MAPS[n][v];
    map[i] = out;
  }
  return map;
}
