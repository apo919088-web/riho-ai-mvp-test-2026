import { describe, expect, it } from "vitest";
import { RIHO_OCR_FIXTURE_BASE64 } from "./ocr-fixture";

describe("synthetic raster-only OCR fixture", () => {
  it("is a valid one-page PDF image without an embedded text layer", () => {
    const pdf = Buffer.from(RIHO_OCR_FIXTURE_BASE64, "base64");
    expect(pdf.subarray(0, 8).toString("ascii")).toBe("%PDF-1.4");
    expect(pdf.toString("latin1")).toContain("/Subtype /Image");
    expect(pdf.toString("latin1")).not.toContain("RIHO");
    expect(pdf.byteLength).toBeGreaterThan(1000);
    expect(pdf.byteLength).toBeLessThan(10_000);
  });
});
