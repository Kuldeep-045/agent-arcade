// Soft sounds, made from scratch: no audio files and no packages. Each one is written once to a
// temporary folder and played by the system's own player. `s` on the menu or pause screen turns it off.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { DIR } from './paths.mjs';

const RATE = 44100, LOUDEST = 0.2; // of full scale: meant to sit quietly behind your work
const OFF = path.join(DIR, 'sound-off');
const PLAYER = { darwin: ['afplay'], linux: ['paplay'] }[process.platform];
// Over ssh the sound would come out of the other computer.
const able = PLAYER && process.env.AGENT_ARCADE_SOUND !== 'off' && !process.env.SSH_TTY;

let on = !fs.existsSync(OFF), dir = null;
const files = new Map();
export const soundLabel = () => (!able ? '' : on ? 'sound on' : 'sound off');
export function toggleSound() {
  on = !on;
  try { if (on) fs.rmSync(OFF, { force: true }); else fs.writeFileSync(OFF, ''); } catch {}
}

// Notes: { at, ms, from, to, gain } glide from one pitch to another (Hz), swelling in and dying away smoothly.
export function render(notes) {
  const end = Math.max(...notes.map((n) => n.at + n.ms)) + 20;
  const mix = new Float64Array(Math.ceil((end / 1000) * RATE));
  for (const { at, ms, from, to = from, gain = 1, rise = 12 } of notes) {
    const first = Math.round((at / 1000) * RATE), len = Math.round((ms / 1000) * RATE);
    let turn = 0;
    for (let i = 0; i < len; i++) {
      const p = i / len, t = (i / RATE) * 1000;
      turn += (2 * Math.PI * from * (to / from) ** p) / RATE;
      const shape = Math.sin((Math.PI / 2) * Math.min(1, t / rise)) ** 2 * Math.exp(-3.2 * p) * Math.cos((Math.PI / 2) * p) ** 2;
      mix[first + i] += gain * shape * (Math.sin(turn) + 0.12 * Math.sin(2 * turn));
    }
  }
  const top = mix.reduce((a, v) => Math.max(a, Math.abs(v)), 0), scale = Math.min(1, 1 / top) * LOUDEST * 32767;
  const wav = Buffer.alloc(44 + mix.length * 2);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + mix.length * 2, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(RATE, 24);
  wav.writeUInt32LE(RATE * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(mix.length * 2, 40);
  mix.forEach((v, i) => wav.writeInt16LE(Math.round(v * scale), 44 + i * 2));
  return wav;
}

export function play({ key, notes }) {
  if (!on || !able) return;
  try {
    if (!files.has(key)) {
      dir ||= fs.mkdtempSync(path.join(os.tmpdir(), 'agent-arcade-'));
      const file = path.join(dir, `${files.size}.wav`);
      fs.writeFileSync(file, render(notes()));
      files.set(key, file);
    }
    spawn(PLAYER[0], [files.get(key)], { stdio: 'ignore' }).on('error', () => {}).unref();
  } catch {} // never let a sound stop the game
}
export function closeSound() { if (dir) try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} }
