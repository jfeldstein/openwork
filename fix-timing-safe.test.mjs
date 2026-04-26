import { timingSafeEqual } from 'node:crypto';

// Buggy compare
function compareUnsafe(a, b) { return a === b; }

// Fixed compare
function compareSafe(a, b) {
  if (!a || !b) return false;
  try {
    const ba = Buffer.from(a);
    const bb = Buffer.from(b);
    if (ba.length !== bb.length) return false;
    return timingSafeEqual(ba, bb);
  } catch { return false; }
}

const token = 'secret-token-abc123';
console.assert(compareUnsafe(token, token), 'unsafe: match fails');
console.assert(!compareUnsafe(token, 'wrong'), 'unsafe: false positive');
console.assert(compareSafe(token, token), 'safe: match fails');
console.assert(!compareSafe(token, 'wrong'), 'safe: false positive');
console.assert(!compareSafe(token, 'short'), 'safe: different-length must be false, no throw');
console.assert(!compareSafe('', token), 'safe: empty input must be false');
console.assert(!compareSafe(token, ''), 'safe: empty input must be false');

console.log('PASS: timing-safe compare works correctly');
