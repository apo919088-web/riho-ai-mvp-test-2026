import { describe, expect, it } from "vitest";
import { repairCitationLocators, extractEvidenceLocatorExcerpt } from "./index";
const url="https://example.gov.tr/fotosentez";
const sources=[{
  url, extraction_status:"extracted",
  extracted_content:"# Kloroplastlar\n\nFotosentez bitki hücrelerindeki kloroplastlarda gerçekleşir ve klorofil ışığı soğurur.\n\n# Işık tepkimeleri\n\nIşık enerjisi kimyasal enerjiye dönüştürülür.",
}];
describe("citation locator repair",()=>{
 it("replaces an invalid model title locator with an exact relevant source line",()=>{
  const answer="Fotosentez kloroplastlarda gerçekleşir [1]("+url+") (Fotosentez Nedir? Kaynak Başlığı).";
  const repaired=repairCitationLocators(answer,sources);
  expect(repaired).toContain("(Fotosentez bitki hücrelerindeki kloroplastlarda gerçekleşir ve klorofil ışığı soğurur.)");
  expect(repaired).not.toContain("Fotosentez Nedir? Kaynak Başlığı");
  expect(extractEvidenceLocatorExcerpt(sources[0].extracted_content,"Kloroplastlar")).toContain("Fotosentez bitki hücrelerindeki kloroplastlarda gerçekleşir");
 });
 it("leaves a valid source locator unchanged",()=>{
  const answer="Fotosentez kloroplastlarda gerçekleşir [1]("+url+") (Kloroplastlar).";
  expect(repairCitationLocators(answer,sources)).toBe(answer);
 });
 it("does not invent a locator when the source has no overlapping evidence line",()=>{
  const answer="Kuantum bilgisayarları asal sayıları hesaplar [1]("+url+") (Bilinmeyen Başlık).";
  expect(repairCitationLocators(answer,sources)).toBe(answer);
 });
});
