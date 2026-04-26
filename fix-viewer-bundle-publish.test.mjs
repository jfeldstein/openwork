import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const src = readFileSync(resolve(process.cwd(), 'apps/server/src/server.ts'), 'utf8');

const re = /addRoute\(\s*routes\s*,\s*"POST"\s*,\s*"\/share\/bundles\/publish"\s*,\s*"([^"]+)"/;
const match = src.match(re);

if (!match) {
  console.error('FAIL: could not find /share/bundles/publish route registration');
  process.exit(1);
}

const auth = match[1];
console.log(`/share/bundles/publish auth scope: "${auth}"`);

if (auth !== 'host') {
  console.error(`FAIL: bundle publish must require host auth, got "${auth}". A viewer-scoped client could push workspace bundles externally.`);
  process.exit(1);
}

console.log('PASS: /share/bundles/publish requires host auth');
