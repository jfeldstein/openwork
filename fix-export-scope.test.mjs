import assert from "node:assert/strict";

// Inlined model of the auth + export-sensitive logic from
// apps/server-v2/src/services/auth-service.ts and
// apps/server-v2/src/routes/managed.ts.
//
// Actor kinds:
//   "anonymous" - unauthenticated
//   "client"    - viewer/read-only token (visible-read scope)
//   "host"      - owner/admin token (full scope)
//
// Bug: `requireVisibleRead` is the ONLY gate on the export route. The handler
// then reads `?sensitive=` from the URL and passes it through unchanged. So a
// `client` actor can request `?sensitive=include` and receive an export with
// every sensitive field. That parameter must be gated to host-only.

function requireVisibleRead(actor, required) {
  if (!required) return;
  if (actor.kind === "anonymous") {
    const err = new Error("auth required");
    err.status = 401;
    throw err;
  }
}

function requireHost(actor, required) {
  if (!required) return;
  if (actor.kind === "anonymous") {
    const err = new Error("auth required");
    err.status = 401;
    throw err;
  }
  if (actor.kind !== "host") {
    const err = new Error("host scope required");
    err.status = 403;
    throw err;
  }
}

function parseSensitiveMode(raw) {
  const trimmed = raw?.trim() ?? "";
  if (trimmed === "exclude" || trimmed === "include" || trimmed === "auto") {
    return trimmed;
  }
  return "auto";
}

function exportWorkspaceCore(sensitiveMode) {
  // Stand-in for the workspace export builder. When mode is "include" the
  // caller gets the secret; "exclude" strips it; "auto" returns a 409
  // conflict if there is anything sensitive.
  const sensitive = { apiKey: "sk-live-very-secret", oauthToken: "oauth-private" };
  if (sensitiveMode === "include") return { ok: true, body: { skills: ["demo"], sensitive } };
  if (sensitiveMode === "exclude") return { ok: true, body: { skills: ["demo"] } };
  return { ok: false, status: 409, body: { code: "workspace_export_requires_decision" } };
}

function exportRouteVulnerable(actor, sensitiveQuery, authRequired) {
  try {
    requireVisibleRead(actor, authRequired);
  } catch (err) {
    return { status: err.status, body: { error: err.message } };
  }
  const mode = parseSensitiveMode(sensitiveQuery);
  const result = exportWorkspaceCore(mode);
  return { status: result.ok ? 200 : result.status, body: result.body };
}

function exportRouteFixed(actor, sensitiveQuery, authRequired) {
  try {
    requireVisibleRead(actor, authRequired);
  } catch (err) {
    return { status: err.status, body: { error: err.message } };
  }
  const mode = parseSensitiveMode(sensitiveQuery);
  if (mode === "include") {
    try {
      requireHost(actor, authRequired);
    } catch (err) {
      return { status: err.status, body: { error: err.message } };
    }
  }
  const result = exportWorkspaceCore(mode);
  return { status: result.ok ? 200 : result.status, body: result.body };
}

const viewer = { kind: "client" };
const owner = { kind: "host" };
const anon = { kind: "anonymous" };

// --- Pre-fix: prove the bug exists ---------------------------------------

const vulnViewerInclude = exportRouteVulnerable(viewer, "include", true);
assert.equal(
  vulnViewerInclude.status,
  200,
  "BUG: vulnerable handler should accept viewer + sensitive=include (this is the leak we're fixing)",
);
assert.ok(
  vulnViewerInclude.body?.sensitive?.apiKey,
  "BUG: viewer token receives sensitive credentials in the export payload",
);

// --- Post-fix: viewer is blocked, owner still works ----------------------

const fixedViewerInclude = exportRouteFixed(viewer, "include", true);
assert.equal(fixedViewerInclude.status, 403, "viewer must get 403 on sensitive=include");
assert.equal(
  fixedViewerInclude.body?.sensitive,
  undefined,
  "viewer must not receive sensitive payload",
);

const fixedOwnerInclude = exportRouteFixed(owner, "include", true);
assert.equal(fixedOwnerInclude.status, 200, "owner can use sensitive=include");
assert.equal(
  fixedOwnerInclude.body?.sensitive?.apiKey,
  "sk-live-very-secret",
  "owner still gets the full export",
);

// Non-sensitive paths must keep working for viewers
const fixedViewerExclude = exportRouteFixed(viewer, "exclude", true);
assert.equal(fixedViewerExclude.status, 200, "viewer can still call sensitive=exclude");
assert.equal(fixedViewerExclude.body?.sensitive, undefined, "exclude path strips sensitive");

const fixedViewerAuto = exportRouteFixed(viewer, "auto", true);
assert.equal(
  fixedViewerAuto.status,
  409,
  "viewer hitting auto on a sensitive workspace still gets the decision conflict, not 403",
);

const fixedAnonInclude = exportRouteFixed(anon, "include", true);
assert.equal(fixedAnonInclude.status, 401, "anonymous still rejected at the visible-read gate");

console.log("OK fix-export-scope.test.mjs: viewer blocked from ?sensitive=include, owner allowed");
