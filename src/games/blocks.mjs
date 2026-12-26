// Block drop: steer the falling blocks and fill whole rows to clear them.
const W = 10, H = 16; // cells; each cell is 2 columns × 1 row on screen
const WELL = 235, GHOST = 239, TRAIL = 238, FLASH = 231;
const LOCK = 300, WIPE = 260, STREAK = 140, SINK = 160; // ms
const SUB = 8; // the well is painted in eighths of a row (▁▂▃…), so everything glides
const PIECES = [
  { c: 80, rows: ['....', '####', '....', '....'] },
  { c: 222, rows: ['##', '##'] },
  { c: 141, rows: ['.#.', '###', '...'] },
  { c: 114, rows: ['.##', '##.', '...'] },
  { c: 204, rows: ['##.', '.##', '...'] },
  { c: 69, rows: ['#..', '###', '...'] },
  { c: 209, rows: ['..#', '###', '...'] },
].map((p) => ({ c: p.c, m: p.rows.map((r) => [...r].map((ch) => ch === '#')) }));
const KEYS = { up: 'turn', w: 'turn', left: 'left', a: 'left', right: 'right', d: 'right', down: 'down', s: 'down', ' ': 'drop' };

const turned = (m) => m.map((_, y) => m.map((_, x) => m[m.length - 1 - x][y]));
const cellsOf = (p) => p.m.flatMap((r, y) => r.flatMap((on, x) => (on ? [[p.x + x, p.y + y]] : [])));
const fits = (s, p) => cellsOf(p).every(([x, y]) => x >= 0 && x < W && y < H && (y < 0 || s.grid[y][x] === null));
const level = (s) => 1 + Math.floor(s.lines / 10);
const pace = (s) => Math.max(70, 800 * 0.82 ** (level(s) - 1)); // ms per row
const emptyRow = () => Array(W).fill(null);

// Every seven pieces hold one of each, in random order, so no shape stays away for long.
function deal(s) {
  if (!s.bag.length) {
    s.bag = PIECES.map((_, i) => i);
    for (let i = s.bag.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [s.bag[i], s.bag[j]] = [s.bag[j], s.bag[i]];
    }
  }
  return PIECES[s.bag.pop()];
}

function bringIn(s) {
  const { c, m } = s.next;
  s.next = deal(s);
  s.piece = { c, m, x: (W - m.length) >> 1, y: 0 };
  s.fall = s.ground = s.stalls = 0;
  s.vx = s.piece.x; // where the piece is seen, which follows where it really is
  s.vy = -1;
  if (!fits(s, s.piece)) s.over = true;
}

function land(s) {
  for (const [x, y] of cellsOf(s.piece)) if (y >= 0) s.grid[y][x] = s.piece.c;
  s.piece = null;
  const rows = s.grid.flatMap((r, y) => (r.every((c) => c !== null) ? [y] : []));
  if (rows.length) s.wipe = { rows, at: s.t };
  else bringIn(s);
}

function step(s) { // one row down, if there is room
  const p = { ...s.piece, y: s.piece.y + 1 };
  if (!fits(s, p)) return false;
  s.piece = p;
  s.fall = s.ground = 0;
  return true;
}

// The piece is seen on its way from the row above to its real row, at a steady speed.
const seenRow = (s) => (fits(s, { ...s.piece, y: s.piece.y - 1 }) ? s.piece.y - 1 + Math.min(1, s.fall / pace(s)) : s.piece.y);

const floor = (s) => {
  const p = { ...s.piece };
  while (fits(s, { ...p, y: p.y + 1 })) p.y++;
  return p;
};

export default {
  id: 'blocks',
  name: 'Block drop',
  blurb: 'fill rows to clear them',
  help: '←→ move · ↑ turn · ↓ faster · Space drop',

  start() {
    // t is the game's own clock: it stops while paused, so nothing jumps on resume.
    const s = { grid: Array.from({ length: H }, emptyRow), bag: [], score: 0, lines: 0, t: 0, last: 0, wipe: null, sink: null, streak: null, over: false };
    s.next = deal(s);
    bringIn(s);
    return s;
  },

  tick(s, now) {
    const dt = Math.min(50, Math.max(0, now - (s.last || now)));
    s.last = now;
    s.t += dt;
    if (s.wipe) {
      if (s.t - s.wipe.at < WIPE) return 16;
      const n = s.wipe.rows.length;
      // Rows above the cleared ones slide down: remember how far each one has to go.
      const drops = s.grid.flatMap((_, y) => (s.wipe.rows.includes(y) ? [] : [s.wipe.rows.filter((w) => w > y).length]));
      s.sink = { drops: [...Array(n).fill(0), ...drops], at: s.t };
      s.grid = s.grid.filter((_, y) => !s.wipe.rows.includes(y));
      while (s.grid.length < H) s.grid.unshift(emptyRow());
      s.score += [0, 100, 300, 500, 800][n] * level(s);
      s.lines += n;
      s.wipe = null;
      bringIn(s);
      return 16;
    }
    s.fall += dt;
    if (s.fall >= pace(s)) {
      const extra = s.fall - pace(s);
      if (step(s)) s.fall = extra; // carry the remainder over, so the speed stays even
      else if ((s.ground += dt) >= LOCK) { land(s); return 16; }
    }
    // Follow closely; the short lag rounds off sideways moves and fast drops.
    const near = 1 - Math.exp(-dt / 28);
    s.vx += (s.piece.x - s.vx) * near;
    s.vy += (seenRow(s) - s.vy) * near;
    return 16;
  },

  key(s, k) {
    const act = KEYS[k.toLowerCase()];
    if (!act || !s.piece || s.over) return;
    if (act === 'down') { if (step(s)) s.score++; return; }
    if (act === 'drop') {
      const to = floor(s);
      s.score += 2 * (to.y - s.piece.y);
      s.streak = { cells: cellsOf(s.piece), rows: to.y - s.piece.y, at: s.t };
      s.piece = to;
      land(s);
      return;
    }
    const p = s.piece;
    const tries = act === 'turn'
      ? [[0, 0], [-1, 0], [1, 0], [-2, 0], [2, 0], [0, -1]].map(([dx, dy]) => ({ ...p, m: turned(p.m), x: p.x + dx, y: p.y + dy })) // step off a wall to turn
      : [{ ...p, x: p.x + (act === 'left' ? -1 : 1) }];
    const to = tries.find((q) => fits(s, q));
    if (!to) return;
    s.piece = to;
    if (s.ground && s.stalls++ < 12) s.ground = 0; // a little more time to slide into place, but not forever
  },

  draw(s) {
    const px = Array.from({ length: H * SUB }, () => Array(2 * W).fill(WELL)); // [eighth of a row][column]
    const box = (left, top, c) => { // one cell; left in columns, top in eighths
      for (let y = Math.max(0, top); y < Math.min(H * SUB, top + SUB); y++) for (let x = Math.max(0, left); x < Math.min(2 * W, left + 2); x++) px[y][x] = c;
    };
    if (s.streak && s.t - s.streak.at < STREAK) {
      for (const [x, y] of s.streak.cells) for (let i = 0; i < s.streak.rows; i++) box(2 * x, (y + i) * SUB, TRAIL);
    }
    if (s.piece) for (const [x, y] of cellsOf(floor(s))) box(2 * x, y * SUB, GHOST);
    const sunk = s.sink ? Math.min(1, (s.t - s.sink.at) / SINK) ** 2 : 1;
    s.grid.forEach((row, y) => {
      const up = sunk < 1 ? Math.round(s.sink.drops[y] * SUB * (1 - sunk)) : 0;
      row.forEach((c, x) => { if (c !== null) box(2 * x, y * SUB - up, c); });
    });
    if (s.wipe) { // cleared rows flash, then open up from the middle
      const open = Math.min(1, (s.t - s.wipe.at) / WIPE) * W;
      for (const y of s.wipe.rows) for (let i = 0; i < SUB; i++) for (let x = 0; x < 2 * W; x++) px[y * SUB + i][x] = Math.abs(x + 0.5 - W) < open ? WELL : FLASH;
    }
    if (s.piece) {
      const dx = Math.round(2 * (s.vx - s.piece.x)), dy = Math.round(SUB * (s.vy - s.piece.y));
      for (const [x, y] of cellsOf(s.piece)) box(2 * x + dx, y * SUB + dy, s.piece.c);
    }

    const nextRows = s.next.m.filter((r) => r.some(Boolean));
    const side = ['', 'next', '', ...[0, 1].map((i) => (nextRows[i] || []).map((on) => (on ? `\x1b[48;5;${s.next.c}m  \x1b[0m` : '  ')).join('')),
      '', '', `level  ${level(s)}`, `rows   ${s.lines}`];
    return Array.from({ length: H }, (_, y) => {
      let line = '      \x1b[2m▐\x1b[0m', last = '';
      for (let x = 0; x < 2 * W; x++) {
        const top = px[y * SUB][x], low = px[y * SUB + SUB - 1][x];
        let n = 0; // eighths of the lower colour, counted from the bottom
        while (n < SUB && px[y * SUB + SUB - 1 - n][x] === low) n++;
        const style = n === SUB || top === low ? `48;5;${low}` : `38;5;${low};48;5;${top}`;
        if (style !== last) { line += `\x1b[0;${style}m`; last = style; }
        line += n === SUB || top === low ? ' ' : ' ▁▂▃▄▅▆▇'[n];
      }
      return `${line}\x1b[0m\x1b[2m▌\x1b[0m    ${side[y] || ''}`;
    });
  },

  score: (s) => s.score,
};
