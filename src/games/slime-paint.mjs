// The picture version of Slime squish: a cobbled dungeon lit by fire, and a boxy jelly slime,
// painted at the screen's own resolution. A square is u pixels; MARGIN squares of dark surround the level.
import { Picture, blend, clamp, roundBox } from '../pixels.mjs';

export const MARGIN = 0.8;
const noise = (x, y) => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); };
// Smooth blotches, for stone that doesn't look flat.
const cloud = (x, y) => {
  const X = Math.floor(x), Y = Math.floor(y), fx = x - X, fy = y - Y, a = fx * fx * (3 - 2 * fx), b = fy * fy * (3 - 2 * fy);
  const top = noise(X, Y) * (1 - a) + noise(X + 1, Y) * a, low = noise(X, Y + 1) * (1 - a) + noise(X + 1, Y + 1) * a;
  return top * (1 - b) + low * b;
};

// Fires stand on two outer corners of the walls; which two depends on the level.
export function fires(map, level) {
  const H = map.length, W = map[0].length, spots = [];
  for (const [cx, cy] of level % 2 ? [[0, 0], [W - 1, H - 1]] : [[W - 1, 0], [0, H - 1]]) {
    let best = null, far = 1e9; // the wall nearest to that corner
    map.forEach((r, y) => [...r].forEach((c, x) => { const d = Math.hypot(x - cx, y - cy); if (c === '#' && d < far) { far = d; best = [x + 0.5, y + 0.5]; } }));
    spots.push(best);
  }
  return spots;
}

export function dungeon(map, level, u) {
  const H = map.length, W = map[0].length, pic = new Picture((W + 2 * MARGIN) * u, (H + 2 * MARGIN) * u), o = MARGIN * u;
  const at = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? ' ' : map[y][x]);
  const each = (ch, fn) => map.forEach((r, y) => [...r].forEach((c, x) => { if (c === ch) fn(x, y); }));
  const X = (x) => o + x * u; // squares to pixels
  const dark = (x, y) => at(x, y) === ' ';

  // Cobbles: two by two to a square, each its own shade of slate, chipped and bevelled.
  // A ragged row of them runs on past the walls before the dark begins.
  const q = u / 2;
  for (let ty = -1; ty <= H * 2; ty++) for (let tx = -1; tx <= W * 2; tx++) {
    if (dark(tx >> 1, ty >> 1)) {
      const edge = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => !dark((tx + dx) >> 1, (ty + dy) >> 1));
      if (!edge || noise(tx >> 1, ty >> 1) < 0.3) continue;
    }
    const n = noise(tx, ty), blue = noise(ty + 9, tx + 4), tint = blend([70, 78, 104], [82, 118, 160], blue * blue), v = 0.72 + n * 0.42;
    const X = o + tx * q, Y = o + ty * q, gap = u * 0.024, turn = (noise(tx + 3, ty) - 0.5) * u * 0.02;
    pic.shape(X, Y, X + q, Y + q, () => -9, [15, 18, 27]);
    pic.shape(X, Y, X + q, Y + q, (x, y) => roundBox(x - X - q / 2 - turn, y - Y - q / 2, q / 2 - gap, q / 2 - gap, u * 0.07), (x, y, d) => {
      const lit = clamp(1 + d / (u * 0.044)), slope = (x - X + (y - Y)) / (2 * q); // light from the top left
      let m = v * (0.86 + 0.3 * cloud(x / (u * 0.1), y / (u * 0.1))) * (1 + lit * (slope < 0.5 ? 0.35 : -0.4));
      if (n > 0.86 && Math.abs((x - X) * (n - 0.3) + (y - Y) * 0.5 - q * 0.45 + (cloud(x / 5, y / 5) - 0.5) * 5) < u * 0.012) m *= 0.55; // a crack
      return [tint[0] * m, tint[1] * m, tint[2] * m];
    });
  }

  // One dressed stone: bright upper edges, dark lower ones.
  const stone = (X, Y, w, h, v = 1) => pic.shape(X, Y, X + w, Y + h, (x, y) => roundBox(x - X - w / 2, y - Y - h / 2, w / 2 - u * 0.015, h / 2 - u * 0.015, u * 0.04), (x, y, d) => {
    const lit = clamp(1 + d / (u * 0.07)), near = Math.min(x - X, y - Y) < Math.min(X + w - x, Y + h - y);
    const m = v * (0.8 + 0.34 * cloud(x / (u * 0.18), y / (u * 0.18)) + 0.08 * noise(Math.floor(x), Math.floor(y))) * (1 + lit * (near ? 0.42 : -0.42));
    return [122 * m, 124 * m, 134 * m];
  });

  // Shadows of walls and spikes, all laid down before anything stands on them.
  each('#', (x, y) => pic.shape(X(x) - u * 0.2, X(y) - u * 0.2, X(x + 1) + u * 0.35, X(y + 1) + u * 0.45, (a, b) => roundBox(a - X(x + 0.55), b - X(y + 0.62), u * 0.5, u * 0.5, u * 0.12), [3, 4, 9], 0.6, u * 0.5));
  each('#', (x, y) => pic.shape(X(x), X(y), X(x + 1), X(y + 1), () => -9, [20, 21, 28]));

  // Walls: a rail along each side with short blocks between, like sleepers in a track; plain slabs where walls meet or end.
  const wall = (x, y) => at(x, y) === '#' || at(x, y) === 'E';
  each('#', (x, y) => {
    const l = wall(x - 1, y), r = wall(x + 1, y), t = wall(x, y - 1), b = wall(x, y + 1), v = 0.86 + noise(x, y) * 0.24;
    const across = l && r && !t && !b, upright = t && b && !l && !r, rail = u * 0.2;
    if (!l && !r && !t && !b) { // a pillar with sloping sides
      stone(X(x), X(y), u, u, 0.95);
      pic.shape(X(x), X(y), X(x + 1), X(y + 1), (a, c) => roundBox(a - X(x + 0.5), c - X(y + 0.5), u * 0.42, u * 0.42, u * 0.03), (a, c) => {
        const dx = a - X(x + 0.5), dy = c - X(y + 0.5), side = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 1.12 : 0.72) : dy < 0 ? 1.3 : 0.56;
        return [112 * side, 114 * side, 124 * side];
      });
      stone(X(x + 0.28), X(y + 0.28), u * 0.44, u * 0.44, 1.2);
    } else if (across || upright) {
      const put = (a, c, w, h, m) => (across ? stone(X(x) + a, X(y) + c, w, h, m) : stone(X(x) + c, X(y) + a, h, w, m));
      for (const i of [0, 1]) put((i * u) / 2, rail, u / 2, u - 2 * rail, v * (i ? 1.06 : 0.94));
      put(0, 0, u, rail, v * 1.16);
      put(0, u - rail, u, rail, v * 0.82);
    } else { // corner, junction or end
      stone(X(x), X(y), u, u, v * 0.95);
      stone(X(x + 0.17), X(y + 0.17), u * 0.66, u * 0.66, v * 1.08);
    }
  });

  // Steel spikes, two to a square, pointing away from the wall they are set in.
  each('^', (x, y) => {
    const [dx, dy] = [[0, 1], [0, -1], [1, 0], [-1, 0]].find(([a, b]) => at(x - a, y - b) === '#') || [0, -1];
    for (const i of [0.25, 0.75]) {
      const fx = dx ? (dx > 0 ? X(x) : X(x + 1)) : X(x + i), fy = dx ? X(y + i) : dy > 0 ? X(y) : X(y + 1); // its foot
      const tall = u * 0.8, half = u * 0.15;
      const local = (a, b) => [(a - fx) * dx + (b - fy) * dy, (a - fx) * -dy + (b - fy) * dx]; // along the spike, across it
      const cone = (ox, oy) => (a, b) => { const [p, c] = local(a - ox, b - oy); return Math.max((Math.abs(c) - half * Math.max(0, 1 - p / tall) ** 0.8) * 0.95, -p - u * 0.05, p - tall); };
      const box = [Math.min(fx, fx + dx * tall) - half * 2, Math.min(fy, fy + dy * tall) - half * 2, Math.max(fx, fx + dx * tall) + half * 2, Math.max(fy, fy + dy * tall) + half * 2];
      pic.shape(...box, cone(u * 0.06, u * 0.1), [3, 4, 8], 0.7, u * 0.12);
      pic.shape(...box, cone(0, 0), (a, b) => {
        const [p, c] = local(a, b), up = clamp(p / tall), m = 0.62 + 0.45 * up, s = (c / half) * (dx - dy > 0 ? 1 : -1);
        return s < -0.12 ? [226 * m, 232 * m, 244 * m] : s < 0.2 ? [160 * m, 166 * m, 182 * m] : [66 * m, 70 * m, 86 * m];
      });
      pic.oval(fx + dx * u * 0.05, fy + dy * u * 0.05, dx ? u * 0.08 : half * 1.35, dx ? half * 1.35 : u * 0.08, [58, 60, 72]);
    }
  });

  // Light: a cold gloom everywhere, warm around the fires and the exit.
  const out = map.flatMap((r, y) => [...r].flatMap((c, x) => (c === 'E' ? [[x, y]] : [])));
  const door = [X(out.reduce((a, c) => a + c[0] + 0.5, 0) / out.length), X(out.reduce((a, c) => a + c[1] + 0.5, 0) / out.length)];
  const warm = [...fires(map, level).map(([x, y]) => [X(x), X(y), 0.95, 6.4 * u]), [...door, 0.9, 3.2 * u]];
  for (let y = 0, i = 0; y < pic.h; y++) for (let x = 0; x < pic.w; x++, i += 4) {
    if (!pic.data[i + 3]) { pic.data[i + 3] = 255; continue; } // the dark outside
    let w = 0;
    for (const [fx, fy, power, reach] of warm) w += power * Math.exp(-((((x - fx) ** 2 + (y - fy) ** 2) / reach ** 2) ** 0.7));
    const cold = 0.92 - 0.2 * clamp(w);
    pic.data[i] = pic.data[i] * (cold + w * 0.95); pic.data[i + 1] = pic.data[i + 1] * (cold + w * 0.5); pic.data[i + 2] = pic.data[i + 2] * (cold * 1.06 - Math.min(0.45, w * 0.35));
  }

  // The way out: a gap in the wall with daylight falling in.
  const x0 = Math.min(...out.map((c) => c[0])), x1 = Math.max(...out.map((c) => c[0])) + 1, y0 = Math.min(...out.map((c) => c[1])), y1 = Math.max(...out.map((c) => c[1])) + 1;
  const [ix, iy] = x0 === 0 ? [1, 0] : x1 === W ? [-1, 0] : y0 === 0 ? [0, 1] : [0, -1]; // the way in
  const gx = ix > 0 ? 0 : ix < 0 ? pic.w : X((x0 + x1) / 2), gy = iy > 0 ? 0 : iy < 0 ? pic.h : X((y0 + y1) / 2);
  const wide = (ix ? y1 - y0 : x1 - x0) * u * 0.5;
  for (let b = 0; b < pic.h; b++) for (let a = 0; a < pic.w; a++) {
    const deep = Math.abs(ix ? a - gx : b - gy), inside = deep - o - u, side = Math.abs(ix ? b - gy : a - gx) - wide - Math.max(0, inside) * 0.3; // widens as it enters
    if (inside > 4 * u || side > 0) continue;
    const p = (inside < 0 ? 0.92 : 0.5 * (1 - inside / (4 * u)) ** 1.6) * clamp(-side / (u * (inside < 0 ? 0.12 : 0.5))), i = (b * pic.w + a) * 4;
    const c = blend([255, 250, 214], [255, 190, 70], clamp((inside + u * 1.6) / (u * 2)));
    for (let k = 0; k < 3; k++) pic.data[i + k] += (c[k] - pic.data[i + k]) * p;
  }
  return pic;
}

// A fire bowl, seen from above. frame makes it flicker.
export function fire(u, frame) {
  const s = u * 1.1, pic = new Picture(s, s), c = s / 2, stir = frame * 1.7;
  pic.oval(c + u * 0.03, c + u * 0.06, u * 0.44, u * 0.44, [2, 2, 5], 0.7, u * 0.16);
  const ring = (r, ink) => pic.shape(0, 0, s, s, (x, y) => Math.hypot(x - c, y - c) - r * (1 + 0.05 * Math.sin(Math.atan2(y - c, x - c) * 8)), ink);
  ring(u * 0.4, (x, y) => blend([128, 112, 96], [34, 30, 34], clamp((x + y) / (2 * s) * 1.5 - 0.3)));
  pic.oval(c, c, u * 0.31, u * 0.31, (x, y) => blend([40, 24, 18], [150, 104, 60], clamp((x + y) / (2 * s))));
  pic.shape(0, 0, s, s, (x, y) => {
    const a = Math.atan2(y - c, x - c);
    return Math.hypot(x - c, y - c) - u * (0.235 + 0.03 * Math.sin(a * 3 + stir) + 0.022 * Math.sin(a * 5 - stir * 2));
  }, (x, y) => {
    const r = Math.hypot(x - c + u * 0.02, y - c + u * 0.02) / (u * 0.25), curl = cloud(x / (u * 0.06) + stir, y / (u * 0.06) - stir);
    return blend(blend([255, 252, 190], [255, 178, 32], clamp(r * 1.5 - 0.2 + (curl - 0.5) * 0.7)), [208, 58, 8], clamp(r * 1.9 - 1.05 + (curl - 0.5) * 0.6));
  }, 1, 2);
  return pic;
}

// Goo left on a wall. side is where the wall is: 'left' 'right' 'up' 'down'; long is how much of it was hit, in cells.
export function splat(u, side, long, seed) {
  const flat = side === 'up' || side === 'down', run = u * long, deep = u * 0.5;
  const pic = flat ? new Picture(run, deep) : new Picture(deep, run);
  const edge = (p) => u * (0.12 + 0.2 * Math.sqrt(Math.max(0, 1 - (2 * p - 1) ** 2)) * (0.7 + 0.7 * cloud(p * 7 + seed * 5, seed)) + 0.03 * cloud(p * 26, seed));
  const dist = (x, y) => { // p runs along the wall, inwards goes into it
    const p = (flat ? x : y) / run, inwards = { down: y, up: deep - y, right: x, left: deep - x }[side] - u * 0.08;
    return Math.max(-inwards, inwards - edge(p), (Math.abs(p - 0.5) - 0.48) * run);
  };
  pic.shape(0, 0, pic.w, pic.h, dist, (x, y, d) => blend([188, 255, 84], [96, 196, 26], clamp(-d / (u * 0.07)) * (0.75 + 0.4 * cloud(x / (u * 0.08), y / (u * 0.08)))), 0.84, 1.6);
  return pic;
}

export function drop(u) {
  const r = u * 0.085, pic = new Picture(r * 2 + 4, r * 2 + 4), c = pic.w / 2;
  pic.oval(c, c, r, r, (x, y) => blend([206, 255, 110], [70, 176, 18], clamp((y - c + r) / (2 * r))));
  pic.oval(c - r * 0.3, c - r * 0.35, r * 0.25, r * 0.2, [255, 255, 235], 0.9);
  return pic;
}

export const PAD = 0.22; // room around the slime for its shadow, in cells
// w, h: body size in pixels; look: where the eye points; shut: 0 open to 1 closed; mood: 'calm' or 'whee'.
export function jelly(w, h, u, look, shut, mood) {
  const m = Math.ceil(u * PAD), pic = new Picture(w + 2 * m, h + 2 * m), cx = m + w / 2, cy = m + h / 2;
  const hw = w / 2 - u * 0.035, hh = h / 2 - u * 0.035, r = Math.min(u * 0.11, hw, hh);
  if (hw < 3 || hh < 3) return pic;
  const box = (x, y) => { // a cube of jelly: straight sides that sag a little between the corners
    const X = (x - cx) / hw, Y = (y - cy) / hh, sag = u * 0.022;
    return roundBox(x - cx, y - cy, hw, hh, r) + sag * (Math.abs(X) > Math.abs(Y) ? 1 - Y * Y : 1 - X * X);
  };
  pic.shape(0, 0, pic.w, pic.h, (x, y) => roundBox(x - cx - u * 0.04, y - cy - u * 0.08, hw, hh, r), [3, 6, 6], 0.6, u * 0.18);
  pic.shape(m, m, m + w, m + h, box, (x, y, d) => {
    const deep = -d / u, tilt = (x - cx) / hw + (y - cy) / hh;
    if (deep < 0.018) return [30, 104, 14]; // dark outline
    if (deep < 0.085) return tilt < 0 ? [206, 255, 116] : [62, 170, 20]; // glassy rim: lit above, shaded below
    if (deep < 0.11) return tilt < 0 ? [92, 206, 34] : [150, 246, 66];
    const glow = clamp(0.5 + tilt * 0.3) + (cloud(x / (u * 0.13), y / (u * 0.13)) - 0.5) * 0.22;
    return blend([84, 206, 32], [142, 248, 62], glow);
  }, 0.96, 1.3);
  // Gloss and bubbles.
  pic.shape(m, m, m + w, m + h, (x, y) => roundBox(x - cx + hw - u * 0.3, y - cy + hh - u * 0.155, u * 0.12, u * 0.022, u * 0.022), [255, 255, 240], 0.85, 1.5);
  pic.oval(cx - hw + u * 0.5, cy - hh + u * 0.155, u * 0.025, u * 0.022, [255, 255, 240], 0.85);
  for (const [bx, by, br] of [[-0.74, 0.5, 0.034], [0.72, 0.36, 0.045], [0.6, 0.62, 0.024], [-0.6, 0.7, 0.02]]) pic.oval(cx + bx * hw, cy + by * hh, u * br, u * br, [214, 255, 150], 0.55);

  // The face: one big eye and a mouth that knows when it is about to hit something.
  const tall = h > w, flat = h < u * 0.7, er = u * 0.17, fx = cx + look[0] * Math.min(u * 0.22, hw * 0.28), fy = cy - (tall ? hh * 0.3 : flat ? 0 : u * 0.07) + look[1] * u * 0.03;
  pic.oval(fx, fy, er * 1.16, er * 1.16, [36, 118, 16], 0.8);
  pic.oval(fx, fy, er, er * Math.max(0.1, 1 - shut), shut > 0.85 ? [22, 80, 10] : (x, y) => blend([255, 255, 255], [208, 226, 214], clamp((y - fy) / er)));
  if (shut < 0.6) {
    const px = fx + look[0] * er * 0.34, py = fy + look[1] * er * 0.34, big = mood === 'whee' ? 0.42 : 0.56;
    pic.oval(px, py, er * big, er * big * (1 - shut), [14, 18, 22]);
    pic.oval(px - er * 0.2, py - er * 0.22, er * 0.17, er * 0.17, [255, 255, 255]);
  }
  const mx = flat ? fx + er * 2.1 * (look[0] < 0 ? -1 : 1) : fx, my = flat ? fy + er * 0.1 : fy + er * 1.55; // beside the eye when there is no room below
  if (mood === 'whee') {
    pic.oval(mx, my + u * 0.02, u * 0.085, u * 0.085, [54, 12, 14]);
    pic.oval(mx, my + u * 0.055, u * 0.055, u * 0.04, [232, 84, 84]);
  } else pic.shape(mx - er, my - er * 0.4, mx + er, my + er * 0.5, (x, y) => (y < my - er * 0.05 ? 9 : Math.abs(Math.hypot(x - mx, y - my + er * 0.35) - er * 0.62) - u * 0.014), [20, 74, 10]);
  return pic;
}
