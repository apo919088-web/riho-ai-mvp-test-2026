import { describe, expect, it } from "vitest";
import {
  extractEvidenceLocatorExcerpt,
  hasUnsupportedNumericEvidenceAnchor,
  isResearchAnswerComplete,
} from "./index";

describe("research evidence audit — adversarial numeric and locator cases", () => {
  const document = [
    "# Üretici Tarifesi",
    "2027 dönemi için üretici fiyatı 12,50 TL/kWh olarak açıklanmıştır.",
    "Destek süresi 10 yıl olarak belirtilmiştir.",
    "",
    "## Başvuru Koşulları",
    "Başvurular 15.03.2027 tarihine kadar kabul edilir.",
    "Uygunluk için lisans şartı aranır.",
  ].join("\n");

  it("extracts only the requested heading section, not matching values elsewhere in the document", () => {
    const excerpt = extractEvidenceLocatorExcerpt(document, "Başvuru Koşulları");
    expect(excerpt).not.toBeNull();
    expect(excerpt).toContain("15.03.2027");
    expect(excerpt).not.toContain("12,50 TL/kWh");
    expect(excerpt).not.toContain("10 yıl");
  });

  it("rejects a numeric claim when the exact cited section does not contain its amount or unit", () => {
    const excerpt = extractEvidenceLocatorExcerpt(document, "Başvuru Koşulları") || "";
    expect(hasUnsupportedNumericEvidenceAnchor(
      "Üretici fiyatı 12,50 TL/kWh olarak belirlenmiştir.",
      excerpt,
    )).toBe(true);
  });

  it("rejects a conflicting rate even when the cited excerpt discusses the same topic", () => {
    expect(hasUnsupportedNumericEvidenceAnchor(
      "Üretici fiyatı 15,00 TL/kWh olarak belirlenmiştir.",
      "Üretici tarifesi 12,50 TL/kWh olarak açıklanmıştır.",
    )).toBe(true);
  });

  it("accepts an exact amount, unit, and date present in the cited excerpt", () => {
    expect(hasUnsupportedNumericEvidenceAnchor(
      "Üretici fiyatı 12,50 TL/kWh olup başvuru tarihi 15.03.2027'dir.",
      document,
    )).toBe(false);
  });

  it("does not treat a document-wide match as proof when the requested heading is absent", () => {
    expect(extractEvidenceLocatorExcerpt(document, "Yürürlük Tarihi")).toBeNull();
  });
});

import { clientSuppliedPdfTrustStatus } from "./pdf-evidence-trust";

describe("PDF evidence trust boundary", () => {
  it("never promotes complete browser-supplied PDF text to verified extraction", () => {
    expect(clientSuppliedPdfTrustStatus(false)).toEqual({
      extraction_status: "attempted_failed",
      extraction_error: "client_supplied_pdf_text_not_server_verified",
    });
  });

  it("keeps partial browser-supplied PDF text explicitly unverified", () => {
    expect(clientSuppliedPdfTrustStatus(true)).toEqual({
      extraction_status: "attempted_failed",
      extraction_error: "client_supplied_pdf_text_not_server_verified_and_partial",
    });
  });
});


describe("strict research answer completeness — Markdown evidence table", () => {
  const answerWithSpacedSeparator = [
    "Fotosentez süreci ışık enerjisini kullanır [1](https://example.gov.tr/fotosentez) (Bölüm: Özet).",
    "",
    "| Konu/Alan | Kanıt durumu |",
    "| :--- | :--- |",
    "| Fotosentez | Kaynakta açıklanmıştır |",
    "",
    "### Doğrulanamayanlar ve Araştırma Sınırları",
    "Kaynaklarda ayrıntılı sayısal hız verisi bulunmamaktadır.",
    "* **Tam Metin Okuma Durumu:** [1], [2], [3] numaralı kaynakların tam metni okunmuştur.",
    "",
    "### Kaynak Kaydı",
    "[1](https://example.gov.tr/fotosentez) — Fotosentez. Tarih: tespit edilmedi; Kanıt aşaması: official; Okuma durumu: extracted; İncelenen bölüm/sayfa: Özet.",
  ].join("\n");

  it("accepts valid Markdown separator rows with spaces around the pipes", () => {
    expect(isResearchAnswerComplete(answerWithSpacedSeparator, true)).toBe(true);
  });

  it("rejects bare and grouped numeric citation shorthand", () => {
    const bare = answerWithSpacedSeparator.replace(
      "[1](https://example.gov.tr/fotosentez)",
      "[1, 2]",
    );
    expect(isResearchAnswerComplete(bare, true)).toBe(false);
  });

  it("matches source register URLs after safe query-order and fragment normalization", () => {
    const normalizedAnswer = answerWithSpacedSeparator.replaceAll(
      "https://example.gov.tr/fotosentez",
      "https://example.gov.tr/fotosentez?a=1&b=2",
    );
    const sourceEvidence = [{
      url: "https://example.gov.tr/fotosentez?b=2&a=1#intro",
      source_type: "government_domain",
      extraction_status: "extracted",
      extracted_content: "# Özet\\nFotosentez süreci ışık enerjisini kullanır.",
    }];
    expect(isResearchAnswerComplete(normalizedAnswer, true, sourceEvidence)).toBe(true);
  });

  it("resolves report-local source numbers by canonical URL even when the model reorders sources", () => {
    const reorderedAnswer = [
      "Fotosentez pigmenti ışığı soğurur [7](https://example.gov.tr/b) (Bölüm: Özet).",
      "Klorofil pigmenti yeşildir [3](https://example.gov.tr/a) (Bölüm: Özet).",
      "",
      "| Konu/Alan | Kanıt durumu |",
      "| :--- | :--- |",
      "| Fotosentez | Kaynaklarla desteklendi |",
      "",
      "### Doğrulanamayanlar ve Araştırma Sınırları",
      "Bazı ayrıntılar kaynaklarda bulunmamaktadır.",
      "",
      "### Kaynak Kaydı",
      "[7](https://example.gov.tr/b) — Fotosentez pigmentleri. Tarih: tespit edilmedi; Kanıt aşaması: official; Okuma durumu: extracted; İncelenen bölüm/sayfa: Özet.",
      "[3](https://example.gov.tr/a) — Klorofil. Tarih: tespit edilmedi; Kanıt aşaması: official; Okuma durumu: extracted; İncelenen bölüm/sayfa: Özet.",
    ].join("\n");
    const sources = [
      {
        url: "https://example.gov.tr/a",
        source_type: "government_domain",
        extraction_status: "extracted",
        extracted_content: "# Özet\nKlorofil pigmenti yeşildir.",
      },
      {
        url: "https://example.gov.tr/b",
        source_type: "government_domain",
        extraction_status: "extracted",
        extracted_content: "# Özet\nFotosentez pigmenti ışığı soğurur.",
      },
    ];
    expect(isResearchAnswerComplete(reorderedAnswer, true, sources)).toBe(true);
  });

  it("accepts citation-specific bare section headings when multiple sources share one sentence", () => {
    const report = [
      "Fotosentez pigmenti ışığı soğurur [1](https://example.gov.tr/a) (Kısaca), [2](https://example.gov.tr/b) (Formül).",
      "",
      "| Konu/Alan | Kanıt durumu |",
      "| :--- | :--- |",
      "| Fotosentez | Kaynaklarla desteklendi |",
      "",
      "### Doğrulanamayanlar ve Araştırma Sınırları",
      "Bazı ayrıntılar kaynaklarda bulunmamaktadır.",
      "",
      "### Kaynak Kaydı",
      "[1](https://example.gov.tr/a) — Kaynak A. Tarih: tespit edilmedi; Kanıt aşaması: official; Okuma durumu: extracted; İncelenen bölüm/sayfa: Kısaca.",
      "[2](https://example.gov.tr/b) — Kaynak B. Tarih: tespit edilmedi; Kanıt aşaması: official; Okuma durumu: extracted; İncelenen bölüm/sayfa: Formül.",
    ].join("\n");
    const sources = [
      {
        url: "https://example.gov.tr/a",
        source_type: "government_domain",
        extraction_status: "extracted",
        extracted_content: "# Kısaca\nFotosentez pigmenti ışığı soğurur.",
      },
      {
        url: "https://example.gov.tr/b",
        source_type: "government_domain",
        extraction_status: "extracted",
        extracted_content: "# Formül\nFotosentez pigmenti ışığı soğurur.",
      },
    ];
    expect(isResearchAnswerComplete(report, true, sources)).toBe(true);
  });

  it("still rejects a source-register URL that does not match any server-selected source", () => {
    const sources = [{
      url: "https://example.gov.tr/different",
      source_type: "government_domain",
      extraction_status: "extracted",
      extracted_content: "# Özet\nFotosentez süreci ışık enerjisini kullanır.",
    }];
    expect(isResearchAnswerComplete(answerWithSpacedSeparator, true, sources)).toBe(false);
  });

  it("rejects a same-host source URL that is merely a truncated path prefix", () => {
    const truncated = answerWithSpacedSeparator.replaceAll(
      "https://example.gov.tr/fotosentez",
      "https://example.gov.tr/fotosen",
    );
    const sources = [{
      url: "https://example.gov.tr/fotosentez",
      source_type: "government_domain",
      extraction_status: "extracted",
      extracted_content: "# Özet\\nFotosentez süreci ışık enerjisini kullanır.",
    }];
    expect(isResearchAnswerComplete(truncated, true, sources)).toBe(false);
  });

  it("allows bare source-number mentions inside the limitations section", () => {
    const limitsMention = answerWithSpacedSeparator.replace(
      "Kaynaklarda ayrıntılı sayısal hız verisi bulunmamaktadır.",
      "Kaynak [1] ve [2] bu sayısal hızı ayrıntılandırmamaktadır.",
    );
    expect(isResearchAnswerComplete(limitsMention, true)).toBe(true);
  });
});


describe("grouped citation numeric-anchor isolation", () => {
  it("does not parse percent-encoded bytes in earlier source URLs as claim percentages", () => {
    const urls = [
      "https://example.gov.tr/fotosentez%C3%A7",
      "https://research.example.gov.tr/fotosentez%C3%A7",
      "https://bilimgenc.tubitak.gov.tr/fotosentez",
    ];
    const report = [
      `Fotosentezin kimyasal denklemi 6CO2 + 6H2O → C6H12O6 + 6O2 şeklindedir [1](${urls[0]}) (Denklem), [2](${urls[1]}) (Formül), [3](${urls[2]}) (Kimyasal Denklem).`,
      "",
      "| Konu/Alan | Kanıt durumu |",
      "| :--- | :--- |",
      "| Fotosentezin kimyasal denklemi | Kaynaklarla desteklendi |",
      "",
      "### Doğrulanamayanlar ve Araştırma Sınırları",
      "Kaynaklarda ayrıntılı enzim hızları bulunmamaktadır.",
      "",
      "### Kaynak Kaydı",
      ...urls.map((url, index) => `[${index + 1}](${url}) — Fotosentez kimyasal denklem kaynağı. Tarih: tespit edilmedi; Kanıt aşaması: official; Okuma durumu: extracted; İncelenen bölüm/sayfa: Kimyasal Denklem.`),
    ].join("\n");
    const sources = urls.map((url) => ({
      url,
      source_type: "government_domain",
      extraction_status: "extracted",
      extracted_content: ["# Denklem\nFotosentezin kimyasal denklemi 6CO2 + 6H2O → C6H12O6 + 6O2 şeklindedir.", "# Formül\nFotosentezin kimyasal denklemi 6CO2 + 6H2O → C6H12O6 + 6O2 şeklindedir.", "# Kimyasal Denklem\nFotosentezin kimyasal denklemi 6CO2 + 6H2O → C6H12O6 + 6O2 şeklindedir."][urls.indexOf(url)],
    }));
    expect(isResearchAnswerComplete(report, true, sources)).toBe(true);
  });
});


describe("lexical citation failure diagnostics", () => {
  it("identifies the report-local source number and cited heading without weakening the evidence gate", () => {
    const url = "https://example.gov.tr/fotosentez";
    const report = [
      "Fotosentez bitkilerde ışık enerjisini kullanır [1](" + url + ") (Genel Bilgi).",
      "",
      "| Konu/Alan | Kanıt durumu |",
      "| :--- | :--- |",
      "| Fotosentez | Kaynakla desteklendi |",
      "",
      "### Doğrulanamayanlar ve Araştırma Sınırları",
      "Bazı ayrıntılar kaynakta bulunmamaktadır.",
      "",
      "### Kaynak Kaydı",
      "[1](" + url + ") — Fotosentez. Tarih: tespit edilmedi; Kanıt aşaması: official; Okuma durumu: extracted; İncelenen bölüm/sayfa: Genel Bilgi.",
    ].join("\\n");
    const sources = [{
      url,
      source_type: "government_domain",
      extraction_status: "extracted",
      extracted_content: "# Genel Bilgi\\nKurumun iletişim bilgileri ve genel duyuruları bu sayfada yer almaktadır.",
    }];
    const diagnostics: string[] = [];
    expect(isResearchAnswerComplete(report, true, sources, [], diagnostics)).toBe(false);
    expect(diagnostics).toEqual(["citation_excerpt_no_lexical_anchor_source_1_heading_genel_bilgi"]);
  });
});
