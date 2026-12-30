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
