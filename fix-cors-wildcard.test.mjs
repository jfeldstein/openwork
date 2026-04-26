#!/usr/bin/env node

import { readFileSync } from 'fs';
import { resolve } from 'path';

// Read the config.ts source file and check the CORS default
const configPath = resolve(process.cwd(), 'apps/server/src/config.ts');
const configSource = readFileSync(configPath, 'utf-8');

// Test 1: Check that the default CORS is NOT wildcard
const defaultCorsMatch = configSource.match(/const corsOrigins\s*=\s*cli\.corsOrigins\s*\?\?\s*parsedEnvCors\s*\?\?\s*fileConfig\.corsOrigins\s*\?\?\s*([^;]+);/);
console.log('Test 1: Checking CORS default value...');

if (!defaultCorsMatch) {
  console.error('FAIL: Could not find CORS default assignment');
  process.exit(1);
}

const defaultValue = defaultCorsMatch[1].trim();
console.log(`Default CORS value found: ${defaultValue}`);

// Test should FAIL if default is ["*"]
if (defaultValue === '["*"]') {
  console.error('FAIL: CORS defaults to wildcard "*" which is a security issue');
  console.error('      This allows any origin to make credentialed cross-origin requests');
  process.exit(1);
}

console.log('PASS: CORS default is not wildcard');

// Test 2: Verify that explicit "false" is used as fallback to disable CORS by default
if (defaultValue === 'false') {
  console.log('PASS: CORS properly defaults to restrictive setting (disabled)');
  process.exit(0);
}

console.error(`WARNING: CORS defaults to ${defaultValue}, verify this is intentional`);
process.exit(0);
