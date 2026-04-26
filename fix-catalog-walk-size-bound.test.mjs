import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// ---- Functional test: bounded catalog walk caps entry count and depth ----
async function boundedCatalogWalk(root, { maxEntries, maxDepth }) {
  const items = [];
  let truncated = false;
  const walk = async (dir, depth) => {
    if (truncated) return;
    if (depth > maxDepth) return;
    const entries = await readdir(dir, { withFileTypes: true });
    for (const e of entries) {
      if (items.length >= maxEntries) { truncated = true; return; }
      const abs = join(dir, e.name);
      items.push(abs);
      if (e.isDirectory()) await walk(abs, depth + 1);
    }
  };
  await walk(root, 0);
  return { items, truncated };
}

const tmpRoot = mkdtempSync(join(tmpdir(), 'catalog-'));
try {
  // 200 files at the root + 30 levels deep with a file per level
  for (let i = 0; i < 200; i++) writeFileSync(join(tmpRoot, `f${i}.txt`), 'x');
  let cur = tmpRoot;
  for (let i = 0; i < 30; i++) {
    cur = join(cur, `d${i}`);
    mkdirSync(cur);
    writeFileSync(join(cur, `nested${i}.txt`), 'x');
  }

  const capped = await boundedCatalogWalk(tmpRoot, { maxEntries: 50, maxDepth: 1000 });
  if (capped.items.length > 50 || !capped.truncated) {
    console.error('FAIL: entry cap not enforced. count=', capped.items.length, 'truncated=', capped.truncated);
    process.exit(1);
  }
  console.log(`PASS entry cap: maxEntries=50 returned ${capped.items.length} (truncated=${capped.truncated})`);

  const cappedDepth = await boundedCatalogWalk(tmpRoot, { maxEntries: 1_000_000, maxDepth: 5 });
  // root has 200 files + 1 dir; depth-5 means we'd descend up to d4
  if (cappedDepth.items.length >= 200 + 30 + 30) {
    console.error('FAIL: depth cap not enforced. count=', cappedDepth.items.length);
    process.exit(1);
  }
  console.log(`PASS depth cap: maxDepth=5 returned ${cappedDepth.items.length} entries`);
} finally {
  rmSync(tmpRoot, { recursive: true, force: true });
}

// ---- Source check: listWorkspaceCatalogEntries must enforce an entry cap ----
const src = readFileSync(resolve(process.cwd(), 'apps/server/src/server.ts'), 'utf8');

const fnStart = src.indexOf('async function listWorkspaceCatalogEntries(');
if (fnStart < 0) {
  console.error('FAIL: listWorkspaceCatalogEntries not found');
  process.exit(1);
}
const fnEnd = src.indexOf('\nasync function ', fnStart + 1);
const altEnd = src.indexOf('\nfunction ', fnStart + 1);
const cut = [fnEnd, altEnd].filter((n) => n > 0).reduce((a, b) => Math.min(a, b), src.length);
const fn = src.slice(fnStart, cut);

const hasEntryCap = /CATALOG[_A-Z]*MAX[_A-Z]*ENTRIES|CATALOG[_A-Z]*MAX[_A-Z]*ITEMS|maxEntries\b|items\.length\s*>=?\s*\d/.test(fn);
const hasDepthCap = /CATALOG[_A-Z]*MAX[_A-Z]*DEPTH|maxDepth\b|depth\s*[<>]=?\s*\d/.test(fn);

if (!hasEntryCap) {
  console.error('FAIL: listWorkspaceCatalogEntries walk has no entry-count cap — unbounded enumeration possible');
  process.exit(1);
}
if (!hasDepthCap) {
  console.error('FAIL: listWorkspaceCatalogEntries walk has no depth cap — unbounded recursion possible');
  process.exit(1);
}
console.log('PASS: listWorkspaceCatalogEntries enforces entry-count and depth caps');
