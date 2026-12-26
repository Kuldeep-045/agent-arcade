// Paints the next level away from the game, so the game never stutters.
import { parentPort } from 'node:worker_threads';
import { dungeon } from './slime-paint.mjs';

parentPort.on('message', ({ key, map, level, u }) => {
  const pic = dungeon(map, level, u);
  parentPort.postMessage({ key, pic: { w: pic.w, h: pic.h, packed: pic.pack() } });
});
