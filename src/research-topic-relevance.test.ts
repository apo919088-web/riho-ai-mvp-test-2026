import { describe, expect, it } from "vitest";
import { buildDeterministicCoverageQueries, isSourceRelevantToSearchQuery } from "./index";
import { buildResearchQualityPlan, evaluateResearchQuality, hasGenericTopicMatch, type ResearchQualitySource } from "./research-quality";

const photosynthesisQuery =
  "Fotosentez: yeşil bitkiler güneş ışığını kullanarak su ve karbondioksitten nasıl şeker üretir ve oksijen açığa çıkarır?";

const extractedSource = (url: string, title: string, text: string): ResearchQualitySource => ({
  url,
  title,
  snippet: title,
  extracted_content: text,
  extraction_status: "extracted",
});

describe("generic research topical relevance", () => {
  it("does not turn ordinary sunlight wording into a renewable-energy research plan", () => {
    expect(buildDeterministicCoverageQueries(photosynthesisQuery)).toEqual([]);
    expect(buildDeterministicCoverageQueries("Türkiye'de güneş enerjisi GES yatırımları için güncel destekler").length).toBeGreaterThan(0);
  });

  it("rejects a solar-panel page for a photosynthesis question when it shares only broad sunlight/energy wording", () => {
    expect(isSourceRelevantToSearchQuery(
      photosynthesisQuery,
      "Güneş paneli sistemleri ve solar enerji çözümleri",
      "Güneş ışığını elektrik enerjisine dönüştüren fotovoltaik panel ve inverter sistemleri.",
    )).toBe(false);
  });

  it("rejects social-network pages as factual research sources even when their snippets match", () => {
    expect(isSourceRelevantToSearchQuery(
      photosynthesisQuery,
      "Fotosentez ve klorofil",
      "Bitkiler fotosentez sırasında klorofil kullanır ve glikoz üretir.",
      "https://www.instagram.com/p/example",
    )).toBe(false);
    expect(isSourceRelevantToSearchQuery(
      photosynthesisQuery,
      "Fotosentez ve bitkiler",
      "Bitkiler fotosentez sırasında klorofil kullanır.",
      "https://www.facebook.com/example",
    )).toBe(false);
  });

  it("does not accept a generic query when it has no distinctive topical anchor", () => {
    expect(hasGenericTopicMatch("Güneş ışığı enerji", "Güneş panelleri elektrik enerjisi üretir.")).toBe(false);
  });

  it("does not count social-network pages toward distinct-publisher full-text coverage", () => {
    const plan = buildResearchQualityPlan(photosynthesisQuery);
    const socialSources = [
      extractedSource("https://www.instagram.com/p/example", "Fotosentez", "Fotosentez bitkilerde klorofil ile gerçekleşir. ".repeat(12)),
      extractedSource("https://www.facebook.com/example", "Fotosentez", "Bitkiler fotosentez sırasında karbondioksit kullanır. ".repeat(12)),
    ];
    expect(evaluateResearchQuality(plan, socialSources).complete).toBe(false);
  });

  it("accepts a source whose title and excerpt overlap with the requested photosynthesis topic", () => {
    expect(isSourceRelevantToSearchQuery(
      photosynthesisQuery,
      "Fotosentez ve klorofil",
      "Bitkiler fotosentez sırasında klorofil kullanır; karbondioksit ve su ile glikoz üretir.",
    )).toBe(true);
  });

  it("requires at least two substantive topical anchors for a longer general query", () => {
    expect(hasGenericTopicMatch(photosynthesisQuery, "Güneş panelleri güneş ışığını elektrik enerjisine dönüştürür.")).toBe(false);
    expect(hasGenericTopicMatch(photosynthesisQuery, "Fotosentez bitkilerde klorofil aracılığıyla gerçekleşir; karbondioksit kullanılır.")).toBe(true);
  });

  it("does not let two unrelated solar-energy pages satisfy photosynthesis full-text coverage", () => {
    const plan = buildResearchQualityPlan(photosynthesisQuery);
    const unrelated = [
      extractedSource("https://solar-one.example.com/panels", "Güneş paneli sistemleri", "Güneş ışığını elektrik enerjisine dönüştüren panel sistemleri. ".repeat(15)),
      extractedSource("https://solar-two.example.org/solutions", "Solar enerji çözümleri", "Fotovoltaik paneller güneş ışığını elektrik üretiminde kullanır. ".repeat(15)),
    ];
    const result = evaluateResearchQuality(plan, unrelated);
    expect(result.complete).toBe(false);
    expect(result.verified).toBe(0);
  });

  it("accepts two publishers only when their extracted text is actually about photosynthesis", () => {
    const plan = buildResearchQualityPlan(photosynthesisQuery);
    const relevant = [
      extractedSource("https://science-one.example.com/photosynthesis", "Fotosentez ve bitkiler", "Fotosentez bitkilerin klorofil aracılığıyla ışık enerjisini kimyasal enerjiye dönüştürmesidir. Karbondioksit ve su kullanılarak glikoz üretilir. ".repeat(5)),
      extractedSource("https://science-two.example.org/chlorophyll", "Klorofil ve fotosentez", "Bitkilerde fotosentez klorofil pigmentiyle gerçekleşir. Karbondioksit ve su, ışık enerjisi yardımıyla glikoza dönüşür. ".repeat(5)),
    ];
    const result = evaluateResearchQuality(plan, relevant);
    expect(result.complete).toBe(true);
    expect(result.verified).toBe(1);
  });
});
