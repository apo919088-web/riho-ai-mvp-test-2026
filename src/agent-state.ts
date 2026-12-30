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

/**
 * Private task-state substrate for RIHO AI.
 *
 * This object stores task metadata and a SHA-256 input fingerprint only.
 * It deliberately does not persist prompts, chat messages, credentials,
 * research documents, or personal information.
 *
 * No public route is wired to this class until RIHO authentication and
 * authorization are ready.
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
    });
  }

  async createTask(
    id: string,
    kind: AgentTaskKind,
    inputHash: string,
  ): Promise<{ created: boolean; task?: AgentTaskRecord; error?: string }> {
    if (!/^[a-zA-Z0-9_-]{16,80}$/.test(id)) {
      return { created: false, error: "INVALID_TASK_ID" };
    }
    if (kind !== "research_quality" || !/^[a-f0-9]{64}$/i.test(inputHash)) {
      return { created: false, error: "INVALID_TASK_METADATA" };
    }

    const now = Date.now();
    const expiresAt = now + 24 * 60 * 60 * 1000;
    this.ctx.storage.sql.exec("DELETE FROM agent_tasks WHERE expires_at <= ?", now);

    const active = this.ctx.storage.sql
      .exec<{ count: number }>(
        "SELECT COUNT(*) AS count FROM agent_tasks WHERE status IN ('queued', 'running')",
      )
      .toArray()[0]?.count ?? 0;
    if (active >= 100) return { created: false, error: "TASK_CAP_REACHED" };

    try {
      this.ctx.storage.sql.exec(
        "INSERT INTO agent_tasks (id, kind, input_hash, status, created_at, updated_at, expires_at) VALUES (?, ?, ?, 'queued', ?, ?, ?)",
        id, kind, inputHash.toLowerCase(), now, now, expiresAt,
      );
    } catch {
      return { created: false, error: "TASK_ALREADY_EXISTS" };
    }

    return { created: true, task: await this.getTask(id) ?? undefined };
  }

  async getTask(id: string): Promise<AgentTaskRecord | null> {
    if (!/^[a-zA-Z0-9_-]{16,80}$/.test(id)) return null;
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
    if (!/^[a-zA-Z0-9_-]{16,80}$/.test(id)) return false;
    if (!["running", "completed", "failed"].includes(next)) return false;

    const current = await this.getTask(id);
    if (!current) return false;
    const allowed =
      (current.status === "queued" && next === "running") ||
      (current.status === "running" && (next === "completed" || next === "failed"));
    if (!allowed) return false;

    const result = this.ctx.storage.sql.exec(
      "UPDATE agent_tasks SET status = ?, updated_at = ? WHERE id = ? AND status = ? AND expires_at > ?",
      next, Date.now(), id, current.status, Date.now(),
    );
    return result.rowsWritten === 1;
  }
}
