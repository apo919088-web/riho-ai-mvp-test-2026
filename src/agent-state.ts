import { DurableObject } from "cloudflare:workers";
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

/**
 * Private task-state substrate for RIHO AI.
 * Stores task metadata and a SHA-256 input fingerprint only. It never stores
 * prompts, chat messages, credentials, research documents, or personal data.
 * No public route is wired to this class before authentication and
 * authorization are implemented.
 */
export class RihoAgentState extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      ctx.storage.sql.exec(`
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
      ctx.storage.sql.exec(
        "CREATE INDEX IF NOT EXISTS idx_agent_tasks_expiry ON agent_tasks(expires_at)",
      );
      await this.scheduleNextExpiry();
    });
  }

  /** Durable Object alarm: remove expired rows and schedule the next expiry. */
  async alarm(): Promise<void> {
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
    if (!TASK_ID_PATTERN.test(id)) {
      return { created: false, error: "INVALID_TASK_ID" };
    }
    if (kind !== "research_quality" || !SHA256_PATTERN.test(inputHash)) {
      return { created: false, error: "INVALID_TASK_METADATA" };
    }

    const now = Date.now();
    const expiresAt = now + TASK_TTL_MS;
    // Opportunistic cleanup is a backup; the alarm performs scheduled cleanup.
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

    await this.ensureExpiryAlarm(expiresAt);
    const task = await this.getTask(id);
    return { created: true, task: task ?? undefined };
  }

  async getTask(id: string): Promise<AgentTaskRecord | null> {
    if (!TASK_ID_PATTERN.test(id)) return null;
    const row = this.ctx.storage.sql
      .exec(
        "SELECT id, kind, input_hash, status, created_at, updated_at, expires_at FROM agent_tasks WHERE id = ? AND expires_at > ?",
        id, Date.now(),
      )
      .toArray()[0] as unknown as AgentTaskRecord | undefined;
    return row ?? null;
  }

  async updateTaskStatus(
    id: string,
    next: AgentTaskStatus,
  ): Promise<boolean> {
    if (!TASK_ID_PATTERN.test(id)) return false;
    if (next !== "running" && next !== "completed" && next !== "failed") {
      return false;
    }

    const current = await this.getTask(id);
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

  private async ensureExpiryAlarm(expiresAt: number): Promise<void> {
    const currentAlarm = await this.ctx.storage.getAlarm();
    if (currentAlarm === null || currentAlarm > expiresAt) {
      await this.ctx.storage.setAlarm(expiresAt);
    }
  }

  private async scheduleNextExpiry(): Promise<void> {
    const now = Date.now();
    const next = this.ctx.storage.sql
      .exec<{ expires_at: number | null }>(
        "SELECT MIN(expires_at) AS expires_at FROM agent_tasks WHERE expires_at > ?",
        now,
      )
      .toArray()[0]?.expires_at;

    if (typeof next === "number") {
      await this.ctx.storage.setAlarm(next);
    } else {
      await this.ctx.storage.deleteAlarm();
    }
  }
}
