import { env as cloudflareEnv } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { Env } from "./types";
import type { RihoVectorMetadata } from "./agent-state";

const env = cloudflareEnv as unknown as Env;
const vectorId = () => "vec_" + crypto.randomUUID().replace(/-/g, "");

function unitVector(axis: number): number[] {
  const vector = new Array<number>(1024).fill(0);
  vector[axis] = 1;
  return vector;
}

function metadata(namespace: string, sourceId = vectorId()): RihoVectorMetadata {
  return {
    namespace,
    source_type: "research_source",
    source_id: sourceId,
    language: "tr",
  };
}

function newStub() {
  const id = env.RIHO_AGENT_STATE.idFromName("agent-vector-" + crypto.randomUUID());
  return env.RIHO_AGENT_STATE.get(id);
}

describe("RIHO vector memory — RuVector HNSW with SQLite persistence", () => {
  it("persists a 1024-dimensional embedding and returns its nearest match", async () => {
    const stub = newStub();
    const id = vectorId();
    const meta = metadata("research");

    expect(await stub.upsertVector(id, unitVector(0), meta)).toEqual({ stored: true });

    const hits = await stub.searchVectors(unitVector(0), "research", 5);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ id, distance: 0, metadata: meta });

    const row = await runInDurableObject(stub, async (_instance, state) =>
      state.storage.sql.exec<{ bytes: number; metadata_json: string }>(
        "SELECT length(embedding) AS bytes, metadata_json FROM agent_vectors WHERE id = ?",
        id,
      ).toArray()[0],
    );
    expect(row.bytes).toBe(1024 * Float32Array.BYTES_PER_ELEMENT);
    expect(row.metadata_json).toContain('"namespace":"research"');
    expect(row.metadata_json).not.toContain("raw text");
  });

  it("isolates search by namespace and deletes vectors from SQLite and HNSW", async () => {
    const stub = newStub();
    const researchId = vectorId();
    const projectId = vectorId();

    await stub.upsertVector(researchId, unitVector(0), metadata("research"));
    await stub.upsertVector(projectId, unitVector(1), metadata("project"));

    const researchHits = await stub.searchVectors(unitVector(0), "research", 10);
    expect(researchHits.map((hit) => hit.id)).toEqual([researchId]);

    expect(await stub.deleteVector(researchId, "research")).toBe(true);
    expect(await stub.deleteVector(researchId, "research")).toBe(false);
    expect(await stub.searchVectors(unitVector(0), "research", 10)).toHaveLength(0);
    expect(await stub.searchVectors(unitVector(1), "project", 10)).toHaveLength(1);
  });

  it("deletes all vectors in a short-lived research namespace", async () => {
    const stub = newStub();
    const namespace = "research_task_test";
    const first = vectorId();
    const second = vectorId();
    await stub.upsertVector(first, unitVector(0), metadata(namespace));
    await stub.upsertVector(second, unitVector(1), metadata(namespace));
    expect(await stub.deleteVectorNamespace(namespace)).toBe(2);
    expect(await stub.searchVectors(unitVector(0), namespace, 10)).toHaveLength(0);
    expect(await stub.deleteVectorNamespace(namespace)).toBe(0);
  });
  it("rebuilds the in-memory HNSW index from persisted SQLite rows", async () => {
    const stub = newStub();
    const id = vectorId();
    const vector = Float32Array.from(unitVector(2));
    const bytes = new Uint8Array(vector.buffer, vector.byteOffset, vector.byteLength).slice();
    const meta = metadata("rehydrate");

    await runInDurableObject(stub, async (instance, state) => {
      await instance.lifecycle.start();
      state.storage.sql.exec(
        `INSERT INTO agent_vectors
          (id, namespace, source_type, source_id, language, embedding, metadata_json, model_id, dimensions, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id,
        meta.namespace,
        meta.source_type,
        meta.source_id,
        meta.language ?? null,
        bytes,
        JSON.stringify(meta),
        "@cf/baai/bge-m3",
        1024,
        Date.now(),
        Date.now(),
      );
    });

    const hits = await stub.searchVectors(unitVector(2), "rehydrate", 5);
    expect(hits).toHaveLength(1);
    expect(hits[0].id).toBe(id);
    expect(hits[0].distance).toBeCloseTo(0, 5);
  });

  it("rejects invalid dimensions, non-finite values, and malformed metadata", async () => {
    const stub = newStub();
    const id = vectorId();
    const badVector = unitVector(0);
    badVector[10] = Number.NaN;

    expect(await stub.upsertVector(id, [1, 0, 0], metadata("research")))
      .toMatchObject({ stored: false, error: "INVALID_VECTOR_DIMENSIONS" });
    expect(await stub.upsertVector(id, badVector, metadata("research")))
      .toMatchObject({ stored: false, error: "INVALID_VECTOR_VALUES" });
    expect(await stub.upsertVector(id, unitVector(0), {
      namespace: "research",
      source_type: "research_source",
      source_id: "valid-source",
      language: null,
    } as unknown as RihoVectorMetadata))
      .toMatchObject({ stored: false, error: "INVALID_VECTOR_METADATA" });
    expect(await stub.searchVectors([1, 0, 0], "research", 5)).toEqual([]);
  });

  it("strips raw text fields from metadata before persistence", async () => {
    const stub = newStub();
    const id = vectorId();
    const dirty = {
      ...metadata("research"),
      text: "private source text",
      content: "private document content",
      prompt: "private prompt",
    } as unknown as RihoVectorMetadata;

    expect(await stub.upsertVector(id, unitVector(0), dirty)).toEqual({ stored: true });
    const json = await runInDurableObject(stub, async (_instance, state) =>
      state.storage.sql.exec<{ metadata_json: string }>(
        "SELECT metadata_json FROM agent_vectors WHERE id = ?",
        id,
      ).toArray()[0]?.metadata_json ?? "",
    );
    expect(json).not.toContain("private");
    expect(json).not.toContain('"text"');
    expect(json).not.toContain('"content"');
    expect(json).not.toContain('"prompt"');
  });
});
