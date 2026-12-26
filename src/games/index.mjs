// Every game in the arcade. To add one, write a file in this folder and list it here.
//
// A game is an object:
//   id, name, blurb     id for scores and `agent-arcade <id>`; name and a short line for the menu
//   saveId              optional: a new name for its best score, when old scores no longer fit
//   saveOften           optional: true to save the score as it grows, not only when leaving
//   help                controls shown under the board, e.g. 'arrows move'
//   better, unit        'higher' (default) or 'lower' score wins; unit appended to scores, e.g. 'ms'
//   start(best)         returns a fresh state; best is the best score so far, for games that pick up where you left off
//   tick(state, now)    advances one step and returns ms until the next tick; set state.over = true to end
//   key(state, key)     key is 'up' 'down' 'left' 'right' 'enter' 'backspace' or a character
//                       (Esc, Ctrl-C and focus changes are handled by the shell)
//   draw(state)         returns the board as rows of text (ANSI colours allowed)
//   score(state)        the current score
//   state.sound          optional: set to { key, notes } to play a sound; see sound.mjs and slime.mjs
//   board, paint(state, now, u, stage)   optional: real graphics where the terminal can show images; see slime.mjs
//   turnBased           optional: true if nothing moves until a key is pressed (skips the 3-2-1 countdown)
//   status(state)       optional extra text for the header, e.g. lives
import snake from './snake.mjs';
import typer from './typer.mjs';
import g2048 from './2048.mjs';
import blocks from './blocks.mjs';
import slime from './slime.mjs';

export default [snake, typer, g2048, blocks, slime];
