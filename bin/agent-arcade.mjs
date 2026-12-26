#!/usr/bin/env node
// agent-arcade: small terminal games to play while your AI coding agent works.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import games from '../src/games/index.mjs';
import { DIR, SIGNAL, PID } from '../src/paths.mjs';

const CLI = fs.realpathSync(fileURLToPath(import.meta.url));
// AGENT_ARCADE_SEED makes the games' randomness repeatable (for the README demo and tests).
if (process.env.AGENT_ARCADE_SEED) {
  let t = Number(process.env.AGENT_ARCADE_SEED) >>> 0;
  Math.random = () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}
const [cmd, arg] = process.argv.slice(2);

const HELP = `agent-arcade: play small games in your terminal while your AI agent works.

  agent-arcade               open the menu
  agent-arcade <game>        play a game directly (${games.map((g) => g.id).join(', ')})
  agent-arcade setup         connect Claude Code and Codex, so a banner shows when they finish
  agent-arcade setup --uninstall
  agent-arcade popup         open the arcade beside the current terminal (used by /arcade)
  agent-arcade notify [ask]  tell the arcade your agent is done (or needs you); for other agents' hooks
  agent-arcade ads off|on    hide or show the one-line sponsor message (on by default)

In a game: Esc pauses, q quits from the pause screen. Best scores live in ~/.agent-arcade.`;

if (!cmd) (await import('../src/shell.mjs')).run(games);
else if (cmd === 'help' || cmd === '--help' || cmd === '-h') console.log(HELP);
else if (cmd === '--version' || cmd === '-v') console.log(JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url))).version);
else if (cmd === 'setup') (await import('../src/setup.mjs')).setup(CLI, { remove: arg === '--uninstall' });
else if (cmd === 'ads') {
  const { adsOn, setAds, refreshSponsor, sponsorLine } = await import('../src/sponsor.mjs');
  if (arg === 'off' || arg === 'on') setAds(arg === 'on');
  if (arg === 'on') await refreshSponsor({ force: true });
  console.log(adsOn() ? `Sponsor line: on. Showing now: ${sponsorLine() || 'nothing'}\nTurn it off with: agent-arcade ads off` : 'Sponsor line: off. Turn it back on with: agent-arcade ads on');
} else if (cmd === 'popup') console.log((await import('../src/popup.mjs')).popup(CLI));
else if (cmd === 'notify') {
  // Codex passes a JSON blob as the argument, which counts as "done".
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(SIGNAL, arg === 'ask' ? 'ask\n' : 'done\n');
  // Run by hand, say what happened; hooks aren't a terminal, so they stay silent.
  if (process.stdout.isTTY) {
    let open = false;
    try { process.kill(Number(fs.readFileSync(PID, 'utf8')), 0); open = true; } catch {}
    console.log(open ? 'Sent: the banner is showing in your game.' : 'No game is open, so there is nowhere to show the banner. Start one first: agent-arcade');
  }
} else if (games.some((g) => g.id === cmd)) (await import('../src/shell.mjs')).run(games, cmd);
else {
  console.error(`Unknown command: ${cmd}\n\n${HELP}`);
  process.exit(1);
}
