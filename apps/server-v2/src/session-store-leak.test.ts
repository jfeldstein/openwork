import { expect, test } from "bun:test";
import { LocalFileSessionStore } from "./services/workspace-file-service.js";

test("LocalFileSessionStore.sweepExpired removes sessions whose ttl has elapsed even if .get() is never called", () => {
  const store = new LocalFileSessionStore();
  const realNow = Date.now;
  try {
    Date.now = () => 1_000_000;
    for (let i = 0; i < 50; i += 1) {
      store.create({
        actorTokenHash: `actor-${i}`,
        canWrite: false,
        ttlMs: 60_000,
        workspaceId: "ws-1",
        workspaceRoot: "/tmp/example",
      });
    }
    expect(store.size()).toBe(50);
    Date.now = () => 1_000_000 + 120_000;
    store.sweepExpired();
    expect(store.size()).toBe(0);
  } finally {
    Date.now = realNow;
  }
});

test("LocalFileSessionStore.deleteWorkspace clears workspaceEvents bucket", () => {
  const store = new LocalFileSessionStore();
  store.recordWorkspaceEvent({ path: "a.txt", type: "write", workspaceId: "ws-1" });
  store.recordWorkspaceEvent({ path: "b.txt", type: "write", workspaceId: "ws-1" });
  expect(store.listWorkspaceEvents("ws-1").items.length).toBe(2);

  store.deleteWorkspace("ws-1");

  expect(store.listWorkspaceEvents("ws-1").items.length).toBe(0);
  expect(store.listWorkspaceEvents("ws-1").cursor).toBe(0);
});
