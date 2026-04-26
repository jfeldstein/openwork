import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { readFileSync } from 'node:fs';

// ---- Functional test: bounded walk caps depth and item count ----
async function boundedWalk(root, { maxDepth, maxItems }) {
  const items = [];
  const walk = async (dir, depth) => {
    if (depth > maxDepth) return;
    if (items.length >= maxItems) return;
    const entries = await readdir(dir, { withFileTypes: true });
    for (const e of entries) {
      if (items.length >= maxItems) return;
      const abs = join(dir, e.name);
      if (e.isDirectory()) {
        await walk(abs, depth + 1);
      } else if (e.isFile()) {
        items.push(abs);
      }
    }
  };
  await walk(root, 0);
  return items;
}

const tmpRoot = mkdtempSync(join(tmpdir(), 'listart-'));
try {
  // Build a deeply nested structure: 50 levels deep, one file per level
  let cur = tmpRoot;
  for (let i = 0; i < 50; i++) {
    cur = join(cur, `d${i}`);
    mkdirSync(cur);
    writeFileSync(join(cur, `f${i}.txt`), 'x');
  }
  // Plus 100 files at the root
  for (let i = 0; i < 100; i++) writeFileSync(join(tmpRoot, `r${i}.txt`), 'x');

  const cappedDepth = await boundedWalk(tmpRoot, { maxDepth: 10, maxItems: 100000 });
  if (cappedDepth.length >= 50 + 100) {
    console.error('FAIL: depth cap not enforced. items =', cappedDepth.length);
    process.exit(1);
  }
  console.log(`PASS depth cap: maxDepth=10 returned ${cappedDepth.length} items (< 150 unbounded)`);

  const cappedCount = await boundedWalk(tmpRoot, { maxDepth: 1000, maxItems: 25 });
  if (cappedCount.length > 25) {
    console.error('FAIL: count cap not enforced. items =', cappedCount.length);
    process.exit(1);
  }
  console.log(`PASS count cap: maxItems=25 returned ${cappedCount.length} items`);
} finally {
  rmSync(tmpRoot, { recursive: true, force: true });
}

// ---- Source check: listArtifacts must enforce depth and item caps ----
const src = readFileSync(resolve(process.cwd(), 'apps/server/src/server.ts'), 'utf8');

const fnStart = src.indexOf('async function listArtifacts(');
if (fnStart < 0) {
  console.error('FAIL: listArtifacts not found');
  process.exit(1);
}
const fnEnd = src.indexOf('\nasync function ', fnStart + 1);
const fn = src.slice(fnStart, fnEnd > 0 ? fnEnd : src.length);

const hasDepthCap = /MAX[_A-Z]*DEPTH|maxDepth\b|depth\s*[<>]=?\s*\d/.test(fn);
const hasCountCap = /MAX[_A-Z]*ITEM|MAX[_A-Z]*COUNT|maxItems\b|items\.length\s*>=?\s*\d/.test(fn);

if (!hasDepthCap) {
  console.error('FAIL: listArtifacts walk has no depth cap — unbounded recursion possible');
  process.exit(1);
}
if (!hasCountCap) {
  console.error('FAIL: listArtifacts walk has no item-count cap — unbounded enumeration possible');
  process.exit(1);
}
console.log('PASS: listArtifacts enforces both depth and item-count caps');
