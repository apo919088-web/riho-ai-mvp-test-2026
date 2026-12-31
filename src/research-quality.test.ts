import { describe, expect, it } from "vitest";
import { buildResearchQualityPlan, evaluateResearchQuality, type ResearchQualitySource } from "./research-quality";

const source = (
  url: string,
  title: string,
  extracted_content: string,
  evidence_stage = "general_official_or_research_source",
): ResearchQualitySource => ({
  url, title, snippet: title, extracted_content, extraction_status: "extracted", evidence_stage,
});

describe("integrated GES research acceptance plan", () => {
  const query = "Türkiye'de 2026 yılında güneş enerjisi yatırımları için güncel devlet destekleri, başvuru şartları ve tarihleri";

  it("requires separate evidence for investment incentives, unlicensed generation, YEKA stages and YEKDEM", () => {
    const plan = buildResearchQualityPlan(query);
    expect(plan.map((item) => item.id)).toEqual([
      "ges_investment_incentives",
      "ges_unlicensed_generation",
      "yeka_annual_notice",
      "yeka_final_results",
      "yekdem_current_basis",
    ]);
  });

  it("does not let snippets, unrelated official pages, or YEKA notices stand in for final results", () => {
    const plan = buildResearchQualityPlan(query);
    const weakSources: ResearchQualitySource[] = [
      { url: "https://enerji.gov.tr/", title: "YEKA GES duyurusu", snippet: "Yarışma takvimi", extraction_status: "failed", evidence_stage: "yeka_competition_schedule" },
      source("https://enerji.gov.tr/haber", "YEKA GES duyurusu", "Yarışma takvimi ve şartname.", "yeka_competition_schedule"),
    ];
    const result = evaluateResearchQuality(plan, weakSources);
    expect(result.complete).toBe(false);
    expect(result.incomplete.map((item) => item.id)).toContain("ges_investment_incentives");
    expect(result.incomplete.map((item) => item.id)).toContain("yeka_final_results");
    expect(result.incomplete.map((item) => item.id)).toContain("yekdem_current_basis");
  });

  it("does not accept matching titles or snippets when the extracted page text does not support the topic", () => {
    const plan = buildResearchQualityPlan(query);
    const misleadingMetadata = source(
      "https://enerji.gov.tr/duyuru",
      "YEKA GES-2026 yarışma sonuçları",
      "Kurumsal duyuru ve genel iletişim bilgileri.",
      "yeka_competition_results",
    );
    const result = evaluateResearchQuality(plan, [misleadingMetadata]);
    expect(result.complete).toBe(false);
    expect(result.incomplete.map((item) => item.id)).toContain("yeka_final_results");
  });

  it("accepts each mechanism only when its competent official full text is extracted", () => {
    const plan = buildResearchQualityPlan(query);
    const sources = [
      source("https://yatirimadestek.gov.tr/tesvik", "GES yatırım teşvik belgesi vergi destekleri", "Güneş enerjisi yatırım teşvik belgesi ve KDV istisnası."),
      source("https://www.epdk.gov.tr/lisanssiz", "Lisanssız elektrik üretim yönetmeliği", "Çatı GES öz tüketim ve lisanssız üretim başvuru şartları."),
      source("https://enerji.gov.tr/duyuru", "YEKA GES-2026 Yarışmalarına İlişkin Duyuru", "YEKA GES-2026 yarışma başvuru takvimi.", "yeka_competition_schedule"),
      source("https://enerji.gov.tr/sonuc", "YEKA GES-2026 yarışma sonuçları", "YEKA GES-2026 kesin kapasite tahsis sonuçları.", "yeka_competition_results"),
      source("https://www.epdk.gov.tr/yekdem", "YEKDEM nihai YEK listesi ve tarife", "2027 YEKDEM nihai listesi ve üretici fiyatı TL kr/kWh."),
    ];
    const result = evaluateResearchQuality(plan, sources);
    expect(result.complete).toBe(true);
    expect(result.incomplete).toEqual([]);
  });
});

describe("IPARD current-call evidence firewall", () => {
  const query = "IPARD III 13. çağrı 302-7 güncel destek oranı ve başvuru rehberi";

  it("requires both the 13th call notice and a 13th-call 302-7 guide", () => {
    const plan = buildResearchQualityPlan(query);
    expect(plan.map((item) => item.id)).toEqual(["ipard_current_call_notice", "ipard_current_measure_guide"]);
    const oldGuide = source(
      "https://tkdk.gov.tr/arsiv",
      "IPARD III 7. çağrı 302-7 başvuru rehberi",
      "IPARD III 7. çağrı 302-7 başvuru rehberi ve eski destek oranı."
    );
    const currentNotice = source(
      "https://tkdk.gov.tr/duyuru",
      "IPARD III 13. Başvuru Çağrı İlanı",
      "IPARD III 13. başvuru çağrısı ilanı ve 2027 başvuru tarihleri.",
      "ipard_13th_call_notice"
    );
    const result = evaluateResearchQuality(plan, [oldGuide, currentNotice]);
    expect(result.complete).toBe(false);
    expect(result.incomplete.map((item) => item.id)).toContain("ipard_current_measure_guide");
  });

  it("does not count an unread guide even when its title matches the current call", () => {
    const plan = buildResearchQualityPlan(query);
    const unreadGuide: ResearchQualitySource = {
      url: "https://tkdk.gov.tr/302-7",
      title: "IPARD III 13. çağrı 302-7 başvuru rehberi",
      snippet: "Başvuru rehberi",
      extraction_status: "pdf_page_reader_required",
      evidence_stage: "ipard_application_guide",
    };
    expect(evaluateResearchQuality(plan, [unreadGuide]).complete).toBe(false);
  });

  it("does not impose IPARD requirements on an ordinary GES question that did not ask about IPARD", () => {
    const plan = buildResearchQualityPlan("Türkiye'de 2026 GES çatı öz tüketim başvuru şartları");
    expect(plan.some((item) => item.id.startsWith("ipard_"))).toBe(false);
  });
});

describe("untrusted browser PDF evidence boundary", () => {
  it("does not let client-supplied PDF text satisfy official-source or full-text evidence gates", () => {
    const query = "Mitoloji";
    const plan = buildResearchQualityPlan(query);
    const untrustedPdfText: ResearchQualitySource = {
      url: "https://www.example.gov.tr/mitoloji.pdf",
      title: "Mitoloji resmî PDF",
      snippet: "Mitoloji",
      extracted_content: "Mitoloji hakkında tam metin içerik. ".repeat(20),
      extraction_status: "attempted_failed",
      evidence_stage: "general_official_or_research_source",
    };
    const secondUntrustedPdf: ResearchQualitySource = {
      ...untrustedPdfText,
      url: "https://another.example.gov.tr/mitoloji.pdf",
    };
    const result = evaluateResearchQuality(plan, [untrustedPdfText, secondUntrustedPdf]);
    expect(result.complete).toBe(false);
    expect(result.verified).toBe(0);
    expect(result.incomplete.map((item) => item.id)).toContain("general_full_text_source_coverage");
  });
});

describe("general research source coverage", () => {
  const query = "Mitoloji";
  it("does not count search snippets or two pages from the same publisher as broad source coverage", () => {
    const plan = buildResearchQualityPlan(query);
    expect(plan.map((item) => item.id)).toEqual(["general_full_text_source_coverage"]);
    const samePublisher = [
      source("https://www.example.com/mythology", "Mitoloji", "Mitoloji hakkında okunmuş kaynak metni. ".repeat(12)),
      source("https://blog.example.com/greek-myths", "Mitoloji", "Yunan mitolojisi hakkında ikinci uzun kaynak metni. ".repeat(12)),
      { url: "https://another.example.org/myth", title: "Mitoloji", snippet: "Mitoloji hakkında kısa arama özeti.", extraction_status: "not_attempted" },
    ];
    const result = evaluateResearchQuality(plan, samePublisher);
    expect(result.complete).toBe(false);
    expect(result.incomplete.map((item) => item.id)).toContain("general_full_text_source_coverage");
  });

  it("requires readable topical full text from two distinct publisher domains", () => {
    const plan = buildResearchQualityPlan(query);
    const sources = [
      source("https://www.britannica.com/topic/mythology", "Mitoloji", "Mitoloji, toplumların geleneksel hikâyelerini ve kültürel inançlarını anlatır. ".repeat(8)),
      source("https://www.worldhistory.org/mythology/", "Mitoloji", "Mitoloji, farklı kültürlerin geleneksel anlatılarını ve inançlarını inceler. ".repeat(8)),
    ];
    const result = evaluateResearchQuality(plan, sources);
    expect(result.complete).toBe(true);
    expect(result.verified).toBe(1);
  });

  it("does not impose the general rule on dedicated GES or IPARD evidence plans", () => {
    expect(buildResearchQualityPlan("Türkiye GES yatırımı için güncel devlet destekleri").some((item) => item.id === "general_full_text_source_coverage")).toBe(false);
    expect(buildResearchQualityPlan("IPARD III 13. çağrı 302-7 rehberi").some((item) => item.id === "general_full_text_source_coverage")).toBe(false);
  });
});
