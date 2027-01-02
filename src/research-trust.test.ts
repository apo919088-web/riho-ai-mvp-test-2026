import { describe, expect, it, vi } from "vitest";
import {
  analyzePublisherRelationships, assessClaimSupport, auditCitedResearchClaims, auditCrossSourceTextContradictions, detectCrossSourceConflicts,
  ocrRenderedPdfPage, publisherKey,
} from "./research-trust";

describe("RIHO research trust", () => {
  it("fails closed when semantic model output is malformed or low confidence", async () => {
    const ai = { run: vi.fn().mockResolvedValue({ response: "not json" }) };
    expect((await assessClaimSupport(ai, "claim", "excerpt")).verdict).toBe("insufficient");
    ai.run.mockResolvedValueOnce({ response: JSON.stringify({ verdict: "supported", confidence: 0.6, rationale: "weak", evidence_quotes: [] }) });
    expect((await assessClaimSupport(ai, "claim", "excerpt")).verdict).toBe("insufficient");
  });

  it("accepts a high-confidence structured semantic assessment as a candidate only", async () => {
    const ai = { run: vi.fn().mockResolvedValue({ response: JSON.stringify({
      verdict: "supported", confidence: 0.91, rationale: "The passage states the same condition.",
      evidence_quotes: ["The eligible period is 2027."],
    }) }) };
    const result = await assessClaimSupport(ai, "Eligible period is 2027.", "The eligible period is 2027.");
    expect(result.verdict).toBe("supported");
    expect(result.evidence_quotes).toHaveLength(1);
  });

  it("rejects a semantic verdict whose supporting quote is absent from the exact excerpt", async () => {
    const ai = { run: vi.fn().mockResolvedValue({ response: JSON.stringify({
      verdict: "supported", confidence: 0.99, rationale: "The passage supports it.",
      evidence_quotes: ["This invented sentence is not in the source."],
    }) }) };
    const result = await assessClaimSupport(ai, "The grant is 40%.", "The source says the grant is 30%.");
    expect(result.verdict).toBe("insufficient");
    expect(result.evidence_quotes).toHaveLength(0);
  });

  it("rejects untrusted or oversized OCR image inputs before model invocation", async () => {
    const ai = { run: vi.fn() };
    expect(await ocrRenderedPdfPage(ai, "https://attacker.example/image.png")).toMatchObject({ status: "ocr_failed" });
    expect(ai.run).not.toHaveBeenCalled();
  });

  it("uses the managed vision model and labels empty OCR separately", async () => {
    const ai = { run: vi.fn().mockResolvedValue({ answer: " " }) };
    expect(await ocrRenderedPdfPage(ai, "data:image/png;base64,AAAA")).toMatchObject({ status: "ocr_empty" });
    expect(ai.run).toHaveBeenCalledWith("@cf/moondream/moondream3.1-9B-A2B", expect.objectContaining({ task: "query" }));
  });

  it("normalizes Turkish publisher domains without asserting legal ownership", () => {
    expect(publisherKey("https://www.example.com.tr/news")).toBe("example.com.tr");
    expect(publisherKey("https://sub.example.com.tr/news")).toBe("example.com.tr");
    expect(analyzePublisherRelationships([
      { url: "https://a.example.com.tr", extracted_content: "same text" },
      { url: "https://b.example.com.tr", extracted_content: "different text" },
    ])[0].relationship).toBe("same_publisher_domain");
  });

  it("flags near-identical content across different publishers as likely syndicated", () => {
    const text = "The ministry published a new support programme for renewable energy investments with application dates and eligibility rules.";
    const result = analyzePublisherRelationships([
      { url: "https://one.example/news", extracted_content: text },
      { url: "https://two.example/news", extracted_content: text },
    ]);
    expect(result[0].relationship).toBe("likely_shared_content");
  });

  it("detects conflicting unit-bearing values in similarly scoped source passages", () => {
    const result = detectCrossSourceConflicts([
      { url: "https://one.example", extracted_content: "Yatırım destek oranı 40% olarak uygulanır." },
      { url: "https://two.example", extracted_content: "Yatırım destek oranı 60% olarak uygulanır." },
    ]);
    expect(result.some((item) => item.kind === "numeric_value" && item.values.length === 2)).toBe(true);
  });

  it("audits only citations whose exact URL, extracted source and locator match", async () => {
    const ai = { run: vi.fn().mockResolvedValue({ response: JSON.stringify({ items: [{
      index: 0, verdict: "supported", confidence: 0.93, rationale: "Direct support.", evidence_quotes: ["The support rate is 40%."],
    }] }) }) };
    const result = await auditCitedResearchClaims(
      ai,
      "The support rate is 40%. [1](https://one.example/doc) (Bölüm: Destek Oranı)",
      [{ url: "https://one.example/doc", extraction_status: "extracted", extracted_content: "# Destek Oranı\\nThe support rate is 40%." }],
    );
    expect(result.checked).toBe(1);
    expect(result.supported).toBe(1);
    expect(ai.run).toHaveBeenCalledOnce();
  });

  it("skips a citation whose URL does not exactly match the registered source", async () => {
    const ai = { run: vi.fn() };
    const result = await auditCitedResearchClaims(
      ai,
      "A claim with enough words. [1](https://evil.example/doc) (Bölüm: Heading)",
      [{ url: "https://one.example/doc", extraction_status: "extracted", extracted_content: "# Heading\\nSome content." }],
    );
    expect(result.skipped).toBe(1);
    expect(ai.run).not.toHaveBeenCalled();
  });

  it("flags a textual contradiction only when both exact source quotes are present", async () => {
    const ai = { run: vi.fn().mockResolvedValue({ response: JSON.stringify({ items: [{
      index: 0, verdict: "contradiction", confidence: 0.94, rationale: "Same period and scope, incompatible status.",
      quote_a: "The programme is open for applications until 30 June 2027.",
      quote_b: "The programme closed for applications on 30 June 2027.",
    }] }) }) };
    const result = await auditCrossSourceTextContradictions(ai, "programme status", [
      { url: "https://one.example/report", extraction_status: "extracted", extracted_content: "The programme is open for applications until 30 June 2027." },
      { url: "https://two.example/report", extraction_status: "extracted", extracted_content: "The programme closed for applications on 30 June 2027." },
    ]);
    expect(result[0].verdict).toBe("contradiction");
    expect(result[0].quotes).toHaveLength(2);
  });

  it("fails closed when a model invents source quotes for a contradiction", async () => {
    const ai = { run: vi.fn().mockResolvedValue({ response: JSON.stringify({ items: [{
      index: 0, verdict: "contradiction", confidence: 0.99, rationale: "Conflict.",
      quote_a: "Invented quote A that does not occur.",
      quote_b: "Invented quote B that does not occur.",
    }] }) }) };
    const result = await auditCrossSourceTextContradictions(ai, "topic", [
      { url: "https://one.example", extraction_status: "extracted", extracted_content: "First source factual passage is available." },
      { url: "https://two.example", extraction_status: "extracted", extracted_content: "Second source factual passage is available." },
    ]);
    expect(result[0].verdict).toBe("insufficient");
  });

  it("does not report a conflict when the same value appears in both sources", () => {
    const result = detectCrossSourceConflicts([
      { url: "https://one.example", extracted_content: "Başvuru tarihi 01.02.2027 olarak açıklandı." },
      { url: "https://two.example", extracted_content: "Başvuru tarihi 01.02.2027 olarak açıklandı." },
    ]);
    expect(result).toHaveLength(0);
  });
});
