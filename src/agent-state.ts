import { DurableObject } from "cloudflare:workers";
import { Lifecycle, type LifecycleJobContext, type LifecycleJobOutcome } from "agents/lifecycle";
import type { Env } from "./types";

export type AgentTaskKind = "research_quality";
export type AgentTaskStatus = "queued" | "running" | "completed" | "failed";

export interface AgentTaskRecord {
  id: string;
  kind: AgentTaskKind;
  input_hash: string;
  status: AgentTaskStatus;
  created_at: number;
  updated_at: number;
  expires_at: number;
}

const TASK_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_ACTIVE_TASKS = 100;
const MAX_RETAINED_TASKS = 500;
const TASK_ID_PATTERN = /^[a-zA-Z0-9_-]{16,80}$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/i;
const EXPIRY_JOB_ID = "riho-agent-state-expiry";

/**
 * Private SQLite-backed task metadata substrate with the Cloudflare Agents
 * Lifecycle installed. Lifecycle owns the Durable Object alarm; expiry work
 * is therefore queued as a Lifecycle job instead of calling setAlarm().
 *
 * Only task metadata and a SHA-256 input fingerprint are persisted. Prompts,
 * chat messages, credentials, research documents, and personal data are not.
 * No public route exposes this object before authentication and authorization.
 */
export class RihoAgentState extends DurableObject<Env> {
  readonly lifecycle = Lifecycle.install(this);

  /** Lifecycle startup replaces constructor-side async initialization. */
  async onStart(): Promise<void> {
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS agent_tasks (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind = 'research_quality'),
        input_hash TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'completed', 'failed')),
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
      )
    `);
    this.ctx.storage.sql.exec(
      "CREATE INDEX IF NOT EXISTS idx_agent_tasks_expiry ON agent_tasks(expires_at)",
    );
    await this.scheduleNextExpiry();
  }

  /** Lifecycle-owned durable job; do not define alarm() on this class. */
  async onJob({ job }: LifecycleJobContext): Promise<LifecycleJobOutcome> {
    if (job.fn !== "expireAgentTasks") return;
    this.ctx.storage.sql.exec(
      "DELETE FROM agent_tasks WHERE expires_at <= ?",
      Date.now(),
    );
    await this.scheduleNextExpiry();
  }

  async createTask(
    id: string,
    kind: AgentTaskKind,
    inputHash: string,
  ): Promise<{ created: boolean; task?: AgentTaskRecord; error?: string }> {
    await this.lifecycle.start();
    if (!TASK_ID_PATTERN.test(id)) {
      return { created: false, error: "INVALID_TASK_ID" };
    }
    if (kind !== "research_quality" || !SHA256_PATTERN.test(inputHash)) {
      return { created: false, error: "INVALID_TASK_METADATA" };
    }

    const now = Date.now();
    const expiresAt = now + TASK_TTL_MS;
    this.ctx.storage.sql.exec(
      "DELETE FROM agent_tasks WHERE expires_at <= ?",
      now,
    );

    const active = this.ctx.storage.sql
      .exec<{ count: number }>(
        "SELECT COUNT(*) AS count FROM agent_tasks WHERE status IN ('queued', 'running') AND expires_at > ?",
        now,
      )
      .toArray()[0]?.count ?? 0;
    if (active >= MAX_ACTIVE_TASKS) {
      return { created: false, error: "TASK_CAP_REACHED" };
    }

    const retained = this.ctx.storage.sql
      .exec<{ count: number }>("SELECT COUNT(*) AS count FROM agent_tasks")
      .toArray()[0]?.count ?? 0;
    if (retained >= MAX_RETAINED_TASKS) {
      return { created: false, error: "TASK_STORAGE_CAP_REACHED" };
    }

    try {
      this.ctx.storage.sql.exec(
        "INSERT INTO agent_tasks (id, kind, input_hash, status, created_at, updated_at, expires_at) VALUES (?, ?, ?, 'queued', ?, ?, ?)",
        id, kind, inputHash.toLowerCase(), now, now, expiresAt,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes("UNIQUE constraint failed: agent_tasks.id")) {
        return { created: false, error: "TASK_ALREADY_EXISTS" };
      }
      throw error;
    }

    await this.scheduleNextExpiry();
    const task = await this.getTaskAfterStart(id);
    return { created: true, task: task ?? undefined };
  }

  async getTask(id: string): Promise<AgentTaskRecord | null> {
    await this.lifecycle.start();
    return this.getTaskAfterStart(id);
  }

  async updateTaskStatus(
    id: string,
    next: AgentTaskStatus,
  ): Promise<boolean> {
    await this.lifecycle.start();
    if (!TASK_ID_PATTERN.test(id)) return false;
    if (next !== "running" && next !== "completed" && next !== "failed") {
      return false;
    }

    const current = await this.getTaskAfterStart(id);
    if (!current) return false;
    const allowed =
      (current.status === "queued" && next === "running") ||
      (current.status === "running" && (next === "completed" || next === "failed"));
    if (!allowed) return false;

    const now = Date.now();
    const result = this.ctx.storage.sql.exec(
      "UPDATE agent_tasks SET status = ?, updated_at = ? WHERE id = ? AND status = ? AND expires_at > ?",
      next, now, id, current.status, now,
    );
    return result.rowsWritten === 1;
  }

  private async getTaskAfterStart(id: string): Promise<AgentTaskRecord | null> {
    if (!TASK_ID_PATTERN.test(id)) return null;
    const row = this.ctx.storage.sql
      .exec(
        "SELECT id, kind, input_hash, status, created_at, updated_at, expires_at FROM agent_tasks WHERE id = ? AND expires_at > ?",
        id, Date.now(),
      )
      .toArray()[0] as unknown as AgentTaskRecord | undefined;
    return row ?? null;
  }

  /** Keep expiry cleanup in the SDK's shared, durable alarm queue. */
  private async scheduleNextExpiry(): Promise<void> {
    const now = Date.now();
    const next = this.ctx.storage.sql
      .exec<{ expires_at: number | null }>(
        "SELECT MIN(expires_at) AS expires_at FROM agent_tasks WHERE expires_at > ?",
        now,
      )
      .toArray()[0]?.expires_at;

    if (typeof next === "number") {
      await this.lifecycle.jobs.push({
        id: EXPIRY_JOB_ID,
        fn: "expireAgentTasks",
        time: next,
        retry: { maxAttempts: 5 },
      });
    } else {
      await this.lifecycle.jobs.cancel(EXPIRY_JOB_ID);
    }
  }
}
