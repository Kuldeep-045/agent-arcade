// Real pixels in the terminal, for the ones that can show images (Ghostty, kitty, WezTerm), using the
// kitty graphics protocol. Two parts: a tiny painter with smooth edges, and a stage that sends pictures.
import { deflateSync } from 'node:zlib';

export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const blend = (a, b, p) => [a[0] + (b[0] - a[0]) * p, a[1] + (b[1] - a[1]) * p, a[2] + (b[2] - a[2]) * p];
// Distance to a rounded box centred on 0,0 (negative inside).
export const roundBox = (x, y, hw, hh, r) => {
  const qx = Math.abs(x) - hw + r, qy = Math.abs(y) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
};

export class Picture {
  constructor(w, h) { this.w = Math.ceil(w); this.h = Math.ceil(h); this.data = new Uint8ClampedArray(this.w * this.h * 4); }

  // The picture as it travels to the terminal.
  pack() { return deflateSync(this.data, { level: 1 }).toString('base64'); }

  // Paints wherever dist(x, y) < 0. ink is [r, g, b] or a function of (x, y, distance); soft is the edge width in pixels.
  shape(x0, y0, x1, y1, dist, ink, alpha = 1, soft = 1) {
    const { w, h, data } = this;
    const ax = Math.max(0, Math.floor(x0 - soft)), bx = Math.min(w, Math.ceil(x1 + soft));
    for (let y = Math.max(0, Math.floor(y0 - soft)), by = Math.min(h, Math.ceil(y1 + soft)); y < by; y++) {
      for (let x = ax; x < bx; x++) {
        const d = dist(x + 0.5, y + 0.5);
        const a = clamp(0.5 - d / soft) * alpha;
        if (a <= 0) continue;
        const c = typeof ink === 'function' ? ink(x + 0.5, y + 0.5, d) : ink, i = (y * w + x) * 4;
        const under = (data[i + 3] / 255) * (1 - a), all = a + under;
        for (let k = 0; k < 3; k++) data[i + k] = (c[k] * a + data[i + k] * under) / all;
        data[i + 3] = all * 255;
      }
    }
  }

  oval(x, y, rx, ry, ink, alpha, soft) {
    const r = Math.min(rx, ry);
    this.shape(x - rx, y - ry, x + rx, y + ry, (px, py) => (Math.hypot((px - x) / rx, (py - y) / ry) - 1) * r, ink, alpha, soft);
  }
}

// Only ask terminals known to understand; others may print the question on screen. tmux doesn't pass images through.
export const maybePictures = (env = process.env) => env.AGENT_ARCADE_GRAPHICS !== 'off' && !env.TMUX
  && (/ghostty|wezterm/i.test(env.TERM_PROGRAM || '') || /kitty|ghostty/.test(env.TERM || ''));
// "Can you show images?" and "how many pixels is one character?"
export const ASK = '\x1b_Gi=4200,s=1,v=1,a=q,t=d,f=24;AAAA\x1b\\\x1b[16t';

// Below this, pictures sit under coloured text backgrounds, so banners stay readable on top.
const UNDER = -1073741900;

export class Stage {
  constructor(charW, charH) { this.charW = charW; this.charH = charH; this.reset(); }

  reset() { this.keys = new Map(); this.ids = new Map(); this.placed = new Map(); }

  // Runs paint(stage) and returns the terminal codes for what changed. row and col are 1-based.
  frame(row, col, paint) {
    this.out = '';
    this.row = row;
    this.col = col;
    this.now = new Set();
    paint(this);
    for (const [slot, { id, p }] of this.placed) if (!this.now.has(slot)) { this.out += `\x1b_Ga=d,d=i,i=${id},p=${p},q=2\x1b\\`; this.placed.delete(slot); }
    return this.out;
  }

  // Sends a picture, unless the one with this key is already there.
  picture(name, key, make) {
    if (this.keys.get(name) === key) return;
    this.keys.set(name, key);
    if (!this.ids.has(name)) this.ids.set(name, 4201 + this.ids.size);
    const id = this.ids.get(name), pic = make();
    const body = pic.packed || pic.pack();
    for (let i = 0; i < body.length; i += 4096) {
      const more = i + 4096 < body.length ? 1 : 0;
      this.out += `\x1b_G${i ? '' : `a=t,f=32,o=z,s=${pic.w},v=${pic.h},i=${id},`}q=2,m=${more};${body.slice(i, i + 4096)}\x1b\\`;
    }
    for (const [slot, on] of this.placed) if (on.id === id) this.placed.delete(slot); // a new picture drops its old placements
  }

  // Shows a picture with its corner at pixel x, y of the board. n tells copies of one picture apart.
  put(name, x, y, layer = 0, n = 1) {
    const id = this.ids.get(name), slot = `${name} ${n}`, where = `${Math.round(x)},${Math.round(y)}`;
    x = Math.max(0, Math.round(x)); y = Math.max(0, Math.round(y));
    this.now.add(slot);
    if (this.placed.get(slot)?.where === where) return;
    this.placed.set(slot, { id, p: n, where });
    this.out += `\x1b[${this.row + Math.floor(y / this.charH)};${this.col + Math.floor(x / this.charW)}H`
      + `\x1b_Ga=p,i=${id},p=${n},X=${x % this.charW},Y=${y % this.charH},z=${UNDER + layer},C=1,q=2\x1b\\`;
  }
}
export const WIPE = '\x1b_Ga=d,d=A,q=2\x1b\\';
