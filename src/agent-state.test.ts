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
  await runInDurableObject(stub, async (instance, state) => {
    // Direct SQL seeding bypasses RPC, so explicitly start the SDK lifecycle.
    await instance.lifecycle.start();
    const now = Date.now();
    for (let i = 0; i < count; i++) {
      state.storage.sql.exec(
        "INSERT INTO agent_tasks (id, kind, input_hash, status, created_at, updated_at, expires_at) VALUES (?, 'research_quality', ?, ?, ?, ?, ?)",
        taskId(), hash, status, now, now, now + 24 * 60 * 60 * 1000,
      );
    }
  });
}

describe("RIHO agent task state — Agents Lifecycle and real SQLite runtime", () => {

  it("persists only bounded public source fingerprints and detects changed content", async () => {
    const stub = newStub();
    const urlHash = "b".repeat(64);
    const first = await stub.recordSourceVersion(urlHash, "c".repeat(64), 1_800_000_000_000);
    expect(first).toMatchObject({ state: "first_seen", firstSeenAt: 1_800_000_000_000 });
    const unchanged = await stub.recordSourceVersion(urlHash, "c".repeat(64), 1_800_000_001_000);
    expect(unchanged).toMatchObject({ state: "unchanged", firstSeenAt: 1_800_000_000_000, lastChangedAt: 1_800_000_000_000 });
    const changed = await stub.recordSourceVersion(urlHash, "d".repeat(64), 1_800_000_002_000);
    expect(changed).toMatchObject({ state: "changed", firstSeenAt: 1_800_000_000_000, lastChangedAt: 1_800_000_002_000 });
    expect(await stub.recordSourceVersion("bad", "e".repeat(64))).toEqual({ error: "INVALID_SOURCE_VERSION_METADATA" });
  });

  it("validates task IDs and SHA-256 fingerprints", async () => {
    const stub = newStub();
    expect(await stub.createTask("short", "research_quality", hash))
      .toMatchObject({ created: false, error: "INVALID_TASK_ID" });
    expect(await stub.createTask(taskId(), "research_quality", "bad-hash"))
      .toMatchObject({ created: false, error: "INVALID_TASK_METADATA" });
  });

  it("persists only task metadata and queues expiry in the SDK lifecycle", async () => {
    const stub = newStub();
    const id = taskId();
    const result = await stub.createTask(id, "research_quality", hash.toUpperCase());
    expect(result.created).toBe(true);
    expect(result.task).toMatchObject({
      id, kind: "research_quality", input_hash: hash, status: "queued",
    });
    const ttl = 24 * 60 * 60 * 1000;
    const observedAt = Date.now();
    // Allow for RPC/runtime scheduling between task creation and assertion.
    expect(result.task?.expires_at).toBeGreaterThanOrEqual(observedAt + ttl - 5_000);
    expect(result.task?.expires_at).toBeLessThanOrEqual(observedAt + ttl + 5_000);
    expect(Object.keys(result.task ?? {}).sort()).toEqual([
      "created_at", "expires_at", "id", "input_hash", "kind", "status", "updated_at",
    ]);

    const jobs = await runInDurableObject(stub, async (instance) => {
      await instance.lifecycle.start();
      return instance.lifecycle.jobs.list();
    });
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ id: "riho-agent-state-expiry", fn: "expireAgentTasks" });
    expect(jobs[0].time).toBe(result.task?.expires_at);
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

  it("deletes expired rows through the lifecycle job and clears the queued expiry", async () => {
    const stub = newStub();
    const id = taskId();
    await stub.createTask(id, "research_quality", hash);
    const vector = new Float32Array(1024);
    vector[0] = 1;
    await stub.upsertVector("vec_" + crypto.randomUUID().replace(/-/g, ""), vector, {
      namespace: "research_" + id,
      source_type: "research_source",
      source_id: "source_" + crypto.randomUUID().replace(/-/g, ""),
      language: "tr",
    });

    const remainingJobs = await runInDurableObject(stub, async (instance, state) => {
      state.storage.sql.exec(
        "UPDATE agent_tasks SET expires_at = ? WHERE id = ?",
        Date.now() - 1, id,
      );
      await instance.onJob({ job: { fn: "expireAgentTasks" } } as never);
      return instance.lifecycle.jobs.list();
    });

    expect(await stub.getTask(id)).toBeNull();
    expect(await stub.searchVectors(vector, "research_" + id, 5)).toHaveLength(0);
    expect(remainingJobs).toHaveLength(0);
  });

  it("reschedules the lifecycle expiry job for the next remaining task", async () => {
    const stub = newStub();
    const first = taskId();
    const second = taskId();
    await stub.createTask(first, "research_quality", hash);
    await stub.createTask(second, "research_quality", hash);
    const nextExpiry = Date.now() + 60_000;

    const jobs = await runInDurableObject(stub, async (instance, state) => {
      state.storage.sql.exec(
        "UPDATE agent_tasks SET expires_at = ? WHERE id = ?",
        Date.now() - 1, first,
      );
      state.storage.sql.exec(
        "UPDATE agent_tasks SET expires_at = ? WHERE id = ?",
        nextExpiry, second,
      );
      await instance.onJob({ job: { fn: "expireAgentTasks" } } as never);
      return instance.lifecycle.jobs.list();
    });

    expect(await stub.getTask(first)).toBeNull();
    expect(await stub.getTask(second)).not.toBeNull();
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ id: "riho-agent-state-expiry", fn: "expireAgentTasks", time: nextExpiry });
  });
});
