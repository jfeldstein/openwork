import { afterEach, beforeEach, expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createApp } from "./app.js";
import { createAppDependencies } from "./context/app-dependencies.js";

const tempRoots: string[] = [];
const originalFetch = globalThis.fetch;

afterEach(() => {
  while (tempRoots.length) {
    const next = tempRoots.pop();
    if (!next) continue;
    fs.rmSync(next, { force: true, recursive: true });
  }
  globalThis.fetch = originalFetch;
});

function createTempRoot(label: string) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `${label}-`));
  tempRoots.push(root);
  return root;
}

function createTestApp() {
  const root = createTempRoot("openwork-server-v2-hub-install-validation");
  const dependencies = createAppDependencies({
    environment: "test",
    inMemory: true,
    runtime: {
      bootstrapPolicy: "disabled",
    },
    startedAt: new Date("2026-04-25T00:00:00.000Z"),
    version: "0.0.0-test",
    workingDirectory: path.join(root, "server-v2"),
  });

  return {
    app: createApp({ dependencies }),
    dependencies,
    root,
  };
}

async function createWorkspace(app: ReturnType<typeof createTestApp>["app"], root: string, name: string) {
  const workspaceRoot = path.join(root, name);
  const response = await app.request("http://openwork.local/workspaces/local", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ folderPath: workspaceRoot, name, preset: "starter" }),
  });
  const body = await response.json();
  return body.data.id as string;
}

function installMockHubFetch() {
  // Mimic the fetch mock used in managed.test.ts so the bug path (empty body
  // accepted by the silent .catch) reaches a "successful" 200 install.
  globalThis.fetch = Object.assign(
    async (input: URL | RequestInfo, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/skills/some-name/SKILL.md")) {
        return new Response(
          "---\nname: some-name\ndescription: Hub skill\ntrigger: Help with hub flows\n---\n\nUse for hub tasks\n",
          { headers: { "Content-Type": "text/plain" }, status: 200 },
        );
      }
      return originalFetch(input, init);
    },
    { preconnect: (originalFetch as any).preconnect },
  ) as typeof fetch;
}

test("canonical hub skill install route does not silently accept invalid body as success", async () => {
  const { app, root } = createTestApp();
  const workspaceId = await createWorkspace(app, root, "ws-canonical");
  installMockHubFetch();

  const response = await app.request(`http://openwork.local/workspaces/${workspaceId}/skills/hub/some-name`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ repo: "not-an-object" }),
  });

  // Pre-fix: the .catch swallows the schema error, body becomes {}, the install
  // proceeds with default repo, and the route happily returns 200 with success
  // data — masking bad input as silent success. Post-fix: the validation error
  // bubbles up and the response is NOT a 200 success.
  expect(response.status).not.toBe(200);
});

test("compatibility hub skill install route does not silently accept invalid body as success", async () => {
  const { app, root } = createTestApp();
  const workspaceId = await createWorkspace(app, root, "ws-compat");
  installMockHubFetch();

  const response = await app.request(`http://openwork.local/workspace/${workspaceId}/skills/hub/some-name`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ repo: "not-an-object" }),
  });

  expect(response.status).not.toBe(200);
});
