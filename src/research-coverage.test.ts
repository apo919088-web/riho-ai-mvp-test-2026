import { describe, expect, it, vi } from "vitest";
import { buildRequiredResearchSections, isResearchRunComplete, buildResearchDomainHints, buildResearchSearchQueries, classifyResearchEvidence, isLikelyCompetentAuthorityDomain, isOfficialOnlyRequested, isResearchAnswerComplete, isSourceRelevantToSearchQuery, extractReadableOfficialHtml, fetchOfficialHtmlFallback, mapWithConcurrency, containsHistoricalDateDeflection, containsUnsupportedResearchCompletionPercentage, extractEvidenceLocatorExcerpt, hasUnsupportedNumericEvidenceAnchor, suppressFalseFutureDateReport } from "./index";

describe("research completion percentage integrity", () => {
  it("detects unsupported numeric completion claims in either percentage format", () => {
    expect(containsUnsupportedResearchCompletionPercentage("Araştırma %95 tamamlandı.")).toBe(true);
    expect(containsUnsupportedResearchCompletionPercentage("Raporun tamamlanma oranı 95%.")).toBe(true);
    expect(containsUnsupportedResearchCompletionPercentage("Araştırma %100 eksiksiz doğrulandı.")).toBe(true);
  });

  it("does not confuse ordinary numeric findings with completion percentages", () => {
    expect(containsUnsupportedResearchCompletionPercentage("EPİAŞ tarifesi 245,50 TL kr/kWh.")).toBe(false);
    expect(containsUnsupportedResearchCompletionPercentage("Eski programda %50 hibe oranı bulunuyordu.")).toBe(false);
    expect(containsUnsupportedResearchCompletionPercentage("Araştırma tamamlanmadı; oran hesaplanmadı.")).toBe(false);
  });

  it("blocks unsupported completion percentages in strict research reports", () => {
    const report = "Araştırma %95 tamamlandı.\n\n| Konu | Kanıt durumu |\n|---|---|\n| Genel | Eksik |\n\nDoğrulanamayanlar ve Araştırma Sınırları\nKalan alanlar var.\n\nKaynak Kaydı\n[1](https://example.gov.tr) — Kayıt. Tarih: tespit edilmedi; Kanıt aşaması: kayıt; Okuma durumu: extracted; İncelenen bölüm/sayfa: Başlık.";
    expect(isResearchAnswerComplete(report, true)).toBe(false);
  });
});

describe("strict report terminal audit-entry validation", () => {
  const report = (finalEntry: string) =>
    "Bulgular.\n\n| Konu/Alan | Kanıt durumu |\n|---|---|\n| Fotosentez | Kaynaklarla desteklendi |\n\nDoğrulanamayanlar ve Araştırma Sınırları\nEk sınırlama yok.\n\nKaynak Kaydı\n" + finalEntry;

  it("accepts a complete final PDF source-register row without adding prose punctuation", () => {
    const entry = "[1](https://services.tubitak.gov.tr/edergi/yazi.pdf) — Yeşil Elektrik Elektrik Üreten Bitkiler Tarih: Temmuz 2012; Kanıt aşaması: government_domain; Okuma durumu: extracted; İncelenen bölüm/sayfa: PDF s. 2";
    expect(isResearchAnswerComplete(report(entry), true)).toBe(true);
  });

  it("does not treat an incomplete final source-register row as a complete report", () => {
    const entry = "[1](https://services.tubitak.gov.tr/edergi/yazi.pdf) — Yeşil Elektrik Elektrik Üreten Bitkiler Tarih: Temmuz 2012; Kanıt aşaması: government_domain; Okuma durumu: extracted";
    const diagnostics: string[] = [];
    expect(isResearchAnswerComplete(report(entry), true, undefined, [], diagnostics)).toBe(false);
    expect(diagnostics).toContain("missing_terminal_punctuation");
  });
});

describe("numeric claim-to-source evidence anchors", () => {
  it("rejects rates, dates, and unit-bearing quantities absent from extracted evidence", () => {
    expect(hasUnsupportedNumericEvidenceAnchor("Hibe oranı %50 olarak açıklandı.", "Hibe oranı %40 olarak açıklandı.")).toBe(true);
    expect(hasUnsupportedNumericEvidenceAnchor("Son başvuru tarihi 12.01.2027 olarak açıklandı.", "Son başvuru tarihi 15.01.2027 olarak açıklandı.")).toBe(true);
    expect(hasUnsupportedNumericEvidenceAnchor("Üretici fiyatı 245,50 TL kr/kWh olarak belirlendi.", "Üretici fiyatı 240,00 TL kr/kWh olarak belirlendi.")).toBe(true);
  });

  it("accepts numeric facts when the exact anchors occur in the cited extracted text", () => {
    expect(hasUnsupportedNumericEvidenceAnchor("Hibe oranı %50 olarak açıklandı.", "Uygun harcamalarda hibe oranı %50 olarak uygulanır.")).toBe(false);
    expect(hasUnsupportedNumericEvidenceAnchor("Son başvuru tarihi 12.01.2027 olarak açıklandı.", "Son başvuru tarihi 12.01.2027 olarak açıklanmıştır.")).toBe(false);
  });

  it("does not treat ordinary non-numeric findings as numeric evidence claims", () => {
    expect(hasUnsupportedNumericEvidenceAnchor("Başvuru takvimi yayımlandı.", "Başvuru takvimi yayımlandı.")).toBe(false);
  });
});

describe("research search coverage planning", () => {
  it("keeps every requested technology, current call, law, and the original topic", () => {
    const query = "Türkiye'de yenilenebilir enerji sektöründe GES, RES, HES ve biyokütle için 2026 destek, başvuru şartları, IPARD III 302-7 ve güncel mevzuatı araştır.";
    const anchor = query.slice(0, 1_200);
    const planned = buildResearchSearchQueries(query, ["planner query one", "planner query two"], anchor, 12);

    expect(planned).toHaveLength(11);
    expect(planned).toContain(anchor);
    expect(planned.some((item) => item.includes("güneş enerjisi GES"))).toBe(true);
    expect(planned.some((item) => item.includes("rüzgâr enerjisi RES"))).toBe(true);
    expect(planned.some((item) => item.includes("hidroelektrik enerji HES"))).toBe(true);
    expect(planned.some((item) => item.includes("biyokütle enerji yatırımı"))).toBe(true);
    expect(planned.some((item) => item.includes("site:tkdk.gov.tr") && item.includes("IPARD III 13."))).toBe(true);
    expect(planned.some((item) => item.includes("site:yatirimadestek.gov.tr") && item.includes("12.01.2027"))).toBe(true);
    expect(planned.some((item) => item.includes("13. Başvuru Çağrı İlanı") && item.includes("2027 başvuru tarihleri"))).toBe(true);
    expect(planned.some((item) => item.includes("yürürlükte mevzuat"))).toBe(true);
    expect(planned).toContain("planner query one");
  });

  it("uses planner suggestions only in slots left after mandatory coverage", () => {
    const query = "Türkiye yenilenebilir enerji genel görünümü";
    const planned = buildResearchSearchQueries(query, ["planner one", "planner two", "planner three", "planner four"], query, 8);

    expect(planned).toContain(query);
    expect(planned).toContain("planner one");
    expect(planned).toContain("planner two");
    expect(planned).not.toContain("planner three");
    expect(planned).not.toContain("planner four");
    expect(planned.length).toBeLessThanOrEqual(8);
  });

  it("keeps the user's topic even when the requested query limit is tight", () => {
    const query = "Türkiye yenilenebilir enerji GES, RES, HES ve biyokütle destek başvuru mevzuat";
    const planned = buildResearchSearchQueries(query, ["planner one"], query, 3);

    expect(planned).toHaveLength(3);
    expect(planned).toContain(query);
  });


  it("searches biomass and biogas separately when both are requested", () => {
    const planned = buildResearchSearchQueries("Türkiye biyokütle ve biyogaz yenilenebilir enerji destekleri 2026 2027", [], undefined, 12);
    expect(planned.some((item) => item.includes("biyokütle enerji yatırımı"))).toBe(true);
    expect(planned.some((item) => item.includes("biyogaz enerji yatırımı"))).toBe(true);
  });

  it("does not add unrequested technology searches when a technology is named", () => {
    const planned = buildResearchSearchQueries("Türkiye yenilenebilir enerji GES", []);

    expect(planned.some((item) => item.includes("güneş enerjisi GES"))).toBe(true);
    expect(planned.some((item) => item.includes("rüzgâr enerjisi RES"))).toBe(false);
    expect(planned.some((item) => item.includes("hidroelektrik enerji HES"))).toBe(false);
    expect(planned.some((item) => item.includes("biyokütle biyogaz"))).toBe(false);
  });
});


describe("bounded concurrency helper", () => {
  it("preserves input order while processing no more than the configured number at once", async () => {
    let active = 0;
    let peak = 0;
    const results = await mapWithConcurrency([4, 3, 2, 1, 0], 2, async (value) => {
      active++;
      peak = Math.max(peak, active);
      await Promise.resolve();
      active--;
      return value * 2;
    });
    expect(results).toEqual([8, 6, 4, 2, 0]);
    expect(peak).toBeLessThanOrEqual(2);
  });

  it("handles an empty task list", async () => {
    expect(await mapWithConcurrency([], 3, async (value: number) => value)).toEqual([]);
  });
});

describe("official-source request detection", () => {
  it("treats a direct request for official sources as an official-source constraint", () => {
    expect(isOfficialOnlyRequested("Resmî kaynakları, başvuru tarihlerini ve koşulları göster.")).toBe(true);
    expect(isOfficialOnlyRequested("Yalnızca resmî kaynakları kullan.")).toBe(true);
    expect(isOfficialOnlyRequested("Kaynakları göster.")).toBe(false);
  });
});


describe("research source discovery hints", () => {
  it("prefers Turkish energy regulators and primary legal publication domains", () => {
    const domains = buildResearchDomainHints("Türkiye GES güneş enerjisi güncel mevzuat");
    expect(domains).toContain("enerji.gov.tr");
    expect(domains).toContain("epdk.gov.tr");
    expect(domains).toContain("resmigazete.gov.tr");
    expect(domains).toContain("mevzuat.gov.tr");
  });


  it("routes minimum-wage and labour research to official labour authorities", () => {
    const query = "Türkiye'de 2026 yılında yürürlükte olan asgari ücret";
    const domains = buildResearchDomainHints(query);
    expect(domains).toContain("csgb.gov.tr");
    expect(domains).toContain("resmigazete.gov.tr");
    expect(domains).toContain("mevzuat.gov.tr");
    expect(isLikelyCompetentAuthorityDomain("https://www.csgb.gov.tr/duyurular", query)).toBe(true);
    expect(isLikelyCompetentAuthorityDomain("https://www.sgk.gov.tr/duyurular", "Türkiye istihdam ve SGK mevzuatı")).toBe(true);
  });

  it("includes the water authority for hydroelectric research", () => {
    const domains = buildResearchDomainHints("Türkiye HES hidroelektrik yatırım destekleri");
    expect(domains).toContain("dsi.gov.tr");
    expect(isLikelyCompetentAuthorityDomain("https://www.dsi.gov.tr/duyuru", "Türkiye HES hidroelektrik destek")).toBe(true);
  });

  it("adds relevant agriculture and innovation authorities for biomass searches", () => {
    const domains = buildResearchDomainHints("Türkiye biyokütle biyogaz yatırım desteği başvuru");
    expect(domains).toContain("tarimorman.gov.tr");
    expect(domains).toContain("tkdk.gov.tr");
    expect(domains).toContain("ipard.tarimorman.gov.tr");
    expect(domains).toContain("tubitak.gov.tr");
    expect(domains).toContain("kosgeb.gov.tr");
  });

  it("keeps domain hints broad and deduplicated for prefer mode", () => {
    const domains = buildResearchDomainHints("Türkiye yenilenebilir enerji yatırım teşvikleri");
    expect(new Set(domains).size).toBe(domains.length);
    expect(domains.length).toBeLessThanOrEqual(20);
  });
});


describe("named renewable-energy mechanisms", () => {
  it("creates separate current-source searches for YEKDEM, YEKA, and the current IPARD 302-7 call", () => {
    const query = "Türkiye GES RES HES biyokütle IPARD TKDK 302-7 YEKDEM YEKA 2026 destek başvuru mevzuat";
    const planned = buildResearchSearchQueries(query, [], query, 16);
    expect(planned).toHaveLength(16);
    expect(planned.some((item) => item.includes("2027 Yılı Nihai YEK Listesi"))).toBe(true);
    expect(planned.some((item) => item.includes("32177") && item.includes("kuruş kWh"))).toBe(true);
    expect(planned.some((item) => item.includes("site:epias.com.tr") && item.includes("TL kr/kWh"))).toBe(true);
    expect(planned.some((item) => item.includes("YEKA GES-2026") && item.includes("yarışma sonuçları"))).toBe(true);
    expect(planned.some((item) => item.includes("YEKA RES-2026") && item.includes("yarışma sonuçları"))).toBe(true);
    expect(planned.some((item) => item.includes("site:tkdk.gov.tr") && item.includes("başvuru rehberi") && item.includes("302-7"))).toBe(true);
    expect(planned).toContain(query);
  });
});

describe("research source relevance gate", () => {
  it("keeps a source relevant to any one technology in a multi-technology brief", () => {
    const broadQuery = "Türkiye yenilenebilir enerji GES, RES, HES ve biyokütle devlet destekleri";
    expect(isSourceRelevantToSearchQuery(
      broadQuery,
      "YEKA RES-2026 yarışma sonuçları",
      "Rüzgâr enerjisine dayalı yarışmalar ve kapasite tahsisi."
    )).toBe(true);
    expect(isSourceRelevantToSearchQuery(
      broadQuery,
      "YEKA GES-2026 yarışma sonuçları",
      "Güneş enerjisine dayalı yarışmalar ve kapasite tahsisi."
    )).toBe(true);
    expect(isSourceRelevantToSearchQuery(
      broadQuery,
      "HES yenilenebilir enerji üretim desteği mevzuatı",
      "Hidroelektrik enerji yatırımlarına ilişkin destek ve mevzuat hükümleri."
    )).toBe(true);
  });

  it("still rejects a source unrelated to every technology in a multi-technology brief", () => {
    expect(isSourceRelevantToSearchQuery(
      "Türkiye yenilenebilir enerji GES, RES, HES ve biyokütle devlet destekleri",
      "IPARD kırsal kalkınma rehberi",
      "Hayvancılık ve tarımsal işletme yatırımları."
    )).toBe(false);
  });
  it("accepts a direct YEKA GES document for a GES support query", () => {
    expect(isSourceRelevantToSearchQuery(
      "Türkiye güneş enerjisi GES devlet desteği teşvik hibe 2026",
      "YEKA GES-2026 yarışma şartnamesi",
      "Güneş enerjisine dayalı kapasite tahsisi ve yarışma başvuru belgeleri."
    )).toBe(true);
  });

  it("rejects a YEKA contract as evidence for YEKDEM rates when YEKDEM appears only in the definitions", () => {
    expect(isSourceRelevantToSearchQuery(
      "YEKDEM 2026 güncel destekleme mekanizması alım fiyatları EPDK kurul kararı",
      "YEKA RES-2026 sözleşmesi",
      "Sözleşme tanımlarında YEKDEM ifadesi açıklanmıştır."
    )).toBe(false);
  });

  it("rejects an older YEKDEM source for a 2027-specific query", () => {
    expect(isSourceRelevantToSearchQuery(
      "site:epdk.gov.tr 2027 YEKDEM Nihai YEK Listesi kurul kararı",
      "2026 yılı YEKDEM Nihai YEK Listesi",
      "2026 yılına ait YEKDEM uygulama bilgileri."
    )).toBe(false);
  });

  it("rejects an older YEKA tender document for a 2026-specific query", () => {
    expect(isSourceRelevantToSearchQuery(
      "YEKA 2026 yarışma sonuçları",
      "YEKA GES-2025 yarışma ilanı",
      "2025 yılı güneş enerjisi kapasite tahsisi."
    )).toBe(false);
  });

  it("accepts an EPDK source whose title directly identifies YEKDEM", () => {
    expect(isSourceRelevantToSearchQuery(
      "YEKDEM 2026 güncel destekleme mekanizması alım fiyatları EPDK kurul kararı",
      "Yenilenebilir Enerji Kaynaklarını Destekleme Mekanizması YEKDEM",
      "2026 YEKDEM kapsamındaki üretim tesislerine uygulanacak fiyatlar."
    )).toBe(true);
  });

  it("rejects a generic HES glossary as evidence of HES support", () => {
    expect(isSourceRelevantToSearchQuery(
      "Türkiye hidroelektrik HES devlet desteği teşvik hibe kredi 2026",
      "Yatırımcı Sözlüğü | Devlet Destekleri ve Teşvikler",
      "HES hidroelektrik santrali yenilenebilir enerji kaynaklarından biridir. Hibe desteği geri ödemesiz destek çeşididir."
    )).toBe(false);
  });

  it("rejects an energy-efficiency news item as a GES generation grant source", () => {
    expect(isSourceRelevantToSearchQuery(
      "Türkiye güneş enerjisi GES yatırım desteği hibe finansman",
      "Verimlilik Artırıcı Projelere 27 Milyon Lirayı Aşan Destek",
      "Enerji verimliliği projelerine yatırım bedelinin yüzde 30'u kadar hibe desteği sağlanır."
    )).toBe(false);
  });

  it("rejects an IPARD excerpt that does not establish biomass-specific eligibility", () => {
    expect(isSourceRelevantToSearchQuery(
      "Türkiye biyokütle biyogaz devlet desteği hibe finansman",
      "IPARD III destek broşürü",
      "Yenilenebilir enerji içeren ortaklaşa yatırımlar için hibe oranı yüzde 70."
    )).toBe(false);
  });

  it("accepts a direct wind technical-evaluation source for an RES application query", () => {
    expect(isSourceRelevantToSearchQuery(
      "Türkiye rüzgar enerjisi RES lisanssız başvuru şartları",
      "Lisanssız Rüzgar Enerji Santrali Başvurularının Teknik Değerlendirme Sonuçları",
      "Rüzgar enerjisine dayalı başvuruların teknik değerlendirme raporu ve TÜBİTAK izin süreci."
    )).toBe(true);
  });
});


describe("competent-authority discovery hints", () => {
  it("recognizes TKDK and IPARD domains as candidates for an IPARD 302-7 call", () => {
    const query = "Türkiye TKDK IPARD III 302-7 yenilenebilir enerji yatırımları güncel başvuru çağrısı";
    expect(isLikelyCompetentAuthorityDomain("https://www.tkdk.gov.tr/duyurular/13-cagri", query)).toBe(true);
    expect(isLikelyCompetentAuthorityDomain("https://ipard.tarimorman.gov.tr/", query)).toBe(true);
    expect(isLikelyCompetentAuthorityDomain("https://example.com/ipard", query)).toBe(false);
  });

  it("recognizes EPDK and the Energy Ministry as authority discovery candidates for their mechanisms", () => {
    expect(isLikelyCompetentAuthorityDomain(
      "https://www.epdk.gov.tr/Detay/Icerik/3-0-0/elektrik",
      "site:epdk.gov.tr 2027 YEKDEM Nihai YEK Listesi kurul kararı"
    )).toBe(true);
    expect(isLikelyCompetentAuthorityDomain(
      "https://www.enerji.gov.tr/duyuru/yeka-ges-2026",
      "YEKA GES-2026 yarışma sonuçları"
    )).toBe(true);
  });

  it("does not treat an unrelated public domain as a competent YEKDEM authority", () => {
    expect(isLikelyCompetentAuthorityDomain(
      "https://www.ankara.bel.tr/duyuru",
      "Türkiye YEKDEM 2026 güncel alım fiyatları EPDK kurul kararı"
    )).toBe(false);
  });
});


describe("current IPARD 302-7 call evidence gate", () => {
  const callQuery = "site:tkdk.gov.tr IPARD III 302-7 13. başvuru çağrı ilanı 2027 başvuru rehberi";

  it("accepts the current 13th-call notice from TKDK", () => {
    expect(isSourceRelevantToSearchQuery(
      callQuery,
      "IPARD III 13. Başvuru Çağrı İlanı",
      "18 Aralık 2026 tarihinde yayımlanan 13. çağrı kapsamında 2027 başvuru döneminde 302-7 yenilenebilir enerji yatırımları.",
      "https://www.tkdk.gov.tr/duyurular/ipard-iii-13-basvuru-cagri-ilani"
    )).toBe(true);
  });

  it("rejects an older/general IPARD brochure even if it mentions 302-7 and renewable energy", () => {
    expect(isSourceRelevantToSearchQuery(
      callQuery,
      "IPARD III destek broşürü",
      "302-7 kapsamında rüzgâr, biyokütle ve güneş enerjisi yatırımları desteklenebilir.",
      "https://www.tkdk.gov.tr/Content/File/IPARD-III-brosur.pdf"
    )).toBe(false);
  });

  it("rejects a secondary source repeating the 13th-call title", () => {
    expect(isSourceRelevantToSearchQuery(
      callQuery,
      "IPARD III 13. Başvuru Çağrı İlanı",
      "302-7 yenilenebilir enerji yatırımları ve başvuru tarihleri.",
      "https://example.com/ipard-13-cagri"
    )).toBe(false);
  });

  it("accepts the official Yatırım Destek announcement for call dates, but not as a TKDK guide", () => {
    expect(isSourceRelevantToSearchQuery(
      callQuery,
      "IPARD III Programı On Üçüncü Başvuru Çağrı İlanı Yayınlandı",
      "18 Aralık 2026 tarihinde yayımlanan çağrı. Başvuru başlangıcı 12.01.2027, online kapanış 12.02.2027, son teslim 19.02.2027.",
      "https://yatirimadestek.gov.tr/duyuru/55ccc508-d33f-4b19-821a-9088c0985292"
    )).toBe(true);
  });
});

describe("official evidence-stage classification", () => {
  it("distinguishes the 2027 YEKDEM final list from the application notice", () => {
    expect(classifyResearchEvidence(
      "2027 Yılı Nihai YEK Listesi yayınlanmıştır.",
      "EPDK Kurulunun 24/12/2026 tarihli ve 15163 sayılı Kararı ile belirlenmiştir.",
      "https://epdk.gov.tr/Detay/Icerik/5-16511/2027-yili-nihai-yek-listesi-yayinlanmistir"
    )).toBe("yekdem_final_list");
    expect(classifyResearchEvidence(
      "2027 yılı YEKDEM Başvurularının Alınması Hakkında",
      "Başvurular en geç 30 Kasım 2026 tarihine kadar alınacaktır.",
      "https://www.epdk.gov.tr/Detay/Icerik/4-16464/2027-yili-yekdem-basvurularinin-alinmasi-hakkinda"
    )).toBe("yekdem_application_notice");
  });

  it("distinguishes YEKA competition results from schedules and tender documents", () => {
    expect(classifyResearchEvidence(
      "YEKA GES-2026 Yarışmalarının sonuçları aşağıdaki gibidir",
      "Yarışma kapasitesi ve kazanan şirketler açıklandı.",
      "https://www.enerji.gov.tr/haber-detay?id=31961"
    )).toBe("yeka_competition_results");
    expect(classifyResearchEvidence(
      "YEKA RES-2026 Yarışmaları 02/11/2026 Tarihinde Yapılacaktır",
      "Yarışmalar 2 Kasım 2026 tarihinde gerçekleştirilecektir.",
      "https://enerji.gov.tr/duyuru-detay?id=30657"
    )).toBe("yeka_competition_schedule");
    expect(classifyResearchEvidence(
      "YEKA RES-2026 Şartname ve Sözleşme Taslağı",
      "Yarışma şartnamesi ve sözleşme taslağı.",
      "https://enerji.gov.tr/duyuru-detay?id=30626"
    )).toBe("yeka_competition_notice_or_documents");
  });

  it("identifies the current IPARD call notice separately from the application guide", () => {
    expect(classifyResearchEvidence(
      "IPARD III 13. Başvuru Çağrı İlanı",
      "18 Aralık 2026 tarihinde yayımlanmıştır.",
      "https://www.tkdk.gov.tr/duyurular/13-cagri"
    )).toBe("ipard_13th_call_notice");
    expect(classifyResearchEvidence(
      "IPARD III 302-7 Başvuru Rehberi",
      "Yenilenebilir enerji yatırımları için başvuru koşulları.",
      "https://www.tkdk.gov.tr/Content/File/302-7-rehber.pdf"
    )).toBe("ipard_application_guide");
  });
});

describe("official result evidence matching", () => {
  it("accepts the EPDK 2027 final YEK list although its title omits the YEKDEM acronym", () => {
    expect(isSourceRelevantToSearchQuery(
      "site:epdk.gov.tr 2027 YEKDEM Nihai YEK Listesi kurul kararı",
      "2027 Yılı Nihai YEK Listesi yayınlanmıştır.",
      "2027 yılında YEK destekleme mekanizmasından yararlanacak lisans sahibi tüzel kişiler, EPDK'nın 24/12/2026 tarihli ve 15163 sayılı Kararı ile belirlenmiştir.",
      "https://epdk.gov.tr/Detay/Icerik/5-16511/2027-yili-nihai-yek-listesi-yayinlanmistir"
    )).toBe(true);
  });

  it("accepts official YEKA GES/RES result pages when the generic page title omits the mechanism", () => {
    expect(isSourceRelevantToSearchQuery(
      "YEKA GES-2026 yarışma sonuçları",
      "Haberler - T.C. Enerji ve Tabii Kaynaklar Bakanlığı",
      "YEKA GES-2026 Yarışmalarının sonuçları aşağıdaki gibidir. Toplam 11 yarışma sonucu açıklanmıştır.",
      "https://www.enerji.gov.tr/haber-detay?id=31961"
    )).toBe(true);
    expect(isSourceRelevantToSearchQuery(
      "YEKA RES-2026 yarışma sonuçları",
      "Haberler - T.C. Enerji ve Tabii Kaynaklar Bakanlığı",
      "YEKA RES-2026 yarışmaları yapıldı. 7 alan için yarışma sonuçları açıklandı.",
      "https://www.enerji.gov.tr/haber-detay?id=31958"
    )).toBe(true);
  });
});


describe("actual 2026 official competition outcome evidence", () => {
  it("accepts the Ministry's completed YEKA GES-2026 result page and final award totals", () => {
    expect(isSourceRelevantToSearchQuery(
      "YEKA GES-2026 yarışma sonuçları",
      "Ülkemize Toplamda 1,9 Milyar Dolarlık Yeni Yatırım Kazandıracağız",
      "03.11.2026 YEKA GES-2026 Yarışmalarının sonuçları aşağıdaki gibidir. 11 ayrı sahada 785 MW bağlantı kapasitesi tahsis edildi; üç saha iptal edildi. Kazanan şirketler ve saha bazlı sonuç tablosu yayımlandı.",
      "https://www.enerji.gov.tr/haber-detay?id=31961"
    )).toBe(true);
    expect(classifyResearchEvidence(
      "Ülkemize Toplamda 1,9 Milyar Dolarlık Yeni Yatırım Kazandıracağız",
      "YEKA GES-2026 Yarışmalarının sonuçları aşağıdaki gibidir. 11 ayrı sahada 785 MW tahsis edildi.",
      "https://www.enerji.gov.tr/haber-detay?id=31961"
    )).toBe("yeka_competition_results");
  });

  it("accepts the Ministry's completed YEKA RES-2026 result page and site-level award table", () => {
    expect(isSourceRelevantToSearchQuery(
      "YEKA RES-2026 yarışma sonuçları",
      "YEKA RES-2026 Yarışmaları Yapıldı",
      "02.11.2026. Yedi YEKA alanında 1.500 MW tahsis edildi. Yarışma sonuçları; kazanan şirketler, saha kapasiteleri, alım fiyatları ve katkı bedelleriyle yayımlandı.",
      "https://www.enerji.gov.tr/haber-detay?id=31958"
    )).toBe(true);
  });

  it("accepts the official 2027 YEK final-list publication record as distinct from the application notice", () => {
    expect(isSourceRelevantToSearchQuery(
      "site:epdk.gov.tr 2027 YEKDEM Nihai YEK Listesi kurul kararı fiyat cetveli yayımlandı",
      "2027 Yılı Nihai YEK Listesi yayınlanmıştır.",
      "25.12.2026 tarihinde yayımlanan duyuruda, 24/12/2026 tarihli ve 15163 sayılı Kurul Kararı ile 2027 yılında YEK destekleme mekanizmasından yararlanacak lisans sahibi tüzel kişilerin belirlendiği açıklanmıştır.",
      "https://www.epdk.gov.tr/Detay/Icerik/5-16511/2027-yili-nihai-yek-listesi-yayinlanmistir"
    )).toBe(true);
  });
});

describe("research report completion guard", () => {
  it("rejects an answer cut off at an unfinished section heading", () => {
    expect(isResearchAnswerComplete("### Doğrulananlar ve Doğrulanamayanlar:")).toBe(false);
    expect(isResearchAnswerComplete("Sonuçlar;")).toBe(false);
  });

  it("accepts a report that ends with a complete sentence or completed table row", () => {
    expect(isResearchAnswerComplete("Başvuru tarihi kaynakta doğrulanamadı.")).toBe(true);
    expect(isResearchAnswerComplete("| IPARD III | Tarih doğrulanamadı |")).toBe(true);
  });

  it("rejects research reports missing the final audit and direct source register", () => {
    const incomplete = "### 1. IPARD III\n[6] TKDK çağrı ilanı.\n### 6. Diğer destekler";
    expect(isResearchAnswerComplete(incomplete, true)).toBe(false);
  });

  it("rejects a report that mixes linked and bare numbered citations", () => {
    const report = "Finding [1](https://epdk.gov.tr/source) is supported, but this claim [2] is not linked.\n\nDoğrulanamayanlar ve Araştırma Sınırları\nNo further gaps.\n\nKaynak Kaydı\n[1](https://epdk.gov.tr/source) — official notice.";
    expect(isResearchAnswerComplete(report, true)).toBe(false);
  });

  it("rejects an unlabelled historical biomass rate in current findings", () => {
    const report = "Biyogaz yatırımlarında hibe oranı %50 olarak uygulanır.\n\nDoğrulanamayanlar ve Araştırma Sınırları\nBilgi yok.\n\nKaynak Kaydı\n[1] https://tkdk.gov.tr";
    expect(isResearchAnswerComplete(report, true)).toBe(false);
  });

  it("rejects a report that omits the evidence-status table", () => {
    const report = "Bulgular [1](https://epdk.gov.tr/list) (Bölüm: Nihai liste).\n\nDoğrulanamayanlar ve Araştırma Sınırları\nEksik bilgi yok.\n\nKaynak Kaydı\n[1](https://epdk.gov.tr/list) — Liste. Tarih: 25.12.2026; Kanıt aşaması: nihai liste; Okuma durumu: extracted; İncelenen bölüm/sayfa: Nihai YEK Listesi.";
    expect(isResearchAnswerComplete(report, true)).toBe(false);
  });

  it("accepts a complete audit with an evidence-status table and historical context labelled", () => {
    const report = "Biyogaz için eski 2020 tarihli rapordaki %50 oran yalnızca tarihsel bilgidir [1](https://tkdk.gov.tr) (Bölüm: Tarihsel değerlendirme).\n\n| Konu | Kanıt durumu |\n|---|---|\n| Güncel oran | Doğrulanamadı |\n\nDoğrulanamayanlar ve Araştırma Sınırları\nGüncel oran doğrulanamadı.\n\nKaynak Kaydı\n[1](https://tkdk.gov.tr) — Çağrı ilanı. Tarih: 18.12.2026; Kanıt aşaması: çağrı ilanı; Okuma durumu: extracted; İncelenen bölüm/sayfa: Çağrı takvimi.";
    expect(isResearchAnswerComplete(report, true)).toBe(true);
  });

  it("rejects a finding citation whose URL differs from the source-register URL", () => {
    const report = "The final list was published [1](https://example.com/wrong).\n\nDoğrulanamayanlar ve Araştırma Sınırları\nPDF page details were not extracted.\n\nKaynak Kaydı\n[1](https://epdk.gov.tr/official-list) — 2027 YEK Listesi.";
    expect(isResearchAnswerComplete(report, true)).toBe(false);
  });

  it("accepts a finding citation only when the same numbered URL appears in the source register", () => {
    const report = "The final list was published [1](https://epdk.gov.tr/official-list) (Bölüm: Nihai YEK Listesi).\n\n| Konu | Kanıt durumu |\n|---|---|\n| Nihai YEK Listesi | Kaynakta yer alıyor |\n\nDoğrulanamayanlar ve Araştırma Sınırları\nPDF page details were not extracted.\n\nKaynak Kaydı\n[1](https://epdk.gov.tr/official-list) — 2027 YEK Listesi. Tarih: 25.12.2026; Kanıt aşaması: nihai liste; Okuma durumu: extracted; İncelenen bölüm/sayfa: Nihai YEK Listesi.";
    expect(isResearchAnswerComplete(report, true)).toBe(true);
  });

  it("rejects a source register that contains only a URL without audit metadata", () => {
    const report = "The final list was published [1](https://epdk.gov.tr/official-list) (Bölüm: Nihai YEK Listesi).\n\nDoğrulanamayanlar ve Araştırma Sınırları\nNo gaps reported.\n\nKaynak Kaydı\n[1](https://epdk.gov.tr/official-list) — 2027 YEK Listesi.";
    expect(isResearchAnswerComplete(report, true)).toBe(false);
  });

  it("rejects a citation with only a generic section word instead of a locator", () => {
    const report = "The final list was published [1](https://epdk.gov.tr/official-list) (bölüm bilgisi).\n\nDoğrulanamayanlar ve Araştırma Sınırları\nNo gaps reported.\n\nKaynak Kaydı\n[1](https://epdk.gov.tr/official-list) — 2027 YEK Listesi. Tarih: 25.12.2026; Kanıt aşaması: nihai liste; Okuma durumu: extracted; İncelenen bölüm/sayfa: Nihai YEK Listesi.";
    expect(isResearchAnswerComplete(report, true)).toBe(false);
  });

  it("rejects a claimed section citation when the source text was not extracted", () => {
    const report = "The final list was published [1](https://epdk.gov.tr/official-list) (Bölüm: Nihai YEK Listesi).\n\nDoğrulanamayanlar ve Araştırma Sınırları\nNo gaps reported.\n\nKaynak Kaydı\n[1](https://epdk.gov.tr/official-list) — 2027 YEK Listesi. Tarih: 25.12.2026; Kanıt aşaması: nihai liste; Okuma durumu: failed; İncelenen bölüm/sayfa: Konum doğrulanmadı.";
    expect(isResearchAnswerComplete(report, true)).toBe(false);
  });

  it("rejects a finding citation without an extracted section or page locator", () => {
    const report = "The final list was published [1](https://epdk.gov.tr/official-list).\n\nDoğrulanamayanlar ve Araştırma Sınırları\nNo gaps reported.\n\nKaynak Kaydı\n[1](https://epdk.gov.tr/official-list) — 2027 YEK Listesi. Tarih: 25.12.2026; Kanıt aşaması: nihai liste; Okuma durumu: extracted; İncelenen bölüm/sayfa: Nihai YEK Listesi.";
    expect(isResearchAnswerComplete(report, true)).toBe(false);
  });

  it("requires every explicitly requested technology and mechanism in the report and evidence table", () => {
    const required = buildRequiredResearchSections("GES, RES, HES, biyokütle, biyogaz, YEKDEM, YEKA ve IPARD III 302-7 desteklerini araştır.");
    expect(required).toEqual(["GES", "RES", "HES", "Biyokütle", "Biyogaz", "YEKDEM", "YEKA", "IPARD III", "302-7", "YEKA GES sonuçları", "YEKA RES sonuçları"]);
    const report = [
      "GES, RES, HES, Biyokütle, Biyogaz, YEKDEM, YEKA ve IPARD III 302-7 ayrı ayrı incelendi.",
      "",
      "| Konu | Kanıt durumu |",
      "|---|---|",
      ...required.map((item) => "| " + item + " | Doğrulandı veya açıkça doğrulanamadı |"),
      "",
      "Doğrulanamayanlar ve Araştırma Sınırları",
      "Eksik kanıtlar ayrı ayrı belirtilmiştir.",
      "",
      "Kaynak Kaydı",
      "[1](https://epdk.gov.tr/source) — Resmî kayıt. Tarih: 29.12.2026; Kanıt aşaması: kayıt; Okuma durumu: extracted; İncelenen bölüm/sayfa: Nihai liste.",
    ].join("\n");
    expect(isResearchAnswerComplete(report, true, undefined, required)).toBe(true);
    expect(isResearchAnswerComplete(report.replace("| HES | Doğrulandı veya açıkça doğrulanamadı |\n", ""), true, undefined, required)).toBe(false);
  });


  it("requires extracted official evidence for every requested technology", () => {
    const required = buildRequiredResearchSections("GES RES HES biyokütle biyogaz desteklerini araştır.");
    const report = [
      "GES, RES, HES, biyokütle ve biyogaz ayrı ayrı incelendi.",
      "",
      "| Konu | Kanıt durumu |",
      "|---|---|",
      ...required.map((item) => "| " + item + " | İncelendi veya doğrulanamadı |"),
      "",
      "Doğrulanamayanlar ve Araştırma Sınırları",
      "Eksik kaynaklar açıkça belirtilmiştir.",
      "",
      "Kaynak Kaydı",
      "[1](https://www.enerji.gov.tr/ges) — GES duyurusu. Tarih: 2026; Kanıt aşaması: resmî duyuru; Okuma durumu: extracted; İncelenen bölüm/sayfa: GES destekleri.",
    ].join("\n");
    const onlyGesEvidence = [{
      url: "https://www.enerji.gov.tr/ges", source_type: "government_domain", extraction_status: "extracted",
      title: "GES güneş enerjisi yatırımı", snippet: "Güneş enerjisi destekleri",
      extracted_content: "GES güneş enerjisi yatırımı ve destekleri",
    }];
    expect(isResearchAnswerComplete(report, true, onlyGesEvidence, required)).toBe(false);
  });

  it("requires IPARD and measure code to be covered independently", () => {
    expect(buildRequiredResearchSections("IPARD III 302-7 güncel rehberi")).toEqual(["IPARD III", "302-7"]);
  });

  it("never marks a run complete when search or source extraction was partial", () => {
    expect(isResearchRunComplete(true, false)).toBe(true);
    expect(isResearchRunComplete(true, true)).toBe(false);
    expect(isResearchRunComplete(false, false)).toBe(false);
  });


  it("requires extracted primary outcome, final-list, and measure-guide evidence before completion", () => {
    const required = buildRequiredResearchSections("2026 YEKA GES ve YEKA RES sonuçları, 2027 YEKDEM ve IPARD III 302-7 desteklerini araştır.");
    expect(required).toContain("YEKA GES sonuçları");
    expect(required).toContain("YEKA RES sonuçları");
    expect(required).toContain("YEKDEM 2027 nihai liste");
    const report = [
      "YEKA GES sonuçları, YEKA RES sonuçları, YEKDEM 2027 nihai liste ve IPARD III 302-7 ayrı ayrı incelendi.",
      "",
      "| Konu | Kanıt durumu |",
      "|---|---|",
      ...required.map((item) => "| " + item + " | Resmî kanıt incelendi |"),
      "",
      "Doğrulanamayanlar ve Araştırma Sınırları",
      "Eksik kanıtlar ayrıca belirtilmiştir.",
      "",
      "Kaynak Kaydı",
      "[1](https://www.epdk.gov.tr/list) — EPDK kaydı. Tarih: 25.12.2026; Kanıt aşaması: yekdem_final_list; Okuma durumu: extracted; İncelenen bölüm/sayfa: Nihai YEK Listesi.",
    ].join("\n");
    const onlyFinalList = [{
      url: "https://www.epdk.gov.tr/list", source_type: "government_domain", extraction_status: "extracted",
      title: "2027 Yılı Nihai YEK Listesi", snippet: "2027 YEKDEM listesi", evidence_stage: "yekdem_final_list",
      extracted_content: "Nihai YEK Listesi",
    }];
    expect(isResearchAnswerComplete(report, true, onlyFinalList, required)).toBe(false);
  });

  it("rejects a generic AI capability disclaimer even if it is formatted as a research report", () => {
    const disclaimer = [
      "Araştırma tamamlanmamıştır.",
      "Bir yapay zeka modeli olarak canlı web bağlantısı üzerinden anlık belge doğrulama yeteneğim sınırlıdır.",
      "## Doğrulanamayanlar ve Araştırma Sınırları",
      "| Konu | Kanıt durumu |",
      "|---|---|",
      "| GES | Doğrulanamadı |",
      "## Kaynak Kaydı",
      "[1](https://www.epdk.gov.tr/kayit) — EPDK. Tarih: tespit edilmedi; Kanıt aşaması: kayıt; Okuma durumu: failed; İncelenen bölüm/sayfa: Konum doğrulanmadı.",
    ].join("\n");
    expect(isResearchAnswerComplete(disclaimer, true, [], ["GES"])).toBe(false);
  });

  it("rejects an empty model response", () => {
    expect(isResearchAnswerComplete("   ")).toBe(false);
  });
});


describe("server-bound research evidence validation", () => {
  const url = "https://www.example.gov.tr/official-notice";

  const makeReport = (readStatus: string, claim: string, location: string) => [
    claim,
    "",
    "| Konu | Kanıt durumu |",
    "|---|---|",
    "| Resmî duyuru | " + (readStatus === "extracted" ? "Kaynak metninde bulundu" : "Doğrulanamadı") + " |",
    "",
    "Doğrulanamayanlar ve Araştırma Sınırları",
    "Eksik kanıtlar açıkça belirtilmiştir.",
    "",
    "Kaynak Kaydı",
    "[1](" + url + ") — Resmî duyuru. Tarih: 29.12.2026; Kanıt aşaması: duyuru; Okuma durumu: " + readStatus + "; İncelenen bölüm/sayfa: " + location + ".",
  ].join("\n");

  it("rejects a model-invented extracted status when the server extraction failed", () => {
    const answer = makeReport("extracted", "Başvuru tarihi kesinleşti [1](" + url + ") (Bölüm: Başvuru takvimi).", "Başvuru takvimi");
    expect(isResearchAnswerComplete(answer, true, [{
      url, source_type: "government_domain", extraction_status: "failed", extracted_content: null,
    }])).toBe(false);
  });

  it("rejects factual claims that cite an unread PDF", () => {
    const answer = makeReport("pdf_page_reader_required", "Yarışma koşulları kesinleşti [1](" + url + ") (Bölüm: Yarışma şartları).", "Konum doğrulanmadı");
    expect(isResearchAnswerComplete(answer, true, [{
      url, source_type: "government_domain", extraction_status: "pdf_page_reader_required", extracted_content: null,
    }])).toBe(false);
  });

  it("allows an unread source only as an explicitly unverified document lead", () => {
    const answer = makeReport("failed", "Bu belgenin içeriği doğrulanamadı [1](" + url + ") (Konum doğrulanmadı).", "Konum doğrulanmadı");
    expect(isResearchAnswerComplete(answer, true, [{
      url, source_type: "government_domain", extraction_status: "failed", extracted_content: null,
    }])).toBe(true);
  });

  it("rejects a fabricated heading that is absent from the extracted source text", () => {
    const answer = makeReport("extracted", "YEKDEM fiyatları yayımlandı [1](" + url + ") (Bölüm: YEKDEM fiyat tarifesi).", "YEKDEM fiyat tarifesi");
    expect(isResearchAnswerComplete(answer, true, [{
      url, source_type: "government_domain", extraction_status: "extracted",
      extracted_content: "# Resmî Duyuru\\n\\nBaşvuru takvimi açıklandı.",
    }])).toBe(false);
  });

  it("accepts a citation whose heading is present in the actual extracted text", () => {
    const answer = makeReport("extracted", "Başvuru takvimi duyuruldu [1](" + url + ") (Bölüm: Başvuru takvimi).", "Başvuru takvimi");
    expect(isResearchAnswerComplete(answer, true, [{
      url, source_type: "government_domain", extraction_status: "extracted",
      extracted_content: "# Resmî Duyuru\\n\\n## Başvuru takvimi\\n\\nBaşvurular ocakta alınır.",
    }])).toBe(true);
  });

  it("rejects a numeric claim that conflicts with the cited source's extracted text", () => {
    const answer = makeReport("extracted", "Destek oranı %50 olarak açıklandı [1](" + url + ") (Bölüm: Destek oranı).", "Destek oranı");
    expect(isResearchAnswerComplete(answer, true, [{
      url, source_type: "government_domain", extraction_status: "extracted",
      extracted_content: "## Destek oranı\\n\\nDestek oranı %40 olarak belirlenmiştir.",
    }])).toBe(false);
  });

  it("does not borrow a matching number from a different section of the same source", () => {
    const answer = makeReport("extracted", "Destek oranı %50 olarak açıklandı [1](" + url + ") (Bölüm: Destek oranı).", "Destek oranı");
    expect(isResearchAnswerComplete(answer, true, [{
      url, source_type: "government_domain", extraction_status: "extracted",
      extracted_content: "## Destek oranı\\n\\nDestek oranı %40'tır.\\n\\n## Başka destek\\n\\nBaşka programın oranı %50'dir.",
    }])).toBe(false);
  });

  it("does not borrow a matching number from a different PDF page", () => {
    const answer = makeReport("extracted", "Destek oranı %50 olarak açıklandı [1](" + url + ") (PDF s. 5).", "PDF s. 5");
    expect(isResearchAnswerComplete(answer, true, [{
      url, source_type: "government_domain", extraction_status: "extracted",
      extracted_content: "[PDF SAYFA 5]\\nDestek oranı %40'tır.\\n[PDF SAYFA 6]\\nBaşka programın oranı %50'dir.",
    }])).toBe(false);
  });

  it("accepts a numeric claim when its exact rate and date occur in the cited source", () => {
    const answer = makeReport("extracted", "Destek oranı %50 ve son tarih 12.01.2027 olarak açıklandı [1](" + url + ") (Bölüm: Destek oranı).", "Destek oranı");
    expect(isResearchAnswerComplete(answer, true, [{
      url, source_type: "government_domain", extraction_status: "extracted",
      extracted_content: "## Destek oranı\\n\\nDestek oranı %50'dir. Son başvuru tarihi 12.01.2027.",
    }])).toBe(true);
  });


  it("validates IPARD guide classification and exact extracted PDF page citations", () => {
    const url = "https://www.tkdk.gov.tr/Content/File/IPARD-III-302-7-Basvuru-Rehberi.pdf";
    expect(classifyResearchEvidence(
      "IPARD III 13. Çağrı 302-7 Başvuru Rehberi",
      "Yenilenebilir enerji uygun harcamaları",
      url
    )).toBe("ipard_application_guide");

    const report = [
      "IPARD III 302-7 başvuru rehberi [1](" + url + ") (PDF s. 5).",
      "",
      "| Konu | Kanıt durumu |",
      "|---|---|",
      "| IPARD III | Rehber okundu |",
      "| 302-7 | Rehber okundu |",
      "",
      "Doğrulanamayanlar ve Araştırma Sınırları",
      "Belgede bulunmayan şartlar doğrulanamadı.",
      "",
      "Kaynak Kaydı",
      "[1](" + url + ") — IPARD III 302-7 Başvuru Rehberi. Tarih: 2026; Kanıt aşaması: ipard_application_guide; Okuma durumu: extracted; İncelenen bölüm/sayfa: PDF s. 5.",
    ].join("\n");
    const evidence = [{
      url, source_type: "government_domain", extraction_status: "extracted",
      title: "IPARD III 13. Çağrı 302-7 Başvuru Rehberi",
      snippet: "Yenilenebilir enerji uygun harcamaları",
      extracted_content: "[PDF SAYFA 5]\nIPARD III 302-7 Başvuru Rehberi",
      evidence_stage: "ipard_application_guide",
    }];
    expect(isResearchAnswerComplete(report, true, evidence, ["IPARD III", "302-7"])).toBe(true);
    expect(isResearchAnswerComplete(report.replace("PDF s. 5", "PDF s. 6"), true, evidence, ["IPARD III", "302-7"])).toBe(false);

    // An older guide mentioning a calendar year must not pass as the current 13th-call guide.
    const olderGuideEvidence = [{
      ...evidence[0],
      title: "IPARD III 2026 302-7 Başvuru Rehberi",
      extracted_content: "[PDF SAYFA 5]\nIPARD III 2026 302-7 Başvuru Rehberi",
    }];
    expect(isResearchAnswerComplete(report, true, olderGuideEvidence, ["IPARD III", "302-7"])).toBe(false);
  });

  it("blocks low-confidence OCR page citations even when the amount appears in the transcription", () => {
    const answer = makeReport("extracted", "Destek oranı %50 olarak açıklandı [1](" + url + ") (PDF s. 5).", "PDF s. 5");
    expect(isResearchAnswerComplete(answer, true, [{
      url, source_type: "government_domain", extraction_status: "extracted",
      extracted_content: "[PDF SAYFA 5] [OCR Tesseract.js 7.0.0; confidence 42/100]\\nDestek oranı %50 olarak açıklanmıştır.",
      pdf_ocr_page_confidence: { "5": 42 },
    }])).toBe(false);
  });

  it("requires a non-OCR source on the same finding to corroborate OCR-derived numeric claims", () => {
    const answer = makeReport("extracted", "Destek oranı %50 olarak açıklandı [1](" + url + ") (PDF s. 5).", "PDF s. 5");
    expect(isResearchAnswerComplete(answer, true, [{
      url, source_type: "government_domain", extraction_status: "extracted",
      extracted_content: "[PDF SAYFA 5] [OCR Tesseract.js 7.0.0; confidence 92/100]\\nDestek oranı %50 olarak açıklanmıştır.",
      pdf_ocr_page_confidence: { "5": 92 },
    }])).toBe(false);
  });

  it("rejects a source-register URL that does not match the server source at the same index", () => {
    const wrongUrl = "https://www.example.gov.tr/other";
    const answer = makeReport("extracted", "Başvuru takvimi duyuruldu [1](" + wrongUrl + ") (Bölüm: Başvuru takvimi).", "Başvuru takvimi");
    expect(isResearchAnswerComplete(answer, true, [{
      url, source_type: "government_domain", extraction_status: "extracted",
      extracted_content: "Başvuru takvimi",
    }])).toBe(false);
  });
});


describe("official HTML recovery and date integrity", () => {
  it("extracts readable page text without scripts, styles, or navigation", () => {
    const html = "<html><head><style>.x{color:red}</style><script>alert(1)</script></head><body><nav>Menü</nav><main><h1>Resmî Duyuru</h1><p>" +
      "Yenilenebilir enerji yatırımları hakkında doğrulanabilir resmî bilgiler. ".repeat(5) +
      "</p></main></body></html>";
    const result = extractReadableOfficialHtml(html);
    expect(result).toContain("Resmî Duyuru");
    expect(result).not.toContain("alert(1)");
    expect(result).not.toContain("Menü");
  });

  it("does not fetch a non-government URL", async () => {
    const fetcher = vi.fn();
    const result = await fetchOfficialHtmlFallback("https://example.com/page", fetcher as unknown as typeof fetch);
    expect(result.error).toBe("non_official_or_unsafe_url");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("reads an official HTML page through the direct fallback", async () => {
    const html = "<main><h1>EPİAŞ Resmî Duyuru</h1><p>" +
      "Aralık 2026 dönemine ait yenilenebilir enerji fiyatları ve uygulama bilgileri. ".repeat(6) +
      "</p></main>";
    const fetcher = vi.fn(async () => new Response(html, {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
    }));
    const result = await fetchOfficialHtmlFallback("https://www.epias.com.tr/duyuru", fetcher as unknown as typeof fetch);
    expect(result.error).toBeNull();
    expect(result.content).toContain("EPİAŞ Resmî Duyuru");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("rejects the exact stale-year and unannounced-2026 wording seen in the live research test", () => {
    const observed = "Şu anki tarih itibarıyla (2024 yılı), 2026 yılına ait spesifik teşvik paketleri, bütçe kalemleri veya başvuru tarihleri henüz resmi olarak ilan edilmemiştir.";
    expect(containsHistoricalDateDeflection(observed, new Date("2026-12-30T01:00:00+03:00"))).toBe(true);
    const rejected = suppressFalseFutureDateReport(observed, new Date("2026-12-30T01:00:00+03:00"));
    expect(rejected).toContain("ARAŞTIRMA GÜVENİLİRLİK KONTROLÜNDE REDDEDİLDİ");
    expect(rejected).not.toContain("(2024 yılı)");
  });

  it("rejects broad false future-date claims while allowing genuine retrieval failures", () => {
    expect(containsHistoricalDateDeflection("Gerçek dünyada henüz 2026 yılına girilmedi.")).toBe(true);
    expect(containsHistoricalDateDeflection("Aralık 2026 tarihi henüz gelmediği için bu tarife yayımlanmış olamaz.")).toBe(true);
    expect(containsHistoricalDateDeflection("Aralık 2026 tarihli YEKDEM tarifesi henüz gerçekleşmemiş bir gelecek dönemdir.")).toBe(true);
    expect(containsHistoricalDateDeflection("Aralık 2026 dönemine ait resmi belge henüz oluşturulmamıştır; bu nedenle veri bulunmamaktadır.")).toBe(true);
    expect(containsHistoricalDateDeflection("YEKA GES ve RES 2026 sonuçları, tarih henüz gelmediği için yayımlanmamıştır.")).toBe(true);
    expect(containsHistoricalDateDeflection("Talebimdeki bazı unsurlar henüz gerçekleşmemiş gelecek tarihlere aittir.")).toBe(true);
    expect(containsHistoricalDateDeflection("Aralık 2026 belgesi sunucudan çekilemedi; erişim hatası oluştu.")).toBe(false);
    expect(isResearchAnswerComplete("Gerçek dünyada henüz 2026 yılına girilmedi.")).toBe(false);
  });

  it("suppresses a generated report that falsely labels an elapsed 2026 period as future", () => {
    const rejected = suppressFalseFutureDateReport(
      "Aralık 2026 tarifesi henüz gerçekleşmemiş bir gelecek dönemdir.",
      new Date("2026-12-29T09:00:00+03:00")
    );
    expect(rejected).toContain("ARAŞTIRMA GÜVENİLİRLİK KONTROLÜNDE REDDEDİLDİ");
    expect(rejected).toContain("2026-12-29");
    expect(rejected).not.toContain("henüz gerçekleşmemiş bir gelecek dönemdir");
    const retrievalFailure = "Aralık 2026 belgesi sunucudan çekilemedi; erişim hatası oluştu.";
    expect(suppressFalseFutureDateReport(retrievalFailure)).toBe(retrievalFailure);
  });
});


describe("evidence section line-ending normalization", () => {
  it("isolates a heading section when extracted text contains literal escaped line breaks", () => {
    const excerpt = extractEvidenceLocatorExcerpt(
      "## Destek oranı\\n\\nDestek oranı %40'tır.\\n\\n## Başka destek\\n\\nBaşka programın oranı %50'dir.",
      "Destek oranı",
    );
    expect(excerpt).not.toBeNull();
    expect(excerpt).toContain("%40");
    expect(excerpt).not.toContain("%50");
  });

  it("isolates a heading section when extracted text contains actual line breaks", () => {
    const excerpt = extractEvidenceLocatorExcerpt(
      "## Destek oranı\n\nDestek oranı %40'tır.\n\n## Başka destek\n\nBaşka programın oranı %50'dir.",
      "Destek oranı",
    );
    expect(excerpt).not.toBeNull();
    expect(excerpt).toContain("%40");
    expect(excerpt).not.toContain("%50");
  });
});


describe("year-specific YEKA GES evidence requirements", () => {
  it("searches the year-specific YEKA GES announcement and final results separately", () => {
    const query = "Türkiye'de 2026 yılında güneş enerjisi yatırımları için güncel devlet destekleri nelerdir? Resmî kaynakları, başvuru şartlarını ve tarihlerini belirt.";
    const planned = buildResearchSearchQueries(query, [], query, 16);
    expect(planned.some((item) => item.includes("site:enerji.gov.tr") && item.includes("Yarışmalarına İlişkin Duyuru") && item.includes("YEKA GES-2026"))).toBe(true);
    expect(planned.some((item) => item.includes("site:enerji.gov.tr") && item.includes("yarışma sonuçları"))).toBe(true);
    expect(planned.some((item) => item.includes("site:resmigazete.gov.tr") && item.includes("YEKA GES-2026 YARIŞMA İLANI"))).toBe(true);
  });

  it("requires extracted year-specific YEKA GES notice and result evidence for dated GES support questions", () => {
    const query = "Türkiye'de 2026 yılında güneş enerjisi yatırımları için güncel devlet destekleri nelerdir? Resmî kaynakları, başvuru şartlarını ve tarihlerini belirt.";
    expect(buildRequiredResearchSections(query)).toContain("YEKA GES 2026 duyurusu");
    expect(buildRequiredResearchSections(query)).toContain("YEKA GES 2026 sonuçları");
  });

  it("classifies YEKA announcement and final result records as different evidence stages", () => {
    expect(classifyResearchEvidence(
      "Duyuru - T.C. Enerji ve Tabii Kaynaklar Bakanlığı",
      "YEKA GES-2026 Yarışmalarına İlişkin Duyuru; başvurular 13/10/2026 tarihinde alınacaktır.",
      "https://enerji.gov.tr/duyuru-detay?id=30627"
    )).toBe("yeka_competition_schedule");
    expect(classifyResearchEvidence(
      "Ülkemize Toplamda 1,9 Milyar Dolarlık Yeni Yatırım Kazandıracağız",
      "YEKA GES-2026 yarışmaları yapıldı; 11 sahada kapasite tahsis edildi.",
      "https://www.enerji.gov.tr/haber-detay?id=31961"
    )).toBe("yeka_competition_results");
  });
});

describe("broad GES support research coverage", () => {
  it("plans separate official searches for investment incentives, rooftop rules, IPARD, YEKA and YEKDEM", () => {
    const query = "Türkiye'de 2026 yılında güneş enerjisi yatırımları için güncel devlet destekleri nelerdir? Resmî kaynakları, başvuru şartlarını ve tarihlerini belirt.";
    const planned = buildResearchSearchQueries(query, [], query, 16);
    expect(planned.some((item) => item.includes("yatirimadestek.gov.tr") && /yatırım teşvik/i.test(item))).toBe(true);
    expect(planned.some((item) => item.includes("sanayi.gov.tr") && /vergi destekleri/i.test(item))).toBe(true);
    expect(planned.some((item) => item.includes("epdk.gov.tr") && /çatı GES öz tüketim/i.test(item))).toBe(true);
    expect(planned.some((item) => item.includes("mevzuat.gov.tr") && /Lisanssız Elektrik Üretim Yönetmeliği/i.test(item))).toBe(true);
    expect(planned.some((item) => item.includes("tkdk.gov.tr") && /IPARD III 302-7/i.test(item))).toBe(true);
    expect(planned.some((item) => item.includes("enerji.gov.tr") && /YEKA GES/i.test(item))).toBe(true);
    expect(planned.some((item) => item.includes("epdk.gov.tr") && /YEKDEM güneş/i.test(item))).toBe(true);
    expect(planned).toContain(query);
  });
});
