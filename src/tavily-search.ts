/**
 * Server-side Tavily Search API client.
 * API credentials are sent only through the documented Bearer header.
 */
export async function postTavilySearch(
  payload: Record<string, unknown>,
  apiKey: string,
  fetcher: typeof fetch = fetch,
): Promise<Response> {
  return fetcher("https://api.tavily.com/search", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json",
      authorization: "Bearer " + apiKey,
    },
    body: JSON.stringify(payload),
  });
}
