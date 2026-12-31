import { describe, expect, it } from "vitest";
import { createRihoVectorIndex } from "./ruvector-wasm";

describe("RuVector WASM on Cloudflare Workers runtime", () => {
  it("initializes the WASM module and performs HNSW insert/search/delete", async () => {
    const db = await createRihoVectorIndex(3);
    expect(db.indexType).toBe("hnsw");
    expect(db.dimensions).toBe(3);

    const id = db.insert(
      new Float32Array([1, 0, 0]),
      "riho-wasm-smoke",
      { scope: "compatibility-test" },
    );
    expect(id).toBe("riho-wasm-smoke");

    const results = db.search(new Float32Array([1, 0, 0]), 1);
    expect(results).toHaveLength(1);
    expect(results[0].id).toBe(id);
    // Raw VectorDB scores are distances (lower is better), not similarities.
    expect(results[0].score).toBeCloseTo(0, 5);

    expect(db.delete(id)).toBe(true);
    expect(db.len()).toBe(0);
  });

  it("rejects invalid vector dimensions before allocating WASM memory", async () => {
    await expect(createRihoVectorIndex(0)).rejects.toThrow("Invalid RuVector dimensions");
    await expect(createRihoVectorIndex(65_537)).rejects.toThrow("Invalid RuVector dimensions");
  });
});
