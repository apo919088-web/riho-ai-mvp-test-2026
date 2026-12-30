import type { Env } from "./types";

export const RIHO_EMBEDDING_MODEL = "@cf/baai/bge-m3";
export const RIHO_EMBEDDING_DIMENSIONS = 1024;
const MAX_EMBEDDING_TEXT_CHARS = 12_000;

interface EmbeddingResponse {
  data?: unknown;
}

/**
 * Generate a multilingual embedding through the existing Workers AI binding.
 * The source text is sent for inference only; this helper never persists it.
 */
export async function embedRihoText(ai: Env["AI"], text: string): Promise<Float32Array> {
  const normalized = text.trim();
  if (!normalized || normalized.length > MAX_EMBEDDING_TEXT_CHARS) {
    throw new Error("INVALID_EMBEDDING_TEXT");
  }

  const response = await ai.run(RIHO_EMBEDDING_MODEL, {
    text: [normalized],
  }) as unknown as EmbeddingResponse;

  const first = Array.isArray(response.data) ? response.data[0] : undefined;
  if (
    !Array.isArray(first) ||
    first.length !== RIHO_EMBEDDING_DIMENSIONS ||
    first.some((value) => typeof value !== "number" || !Number.isFinite(value))
  ) {
    throw new Error("INVALID_EMBEDDING_RESPONSE");
  }

  const vector = Float32Array.from(first as number[]);
  if (!vector.some((value) => value !== 0)) {
    throw new Error("EMPTY_EMBEDDING_VECTOR");
  }
  return vector;
}
