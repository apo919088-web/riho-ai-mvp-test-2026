import type { BrowserRunBinding } from "./types";
import { validateManagedOcrPage } from "./pdf-ocr-trust";

export interface VerifiedPdfPage {
  pageNumber: number;
  text: string;
  extractionMethod?: "tesseract_ocr";
  ocrConfidence?: number;
  ocrEngine?: string;
  ocrVersion?: string;
  renderedWidth?: number;
  renderedHeight?: number;
}
export interface BrowserPdfExtraction {
  totalPages: number;
  pages: VerifiedPdfPage[];
  unreadPages: number[];
  partial: boolean;
  ocrPagesAttempted: number;
  ocrPagesSucceeded: number;
  ocrPagesLowConfidence: number;
  ocrFailure: string | null;
}

/** PDF.js and bounded Tesseract OCR run in managed Browser Run, never in the user's browser. */
export async function extractOfficialPdfWithBrowserRun(browser: BrowserRunBinding | undefined, readerUrl: string): Promise<BrowserPdfExtraction> {
  if (!browser) throw new Error("BROWSER_RUN_NOT_CONFIGURED");
  const code = "async ({ page }) => {\\n" +
    "await page.goto(" + JSON.stringify(readerUrl) + ", { waitUntil: \\"domcontentloaded\\", timeout: 30000 });\\n" +
    "await page.waitForFunction(() => Boolean(window.__rihoPdfResult && window.__rihoPdfResult.done === true), undefined, { timeout: 55000 });\\n" +
    "return await page.evaluate(() => window.__rihoPdfResult);\\n" +
    "}";
  const response = await browser.script(code, { library: "playwright", timeout: 60000, keepAlive: 60000 });
  const sessionId = response.headers.get("cf-browser-session-id");
  try {
    if (!response.ok) throw new Error("BROWSER_RUN_HTTP_" + response.status);
    const wrapper = await response.json() as { success?: boolean; result?: unknown; errors?: Array<{ message?: string }> };
    if (wrapper.success !== true || !wrapper.result || typeof wrapper.result !== "object") {
      const reason = wrapper.errors?.map(item => item.message).filter(Boolean).join("; ");
      throw new Error(reason || "BROWSER_RUN_EXTRACTION_FAILED");
    }
    const result = wrapper.result as {
      totalPages?: unknown; pages?: unknown; unreadPages?: unknown; error?: unknown;
      ocrPagesAttempted?: unknown; ocrPagesSucceeded?: unknown; ocrPagesLowConfidence?: unknown; ocrFailure?: unknown;
    };
    if (typeof result.error === "string" && result.error) throw new Error("PDF_BROWSER_PARSE_FAILED");
    if (!Number.isInteger(result.totalPages) || Number(result.totalPages)<1 || Number(result.totalPages)>500 ||
        !Array.isArray(result.pages) || result.pages.length<1 || result.pages.length>40) throw new Error("PDF_BROWSER_RESULT_INVALID");
    const totalPages=Number(result.totalPages);
    const allowedPages=Array.from({length:totalPages},(_,index)=>index+1);
    const pages:VerifiedPdfPage[]=[];
    const seen=new Set<number>();
    let previous=0, totalChars=0;
    for(const item of result.pages) {
      if(!item || typeof item!=="object") throw new Error("PDF_BROWSER_PAGE_INVALID");
      const page=item as Record<string,unknown>;
      if(!Number.isInteger(page.pageNumber) || typeof page.text!=="string" ||
        (page.pageNumber as number)<1 || (page.pageNumber as number)>totalPages ||
        (page.pageNumber as number)<=previous || seen.has(page.pageNumber as number) || page.text.length>4000) throw new Error("PDF_BROWSER_PAGE_INVALID");
      totalChars+=page.text.length;
      if(totalChars>36000) throw new Error("PDF_BROWSER_TEXT_LIMIT");
      const pageNumber=page.pageNumber as number;
      if(page.extractionMethod===undefined || page.extractionMethod==="pdf_text") {
        pages.push({pageNumber,text:page.text});
      } else if(page.extractionMethod==="tesseract_ocr") {
        const validated=validateManagedOcrPage({
          pageNumber,text:page.text,confidence:page.ocrConfidence,engine:page.ocrEngine,
          engineVersion:page.ocrVersion,language:"tur+eng",renderedWidth:page.renderedWidth,renderedHeight:page.renderedHeight,
        },allowedPages);
        if(!validated) throw new Error("PDF_BROWSER_OCR_PAGE_INVALID");
        pages.push({
          pageNumber,text:validated.text,extractionMethod:"tesseract_ocr",ocrConfidence:validated.confidence,
          ocrEngine:validated.engine,ocrVersion:validated.engineVersion,
          renderedWidth:validated.renderedWidth,renderedHeight:validated.renderedHeight,
        });
      } else throw new Error("PDF_BROWSER_PAGE_INVALID");
      previous=pageNumber;
      seen.add(pageNumber);
    }
    const unreadPages=Array.isArray(result.unreadPages)
      ? [...new Set(result.unreadPages.filter((value):value is number=>typeof value==="number" && Number.isInteger(value) && value>=1 && value<=totalPages && !seen.has(value)))].sort((a,b)=>a-b)
      : [];
    const count=(value:unknown)=>Number.isInteger(value) && Number(value)>=0 ? Number(value) : 0;
    const ocrPagesAttempted=count(result.ocrPagesAttempted), ocrPagesSucceeded=count(result.ocrPagesSucceeded), ocrPagesLowConfidence=count(result.ocrPagesLowConfidence);
    if(ocrPagesAttempted>8 || ocrPagesSucceeded+ocrPagesLowConfidence>ocrPagesAttempted) throw new Error("PDF_BROWSER_OCR_SUMMARY_INVALID");
    return {
      totalPages,pages,unreadPages,partial:unreadPages.length>0 || pages.length<totalPages,
      ocrPagesAttempted,ocrPagesSucceeded,ocrPagesLowConfidence,
      ocrFailure:typeof result.ocrFailure==="string" ? result.ocrFailure.slice(0,160) : null,
    };
  } finally {
    if(sessionId && browser.closeSession) await browser.closeSession(sessionId).catch(()=>undefined);
  }
}
