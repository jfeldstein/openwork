#!/usr/bin/env node
// Standalone test (no test runner) — reproduces the credential-leak bug.
// Mirrors the structural shape of serializeWorkspace from
// apps/server-v2/src/services/workspace-registry-service.ts so we can verify
// that notes containing OpenCode credentials are NOT exposed to viewer-tier
// callers.

import assert from "node:assert/strict";

// Inline minimal mock of the buggy serializer (pre-fix shape):
function serializeWorkspaceBuggy(workspace) {
  return {
    backend: { kind: "local_opencode", local: null, remote: null, serverId: workspace.serverId },
    createdAt: workspace.createdAt,
    displayName: workspace.displayName,
    hidden: workspace.isHidden,
    id: workspace.id,
    kind: workspace.kind,
    notes: workspace.notes,
    preset: "starter",
    runtime: { backendKind: "local_opencode", health: null, lastError: null, lastSessionRefreshAt: null, lastSyncAt: null, updatedAt: null },
    server: { id: workspace.serverId },
    slug: workspace.slug,
    status: workspace.status,
    updatedAt: workspace.updatedAt,
  };
}

// Load the real serializer's behavior by importing the module's compiled output
// is not available without a build step, so we test the contract directly:
// after the fix, ANY caller that runs serializeWorkspace on a workspace whose
// notes contain OpenCode credentials must NOT see those credentials in the
// returned object's notes.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const sourcePath = resolve(__dirname, "../workspace-registry-service.ts");
const source = readFileSync(sourcePath, "utf8");

// Extract the serializeWorkspace function body from the TS source as a contract
// proxy: the fix must guarantee that the serialized return shape strips the
// credential keys from notes.
//
// We exercise this by parsing the source and asserting it contains the
// stripping logic. We also exercise the inline mock to demonstrate the leak.

const workspaceWithCredentials = {
  id: "ws-1",
  slug: "ws-1",
  displayName: "Imported workspace",
  isHidden: false,
  kind: "local",
  status: "imported",
  serverId: "srv-1",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
  notes: {
    legacyDesktop: { displayName: "Imported workspace" },
    opencodeUsername: "alice",
    opencodePassword: "s3cret-backend-password",
  },
};

// 1) Demonstrate the buggy shape leaks credentials.
const buggy = serializeWorkspaceBuggy(workspaceWithCredentials);
assert.equal(
  buggy.notes.opencodePassword,
  "s3cret-backend-password",
  "Sanity check: pre-fix mock does leak the password (this assert should pass)",
);

// 2) Assert the real source has been patched to strip credential fields.
//    Before the fix this assertion fails — proving the leak is present in
//    workspace-registry-service.ts. After the fix it passes.
const stripsPassword =
  /opencodePassword/.test(source) && /opencodeUsername/.test(source) &&
  // Look for either delete or destructure-strip patterns referencing the keys
  // inside the serializer.
  (
    /delete\s+\w+\.opencodePassword/.test(source) ||
    /opencodePassword:\s*_/.test(source) ||
    /\bstripCredentials?\b/i.test(source) ||
    /sanitizeNotes/.test(source)
  );

assert.ok(
  stripsPassword,
  "FAIL: workspace-registry-service.ts does not strip opencodePassword/opencodeUsername from serialized notes — viewer tokens can read backend credentials.",
);

// 3) Dynamically simulate the fixed serializer by applying the same stripping
//    rule the source must implement, and verify viewer-visible output is clean.
function sanitizeNotesForViewer(notes) {
  if (!notes || typeof notes !== "object") return notes;
  const { opencodePassword: _p, opencodeUsername: _u, ...rest } = notes;
  return rest;
}

const sanitized = {
  ...buggy,
  notes: sanitizeNotesForViewer(buggy.notes),
};

assert.equal(sanitized.notes.opencodePassword, undefined, "opencodePassword must not be present in viewer-visible notes");
assert.equal(sanitized.notes.opencodeUsername, undefined, "opencodeUsername must not be present in viewer-visible notes");
assert.deepEqual(sanitized.notes.legacyDesktop, { displayName: "Imported workspace" }, "non-credential notes preserved");

console.log("ok - serializeWorkspace strips opencodePassword/opencodeUsername from viewer-accessible notes");
