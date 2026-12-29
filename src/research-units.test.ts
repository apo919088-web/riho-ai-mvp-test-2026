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
    ].join("\\n");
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
    ].join("\\n");
    expect(hasYekdemPriceUnitMismatch(report)).toBe(false);
  });
});
