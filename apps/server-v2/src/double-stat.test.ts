import { afterEach, expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createApp } from "./app.js";
import { createAppDependencies } from "./context/app-dependencies.js";

const tempRoots: string[] = [];

afterEach(() => {
  while (tempRoots.length) {
    const next = tempRoots.pop();
    if (!next) continue;
    fs.rmSync(next, { force: true, recursive: true });
  }
});

function createTempRoot(label: string) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `${label}-`));
  tempRoots.push(root);
  return root;
}

function createTestApp() {
  const root = createTempRoot("openwork-server-v2-double-stat");
  const dependencies = createAppDependencies({
    environment: "test",
    inMemory: true,
    runtime: {
      bootstrapPolicy: "disabled",
    },
    startedAt: new Date("2026-04-14T00:00:00.000Z"),
    version: "0.0.0-test",
    workingDirectory: path.join(root, "server-v2"),
  });

  return {
    app: createApp({ dependencies }),
    dependencies,
    root,
  };
}

async function createWorkspace(app: ReturnType<typeof createApp>, workspaceRoot: string, name: string): Promise<string> {
  const createResponse = await app.request("http://openwork.local/workspaces/local", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ folderPath: workspaceRoot, name, preset: "starter" }),
  });
  const created = await createResponse.json();
  return created.data.id as string;
}

function withStatCounter<T>(fn: () => Promise<T>): Promise<{ result: T; statCalls: Map<string, number> }> {
  const original = fs.statSync;
  const statCalls = new Map<string, number>();
  (fs as { statSync: typeof fs.statSync }).statSync = ((targetPath: fs.PathLike, ...args: unknown[]) => {
    const key = typeof targetPath === "string" ? targetPath : targetPath.toString();
    statCalls.set(key, (statCalls.get(key) ?? 0) + 1);
    // @ts-expect-error - forwarding rest args to original
    return original(targetPath, ...args);
  }) as typeof fs.statSync;
  return fn()
    .then((result) => ({ result, statCalls }))
    .finally(() => {
      (fs as { statSync: typeof fs.statSync }).statSync = original;
    });
}

test("downloadArtifact calls fs.statSync at most once for the artifact path", async () => {
  const { app, root } = createTestApp();
  const workspaceRoot = path.join(root, "workspace-art");
  const workspaceId = await createWorkspace(app, workspaceRoot, "ArtifactsWorkspace");

  const outboxDir = path.join(workspaceRoot, ".opencode", "openwork", "outbox");
  fs.mkdirSync(outboxDir, { recursive: true });
  const artifactAbs = path.join(outboxDir, "artifact.bin");
  fs.writeFileSync(artifactAbs, "artifact-bytes", "utf8");

  // List artifacts to discover the artifact id.
  const list = await app.request(`http://openwork.local/workspaces/${workspaceId}/artifacts`);
  const listBody = await list.json();
  expect(list.status).toBe(200);
  const artifactId = listBody.data.items[0].id as string;

  const { result, statCalls } = await withStatCounter(async () => {
    return app.request(`http://openwork.local/workspaces/${workspaceId}/artifacts/${artifactId}`);
  });
  expect(result.status).toBe(200);

  const callsForArtifact = statCalls.get(artifactAbs) ?? 0;
  expect(callsForArtifact).toBeLessThanOrEqual(1);
});

test("downloadInboxItem calls fs.statSync at most once for the inbox item path", async () => {
  const { app, root } = createTestApp();
  const workspaceRoot = path.join(root, "workspace-inbox");
  const workspaceId = await createWorkspace(app, workspaceRoot, "InboxWorkspace");

  const upload = await app.request(`http://openwork.local/workspaces/${workspaceId}/inbox`, {
    method: "POST",
    body: (() => {
      const form = new FormData();
      form.append("file", new File(["hello-inbox-bytes"], "hello.txt", { type: "text/plain" }));
      return form;
    })(),
  });
  expect(upload.status).toBe(200);

  const inboxList = await app.request(`http://openwork.local/workspaces/${workspaceId}/inbox`);
  const inboxListBody = await inboxList.json();
  expect(inboxList.status).toBe(200);
  const itemId = inboxListBody.data.items[0].id as string;

  const inboxAbs = path.join(workspaceRoot, ".opencode", "openwork", "inbox", "hello.txt");

  const { result, statCalls } = await withStatCounter(async () => {
    return app.request(`http://openwork.local/workspaces/${workspaceId}/inbox/${itemId}`);
  });
  expect(result.status).toBe(200);

  const callsForInbox = statCalls.get(inboxAbs) ?? 0;
  expect(callsForInbox).toBeLessThanOrEqual(1);
});
