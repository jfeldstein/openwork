import { randomUUID } from "node:crypto";

export type FileSessionRecord = {
  actorTokenHash: string;
  canWrite: boolean;
  createdAt: number;
  expiresAt: number;
  id: string;
  workspaceId: string;
  workspaceRoot: string;
};

export type FileSessionEvent = {
  id: string;
  path: string;
  revision?: string;
  seq: number;
  timestamp: number;
  toPath?: string;
  type: "delete" | "mkdir" | "rename" | "write";
  workspaceId: string;
};

const DEFAULT_SWEEP_INTERVAL_MS = 60_000;

export class LocalFileSessionStore {
  private sessions = new Map<string, FileSessionRecord>();
  private workspaceEvents = new Map<string, { events: FileSessionEvent[]; seq: number }>();
  private sweepTimer: ReturnType<typeof setInterval> | null = null;

  constructor(options: { sweepIntervalMs?: number; autoSweep?: boolean } = {}) {
    const autoSweep = options.autoSweep ?? true;
    if (autoSweep) {
      const interval = options.sweepIntervalMs ?? DEFAULT_SWEEP_INTERVAL_MS;
      this.sweepTimer = setInterval(() => this.sweep(), interval);
      this.sweepTimer.unref?.();
    }
  }

  close(sessionId: string) {
    return this.sessions.delete(sessionId);
  }

  create(input: Omit<FileSessionRecord, "createdAt" | "expiresAt" | "id"> & { ttlMs: number }) {
    const now = nowMs();
    const record: FileSessionRecord = {
      actorTokenHash: input.actorTokenHash,
      canWrite: input.canWrite,
      workspaceId: input.workspaceId,
      workspaceRoot: input.workspaceRoot,
      createdAt: now,
      expiresAt: now + input.ttlMs,
      id: randomUUID(),
    };
    this.sessions.set(record.id, record);
    return record;
  }

  get(sessionId: string) {
    const session = this.sessions.get(sessionId) ?? null;
    if (session && session.expiresAt <= nowMs()) {
      this.sessions.delete(sessionId);
      return null;
    }
    return session;
  }

  listWorkspaceEvents(workspaceId: string, since = 0) {
    const state = this.workspaceEvents.get(workspaceId);
    if (!state) {
      return { cursor: 0, items: [] as FileSessionEvent[] };
    }
    return {
      cursor: state.seq,
      items: state.events.filter((event) => event.seq > since),
    };
  }

  recordWorkspaceEvent(input: Omit<FileSessionEvent, "id" | "seq" | "timestamp">) {
    const state = this.workspaceEvents.get(input.workspaceId) ?? { events: [], seq: 0 };
    const event: FileSessionEvent = {
      ...input,
      id: randomUUID(),
      seq: state.seq + 1,
      timestamp: nowMs(),
    };
    state.seq = event.seq;
    state.events.push(event);
    if (state.events.length > 500) {
      state.events.splice(0, state.events.length - 500);
    }
    this.workspaceEvents.set(input.workspaceId, state);
    return event;
  }

  renew(sessionId: string, ttlMs: number) {
    const session = this.get(sessionId);
    if (!session) {
      return null;
    }
    session.expiresAt = nowMs() + ttlMs;
    this.sessions.set(sessionId, session);
    return session;
  }

  // Removes every expired session in one pass. Called from the periodic
  // sweep timer; also exposed so callers (and tests) can run it on demand.
  sweep() {
    const now = nowMs();
    let removed = 0;
    for (const [id, session] of this.sessions) {
      if (session.expiresAt <= now) {
        this.sessions.delete(id);
        removed += 1;
      }
    }
    return removed;
  }

  size() {
    return this.sessions.size;
  }

  dispose() {
    if (this.sweepTimer) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
  }
}

function nowMs() {
  return Date.now();
}
