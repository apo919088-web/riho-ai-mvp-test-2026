import { describe, expect, it } from "vitest";
import {
  canonicalizeResearchSourceUrl,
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
    expect(initialSourceExtractionState("https://example.com/report.pdf", "Report")).toBe("pdf_page_reader_required");
    expect(initialSourceExtractionState("https://www.example.gov.tr/document", "Annual PDF report")).toBe("pdf_page_reader_required");
    expect(initialSourceExtractionState("https://example.com/document", "Annual PDF report")).toBe("blocked_unsupported");
  });

  it("blocks unsafe, local, non-HTTPS and IP-literal targets", () => {
    for (const url of [
      "http://example.com/page",
      "https://localhost/admin",
      "https://service.internal/path",
      "https://127.0.0.1/private",
      "https://[::1]/private",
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
