import { describe, expect, it, vi } from "vitest";
import { extractOfficialPdfWithBrowserRun } from "./pdf-browser-extraction";
import type { BrowserRunBinding } from "./types";

function makeBrowser(result: unknown, status = 200) {
  const closeSession = vi.fn(async () => undefined);
  const script = vi.fn(async (_code: string, _options?: { library?: "playwright"; timeout?: number; keepAlive?: number }) => new Response(JSON.stringify(
    status === 200 ? { success: true, result } : { success: false, errors: [{ message: "browser unavailable" }] },
  ), {
    status,
    headers: { "content-type": "application/json", "cf-browser-session-id": "session-test" },
  }));
  return { browser: { script, closeSession } as unknown as BrowserRunBinding, script, closeSession };
}

describe("server-controlled PDF Browser Run extraction", () => {
  it("accepts ordered page text returned by the managed browser and closes its session", async () => {
    const { browser, script, closeSession } = makeBrowser({
      totalPages: 2,
      pages: [
        { pageNumber: 1, text: "Birinci sayfa metni" },
        { pageNumber: 2, text: "İkinci sayfa metni" },
      ],
      unreadPages: [],
    });

    const result = await extractOfficialPdfWithBrowserRun(browser, "https://riho.example/api/pdf-reader?url=https%3A%2F%2Fenerji.gov.tr%2Ftest.pdf");

    expect(result).toEqual({
      totalPages: 2,
      pages: [
        { pageNumber: 1, text: "Birinci sayfa metni" },
        { pageNumber: 2, text: "İkinci sayfa metni" },
      ],
      unreadPages: [],
      partial: false,
    });
    expect(script).toHaveBeenCalledOnce();
    expect(script.mock.calls[0][1]).toMatchObject({ library: "playwright", timeout: 60000 });
    expect(closeSession).toHaveBeenCalledWith("session-test");
  });

  it("marks missing pages as partial instead of treating the PDF as fully extracted", async () => {
    const { browser } = makeBrowser({
      totalPages: 3,
      pages: [{ pageNumber: 1, text: "Okunabilen sayfa" }],
      unreadPages: [2, 3],
    });

    const result = await extractOfficialPdfWithBrowserRun(browser, "https://riho.example/api/pdf-reader?url=x");

    expect(result.partial).toBe(true);
    expect(result.unreadPages).toEqual([2, 3]);
  });

  it("rejects duplicate, unordered, or out-of-range page data from the browser session", async () => {
    const { browser } = makeBrowser({
      totalPages: 2,
      pages: [
        { pageNumber: 2, text: "İkinci sayfa" },
        { pageNumber: 1, text: "Birinci sayfa" },
      ],
      unreadPages: [],
    });

    await expect(extractOfficialPdfWithBrowserRun(browser, "https://riho.example/api/pdf-reader?url=x"))
      .rejects.toThrow("PDF_BROWSER_PAGE_INVALID");
  });

  it("fails closed when Browser Run is unavailable", async () => {
    await expect(extractOfficialPdfWithBrowserRun(undefined, "https://riho.example/api/pdf-reader?url=x"))
      .rejects.toThrow("BROWSER_RUN_NOT_CONFIGURED");
  });
});
