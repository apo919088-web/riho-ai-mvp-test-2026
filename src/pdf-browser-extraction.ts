import type { BrowserRunBinding } from "./types";

export interface VerifiedPdfPage {
  pageNumber: number;
  text: string;
}

export interface BrowserPdfExtraction {
  totalPages: number;
  pages: VerifiedPdfPage[];
  unreadPages: number[];
  partial: boolean;
}

/**
 * Run PDF.js inside Cloudflare's managed Browser Run session. The browser
 * loads RIHO's own reader page, which fetches the allowlisted PDF through the
 * Worker proxy. No page text is accepted from the end user's browser.
 */
export async function extractOfficialPdfWithBrowserRun(
  browser: BrowserRunBinding | undefined,
  readerUrl: string,
): Promise<BrowserPdfExtraction> {
  if (!browser) throw new Error("BROWSER_RUN_NOT_CONFIGURED");

  const code = `async ({ page }) => {
    await page.goto(${JSON.stringify(readerUrl)}, {
      waitUntil: "domcontentloaded",
      timeout: 30000
    });
    await page.waitForFunction(
      () => Boolean(window.__rihoPdfResult && window.__rihoPdfResult.done === true),
      undefined,
      { timeout: 55000 }
    );
    return await page.evaluate(() => window.__rihoPdfResult);
  }`;

  const response = await browser.script(code, {
    library: "playwright",
    timeout: 60000,
    keepAlive: 60000,
  });
  const sessionId = response.headers.get("cf-browser-session-id");

  try {
    if (!response.ok) throw new Error("BROWSER_RUN_HTTP_" + response.status);
    const wrapper = await response.json() as {
      success?: boolean;
      result?: unknown;
      errors?: Array<{ message?: string }>;
    };
    if (wrapper.success !== true || !wrapper.result || typeof wrapper.result !== "object") {
      const reason = wrapper.errors?.map((item) => item.message).filter(Boolean).join("; ");
      throw new Error(reason || "BROWSER_RUN_EXTRACTION_FAILED");
    }

    const result = wrapper.result as {
      totalPages?: unknown;
      pages?: unknown;
      unreadPages?: unknown;
      error?: unknown;
    };
    if (typeof result.error === "string" && result.error) {
      throw new Error("PDF_BROWSER_PARSE_FAILED");
    }
    if (!Number.isInteger(result.totalPages) || Number(result.totalPages) < 1 || Number(result.totalPages) > 500 ||
        !Array.isArray(result.pages) || result.pages.length < 1 || result.pages.length > 40) {
      throw new Error("PDF_BROWSER_RESULT_INVALID");
    }

    const totalPages = Number(result.totalPages);
    const pages: VerifiedPdfPage[] = [];
    const seen = new Set<number>();
    let previous = 0;
    let totalChars = 0;
    for (const item of result.pages) {
      if (!item || typeof item !== "object") throw new Error("PDF_BROWSER_PAGE_INVALID");
      const page = item as { pageNumber?: unknown; text?: unknown };
      if (!Number.isInteger(page.pageNumber) || typeof page.text !== "string" ||
          page.pageNumber as number < 1 || (page.pageNumber as number) > totalPages ||
          (page.pageNumber as number) <= previous || seen.has(page.pageNumber as number) ||
          page.text.length > 4000) {
        throw new Error("PDF_BROWSER_PAGE_INVALID");
      }
      totalChars += page.text.length;
      if (totalChars > 36000) throw new Error("PDF_BROWSER_TEXT_LIMIT");
      previous = page.pageNumber as number;
      seen.add(previous);
      pages.push({ pageNumber: previous, text: page.text });
    }

    const unreadPages = Array.isArray(result.unreadPages)
      ? [...new Set(result.unreadPages.filter((value): value is number =>
          typeof value === "number" && Number.isInteger(value) &&
          value >= 1 && value <= totalPages && !seen.has(value)
        ))].sort((a, b) => a - b)
      : [];
    const partial = unreadPages.length > 0 || pages.length < totalPages;
    return { totalPages, pages, unreadPages, partial };
  } finally {
    if (sessionId && browser.closeSession) {
      await browser.closeSession(sessionId).catch(() => undefined);
    }
  }
}
