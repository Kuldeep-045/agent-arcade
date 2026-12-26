// 2048: slide the tiles; equal ones merge. Turn-based, so it waits for you.
const N = 4;
// The board is painted in half-height pixels (▀ ▄), so tiles glide smoothly up and down too.
const TW = 10, TH = 6; // tile size: columns × half rows
const SX = TW + 2, SY = TH + 2; // distance from one tile to the next
const PW = N * SX, PH = N * SY - 2;
const SLIDE = 170, POP = 110; // ms: tiles glide, then merged tiles pop and the new one grows
const EMPTY = 236;
// Tile background (256-colour), from cool to hot as the numbers grow; LIGHT ones get white text.
const TONE = { 2: 254, 4: 223, 8: 216, 16: 209, 32: 203, 64: 160, 128: 229, 256: 227, 512: 220, 1024: 214, 2048: 46 };
const LIGHT = new Set([32, 64]);
const bg = (v) => TONE[v] || 93;
const ink = (v) => (LIGHT.has(v) || !TONE[v] ? 231 : 16);
const KEYS = { up: 'up', w: 'up', down: 'down', s: 'down', left: 'left', a: 'left', right: 'right', d: 'right' };

function spawn(s) {
  const free = s.cells.flatMap((v, i) => (v ? [] : [i]));
  if (!free.length) return -1;
  const at = free[Math.floor(Math.random() * free.length)];
  s.cells[at] = Math.random() < 0.9 ? 2 : 4;
  return at;
}

// The four lines of cell indexes, each listed from the edge the tiles slide towards.
const lines = (dir) => Array.from({ length: N }, (_, a) => Array.from({ length: N }, (_, b) => {
  const c = dir === 'right' || dir === 'down' ? N - 1 - b : b;
  return dir === 'left' || dir === 'right' ? a * N + c : c * N + a;
}));

// Slides one line towards its start. Each tile merges at most once per move.
// `to` says where each tile of the line ends up, for the animation.
export function slide(line) {
  const row = [], to = [];
  let gained = 0, open = false; // open: the last tile in row can still merge
  line.forEach((v, i) => {
    if (!v) return;
    if (open && row[row.length - 1] === v) { row[row.length - 1] = v * 2; gained += v * 2; open = false; }
    else { row.push(v); open = true; }
    to[i] = row.length - 1;
  });
  while (row.length < line.length) row.push(0);
  return { row, gained, to };
}

const stuck = (cells) => cells.every((v, i) => v
  && (i % N === N - 1 || cells[i + 1] !== v)
  && (i + N >= N * N || cells[i + N] !== v));

export default {
  id: '2048',
  name: '2048',
  blurb: 'slide and merge the tiles',
  help: 'arrows or WASD slide',
  turnBased: true,

  start() {
    const s = { cells: Array(N * N).fill(0), score: 0, over: false, anim: null };
    spawn(s);
    spawn(s);
    return s;
  },

  // Nothing moves by itself; ticks only run the animation (about 60 frames a second).
  tick(s, now) {
    if (s.anim && now >= s.anim.at + SLIDE + POP) s.anim = null;
    if (s.anim) return 16;
    s.over = stuck(s.cells); // after the last slide has been seen
    return 100;
  },

  key(s, k) {
    const dir = KEYS[k.toLowerCase()];
    if (!dir || s.over) return;
    const cells = [...s.cells], tiles = [], merged = [];
    let gain = 0;
    for (const at of lines(dir)) {
      const { row, gained, to } = slide(at.map((i) => s.cells[i]));
      gain += gained;
      at.forEach((i, j) => {
        cells[i] = row[j];
        if (s.cells[i]) tiles.push({ v: s.cells[i], from: i, to: at[to[j]] });
      });
    }
    if (tiles.every((t) => t.from === t.to)) return;
    tiles.forEach((t, i) => { if (tiles.some((u, j) => j < i && u.to === t.to)) merged.push(t.to); });
    s.cells = cells;
    s.score += gain;
    // A key pressed mid-glide simply starts the next one, so fast play never lags.
    s.anim = { at: Date.now(), tiles, merged, born: spawn(s) };
  },

  draw(s, now = Date.now()) {
    const px = Array.from({ length: PH }, () => Array(PW).fill(null)); // colour of each half-height pixel
    const text = new Map(); // "row,column" → [character, colour]
    const box = (x, y, w, h, c) => {
      for (let j = Math.max(0, y); j < Math.min(PH, y + h); j++) for (let i = Math.max(0, x); i < Math.min(PW, x + w); i++) px[j][i] = c;
    };
    // grow: 0 is full size; -1 is a tile about to appear; above 0 is a pop past its edges
    const tile = (v, x, y, grow = 0) => {
      const dx = grow > 0 ? 1 : Math.round((-grow * TW) / 2), dy = grow > 0 ? 1 : Math.round((-grow * TH) / 2);
      if (grow > 0) box(x - 1, y - 1, TW + 2, TH + 2, bg(v));
      else box(x + dx, y + dy, TW - 2 * dx, TH - 2 * dy, bg(v));
      const row = (y + 2 + (y & 1)) >> 1; // a row the tile fully covers
      for (let i = 0; i < TW; i++) text.delete(`${row},${x + i}`);
      if (grow < -0.4) return;
      const t = String(v), left = x + ((TW - t.length) >> 1);
      [...t].forEach((ch, i) => text.set(`${row},${left + i}`, [ch, ink(v)]));
    };
    const X = (i) => 1 + (i % N) * SX, Y = (i) => Math.floor(i / N) * SY;

    for (let i = 0; i < N * N; i++) box(X(i), Y(i), TW, TH, EMPTY);
    const a = s.anim, t = a ? now - a.at : Infinity;
    if (t < SLIDE) {
      const p = 1 - (1 - t / SLIDE) ** 2; // starts fast, settles gently
      const mix = (from, to) => Math.round(from + (to - from) * p);
      // Still tiles first, so the moving ones pass over them.
      for (const m of [...a.tiles].sort((q, r) => (q.from !== q.to) - (r.from !== r.to))) tile(m.v, mix(X(m.from), X(m.to)), mix(Y(m.from), Y(m.to)));
    } else {
      const p = a ? Math.min(1, (t - SLIDE) / POP) : 1;
      s.cells.forEach((v, i) => {
        if (v) tile(v, X(i), Y(i), p >= 1 ? 0 : i === a.born ? p - 1 : a.merged.includes(i) ? 1 : 0);
      });
    }

    const rows = [];
    for (let y = 0; y < PH; y += 2) {
      let line = '', last = '';
      for (let x = 0; x < PW; x++) {
        const top = px[y][x], low = px[y + 1][x], ch = text.get(`${y >> 1},${x}`);
        let style, c;
        if (ch) { c = ch[0]; style = `1;38;5;${ch[1]};48;5;${top ?? low}`; }
        else if (top === low) { c = ' '; style = top === null ? '' : `48;5;${top}`; }
        else if (top === null) { c = '▄'; style = `38;5;${low}`; }
        else { c = '▀'; style = `38;5;${top}` + (low === null ? '' : `;48;5;${low}`); }
        if (style !== last) { line += `\x1b[0${style && ';' + style}m`; last = style; }
        line += c;
      }
      rows.push(line + '\x1b[0m');
    }
    return rows;
  },

  score: (s) => s.score,
  status: (s) => `tile ${Math.max(...s.cells)}`,
};
