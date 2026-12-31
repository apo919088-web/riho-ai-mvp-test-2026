import { describe, expect, it } from "vitest";
import { postTavilySearch } from "./tavily-search";

describe("Tavily Search API authentication", () => {
  it("sends the API key in the Bearer header, never in the JSON body", async () => {
    let capturedUrl = "";
    let capturedHeaders: Headers | null = null;
    let capturedBody: Record<string, unknown> | null = null;

    const fetcher: typeof fetch = async (input, init) => {
      capturedUrl = String(input);
      capturedHeaders = new Headers(init?.headers);
      capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(JSON.stringify({ results: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };

    const response = await postTavilySearch(
      { query: "RIHO AI araştırma", search_depth: "basic", max_results: 10 },
      "test-secret",
      fetcher,
    );

    expect(response.ok).toBe(true);
    expect(capturedUrl).toBe("https://api.tavily.com/search");
    expect(capturedHeaders?.get("authorization")).toBe("Bearer test-secret");
    expect(capturedHeaders?.get("content-type")).toBe("application/json");
    expect(capturedBody?.query).toBe("RIHO AI araştırma");
    expect(capturedBody).not.toHaveProperty("api_key");
  });
});
