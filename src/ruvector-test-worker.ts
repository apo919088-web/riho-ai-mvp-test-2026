import { createRihoVectorIndex } from "./ruvector-wasm";

export default {
  async fetch(): Promise<Response> {
    const db = await createRihoVectorIndex(3);
    const id = db.insert(new Float32Array([1, 0, 0]), "bundle-smoke", { scope: "build-only" });
    const results = db.search(new Float32Array([1, 0, 0]), 1);
    return Response.json({
      indexType: db.indexType,
      inserted: id,
      matched: results[0]?.id === id,
    });
  },
};
