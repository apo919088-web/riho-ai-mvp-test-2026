import { describe, expect, it } from "vitest";
import { validateManagedOcrPage } from "./pdf-ocr-trust";
import { buildSemanticEvidenceTasks, parseSemanticEvidenceBatch, semanticEvidencePasses } from "./semantic-evidence";
import { assessPublisherIndependence, summarizePublisherIndependence } from "./publisher-provenance";
import { detectClaimContradictions, type NormalizedClaim } from "./contradiction-detection";
import { assessSourceFreshness } from "./research-freshness";
import { compareSourceVersion } from "./source-versioning";

describe("integrated research-quality evidence chain", () => {
  it("carries a validated scanned-PDF OCR passage through semantic verification without losing provenance", () => {
    const ocr = validateManagedOcrPage({
      pageNumber: 1,
      text: "RIHO taranmış belge: güneş enerjisi yatırımları destek kapsamında değerlendirilir.",
      confidence: 96,
      engine: "Tesseract.js",
      engineVersion: "7.0.0",
      language: "tur+eng",
      renderedWidth: 1200,
      renderedHeight: 1600,
    }, [1]);
    expect(ocr?.provenance).toBe("managed_server_ocr");
    expect(ocr?.evidenceStatus).toBe("ocr_high_confidence");
    const sourceUrl = "https://example.gov.tr/scan.pdf";
    const source = {
      url: sourceUrl,
      extraction_status: "extracted",
      extracted_content: "[PDF SAYFA 1]\n" + ocr!.text,
    };
    const answer = "Güneş enerjisi yatırımları destek kapsamında değerlendirilir. [1](" + sourceUrl + ") (PDF s. 1)\n\nKaynak Kaydı";
    const tasks = buildSemanticEvidenceTasks(answer, [source]);
    expect(tasks).toHaveLength(1);
    expect(tasks[0].passageId).toBe("pdf-page-1");
    const parsed = parseSemanticEvidenceBatch(JSON.stringify({ assessments: [{
      claimId: tasks[0].claimId,
      passageId: tasks[0].passageId,
      verdict: "supported",
      evidenceQuote: "güneş enerjisi yatırımları destek kapsamında değerlendirilir",
      rationale: "The exact OCR-derived passage states the claim.",
      confidence: 0.96,
      normalizedClaim: {
        entity: "güneş enerjisi yatırımı", predicate: "support eligibility",
        period: "2027", geography: "Türkiye", unit: "none",
        value: null, polarity: "positive",
      },
    }] }), tasks);
    expect(semanticEvidencePasses(parsed)).toBe(true);
    expect(validateManagedOcrPage({
      pageNumber: 1, text: ocr!.text, confidence: 40, engine: "Tesseract.js",
      engineVersion: "7.0.0", language: "tur+eng", renderedWidth: 1200, renderedHeight: 1600,
    }, [1])?.evidenceStatus).toBe("ocr_low_confidence");
  });

  it("keeps publisher independence unknown until lineage evidence exists", () => {
    const a = { url: "https://publisher-one.example/report" };
    const b = { url: "https://publisher-two.example/report" };
    expect(assessPublisherIndependence(a, b)).toBe("unknown");
    expect(summarizePublisherIndependence([a, b]).independentPairs).toBe(0);
    const independentlyVerified = [
      { ...a, publisherId: "pub-a", parentPublisherId: "owner-a", independenceVerified: true },
      { ...b, publisherId: "pub-b", parentPublisherId: "owner-b", independenceVerified: true },
    ];
    expect(assessPublisherIndependence(independentlyVerified[0], independentlyVerified[1])).toBe("independent");
    expect(summarizePublisherIndependence(independentlyVerified).independentPairs).toBe(1);
  });

  it("preserves conflicting claims and marks changed or stale source versions for revalidation", () => {
    const claim = (id: string, value: number, passageId: string): NormalizedClaim => ({
      id, entity: "YEKA GES", predicate: "awarded capacity", period: "2027",
      geography: "Türkiye", unit: "MW", value, polarity: "positive", passageId,
    });
    const conflicts = detectClaimContradictions([claim("claim-a", 500, "page-2"), claim("claim-b", 650, "page-4")]);
    expect(conflicts).toEqual([{
      leftClaimId: "claim-a", rightClaimId: "claim-b",
      kind: "different_value", passageIds: ["page-2", "page-4"],
    }]);
    const previous = "a".repeat(64);
    const changed = "b".repeat(64);
    expect(compareSourceVersion(previous, changed)).toBe("changed");
    expect(assessSourceFreshness({
      publishedAt: "2025-01-01T00:00:00.000Z",
      fetchedAt: "2025-01-02T00:00:00.000Z",
      lastVerifiedAt: "2025-01-02T00:00:00.000Z",
    }, { maxAgeDays: 30 }, "2027-01-01T00:00:00.000Z")).toMatchObject({
      status: "stale", revalidate: true,
    });
  });
});
