import { describe, expect, it, vi } from "vitest";
import { OpenAIChatAdapter } from "./openai-compatible";

describe("RIHO OpenAI server adapter", () => {
  it("sends a bounded chat request to the fixed official endpoint and returns normalized output", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({
      choices: [{ message: { content: "Merhaba RIHO." } }],
    }), { status: 200, headers: { "content-type": "application/json" } }));
    const adapter = new OpenAIChatAdapter("test-secret", fetcher);

    const result = await adapter.completeChat({
      model: "gpt-4.1-mini",
      messages: [
        { role: "system", content: "Be helpful." },
        { role: "user", content: "Merhaba." },
      ],
      maxOutputTokens: 300,
    });

    expect(result).toEqual({
      provider: "openai",
      model: "gpt-4.1-mini",
      content: "Merhaba RIHO.",
    });
    expect(fetcher).toHaveBeenCalledOnce();
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe("https://api.openai.com/v1/chat/completions");
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer test-secret");
    expect(JSON.parse(String(init?.body))).toMatchObject({
      model: "gpt-4.1-mini",
      stream: false,
      max_completion_tokens: 300,
    });
  });

  it("fails closed when the provider key is absent", async () => {
    const fetcher = vi.fn<typeof fetch>();
    const adapter = new OpenAIChatAdapter("", fetcher);
    await expect(adapter.completeChat({
      model: "gpt-4.1-mini",
      messages: [{ role: "user", content: "Hello" }],
    })).rejects.toThrow("OPENAI_PROVIDER_NOT_CONFIGURED");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("rejects malformed or oversized input before making a network request", async () => {
    const fetcher = vi.fn<typeof fetch>();
    const adapter = new OpenAIChatAdapter("test-secret", fetcher);
    await expect(adapter.completeChat({
      model: "bad model name",
      messages: [{ role: "user", content: "Hello" }],
    })).rejects.toThrow("INVALID_PROVIDER_REQUEST");
    await expect(adapter.completeChat({
      model: "gpt-4.1-mini",
      messages: [{ role: "user", content: "x".repeat(12_001) }],
    })).rejects.toThrow("INVALID_PROVIDER_MESSAGE");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("does not leak upstream error bodies", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response("sensitive upstream detail", { status: 429 }));
    const adapter = new OpenAIChatAdapter("test-secret", fetcher);
    await expect(adapter.completeChat({
      model: "gpt-4.1-mini",
      messages: [{ role: "user", content: "Hello" }],
    })).rejects.toThrow("OPENAI_UPSTREAM_ERROR_429");
  });
});
