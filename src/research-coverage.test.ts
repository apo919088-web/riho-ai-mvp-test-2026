import { describe, expect, it } from "vitest";
import { buildResearchDomainHints, buildResearchSearchQueries } from "./index";

describe("research search coverage planning", () => {
  it("keeps every requested technology, support, application, law, and the original topic", () => {
    const query = "Türkiye'de yenilenebilir enerji sektöründe GES, RES, HES ve biyokütle için 2026 destek, başvuru şartları ve güncel mevzuatı araştır.";
    const anchor = query.slice(0, 1_200);
    const planned = buildResearchSearchQueries(query, ["planner query one", "planner query two"], anchor, 8);

    expect(planned).toHaveLength(8);
    expect(planned).toContain(anchor);
    expect(planned.some((item) => item.includes("güneş enerjisi GES"))).toBe(true);
    expect(planned.some((item) => item.includes("rüzgâr enerjisi RES"))).toBe(true);
    expect(planned.some((item) => item.includes("hidroelektrik enerji HES"))).toBe(true);
    expect(planned.some((item) => item.includes("biyokütle biyogaz"))).toBe(true);
    expect(planned.some((item) => item.includes("yatırım teşvikleri destek programları"))).toBe(true);
    expect(planned.some((item) => item.includes("gerekli belgeler"))).toBe(true);
    expect(planned.some((item) => item.includes("yürürlükte mevzuat"))).toBe(true);
    expect(planned).not.toContain("planner query one");
  });

  it("uses planner suggestions only in slots left after mandatory coverage", () => {
    const query = "Türkiye yenilenebilir enerji genel görünümü";
    const planned = buildResearchSearchQueries(query, ["planner one", "planner two", "planner three", "planner four"], query, 8);

    expect(planned).toContain(query);
    expect(planned).toContain("planner one");
    expect(planned).toContain("planner two");
    expect(planned).toContain("planner three");
    expect(planned).not.toContain("planner four");
    expect(planned.length).toBeLessThanOrEqual(8);
  });

  it("keeps the user's topic even when the requested query limit is tight", () => {
    const query = "Türkiye yenilenebilir enerji GES, RES, HES ve biyokütle destek başvuru mevzuat";
    const planned = buildResearchSearchQueries(query, ["planner one"], query, 3);

    expect(planned).toHaveLength(3);
    expect(planned).toContain(query);
  });

  it("does not add unrequested technology searches when a technology is named", () => {
    const planned = buildResearchSearchQueries("Türkiye yenilenebilir enerji GES", []);

    expect(planned.some((item) => item.includes("güneş enerjisi GES"))).toBe(true);
    expect(planned.some((item) => item.includes("rüzgâr enerjisi RES"))).toBe(false);
    expect(planned.some((item) => item.includes("hidroelektrik enerji HES"))).toBe(false);
    expect(planned.some((item) => item.includes("biyokütle biyogaz"))).toBe(false);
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

  it("adds relevant agriculture and innovation authorities for biomass searches", () => {
    const domains = buildResearchDomainHints("Türkiye biyokütle biyogaz yatırım desteği başvuru");
    expect(domains).toContain("tarimorman.gov.tr");
    expect(domains).toContain("tkdk.gov.tr");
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
  it("creates a dedicated current-source search for explicitly requested YEKDEM and YEKA", () => {
    const query = "Türkiye GES RES HES biyokütle YEKDEM YEKA 2026 destek başvuru mevzuat";
    const planned = buildResearchSearchQueries(query, [], query, 9);
    expect(planned).toHaveLength(9);
    expect(planned.some((item) => item.includes("YEKDEM 2026"))).toBe(true);
    expect(planned.some((item) => item.includes("YEKA 2026"))).toBe(true);
    expect(planned).toContain(query);
  });
});
