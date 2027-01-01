import { describe, expect, it } from "vitest";
import {
  canonicalizeResearchSourceUrl,
  extractSelectedResearchSources,
  initialSourceExtractionState,
  isSafeResearchExtractionUrl,
  researchSourceUrlsMatch,
  selectResearchExtractionTargets,
} from "./research-source-extraction";

describe("RIHO source extraction eligibility", () => {
  it("attempts ordinary public HTTPS sources, not only government domains", () => {
    const sources = [
      { url: "https://www.britannica.com/topic/mythology", title: "Mythology", extraction_status: "pending" },
      { url: "https://www.gov.tr/page", title: "Official page", extraction_status: "pending" },
      { url: "https://example.com/file.pdf", title: "PDF report", extraction_status: "pdf_page_reader_required" },
    ];
    expect(selectResearchExtractionTargets(sources).map((source) => source.url)).toEqual([
      "https://www.britannica.com/topic/mythology",
      "https://www.gov.tr/page",
    ]);
  });

  it("keeps PDFs on the page-aware reader path", () => {
    expect(initialSourceExtractionState("https://www.example.gov.tr/report.pdf", "Report")).toBe("pdf_page_reader_required");
    expect(initialSourceExtractionState("https://www.example.gov.tr/document", "Annual PDF report")).toBe("pdf_page_reader_required");
    expect(initialSourceExtractionState("https://example.com/document", "Annual PDF report")).toBe("blocked_unsupported");
  });

  it("fails closed for EPUB files until a dedicated EPUB reader is integrated", () => {
    expect(initialSourceExtractionState("https://www.example.gov.tr/report.epub", "Report")).toBe("blocked_unsupported");
    expect(initialSourceExtractionState("https://publisher.example/book", "EPUB edition")).toBe("blocked_unsupported");
    const sources = [{
      url: "https://publisher.example/book.epub",
      title: "EPUB book",
      extraction_status: initialSourceExtractionState("https://publisher.example/book.epub", "EPUB book"),
    }];
    expect(selectResearchExtractionTargets(sources)).toHaveLength(0);
  });

  it("blocks unsafe, local, non-HTTPS and IP-literal targets", () => {
    for (const url of [
      "http://example.com/page",
      "https://localhost/admin",
      "https://service.internal/path",
      "https://127.0.0.1/private",
      "https://[::1]/private",
      "https://example.com:8443/private",
      "https://user:pass@example.com/private",
      "https://2130706433/private",
      "https://metadata.google.internal/latest/meta-data",
    ]) {
      expect(isSafeResearchExtractionUrl(url), url).toBe(false);
      expect(initialSourceExtractionState(url)).toBe("blocked_unsupported");
    }
  });

  it("canonicalizes fragments and query parameter ordering without dropping query values", () => {
    expect(canonicalizeResearchSourceUrl("https://example.com/page?b=2&a=1#section"))
      .toBe("https://example.com/page?a=1&b=2");
    expect(researchSourceUrlsMatch(
      "https://example.com/page?b=2&a=1#section",
      "https://example.com/page?a=1&b=2",
    )).toBe(true);
  });

  it("does not select more than the configured per-run limit", () => {
    const sources = Array.from({ length: 4 }, (_, index) => ({
      url: `https://example${index}.com/page`,
      extraction_status: "pending",
    }));
    expect(selectResearchExtractionTargets(sources, 2)).toHaveLength(2);
  });
});


describe("RIHO Tavily extraction execution", () => {
  it("sends secondary and official pages to Tavily and records per-source outcomes", async () => {
    const sources = [
      {
        url: "https://www.britannica.com/topic/mythology",
        title: "Mythology",
        extraction_status: "pending",
        extracted_content: null as string | null,
        extraction_error: null as string | null,
      },
      {
        url: "https://www.gov.tr/official-page",
        title: "Official page",
        extraction_status: "pending",
        extracted_content: null as string | null,
        extraction_error: null as string | null,
      },
    ];
    let requestedUrls: string[] = [];
    const fetcher: typeof fetch = async (_input, init) => {
      const body = JSON.parse(String(init?.body)) as { urls: string[] };
      requestedUrls = body.urls;
      return new Response(JSON.stringify({
        results: [{
          url: "https://www.britannica.com/topic/mythology#section",
          raw_content: "Full extracted mythology text ".repeat(12),
        }],
        failed_results: [{
          url: "https://www.gov.tr/official-page",
          error: "robots_blocked",
        }],
      }), { status: 200, headers: { "content-type": "application/json" } });
    };

    await extractSelectedResearchSources(sources, "Mitoloji", "test-key", fetcher);

    expect(requestedUrls).toEqual(sources.map((source) => source.url));
    expect(sources[0].extraction_status).toBe("extracted");
    expect(sources[0].extracted_content).toContain("Full extracted mythology text");
    expect(sources[1].extraction_status).toBe("attempted_failed");
    expect(sources[1].extraction_error).toBe("tavily_failed_result");
  });

  it("marks batch HTTP failures as attempted_failed rather than not_attempted", async () => {
    const sources = [{
      url: "https://example.com/article",
      title: "Article",
      extraction_status: "pending",
      extracted_content: null as string | null,
      extraction_error: null as string | null,
    }];
    const fetcher: typeof fetch = async () => new Response("unavailable", { status: 503 });

    await extractSelectedResearchSources(sources, "query", "test-key", fetcher);

    expect(sources[0].extraction_status).toBe("attempted_failed");
    expect(sources[0].extraction_error).toBe("tavily_extract_http_503");
  });

  it("marks sources beyond the bounded batch as not_attempted", async () => {
    const sources = Array.from({ length: 3 }, (_, index) => ({
      url: `https://example${index}.com/article`,
      extraction_status: "pending",
      extracted_content: null as string | null,
      extraction_error: null as string | null,
    }));
    const fetcher: typeof fetch = async () => new Response(JSON.stringify({ results: [] }), {
      status: 200, headers: { "content-type": "application/json" },
    });

    await extractSelectedResearchSources(sources, "query", "test-key", fetcher, 2);

    expect(sources.map((source) => source.extraction_status)).toEqual([
      "attempted_failed",
      "attempted_failed",
      "not_attempted",
    ]);
    expect(sources[2].extraction_error).toBe("per_run_extraction_limit");
  });
});
