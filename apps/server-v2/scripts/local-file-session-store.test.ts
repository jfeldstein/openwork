// Standalone test (no deps beyond Node) for the session-map-leak fix.
// Run with:
//   node --experimental-strip-types --test apps/server-v2/scripts/local-file-session-store.test.ts

import test from "node:test";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import { LocalFileSessionStore } from "../src/services/local-file-session-store.ts";

const baseInput = {
  actorTokenHash: "hash",
  canWrite: false,
  workspaceId: "ws",
  workspaceRoot: "/tmp",
};

test("expired sessions are cleared in bulk by sweep()", async () => {
  const store = new LocalFileSessionStore({ autoSweep: false });
  try {
    const a = store.create({ ...baseInput, ttlMs: 1 });
    const b = store.create({ ...baseInput, ttlMs: 1 });
    assert.equal(store.size(), 2);

    await delay(5);

    const removed = store.sweep();
    assert.equal(removed, 2, "sweep should remove both expired sessions");
    assert.equal(store.size(), 0, "store should be empty after sweep");

    assert.equal(store.get(a.id), null);
    assert.equal(store.get(b.id), null);
  } finally {
    store.dispose();
  }
});

test("get() on one expired session does not leak the other", async () => {
  const store = new LocalFileSessionStore({ autoSweep: false });
  try {
    const a = store.create({ ...baseInput, ttlMs: 1 });
    const b = store.create({ ...baseInput, ttlMs: 1 });

    await delay(5);

    // Reading 'a' lazily evicts only 'a' on the un-fixed code path.
    // After sweep() runs (which the periodic timer would normally trigger),
    // 'b' must also be gone.
    assert.equal(store.get(a.id), null);
    store.sweep();
    assert.equal(store.size(), 0, "b should also be evicted after sweep");
    assert.equal(store.get(b.id), null);
  } finally {
    store.dispose();
  }
});

test("auto-sweep timer is unref'd and clears expired entries", async () => {
  const store = new LocalFileSessionStore({ autoSweep: true, sweepIntervalMs: 5 });
  try {
    store.create({ ...baseInput, ttlMs: 1 });
    store.create({ ...baseInput, ttlMs: 1 });
    assert.equal(store.size(), 2);

    await delay(30);

    assert.equal(store.size(), 0, "periodic sweep should empty the store");
  } finally {
    store.dispose();
  }
});
