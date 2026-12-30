import init, { VectorDB } from "@ruvector/wasm";

let wasmInitialization: Promise<unknown> | undefined;

/**
 * Create an in-memory RuVector index inside the Cloudflare Worker isolate.
 * Persistence is intentionally not delegated to browser IndexedDB; RIHO's
 * Durable Object SQLite store will be the persistence layer in a later step.
 */
export async function createRihoVectorIndex(dimensions: number): Promise<VectorDB> {
  if (!Number.isInteger(dimensions) || dimensions <= 0 || dimensions > 65536) {
    throw new Error("Invalid RuVector dimensions");
  }

  wasmInitialization ??= init();
  await wasmInitialization;

  return new VectorDB(dimensions, "cosine", true);
}
