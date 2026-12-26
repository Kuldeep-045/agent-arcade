// The arcade shell: owns the terminal, the menu, input, the AI banner, pausing and best scores.
// Games only keep their own state and draw their board; see src/games/index.mjs for the game interface.
import fs from 'node:fs';
import { DIR, SIGNAL, BEST, PID } from './paths.mjs';
import { ASK, Stage, WIPE, maybePictures } from './pixels.mjs';
import { closeSound, play, soundLabel, toggleSound } from './sound.mjs';
import { sponsorLine, refreshSponsor } from './sponsor.mjs';

export const color = {
  reset: '\x1b[0m', dim: '\x1b[2m', bold: '\x1b[1m', inverse: '\x1b[7m',
  green: '\x1b[32m', red: '\x1b[31m', yellow: '\x1b[33m', cyan: '\x1b[36m',
  banner: '\x1b[30;103m', alert: '\x1b[97;41m', note: '\x1b[30;47m',
};
const out = process.stdout;

// Visible width of a string, ignoring ANSI colour codes.
export const width = (s) => s.replace(/\x1b\[[0-9;]*m/g, '').length;
export const center = (text, w) => {
  const pad = Math.max(0, w - width(text));
  return ' '.repeat(pad >> 1) + text + ' '.repeat(pad - (pad >> 1));
};
const fit = (s, w) => s + ' '.repeat(Math.max(0, w - width(s)));

// Best scores, one per game.
const saveId = (g) => g.saveId || g.id;
let best = {};
try { best = JSON.parse(fs.readFileSync(BEST, 'utf8')); } catch {}
function saveBest(game, score) {
  const old = best[saveId(game)];
  const better = old === undefined || (game.better === 'lower' ? score < old : score > old);
  if (!better || (game.better !== 'lower' && score <= 0)) return false;
  best[saveId(game)] = score;
  try { fs.writeFileSync(BEST, JSON.stringify(best)); } catch {}
  return true;
}
const showScore = (game, n) => (n === undefined ? '-' : `${n}${game.unit || ''}`);

// The AI signal: `agent-arcade notify` writes "done" or "ask"; a new mtime means a new event.
const stamp = () => { try { return fs.statSync(SIGNAL).mtimeMs; } catch { return 0; } };
let seen = stamp();
let agent = null; // null | 'done' | 'ask'
let agentAt = 0; // when the banner appeared; keys typed in the next moment were meant for the game
function checkAgent() {
  const t = stamp();
  if (t === seen) return;
  seen = t;
  let kind = 'done';
  try { kind = fs.readFileSync(SIGNAL, 'utf8').trim() === 'ask' ? 'ask' : 'done'; } catch {}
  agent = kind;
  agentAt = Date.now();
  out.write('\x07');
}

// Turns a chunk of terminal input into key names: 'up' 'down' 'left' 'right' 'enter' 'backspace' 'esc' 'focus' 'blur', or a character.
function* keys(data) {
  const seq = { '\x1b[A': 'up', '\x1b[B': 'down', '\x1b[C': 'right', '\x1b[D': 'left', '\x1bOA': 'up', '\x1bOB': 'down', '\x1bOC': 'right', '\x1bOD': 'left', '\x1b[I': 'focus', '\x1b[O': 'blur' };
  for (let i = 0; i < data.length; ) {
    const three = data.slice(i, i + 3);
    if (seq[three]) { yield seq[three]; i += 3; continue; }
    const ch = data[i++];
    if (ch === '\x1b') { if (data[i] === '[' || data[i] === 'O') { i += 2; continue; } yield 'esc'; }
    else if (ch === '\r' || ch === '\n') yield 'enter';
    else if (ch === '\x7f' || ch === '\b') yield 'backspace';
    else if (ch === '\x03') yield 'ctrl-c';
    else yield ch;
  }
}

export function run(games, startId) {
  if (!process.stdin.isTTY) {
    console.error('agent-arcade needs a terminal.');
    process.exit(1);
  }
  fs.mkdirSync(DIR, { recursive: true });

  let mode = 'menu'; // 'menu' | 'play'
  let pick = 0, game = null, state = null;
  let paused = false, over = false, record = false, timer;
  let goAt = 0; // a 3-2-1 countdown runs until this time before the game moves

  let shown = { place: '', lines: [] }; // what is on the screen now
  let stage = null; // set once the terminal says it can show images
  let char = null; // size of one character in pixels
  function clear() {
    shown = { place: '', lines: [] };
    if (stage) { stage.reset(); out.write(WIPE); }
    out.write('\x1b[2J');
  }

  // Games ask for a sound by setting state.sound.
  function hear() {
    if (state?.sound) { play(state.sound); state.sound = null; }
  }

  function countdown() {
    paused = false;
    goAt = game.turnBased ? 0 : Date.now() + 3000;
  }

  // Leaving mid-game still counts towards the best score (a 'lower wins' score only counts when finished).
  function keepScore() {
    if (mode === 'play' && !over && game.better !== 'lower') saveBest(game, game.score(state));
  }

  function start(g) {
    keepScore();
    game = g;
    state = g.start(best[saveId(g)]);
    mode = 'play';
    paused = over = record = false;
    countdown();
    clear();
    loop();
  }

  function toMenu() {
    keepScore();
    mode = 'menu';
    game = null;
    clearTimeout(timer);
    clear();
    draw();
  }

  function loop() {
    clearTimeout(timer);
    checkAgent();
    let delay = 200;
    const counting = mode === 'play' && !paused && !over && !agent && Date.now() < goAt;
    if (counting) delay = Math.min(100, goAt - Date.now()); // wake exactly when it hits zero
    else if (mode === 'play' && !paused && !over && !agent) {
      delay = game.tick(state, Date.now());
      hear();
      if (game.saveOften) keepScore();
      if (state.over) {
        over = true;
        record = saveBest(game, game.score(state));
      }
    }
    draw();
    if (!over && stage && game?.paint) delay = Math.min(delay, 33); // idle breathing and blinking
    timer = setTimeout(loop, over || paused || agent || mode === 'menu' ? 200 : Math.max(1, delay));
  }

  // The largest board that fits: u is pixels per game cell.
  function room() {
    if (!stage || !game?.paint) return null;
    const { w, h, max = 112 } = game.board;
    const u = Math.min(max, Math.floor(((out.columns - 4) * char.w) / w), Math.floor(((out.rows - 5) * char.h) / h));
    return u < 16 ? null : { u, cols: Math.ceil((w * u) / char.w), rows: Math.ceil((h * u) / char.h) };
  }

  // Over a picture, a message is a small card in the middle instead of a bar across the board.
  const card = (text, style) => (style === color.note ? '\x1b[97;48;5;234m' : style) + center(text, 54) + color.reset;

  function frame(title, rows, footer, overlay, note, pictures) {
    const w = Math.max(...rows.map(width), 48); // wide enough for the pause message
    const lines = [title, '┌' + '─'.repeat(w) + '┐'];
    const mid = rows.length >> 1;
    const first = mid - (overlay ? overlay.lines.length >> 1 : 0);
    rows.forEach((r, y) => {
      const o = overlay ? overlay.lines[y - first] : undefined;
      lines.push('│' + (o !== undefined ? (pictures ? center(card(o, overlay.style), w) : overlay.style + center(o, w) + color.reset) : fit(r, w)) + '│');
    });
    lines.push('└' + '─'.repeat(w) + '┘', color.dim + fit(footer, w + 2) + color.reset);
    if (out.columns < w + 2 || out.rows < lines.length) {
      clear();
      out.write(`\x1b[HMake the window bigger (need ${w + 2}×${lines.length}).`);
      return;
    }
    // Centered in the window, so it sits in the middle of a popup.
    const top = Math.max(0, (out.rows - lines.length) >> 1), left = Math.max(0, (out.columns - w - 2) >> 1);
    // Only lines that changed are sent, inside synchronized output (2026) so each frame appears whole:
    // light enough for smooth animation in any terminal.
    const place = `${top},${left},${w}`;
    if (shown.place !== place) shown = { place, lines: [] };
    const changed = lines.map((l, i) => (shown.lines[i] === l ? '' : `\x1b[${top + i + 1};${left + 1}H` + l + (i ? '\x1b[0m' : '\x1b[0m\x1b[K'))).join('');
    shown.lines = lines;
    // Skip pictures while the terminal is still busy with earlier ones, rather than fall behind.
    const drawn = pictures && !out.writableNeedDrain ? stage.frame(top + 3, left + 2 + ((w - pictures.cols) >> 1), pictures.paint) : '';
    if (changed || drawn) out.write('\x1b[?2026h' + changed + drawn + '\x1b[?2026l');
    // The sponsor line sits under the footer, centered in the window, never wider than it.
    if (note && out.rows > top + lines.length + 1) {
      const text = note.length > out.columns - 2 ? note.slice(0, out.columns - 3) + '…' : note;
      out.write(`\x1b[${top + lines.length + 2};1H\x1b[2K\x1b[${top + lines.length + 2};${Math.max(1, ((out.columns - text.length) >> 1) + 1)}H${color.dim}${text}${color.reset}`);
    }
  }

  function agentOverlay() {
    if (!agent) return null;
    return agent === 'ask'
      ? { style: color.alert, lines: ['', 'Your AI needs your input!', 'q: back to work   c: keep playing', ''] }
      : { style: color.banner, lines: ['', 'Your AI is done!', 'q: back to work   c: keep playing', ''] };
  }

  function draw() {
    if (mode === 'menu') {
      const rows = [''];
      games.forEach((g, i) => {
        const sel = i === pick;
        rows.push(`${sel ? color.inverse : ''} ${sel ? '▶' : ' '} ${fit(g.name, 14)}${color.reset} ${color.dim}${fit(g.blurb, 30)}${color.reset} best ${showScore(g, best[saveId(g)])} `);
      });
      rows.push('');
      while (rows.length < 8) rows.push('');
      frame(`${color.bold} AGENT ARCADE${color.reset}  ${color.dim}play while your AI works${color.reset}`, rows, ` ↑↓ choose · Enter play · q quit${soundLabel() && ` · s ${soundLabel()}`}`, agentOverlay(), sponsorLine());
      return;
    }
    let overlay = agentOverlay();
    const score = game.score(state);
    if (!overlay && over) overlay = { style: color.banner, lines: ['', record ? `New best: ${showScore(game, score)}!` : `Game over: ${showScore(game, score)}`, 'r: again   m: menu   q: quit', ''] };
    else if (!overlay && paused) overlay = { style: color.note, lines: ['', 'Paused', 'Esc: resume   r: restart   m: menu   q: quit', soundLabel() && `s: ${soundLabel()}`, ''] };
    else if (!overlay && Date.now() < goAt) overlay = { style: color.note, lines: ['', `${Math.ceil((goAt - Date.now()) / 1000)}`, 'get ready…', ''] };
    const big = room();
    let extra = game.status ? '   ' + game.status(state) : '';
    if (width(extra) + 45 > out.columns) extra = '   ' + extra.split('   ').at(-1); // a narrow window: only the last part
    frame(`${color.bold} ${game.name.toUpperCase()}${color.reset}   score ${color.bold}${showScore(game, score)}${color.reset}   best ${showScore(game, best[saveId(game)])}${extra}`,
      big ? Array(big.rows).fill(' '.repeat(big.cols)) : game.draw(state), ` ${game.help} · Esc pause`, overlay, over ? sponsorLine() : null, // never during play
      big && { cols: big.cols, paint: (st) => game.paint(state, Date.now(), big.u, st) });
  }

  function quit() {
    closeSound();
    keepScore();
    clearTimeout(timer);
    if (stage) out.write(WIPE);
    out.write('\x1b[0m\x1b[?1004l\x1b[?25h\x1b[?1049l');
    try { fs.unlinkSync(PID); } catch {}
    process.stdin.setRawMode(false);
    process.exit(0);
  }

  function onKey(k) {
    if (k === 'ctrl-c') return quit();
    if (k === 'focus') return;
    if (k === 'blur') { if (mode === 'play' && !over) paused = true; return; } // clicked away: pause
    if (agent) {
      // Mid-typing keys were meant for the game: wait for a 0.7 s gap before q or c counts.
      if (Date.now() - agentAt < 700) { agentAt = Date.now(); return; }
      if (k === 'q') quit();
      else if (k === 'c' || k === 'esc') { agent = null; if (mode === 'play' && !over) countdown(); }
      else if (k === 'm') { agent = null; toMenu(); }
      return;
    }
    if (k === 's' && (mode === 'menu' || paused)) { toggleSound(); return; }
    if (mode === 'menu') {
      if (k === 'up' || k === 'k') pick = (pick + games.length - 1) % games.length;
      else if (k === 'down' || k === 'j') pick = (pick + 1) % games.length;
      else if (k === 'enter' || k === ' ') return start(games[pick]);
      else if (k === 'q' || k === 'esc') quit();
      return;
    }
    if (over || paused) {
      if (k === 'r') start(game);
      else if (k === 'm') toMenu();
      else if (k === 'q') quit();
      else if (k === 'esc' && paused) countdown();
      return;
    }
    if (k === 'esc') paused = true;
    else if (k === ' ' && Date.now() < goAt) return; // don't drop a block during the countdown
    else {
      game.key(state, k);
      hear();
      if (game.turnBased) loop(); // show the move now, not at the next tick
    }
  }

  out.write('\x1b[?1049h\x1b[?25l\x1b[?1004h\x1b[2J'); // alt screen, no cursor, focus reports (1004)
  refreshSponsor(); // in the background, at most once a day
  fs.writeFileSync(PID, String(process.pid));
  process.stdin.setRawMode(true);
  process.stdin.setEncoding('utf8');
  if (maybePictures()) out.write(ASK);
  let canShow = false;
  // Takes the terminal's answers to ASK out of the input; the rest is keys.
  const answers = (data) => data
    .replace(/\x1b_G([^\x1b]*)\x1b\\/g, (_, a) => { if (a.endsWith(';OK')) canShow = true; return ''; })
    .replace(/\x1b\[6;(\d+);(\d+)t/g, (_, h, w) => {
      if (canShow && +w && +h && (char?.w !== +w || char.h !== +h)) { char = { w: +w, h: +h }; clear(); stage = new Stage(char.w, char.h); }
      return '';
    });
  process.stdin.on('data', (data) => {
    data = answers(data);
    for (const k of keys(data)) onKey(k);
    draw();
  });
  out.on('resize', () => { if (stage) out.write('\x1b[16t'); clear(); draw(); }); // the font size may have changed too
  process.on('SIGTERM', quit);
  process.on('SIGHUP', quit);

  const g = startId && games.find((x) => x.id === startId);
  if (g) { pick = games.indexOf(g); start(g); } else { draw(); loop(); }
}
