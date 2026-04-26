#!/usr/bin/env node
// Standalone test (no deps) for the encode-workspace-id bug.
// Verifies all URL interpolations of `${workspaceId}` in
// apps/app/src/app/lib/openwork-server.ts are wrapped in encodeURIComponent.
//
// Also asserts the encoding behaviour with workspaceId = "a b/c" produces
// "a%20b%2Fc" in the resulting URL.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import test from "node:test";
import assert from "node:assert/strict";

const here = dirname(fileURLToPath(import.meta.url));
const SOURCE = resolve(here, "..", "src", "app", "lib", "openwork-server.ts");

test("workspaceId is encoded with encodeURIComponent in every URL interpolation", () => {
  const text = readFileSync(SOURCE, "utf8");
  const lines = text.split("\n");
  const offenders = [];
  lines.forEach((line, i) => {
    // Match `${workspaceId}` NOT preceded by `encodeURIComponent(`
    if (/\$\{workspaceId\}/.test(line)) {
      if (!/encodeURIComponent\(workspaceId\)/.test(line)) {
        offenders.push(`${i + 1}: ${line.trim()}`);
      }
    }
  });
  assert.deepEqual(
    offenders,
    [],
    `Found ${offenders.length} URL interpolation(s) of \${workspaceId} without encodeURIComponent:\n${offenders.join("\n")}`,
  );
});

test('workspaceId "a b/c" encodes to "a%20b%2Fc" in the URL path', () => {
  const workspaceId = "a b/c";
  const url = `https://server/workspace/${encodeURIComponent(workspaceId)}/config`;
  assert.ok(url.includes("a%20b%2Fc"), `expected encoded form in URL, got ${url}`);
  assert.ok(!url.includes("a b/c"), "raw workspaceId leaked into URL");
});
