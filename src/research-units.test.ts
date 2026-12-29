import { describe, expect, it } from "vitest";
import { hasYekdemPriceUnitMismatch } from "./research-units";

describe("YEKDEM tariff unit integrity", () => {
  it.each(["185,52", "252,02", "236,27", "302,78"])(
    "rejects %s TL/kWh when the published figure is in kuruş/kWh",
    (figure) => {
      expect(hasYekdemPriceUnitMismatch("YEKDEM üretici alım fiyatı: " + figure + " TL/kWh")).toBe(true);
    },
  );

  it("catches a wrong unit when the YEKDEM heading is on the preceding line", () => {
    const report = [
      "## 4. YEKDEM 2027 Nihai Liste ve Fiyat Birimleri",
      "Örnek (GES): 185,52 TL/kWh ≈ 4,95 USD-cent/kWh",
    ].join("\n");
    expect(hasYekdemPriceUnitMismatch(report)).toBe(true);
  });

  it("accepts the same figure when its unit is correctly stated as kuruş/kWh", () => {
    expect(hasYekdemPriceUnitMismatch("YEKDEM güneş fiyatı 185,52 kuruş/kWh")).toBe(false);
  });

  it("accepts a correctly converted TL/kWh value", () => {
    expect(hasYekdemPriceUnitMismatch("YEKDEM güneş fiyatı 1,8552 TL/kWh")).toBe(false);
  });

  it("does not flag unrelated prices outside a YEKDEM section", () => {
    const report = [
      "## YEKA yatırım koşulları",
      "Katkı bedeli 185,52 TL/kWh değildir",
    ].join("\n");
    expect(hasYekdemPriceUnitMismatch(report)).toBe(false);
  });
});


describe("complete EPİAŞ monthly tariff coverage", () => {
  const source = {
    url: "https://www.epias.com.tr/duyurular/yekdem-ureticifiyat",
    title: "EPİAŞ YEKDEM üretici fiyatları",
    extraction_status: "extracted",
    extracted_content: "Aralık 2026 fiyat tablosu: Rezervuarlı hidroelektrik, Nehir tipi hidroelektrik, Karasal rüzgâr, Deniz üstü rüzgâr, Çöp gazı, Biyometanizasyon, Termal bertaraf, Güneş, bütünleşik depolamalı rüzgâr ve güneş, pompaj depolamalı hidroelektrik, dalga ve akıntı.",
  };

  it("rejects a report that omits categories present in the extracted tariff table", async () => {
    const { hasIncompleteYekdemTariffCoverage } = await import("./research-units");
    expect(hasIncompleteYekdemTariffCoverage("## YEKDEM Aralık 2026 fiyatları\\nGüneş, rüzgâr, hidroelektrik ve biyometanizasyon fiyatları.", [source])).toBe(true);
  });

  it("accepts a report that covers every category present in the extracted tariff table", async () => {
    const { hasIncompleteYekdemTariffCoverage } = await import("./research-units");
    const complete = "Rezervuarlı hidroelektrik, nehir tipi hidroelektrik, karasal rüzgâr, deniz üstü rüzgâr, çöp gazı, biyometanizasyon, termal bertaraf, güneş, bütünleşik depolamalı rüzgâr ve güneş, pompaj depolamalı hidroelektrik, dalga ve akıntı, jeotermal.";
    expect(hasIncompleteYekdemTariffCoverage(complete, [source])).toBe(false);
  });

  it("rejects an invented geothermal tariff category absent from the extracted EPİAŞ table", async () => {
    const { hasIncompleteYekdemTariffCoverage } = await import("./research-units");
    expect(hasIncompleteYekdemTariffCoverage(
      "Aralık 2026 tablosunda jeotermal enerji için 566,08 kuruş/kWh uygulanır.",
      [source],
    )).toBe(true);
  });

  it("does not treat an unread EPİAŞ page as extracted tariff evidence", async () => {
    const { hasIncompleteYekdemTariffCoverage } = await import("./research-units");
    expect(hasIncompleteYekdemTariffCoverage("YEKDEM fiyatları.", [{ ...source, extraction_status: "failed" }])).toBe(false);
  });
});


describe("December 2026 YEKDEM kuruş/TL conversion guard", () => {
  it.each(["403,58", "378,35", "297,02", "484,85", "378,02", "350,33", "566,08"])(
    "rejects the December 2026 kuruş figure %s when mislabeled TL/kWh",
    (figure) => {
      expect(hasYekdemPriceUnitMismatch("## YEKDEM Aralık 2026 fiyatları\\n" + figure + " TL/kWh")).toBe(true);
    },
  );
});
