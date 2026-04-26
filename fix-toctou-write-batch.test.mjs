import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// ---- Functional test: per-key mutex serializes critical sections ----
function makeLockManager() {
  const locks = new Map();
  return async function withLock(key, fn) {
    const prev = locks.get(key) ?? Promise.resolve();
    const run = prev.catch(() => {}).then(fn);
    locks.set(key, run);
    try {
      return await run;
    } finally {
      if (locks.get(key) === run) locks.delete(key);
    }
  };
}

{
  const withLock = makeLockManager();
  const order = [];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // Two concurrent writers on the SAME key — must serialize
  const a = withLock('same', async () => {
    order.push('A:check');
    await sleep(20);
    order.push('A:write');
  });
  const b = withLock('same', async () => {
    order.push('B:check');
    await sleep(5);
    order.push('B:write');
  });
  await Promise.all([a, b]);
  const expected = ['A:check', 'A:write', 'B:check', 'B:write'].join(',');
  if (order.join(',') !== expected) {
    console.error('FAIL: lock did not serialize. order =', order.join(','));
    process.exit(1);
  }
  console.log('PASS lock serialization (same key):', order.join(','));
}

{
  const withLock = makeLockManager();
  const order = [];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // Different keys — must run concurrently (B's check before A's write)
  const a = withLock('k1', async () => {
    order.push('A:check');
    await sleep(20);
    order.push('A:write');
  });
  const b = withLock('k2', async () => {
    await sleep(5);
    order.push('B:check');
    order.push('B:write');
  });
  await Promise.all([a, b]);
  const idxAWrite = order.indexOf('A:write');
  const idxBCheck = order.indexOf('B:check');
  if (idxBCheck > idxAWrite) {
    console.error('FAIL: lock blocked unrelated keys. order =', order.join(','));
    process.exit(1);
  }
  console.log('PASS lock concurrency (distinct keys):', order.join(','));
}

// ---- Source check: write-batch handler must use a per-path lock ----
const src = readFileSync(resolve(process.cwd(), 'apps/server/src/server.ts'), 'utf8');

const start = src.indexOf('"/files/sessions/:sessionId/write-batch"');
if (start < 0) {
  console.error('FAIL: write-batch route not found');
  process.exit(1);
}
const next = src.indexOf('addRoute(routes', start + 1);
const handler = src.slice(start, next > 0 ? next : src.length);

// The vulnerable pattern: the check + writeFile + rename are awaited directly
// without any lock helper. The fixed pattern wraps that block in a per-path
// lock. Look for some lock/mutex helper invocation inside the write loop.
const usesLock = /withFileWriteLock\s*\(|withFileLock\s*\(|acquireFileLock\s*\(|fileLocks\.|writeLocks\./.test(handler);

if (!usesLock) {
  console.error('FAIL: write-batch handler in apps/server/src/server.ts has no per-path lock around the check+write sequence — TOCTOU possible.');
  process.exit(1);
}
console.log('PASS: write-batch handler wraps check+write in a per-path lock');
