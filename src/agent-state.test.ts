import { afterEach, describe, expect, it, vi } from "vitest";
import { RihoAgentState, type AgentTaskRecord } from "./agent-state";
import type { Env } from "./types";

class MemorySql {
  rows: AgentTaskRecord[] = [];
  failInsert = false;

  exec<T = Record<string, unknown>>(query: string, ...values: unknown[]) {
    const sql = query.replace(/\s+/g, " ").trim();
    if (sql.startsWith("CREATE TABLE") || sql.startsWith("CREATE INDEX")) {
      return this.result<T>([]);
    }
    if (sql.startsWith("DELETE FROM agent_tasks")) {
      const cutoff = Number(values[0]);
      const before = this.rows.length;
      this.rows = this.rows.filter((row) => row.expires_at > cutoff);
      return this.result<T>([], before - this.rows.length);
    }
    if (sql.includes("SELECT COUNT(*) AS count") && sql.includes("status IN")) {
      const now = Number(values[0]);
      return this.result<T>([{ count: this.rows.filter((row) =>
        (row.status === "queued" || row.status === "running") && row.expires_at > now
      ).length }]);
    }
    if (sql === "SELECT COUNT(*) AS count FROM agent_tasks") {
      return this.result<T>([{ count: this.rows.length }]);
    }
    if (sql.startsWith("SELECT MIN(expires_at)")) {
      const now = Number(values[0]);
      const expiries = this.rows.filter((row) => row.expires_at > now).map((row) => row.expires_at);
      return this.result<T>([{ expires_at: expiries.length ? Math.min(...expiries) : null }]);
    }
    if (sql.startsWith("INSERT INTO agent_tasks")) {
      if (this.failInsert) throw new Error("disk I/O error");
      const [id, kind, input_hash, created_at, updated_at, expires_at] = values;
      if (this.rows.some((row) => row.id === id)) {
        throw new Error("UNIQUE constraint failed: agent_tasks.id");
      }
      this.rows.push({
        id: String(id), kind: kind as AgentTaskRecord["kind"],
        input_hash: String(input_hash), status: "queued",
        created_at: Number(created_at), updated_at: Number(updated_at),
        expires_at: Number(expires_at),
      });
      return this.result<T>([], 1);
    }
    if (sql.startsWith("SELECT id, kind, input_hash")) {
      const [id, now] = values;
      return this.result<T>(this.rows.filter((row) =>
        row.id === id && row.expires_at > Number(now)
      ));
    }
    if (sql.startsWith("UPDATE agent_tasks")) {
      const [status, updatedAt, id, currentStatus, now] = values;
      const row = this.rows.find((item) =>
        item.id === id && item.status === currentStatus && item.expires_at > Number(now)
      );
      if (!row) return this.result<T>([], 0);
      row.status = status as AgentTaskRecord["status"];
      row.updated_at = Number(updatedAt);
      return this.result<T>([], 1);
    }
    throw new Error("Unimplemented test SQL: " + sql);
  }

  private result<T>(rows: unknown[], rowsWritten = 0) {
    return { toArray: () => rows as T[], rowsWritten };
  }
}

async function makeAgent() {
  const sql = new MemorySql();
  let alarm: number | null = null;
  let initialization: Promise<unknown> = Promise.resolve();
  const ctx = {
    storage: {
      sql,
      getAlarm: async () => alarm,
      setAlarm: async (value: number | Date) => {
        alarm = value instanceof Date ? value.getTime() : value;
      },
      deleteAlarm: async () => { alarm = null; },
    },
    blockConcurrencyWhile: (callback: () => Promise<unknown>) => {
      initialization = callback();
      return initialization;
    },
  } as unknown as DurableObjectState;

  const agent = new RihoAgentState(ctx, {} as Env);
  await initialization;
  return { agent, sql, get alarm() { return alarm; } };
}

const hash = "a".repeat(64);
const taskId = (n: number) => "task_" + String(n).padStart(16, "0");

afterEach(() => vi.useRealTimers());

describe("RIHO agent task state", () => {
  it("validates task IDs and SHA-256 fingerprints", async () => {
    const { agent } = await makeAgent();
    expect(await agent.createTask("short", "research_quality", hash))
      .toMatchObject({ created: false, error: "INVALID_TASK_ID" });
    expect(await agent.createTask(taskId(1), "research_quality", "bad-hash"))
      .toMatchObject({ created: false, error: "INVALID_TASK_METADATA" });
  });

  it("stores only task metadata and schedules a 24-hour expiry alarm", async () => {
    const fixture = await makeAgent();
    const { agent } = fixture;
    const result = await agent.createTask(taskId(1), "research_quality", hash.toUpperCase());
    expect(result.created).toBe(true);
    expect(result.task).toMatchObject({
      id: taskId(1), kind: "research_quality", input_hash: hash, status: "queued",
    });
    expect(result.task?.expires_at).toBe(Date.now() + 24 * 60 * 60 * 1000);
    expect(fixture.alarm).toBe(result.task?.expires_at);
    expect(Object.keys(result.task ?? {}).sort()).toEqual([
      "created_at", "expires_at", "id", "input_hash", "kind", "status", "updated_at",
    ]);
  });

  it("rejects duplicate IDs but does not hide unrelated database errors", async () => {
    const { agent, sql } = await makeAgent();
    await agent.createTask(taskId(2), "research_quality", hash);
    expect(await agent.createTask(taskId(2), "research_quality", hash))
      .toMatchObject({ created: false, error: "TASK_ALREADY_EXISTS" });
    sql.failInsert = true;
    await expect(agent.createTask(taskId(3), "research_quality", hash))
      .rejects.toThrow("disk I/O error");
  });

  it("enforces the 100 active-task limit", async () => {
    const { agent } = await makeAgent();
    for (let i = 0; i < 100; i++) {
      expect((await agent.createTask(taskId(1000 + i), "research_quality", hash)).created).toBe(true);
    }
    expect(await agent.createTask(taskId(2000), "research_quality", hash))
      .toMatchObject({ created: false, error: "TASK_CAP_REACHED" });
  });

  it("enforces a 500-row retained-storage limit, including completed tasks", async () => {
    const { agent } = await makeAgent();
    for (let i = 0; i < 500; i++) {
      const id = taskId(3000 + i);
      expect((await agent.createTask(id, "research_quality", hash)).created).toBe(true);
      expect(await agent.updateTaskStatus(id, "running")).toBe(true);
      expect(await agent.updateTaskStatus(id, "completed")).toBe(true);
    }
    expect(await agent.createTask(taskId(4000), "research_quality", hash))
      .toMatchObject({ created: false, error: "TASK_STORAGE_CAP_REACHED" });
  });

  it("allows only queued → running → completed/failed transitions", async () => {
    const { agent } = await makeAgent();
    const id = taskId(5);
    await agent.createTask(id, "research_quality", hash);
    expect(await agent.updateTaskStatus(id, "completed")).toBe(false);
    expect(await agent.updateTaskStatus(id, "running")).toBe(true);
    expect(await agent.updateTaskStatus(id, "failed")).toBe(true);
    expect(await agent.updateTaskStatus(id, "completed")).toBe(false);
  });

  it("physically removes expired rows and clears the alarm when empty", async () => {
    vi.useFakeTimers();
    const fixture = await makeAgent();
    const { agent, sql } = fixture;
    const id = taskId(6);
    await agent.createTask(id, "research_quality", hash);
    expect(sql.rows).toHaveLength(1);
    expect(fixture.alarm).toBe(Date.now() + 24 * 60 * 60 * 1000);

    vi.setSystemTime(Date.now() + 24 * 60 * 60 * 1000);
    await agent.alarm();
    expect(await agent.getTask(id)).toBeNull();
    expect(sql.rows).toHaveLength(0);
    expect(fixture.alarm).toBeNull();
  });

  it("reschedules the next remaining expiry after cleaning an earlier task", async () => {
    vi.useFakeTimers();
    const fixture = await makeAgent();
    const { agent } = fixture;
    const first = taskId(7);
    const second = taskId(8);
    await agent.createTask(first, "research_quality", hash);
    const firstExpiry = Date.now() + 24 * 60 * 60 * 1000;
    expect(fixture.alarm).toBe(firstExpiry);

    vi.setSystemTime(Date.now() + 1000);
    await agent.createTask(second, "research_quality", hash);
    const secondExpiry = Date.now() + 24 * 60 * 60 * 1000;
    expect(fixture.alarm).toBe(firstExpiry);

    vi.setSystemTime(firstExpiry);
    await agent.alarm();
    expect(await agent.getTask(first)).toBeNull();
    expect(await agent.getTask(second)).not.toBeNull();
    expect(fixture.alarm).toBe(secondExpiry);
  });
});
