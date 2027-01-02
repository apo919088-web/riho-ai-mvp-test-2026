import type { BrowserRunBinding } from "./types";
import { ocrRenderedPdfPage, type ModelRunner } from "./research-trust";

export interface VerifiedPdfPage { pageNumber: number; text: string; }
export interface BrowserPdfExtraction {
  totalPages: number;
  pages: VerifiedPdfPage[];
  unreadPages: number[];
  partial: boolean;
  ocrPages: number[];
  ocrFailedPages: number[];
}

/**
 * PDF.js runs only in Cloudflare-managed Browser Run. Pages without a text
 * layer may return bounded rendered images; OCR runs in the Worker binding.
 * OCR output remains a transcription candidate and never independently proves
 * that a claim is true.
 */
export async function extractOfficialPdfWithBrowserRun(
  browser: BrowserRunBinding | undefined,
  readerUrl: string,
  ai?: ModelRunner,
): Promise<BrowserPdfExtraction> {
  if (!browser) throw new Error("BROWSER_RUN_NOT_CONFIGURED");
  const code = `async ({ page }) => {
    await page.goto(${JSON.stringify(readerUrl)}, { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForFunction(() => Boolean(window.__rihoPdfResult && window.__rihoPdfResult.done === true), undefined, { timeout: 55000 });
    return await page.evaluate(() => window.__rihoPdfResult);
  }`;
  const response = await browser.script(code, { library: "playwright", timeout: 60000, keepAlive: 60000 });
  const sessionId = response.headers.get("cf-browser-session-id");
  try {
    if (!response.ok) throw new Error("BROWSER_RUN_HTTP_" + response.status);
    const wrapper = await response.json() as { success?: boolean; result?: unknown; errors?: Array<{ message?: string }> };
    if (wrapper.success !== true || !wrapper.result || typeof wrapper.result !== "object") {
      throw new Error(wrapper.errors?.map((item) => item.message).filter(Boolean).join("; ") || "BROWSER_RUN_EXTRACTION_FAILED");
    }
    const result = wrapper.result as { totalPages?: unknown; pages?: unknown; unreadPages?: unknown; ocrImages?: unknown; error?: unknown };
    if (typeof result.error === "string" && result.error) throw new Error("PDF_BROWSER_PARSE_FAILED");
    if (!Number.isInteger(result.totalPages) || Number(result.totalPages) < 1 || Number(result.totalPages) > 500 ||
        !Array.isArray(result.pages) || result.pages.length > 40) throw new Error("PDF_BROWSER_RESULT_INVALID");

    const totalPages = Number(result.totalPages);
    const pages: VerifiedPdfPage[] = [];
    const seen = new Set<number>();
    let previousPageNumber = 0;
    let totalChars = 0;
    for (const item of result.pages) {
      if (!item || typeof item !== "object") throw new Error("PDF_BROWSER_PAGE_INVALID");
      const page = item as { pageNumber?: unknown; text?: unknown };
      if (!Number.isInteger(page.pageNumber) || typeof page.text !== "string" ||
          Number(page.pageNumber) < 1 || Number(page.pageNumber) > totalPages ||
          page.text.length > 4000 || seen.has(Number(page.pageNumber)) ||
          Number(page.pageNumber) <= previousPageNumber) throw new Error("PDF_BROWSER_PAGE_INVALID");
      totalChars += page.text.length;
      if (totalChars > 36000) throw new Error("PDF_BROWSER_TEXT_LIMIT");
      previousPageNumber = Number(page.pageNumber);
      seen.add(Number(page.pageNumber));
      if (page.text.trim()) pages.push({ pageNumber: Number(page.pageNumber), text: page.text.trim() });
    }

    const ocrPages: number[] = [];
    const ocrFailedPages: number[] = [];
    if (ai && Array.isArray(result.ocrImages)) {
      const candidates = result.ocrImages.slice(0, 8) as unknown[];
      let imageBytesEstimate = 0;
      for (const item of candidates) {
        if (!item || typeof item !== "object") continue;
        const candidate = item as { pageNumber?: unknown; image?: unknown };
        const pageNumber = Number(candidate.pageNumber);
        if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > totalPages || seen.has(pageNumber) ||
            typeof candidate.image !== "string" || candidate.image.length > 1_500_000) continue;
        imageBytesEstimate += candidate.image.length;
        if (imageBytesEstimate > 8_000_000) { ocrFailedPages.push(pageNumber); continue; }
        const ocr = await ocrRenderedPdfPage(ai, candidate.image);
        if (ocr.status === "ocr_extracted" && totalChars + ocr.text.length <= 36000) {
          pages.push({ pageNumber, text: ocr.text });
          seen.add(pageNumber);
          totalChars += ocr.text.length;
          ocrPages.push(pageNumber);
        } else {
          ocrFailedPages.push(pageNumber);
        }
      }
    }

    pages.sort((a, b) => a.pageNumber - b.pageNumber);
    const suppliedUnread = Array.isArray(result.unreadPages)
      ? result.unreadPages.filter((value): value is number =>
          typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= totalPages)
      : [];
    const unreadPages = [...new Set([
      ...suppliedUnread.filter((page) => !seen.has(page)),
      ...Array.from({ length: Math.min(totalPages, 40) }, (_, i) => i + 1).filter((page) => !seen.has(page)),
      ...ocrFailedPages,
    ])].sort((a, b) => a - b);
    const partial = unreadPages.length > 0 || pages.length < totalPages;
    return { totalPages, pages, unreadPages, partial, ocrPages, ocrFailedPages };
  } finally {
    if (sessionId && browser.closeSession) await browser.closeSession(sessionId).catch(() => undefined);
  }
}
