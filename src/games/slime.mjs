// Slime squish: slide until you hit something. Every hit squashes the slime: a side wall makes it taller
// and thinner, the floor or ceiling longer and flatter. Squeeze from chamber to chamber and out of the exit.
import { Worker } from 'node:worker_threads';
import LEVELS from './slime-rooms.mjs';
import { MARGIN, PAD, dungeon, drop, fire, fires, jelly, splat } from './slime-paint.mjs';

export const W = 24, H = 16; // squares, outer walls included
const C = 2; // in the text version a square is 2×2 pixels; a pixel is one column by half a row
const FLOOR = 234, TILE = 235, WALL = 60, EDGE = 103, SPIKE = 203, TIP = 224, DOOR = 220, VOID = 16, SLIME = 84, SHINE = 157, EYE = 231, PUPIL = 16, GOO = 22;
const SQUASH = 150, LEAVE = 380, SPLAT = 520; // ms
const KEYS = { up: [0, -1], w: [0, -1], down: [0, 1], s: [0, 1], left: [-1, 0], a: [-1, 0], right: [1, 0], d: [1, 0] };

const at = (map, x, y) => (x < 0 || y < 0 || x >= W || y >= H ? ' ' : map[y][x]);
const solid = (c) => c === '#' || c === ' ';
export function cellsOf({ x, y, w, h }) {
  const list = [];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) list.push([x + i, y + j]);
  return list;
}
export function startOf(map) {
  const y = map.findIndex((r) => r.includes('S'));
  return { x: map[y].indexOf('S'), y, w: 2, h: 2 }; // S marks the top left of a 2×2 slime
}

// One move. Returns null if the slime can't budge, else where it slid to, its new shape, and how it ended.
// The slime always covers four squares: 2×2, 4 long and 1 high, or 1 wide and 4 tall.
export function slide(map, from, [dx, dy]) {
  let p = from, end = null;
  while (!end) {
    const q = { ...p, x: p.x + dx, y: p.y + dy }, on = cellsOf(q).map(([x, y]) => at(map, x, y));
    if (on.some(solid)) break;
    p = q;
    if (on.includes('E')) end = 'out';
    else if (on.includes('^')) end = 'dead';
  }
  if (p === from) return null;
  return { stop: p, shape: end ? p : squash(map, p, dx, dy), end };
}

// Flattens against what it hit and spreads along it: evenly if there is room, else to the side that has some.
function squash(map, p, dx, dy) {
  if (dx ? p.w === 1 : p.h === 1) return p; // as thin as it gets
  const w = dx ? p.w / 2 : p.w * 2, h = dx ? p.h * 2 : p.h / 2;
  const grow = dx ? p.h : p.w, even = grow >> 1;
  const shifts = Array.from({ length: grow + 1 }, (_, i) => i).sort((a, b) => Math.abs(a - even) - Math.abs(b - even) || a - b);
  for (const k of shifts) {
    const q = dx ? { x: dx > 0 ? p.x + p.w - w : p.x, y: p.y - k, w, h } : { x: p.x - k, y: dy > 0 ? p.y + p.h - h : p.y, w, h };
    if (cellsOf(q).every(([x, y]) => at(map, x, y) === '.' || at(map, x, y) === 'S')) return q;
  }
  return p;
}

const rect = ({ x, y, w, h }) => [x * C, y * C, w * C, h * C];

// Where the slime is seen right now, and how far it is into leaving or splatting (melt).
function pose(s, now) {
  const a = s.anim, t = a ? now - a.t0 : 0, after = a ? t - a.glide : 0;
  if (!a) return { body: rect(s.at), melt: 0, after };
  if (after < 0) return { body: mix(rect(a.from), rect(a.stop), Math.max(0, t / a.glide) ** 1.5), melt: 0, after }; // slippery: speeds up as it goes
  if (a.end) return { body: rect(a.stop), melt: Math.min(1, after / (a.end === 'out' ? LEAVE : SPLAT)), after };
  return { body: mix(rect(a.stop), rect(a.shape), 1 - (1 - Math.min(1, after / SQUASH)) ** 3), melt: 0, after };
}
const mix = (a, b, p) => a.map((v, i) => v + (b[i] - v) * p);

const clampIn = (v, cells) => Math.min(cells * C - 1, Math.max(0, v)); // keep drops on the board

// The next level is painted in the background while you play this one, so there is no wait at the exit.
const ready = new Map();
let painter = null, asked = '';
function prepare(level, u) {
  const key = `${level} ${u}`;
  if (level >= LEVELS.length || asked === key) return;
  asked = key;
  try {
    if (!painter) {
      painter = new Worker(new URL('./slime-worker.mjs', import.meta.url));
      painter.on('message', (m) => { ready.clear(); ready.set(m.key, m.pic); });
      painter.on('error', () => {}); // then it is simply painted when needed
      painter.unref();
    }
    painter.postMessage({ key, map: LEVELS[level].map, level, u });
  } catch {}
}

function enter(s) {
  s.at = startOf(LEVELS[s.level].map);
  s.moves = 0;
  s.past = [];
  s.anim = null;
  s.queued = null;
  s.goo = new Set();
  s.marks = []; // goo left on the walls, for the picture version
  s.hit = -Infinity;
}

// One sound for the whole move, so the squish lands exactly when the slime does.
function squish(glide, end, squashed) {
  const slip = { at: 0, ms: glide + 40, from: 150, to: 230, gain: 0.22, rise: 40 };
  if (end === 'out') return [slip, ...[523, 659, 784].map((from, i) => ({ at: glide + i * 90, ms: 480, from, gain: 0.5 }))]; // a small rising chime
  if (end === 'dead') return [slip, { at: glide, ms: 340, from: 260, to: 85, gain: 0.9 }, { at: glide + 110, ms: 260, from: 190, to: 110, gain: 0.4 }];
  const blop = { at: glide, ms: 170, from: 300, to: 135, gain: 0.8 };
  return squashed ? [slip, blop, { at: glide + 75, ms: 130, from: 210, to: 420, gain: 0.4 }] : [slip, blop]; // reshaping adds a bubble
}

function go(s, dir) {
  const m = slide(LEVELS[s.level].map, s.at, dir);
  if (!m) return;
  const cells = Math.abs(m.stop.x - s.at.x) + Math.abs(m.stop.y - s.at.y);
  s.past.push(s.at);
  s.moves++;
  s.anim = { t0: Date.now(), from: s.at, ...m, dir, glide: 70 + cells * 20 };
  s.at = m.shape;
  const { glide } = s.anim, squashed = m.shape !== m.stop;
  s.sound = { key: `slime ${glide} ${m.end} ${squashed}`, notes: () => squish(glide, m.end, squashed) };
  s.hit = s.anim.t0 + s.anim.glide;
  s.face = dir;
}

export default {
  id: 'slime',
  name: 'Slime squish',
  blurb: 'squeeze through the dungeon',
  help: 'arrows · u undo · r restart · p/n level',
  turnBased: true,
  saveId: 'slime-levels',
  saveOften: true, // the score is your progress, so keep it even if the terminal dies

  // Picks up at the first level not yet escaped; after the last one, from the beginning.
  start(best = 0) {
    const open = Math.min(best, LEVELS.length); // levels finished so far, which is also the score
    const s = { level: open % LEVELS.length, score: open, face: [1, 0], over: false };
    enter(s);
    return s;
  },

  tick(s, now) {
    const a = s.anim;
    if (!a) return 100;
    const tail = a.end === 'out' ? LEAVE : a.end === 'dead' ? SPLAT : a.shape !== a.stop ? SQUASH : 60;
    if (now < a.t0 + a.glide + tail) return 16;
    s.anim = null;
    if (a.end === 'out') {
      if (s.level === s.score) s.score++; // replaying an old level doesn't count again
      if (s.level + 1 < LEVELS.length) { s.level++; enter(s); } else s.over = true;
    } else if (a.end === 'dead') enter(s);
    else if (s.queued) { const d = s.queued; s.queued = null; go(s, d); return 16; }
    return 16;
  },

  key(s, k) {
    if (s.over) return;
    k = k.toLowerCase();
    if (s.anim?.end) return; // leaving or splatting
    if (k === 'r') enter(s);
    else if (k === 'p' || k === 'n') { // back to finished levels, and forward again as far as you have got
      const to = s.level + (k === 'p' ? -1 : 1);
      if (to >= 0 && to <= Math.min(s.score, LEVELS.length - 1)) { s.level = to; enter(s); }
    }
    else if (k === 'u') { if (s.past.length) { s.at = s.past.pop(); s.moves--; s.anim = s.queued = null; } }
    else if (KEYS[k]) { if (s.anim) s.queued = KEYS[k]; else go(s, KEYS[k]); }
  },

  draw(s, now = Date.now()) {
    const room = LEVELS[s.level].map;
    const px = Array.from({ length: H * C }, (_, y) => Array.from({ length: W * C }, (_, x) => ((x >> 1) + (y >> 1)) % 2 ? TILE : FLOOR));
    const dot = (x, y, c) => { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < W * C && y < H * C) px[y][x] = c; };
    const block = (x, y, w, h, c) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) dot(x + i, y + j, c); };

    const { body, melt, after } = pose(s, now), a = s.anim;

    // The slime leaves a faint trail on the floor.
    if (!melt) for (let j = 0; j < Math.round(body[3]); j++) for (let i = 0; i < Math.round(body[2]); i++) s.goo.add(Math.round(body[1] + j) * W * C + Math.round(body[0] + i));
    for (const g of s.goo) dot(g % (W * C), Math.floor(g / (W * C)), GOO);

    room.forEach((row, y) => [...row].forEach((ch, x) => {
      const X = x * C, Y = y * C;
      if (ch === ' ') block(X, Y, C, C, VOID);
      else if (ch === '#') { block(X, Y, C, C, WALL); if (at(room, x, y - 1) !== '#') block(X, Y, C, 1, EDGE); }
      else if (ch === '^') { block(X, Y, C, C, SPIKE); dot(X, Y, TIP); dot(X + 1, Y + 1, TIP); }
      else if (ch === 'E') block(X, Y, C, C, DOOR);
    }));

    const [bx, by, bw, bh] = body.map(Math.round);
    if (a?.end === 'dead' && after >= 0) { // splat: droplets fly out
      for (let i = 0; i < 22; i++) {
        const turn = i * 2.4, far = (2 + (i % 5) * 2) * Math.sqrt(melt);
        if (melt < 0.55 + (i % 4) * 0.12) dot(bx + bw / 2 + Math.cos(turn) * far, by + bh / 2 + Math.sin(turn) * far, i % 3 ? SLIME : SHINE);
      }
    } else if (melt < 1) {
      const cut = Math.round((Math.min(bw, bh) / 2) * melt); // shrinks away through the door
      const x0 = bx + cut, y0 = by + cut, w = bw - 2 * cut, h = bh - 2 * cut;
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const corner = (i === 0 || i === w - 1) && (j === 0 || j === h - 1);
        if (!corner || w < 3 || h < 3) dot(x0 + i, y0 + j, j === 0 ? SHINE : SLIME);
      }
      if (!cut) { // one big eye, looking where it last went
        const [fx, fy] = s.face, big = bw > 2 && bh > 2, ex = bx + (bw >> 1) - 1, ey = by + (bh >> 1) - 1;
        if (big) block(ex, ey, 2, 2, EYE);
        else block(ex, ey, 2, 1, EYE);
        dot(ex + (fx > 0 ? 1 : 0), ey + (big && fy > 0 ? 1 : 0), PUPIL);
      }
      if (a && !a.end && after >= 0 && after < 130) { // a few drops where it hit
        const [dx, dy] = a.dir, [sx, sy, sw, sh] = rect(a.stop), off = 1 + (after / 130) * 3;
        for (const side of [-1, 1]) dot(dx ? (dx > 0 ? sx + sw - 1 - off / 2 : sx + off / 2) : sx + sw / 2 + side * (sw / 2 + off), dy ? (dy > 0 ? sy + sh - 1 - off / 2 : sy + off / 2) : sy + sh / 2 + side * (sh / 2 + off), SHINE);
      }
    }

    const rows = [];
    for (let y = 0; y < H * C; y += 2) {
      let line = '', last = '';
      for (let x = 0; x < W * C; x++) {
        const top = px[y][x], low = px[y + 1][x], style = top === low ? `48;5;${top}` : `38;5;${top};48;5;${low}`;
        if (style !== last) { line += `\x1b[0;${style}m`; last = style; }
        line += top === low ? ' ' : '▀';
      }
      rows.push(line + '\x1b[0m');
    }
    return rows;
  },

  // The picture version. u is the size of a cell in pixels.
  board: { w: W + 2 * MARGIN, h: H + 2 * MARGIN, max: 64 },
  paint(s, now, u, stage) {
    const { body, melt, after } = pose(s, now), a = s.anim, k = u / C;
    stage.picture('room', `${s.level} ${u}`, () => ready.get(`${s.level} ${u}`) || dungeon(LEVELS[s.level].map, s.level, u));
    prepare(s.level + 1, u);
    stage.put('room', 0, 0);

    const cx = body[0] + body[2] / 2, cy = body[1] + body[3] / 2;
    const o = MARGIN * u; // where the room starts on the board
    const flame = Math.floor(now / 110) % 6;
    stage.picture(`fire${flame}`, u, () => fire(u * 1.7, flame));
    fires(LEVELS[s.level].map, s.level).forEach(([x, y], i) => stage.put(`fire${flame}`, o + (x - 0.935) * u, o + (y - 0.935) * u, 1, i + 1));

    // Every hit leaves goo on the wall.
    if (a && !a.end && after >= 0 && !a.marked) {
      a.marked = true;
      const [dx, dy] = a.dir, side = dx ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
      // Only where there really is a wall behind the slime, in unbroken stretches.
      const { x, y, w, h } = a.stop, wide = dx ? h : w;
      const hits = (i) => i < wide && at(LEVELS[s.level].map, dx ? (dx > 0 ? x + w : x - 1) : x + i, dx ? y + i : dy > 0 ? y + h : y - 1) === '#';
      for (let i = 0; i < wide; i++) {
        if (!hits(i)) continue;
        let long = 1;
        while (hits(i + long)) long++;
        const mark = { side, long, x: dx ? (dx > 0 ? x + w - 0.08 : x - 0.92) : x + i, y: dx ? y + i : dy > 0 ? y + h - 0.08 : y - 0.92 };
        if (!s.marks.some((m) => m.side === side && m.long === long && m.x === mark.x && m.y === mark.y)) s.marks.push(mark);
        i += long;
      }
    }
    s.marks.forEach((m, i) => {
      const kind = `goo ${m.side} ${m.long} ${i % 2}`;
      stage.picture(kind, u, () => splat(u * 2, m.side, m.long / 2, 1 + (i % 2)));
      stage.put(kind, o + m.x * u, o + m.y * u, 1, i + 1);
    });

    // Drops fly out of a splat, and a few from every hit.
    const dead = a?.end === 'dead' && after >= 0, since = now - s.hit;
    if (dead || (a && !a.end && since >= 0 && since < 220)) {
      stage.picture('drop', u, () => drop(u * 1.7));
      const p = dead ? melt : since / 220;
      for (let i = 0; i < (dead ? 16 : 6); i++) {
        if (p > 0.6 + (i % 4) * 0.12) continue;
        const turn = i * 2.4, far = (dead ? 0.5 + (i % 5) * 0.34 : 0.3 + (i % 3) * 0.15) * Math.sqrt(p) * C * 2.4, rim = dead ? 0 : 0.5;
        stage.put('drop', o + clampIn(cx + Math.cos(turn) * (far + rim * body[2]), W) * k, o + clampIn(cy + Math.sin(turn) * (far + rim * body[3]) + p * p * 2, H) * k, 3, i + 1);
      }
    }
    if (dead || melt >= 1) return;

    // Stretches as it speeds up, wobbles after a hit, breathes and blinks when left alone.
    let w = body[2] * k, h = body[3] * k;
    const dir = a?.dir || [0, 0], rush = a && after < 0 ? 0.14 * Math.max(0, 1 + after / a.glide) : 0;
    const wob = since >= 0 && since < 900 ? 0.13 * Math.exp(-since / 170) * Math.cos(since / 38) : 0;
    const breath = a ? 0 : 0.018 * Math.sin(now / 420), side = Math.abs(dir[0] || s.face[0]) ? 1 : -1;
    w *= (1 + side * (rush - wob) - breath) * (1 - melt);
    h *= (1 - side * (rush - wob) + breath) * (1 - melt);
    w = Math.round(w / 2) * 2; h = Math.round(h / 2) * 2;
    const beat = now % 3600, shut = a ? 0 : beat < 150 ? 1 - Math.abs(beat - 75) / 75 : 0;
    const pad = Math.ceil(2 * u * PAD), mood = a && after < 0 ? 'whee' : 'calm';
    stage.picture('slime', [w, h, u, s.face, shut.toFixed(1), mood].join(), () => jelly(w, h, 2 * u, s.face, shut, mood));
    stage.put('slime', o + cx * k - w / 2 - pad, o + cy * k - h / 2 - pad, 2);
  },

  score: (s) => s.score,
  status: (s) => `level ${s.level + 1}/${LEVELS.length}   moves ${s.moves}/${LEVELS[s.level].best}`,
};
