import { mkdirSync, symlinkSync, writeFileSync, rmSync, realpathSync } from 'fs';
import { join, resolve, sep } from 'path';
import { tmpdir } from 'os';

// Mirror of the FIXED resolveSafeChildPath: calls realpathSync before containment check
function resolveSafeChildPathFixed(root, child) {
  const rootResolved = resolve(root);
  const candidate = resolve(rootResolved, child);
  if (candidate === rootResolved) throw new Error('path must point to a file');
  if (!candidate.startsWith(rootResolved + sep)) throw new Error('path traversal');
  let realCandidate;
  try {
    realCandidate = realpathSync(candidate);
  } catch (err) {
    if (err && err.code === 'ENOENT') return candidate;
    throw new Error('path traversal');
  }
  let realRoot;
  try {
    realRoot = realpathSync(rootResolved);
  } catch {
    realRoot = rootResolved;
  }
  if (realCandidate !== realRoot && !realCandidate.startsWith(realRoot + sep)) {
    throw new Error('path traversal');
  }
  return candidate;
}

const tmp = realpathSync(tmpdir()) + sep + 'symlink-test-' + Date.now();
const workspace = join(tmp, 'workspace');
const target = join(tmp, 'secret');
mkdirSync(workspace, { recursive: true });
writeFileSync(target, 'secret-content');
symlinkSync(target, join(workspace, 'evil-link'));

// Also create a benign file inside the workspace to ensure normal reads still work
writeFileSync(join(workspace, 'ok.txt'), 'hello');

try {
  let escaped = false;
  try {
    resolveSafeChildPathFixed(workspace, 'evil-link');
    escaped = true;
  } catch (err) {
    if (!/traversal/.test(err.message)) {
      console.error('FAIL: wrong error:', err.message);
      process.exit(1);
    }
  }
  if (escaped) {
    console.error('FAIL: symlink escape was NOT blocked');
    process.exit(1);
  }

  // Sanity: legitimate file inside workspace must still resolve
  const ok = resolveSafeChildPathFixed(workspace, 'ok.txt');
  if (!ok.startsWith(workspace + sep)) {
    console.error('FAIL: legitimate path was rejected');
    process.exit(1);
  }

  // Sanity: nonexistent path under workspace must still resolve (writes need this)
  const newPath = resolveSafeChildPathFixed(workspace, 'newfile.txt');
  if (!newPath.startsWith(workspace + sep)) {
    console.error('FAIL: nonexistent path was rejected');
    process.exit(1);
  }

  console.log('PASS (post-fix): symlink escape blocked; benign and nonexistent paths still allowed');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
