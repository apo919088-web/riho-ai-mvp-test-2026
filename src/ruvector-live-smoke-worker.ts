import { createRihoVectorIndex } from "./ruvector-wasm";
import { embedRihoText } from "./riho-embeddings";

interface SmokeEnv {
  AI: Ai;
  RIHO_PREVIEW_TEST_TOKEN: string;
}

function safeTokenEqual(expected: string, supplied: string): boolean {
  const a = new TextEncoder().encode(expected);
  const b = new TextEncoder().encode(supplied);
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
  return difference === 0;
}

/**
 * One-shot, token-protected live smoke test.
 * Uses fixed synthetic sentences, keeps no text or vectors, and exposes
 * only model/index pass-fail metadata. Deploy separately, then delete.
 */
export default {
  async fetch(request: Request, env: SmokeEnv): Promise<Response> {
    if (request.method !== "POST") {
      return new Response("Method not allowed", { status: 405, headers: { Allow: "POST" } });
    }

    const supplied = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
    if (!env.RIHO_PREVIEW_TEST_TOKEN || !safeTokenEqual(env.RIHO_PREVIEW_TEST_TOKEN, supplied)) {
      return new Response("Unauthorized", { status: 401 });
    }

    try {
      const [english, turkish] = await Promise.all([
        embedRihoText(env.AI, "RIHO connects people through knowledge."),
        embedRihoText(env.AI, "RIHO insanları bilgi aracılığıyla birleştirir."),
      ]);

      const dimensionsValid = english.length === 1024 && turkish.length === 1024;
      const finite = [...english, ...turkish].every(Number.isFinite);
      if (!dimensionsValid || !finite) {
        return Response.json({ ok: false, stage: "embedding-validation" }, { status: 502 });
      }

      const index = await createRihoVectorIndex(1024);
      const englishId = "live-smoke-english";
      const turkishId = "live-smoke-turkish";
      index.insert(english, englishId, { language: "en" });
      index.insert(turkish, turkishId, { language: "tr" });
      const hits = index.search(turkish, 2);
      const exactMatch = hits[0]?.id === turkishId && hits[0]?.score <= 0.00001;

      return Response.json({
        ok: exactMatch,
        model: "@cf/baai/bge-m3",
        dimensions: 1024,
        languagesTested: ["en", "tr"],
        ruVector: "HNSW",
        exactVectorRetrieval: exactMatch,
        vectorsPersisted: false,
        sourceTextPersisted: false,
      }, { status: exactMatch ? 200 : 502 });
    } catch {
      return Response.json({ ok: false, stage: "model-or-wasm-runtime" }, { status: 502 });
    }
  },
};
