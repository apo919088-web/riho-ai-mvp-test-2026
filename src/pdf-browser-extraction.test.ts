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
      ocrPages: [],
      ocrFailedPages: [],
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


  it("runs server-side OCR for a scanned page and preserves its page number", async () => {
    const { browser } = makeBrowser({
      totalPages: 2,
      pages: [{ pageNumber: 1, text: "Selectable text from page one." }],
      ocrImages: [{ pageNumber: 2, image: "data:image/jpeg;base64,AAAA" }],
      unreadPages: [2],
    });
    const ai = { run: vi.fn(async () => ({ answer: "Taranmış ikinci sayfanın OCR ile çıkarılan metni." })) };
    const result = await extractOfficialPdfWithBrowserRun(
      browser,
      "https://riho.example/api/pdf-reader?url=x",
      ai,
    );
    expect(result.pages).toEqual([
      { pageNumber: 1, text: "Selectable text from page one." },
      { pageNumber: 2, text: "Taranmış ikinci sayfanın OCR ile çıkarılan metni." },
    ]);
    expect(result.ocrPages).toEqual([2]);
    expect(result.unreadPages).toEqual([]);
    expect(result.partial).toBe(false);
  });

  it("keeps a scanned page unread when OCR fails", async () => {
    const { browser } = makeBrowser({
      totalPages: 1, pages: [], ocrImages: [{ pageNumber: 1, image: "data:image/jpeg;base64,AAAA" }], unreadPages: [1],
    });
    const ai = { run: vi.fn(async () => { throw new Error("model unavailable"); }) };
    const result = await extractOfficialPdfWithBrowserRun(browser, "https://riho.example/reader", ai);
    expect(result.ocrFailedPages).toEqual([1]);
    expect(result.unreadPages).toEqual([1]);
    expect(result.partial).toBe(true);
  });

  it("fails closed when Browser Run is unavailable", async () => {
    await expect(extractOfficialPdfWithBrowserRun(undefined, "https://riho.example/api/pdf-reader?url=x"))
      .rejects.toThrow("BROWSER_RUN_NOT_CONFIGURED");
  });
});
