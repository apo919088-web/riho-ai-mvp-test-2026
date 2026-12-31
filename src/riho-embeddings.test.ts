import { describe, expect, it, vi } from "vitest";
import { embedRihoText, RIHO_EMBEDDING_DIMENSIONS, RIHO_EMBEDDING_MODEL } from "./riho-embeddings";
import type { Env } from "./types";

function fakeAi(data: unknown) {
  return {
    run: vi.fn(async () => ({ data })),
  } as unknown as Env["AI"] & { run: ReturnType<typeof vi.fn> };
}

describe("RIHO multilingual embedding adapter", () => {
  it("requests one BGE-M3 embedding and returns 1024 Float32 values", async () => {
    const values = new Array<number>(RIHO_EMBEDDING_DIMENSIONS).fill(0);
    values[0] = 1;
    const ai = fakeAi([values]);

    const vector = await embedRihoText(ai, "  Merhaba RIHO  ");

    expect(ai.run).toHaveBeenCalledWith(RIHO_EMBEDDING_MODEL, {
      text: ["Merhaba RIHO"],
    });
    expect(vector).toBeInstanceOf(Float32Array);
    expect(vector).toHaveLength(1024);
    expect(vector[0]).toBe(1);
  });

  it("rejects empty or oversized source text without calling the model", async () => {
    const ai = fakeAi([]);
    await expect(embedRihoText(ai, "   ")).rejects.toThrow("INVALID_EMBEDDING_TEXT");
    await expect(embedRihoText(ai, "x".repeat(12_001))).rejects.toThrow("INVALID_EMBEDDING_TEXT");
    expect(ai.run).not.toHaveBeenCalled();
  });

  it("rejects missing, wrong-sized, non-finite, or zero embeddings", async () => {
    await expect(embedRihoText(fakeAi(undefined), "test")).rejects.toThrow("INVALID_EMBEDDING_RESPONSE");
    await expect(embedRihoText(fakeAi([[1, 0, 0]]), "test")).rejects.toThrow("INVALID_EMBEDDING_RESPONSE");

    const invalid = new Array<number>(RIHO_EMBEDDING_DIMENSIONS).fill(0);
    invalid[0] = Number.NaN;
    await expect(embedRihoText(fakeAi([invalid]), "test")).rejects.toThrow("INVALID_EMBEDDING_RESPONSE");

    await expect(
      embedRihoText(fakeAi([new Array<number>(RIHO_EMBEDDING_DIMENSIONS).fill(0)]), "test"),
    ).rejects.toThrow("EMPTY_EMBEDDING_VECTOR");
  });
});
