import init, { VectorDB } from "@ruvector/wasm";
// Wrangler loads .wasm?module as a WebAssembly.Module. Passing it to
// wasm-bindgen avoids fetch()/instantiateStreaming(), which Workers do not support.
import wasmModule from "../node_modules/@ruvector/wasm/pkg/ruvector_wasm_bg.wasm?module";

let wasmInitialization: Promise<unknown> | undefined;

/**
 * Create an in-memory RuVector index inside the Cloudflare Worker isolate.
 * The in-memory HNSW index is rebuilt from vector bytes and metadata persisted
 * by the private Durable Object SQLite layer; browser IndexedDB is not used.
 */
export async function createRihoVectorIndex(dimensions: number): Promise<VectorDB> {
  if (!Number.isInteger(dimensions) || dimensions <= 0 || dimensions > 65536) {
    throw new Error("Invalid RuVector dimensions");
  }

  wasmInitialization ??= init({ module_or_path: wasmModule });
  await wasmInitialization;

  return new VectorDB(dimensions, "cosine", true);
}
