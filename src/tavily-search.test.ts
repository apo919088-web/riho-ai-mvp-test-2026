import { describe, expect, it } from "vitest";
import { postTavilySearch } from "./tavily-search";

describe("Tavily Search API authentication", () => {
  it("sends the API key in the Bearer header, never in the JSON body", async () => {
    const captured = {
      url: "",
      headers: new Headers(),
      body: {} as Record<string, unknown>,
    };

    const fetcher: typeof fetch = async (input, init) => {
      captured.url = String(input);
      captured.headers = new Headers(init?.headers);
      captured.body = JSON.parse(String(init?.body)) as Record<string, unknown>;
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
    expect(captured.url).toBe("https://api.tavily.com/search");
    expect(captured.headers.get("authorization")).toBe("Bearer test-secret");
    expect(captured.headers.get("content-type")).toBe("application/json");
    expect(captured.body.query).toBe("RIHO AI araştırma");
    expect(captured.body).not.toHaveProperty("api_key");
  });
});
