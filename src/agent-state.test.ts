import { env as cloudflareEnv } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { Env } from "./types";

const env = cloudflareEnv as unknown as Env;

const hash = "a".repeat(64);
const taskId = () => "task_" + crypto.randomUUID().replace(/-/g, "");

function newStub() {
  const id = env.RIHO_AGENT_STATE.idFromName("agent-state-" + crypto.randomUUID());
  return env.RIHO_AGENT_STATE.get(id);
}

async function seedTasks(
  stub: ReturnType<typeof newStub>,
  count: number,
  status: "queued" | "completed",
) {
  await runInDurableObject(stub, async (_instance, state) => {
    const now = Date.now();
    for (let i = 0; i < count; i++) {
      state.storage.sql.exec(
        "INSERT INTO agent_tasks (id, kind, input_hash, status, created_at, updated_at, expires_at) VALUES (?, 'research_quality', ?, ?, ?, ?, ?)",
        taskId(), hash, status, now, now, now + 24 * 60 * 60 * 1000,
      );
    }
  });
}

describe("RIHO agent task state — real Durable Object SQLite runtime", () => {
  it("validates task IDs and SHA-256 fingerprints", async () => {
    const stub = newStub();
    expect(await stub.createTask("short", "research_quality", hash))
      .toMatchObject({ created: false, error: "INVALID_TASK_ID" });
    expect(await stub.createTask(taskId(), "research_quality", "bad-hash"))
      .toMatchObject({ created: false, error: "INVALID_TASK_METADATA" });
  });

  it("persists only task metadata and schedules a 24-hour alarm", async () => {
    const stub = newStub();
    const id = taskId();
    const result = await stub.createTask(id, "research_quality", hash.toUpperCase());
    expect(result.created).toBe(true);
    expect(result.task).toMatchObject({
      id, kind: "research_quality", input_hash: hash, status: "queued",
    });
    const ttl = 24 * 60 * 60 * 1000;
    expect(result.task?.expires_at).toBeGreaterThanOrEqual(Date.now() + ttl - 5);
    expect(result.task?.expires_at).toBeLessThanOrEqual(Date.now() + ttl + 5);
    expect(Object.keys(result.task ?? {}).sort()).toEqual([
      "created_at", "expires_at", "id", "input_hash", "kind", "status", "updated_at",
    ]);

    const alarm = await runInDurableObject(stub, (_instance, state) => state.storage.getAlarm());
    expect(alarm).toBe(result.task?.expires_at);
  });

  it("rejects duplicate task IDs using SQLite's unique constraint", async () => {
    const stub = newStub();
    const id = taskId();
    await stub.createTask(id, "research_quality", hash);
    expect(await stub.createTask(id, "research_quality", hash))
      .toMatchObject({ created: false, error: "TASK_ALREADY_EXISTS" });
  });

  it("does not misreport unrelated SQLite failures as duplicate task IDs", async () => {
    const stub = newStub();
    await stub.getTask("invalid");

    const message = await runInDurableObject(stub, async (instance, state) => {
      state.storage.sql.exec(`
        CREATE TRIGGER force_agent_task_insert_failure
        BEFORE INSERT ON agent_tasks
        BEGIN
          SELECT RAISE(ABORT, 'forced test insert failure');
        END;
      `);

      try {
        await instance.createTask(taskId(), "research_quality", hash);
        return "NO_ERROR";
      } catch (error) {
        return error instanceof Error ? error.message : String(error);
      }
    });

    expect(message).toContain("forced test insert failure");
  });

  it("enforces the 100 active-task limit in SQLite", async () => {
    const stub = newStub();
    await seedTasks(stub, 100, "queued");
    expect(await stub.createTask(taskId(), "research_quality", hash))
      .toMatchObject({ created: false, error: "TASK_CAP_REACHED" });
  });

  it("enforces the 500-row retained-storage limit, including completed tasks", async () => {
    const stub = newStub();
    await seedTasks(stub, 500, "completed");
    expect(await stub.createTask(taskId(), "research_quality", hash))
      .toMatchObject({ created: false, error: "TASK_STORAGE_CAP_REACHED" });
  });

  it("allows only queued → running → completed/failed transitions", async () => {
    const stub = newStub();
    const id = taskId();
    await stub.createTask(id, "research_quality", hash);
    expect(await stub.updateTaskStatus(id, "completed")).toBe(false);
    expect(await stub.updateTaskStatus(id, "running")).toBe(true);
    expect(await stub.updateTaskStatus(id, "failed")).toBe(true);
    expect(await stub.updateTaskStatus(id, "completed")).toBe(false);
  });

  it("physically deletes expired rows and clears the alarm when empty", async () => {
    const stub = newStub();
    const id = taskId();
    await stub.createTask(id, "research_quality", hash);

    await runInDurableObject(stub, async (instance, state) => {
      state.storage.sql.exec(
        "UPDATE agent_tasks SET expires_at = ? WHERE id = ?",
        Date.now() - 1, id,
      );
      await state.storage.setAlarm(Date.now() - 1);
      await instance.alarm();
    });

    expect(await stub.getTask(id)).toBeNull();
    const alarm = await runInDurableObject(stub, (_instance, state) => state.storage.getAlarm());
    expect(alarm).toBeNull();
  });

  it("schedules the next remaining expiry after deleting an earlier task", async () => {
    const stub = newStub();
    const first = taskId();
    const second = taskId();
    await stub.createTask(first, "research_quality", hash);
    await stub.createTask(second, "research_quality", hash);
    const nextExpiry = Date.now() + 60_000;

    const alarm = await runInDurableObject(stub, async (instance, state) => {
      state.storage.sql.exec(
        "UPDATE agent_tasks SET expires_at = ? WHERE id = ?",
        Date.now() - 1, first,
      );
      state.storage.sql.exec(
        "UPDATE agent_tasks SET expires_at = ? WHERE id = ?",
        nextExpiry, second,
      );
      await instance.alarm();
      return state.storage.getAlarm();
    });

    expect(await stub.getTask(first)).toBeNull();
    expect(await stub.getTask(second)).not.toBeNull();
    expect(alarm).toBe(nextExpiry);
  });
});
