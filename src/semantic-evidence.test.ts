import { describe, expect, it } from "vitest";
import { parseSemanticEvidenceAssessment, semanticEvidencePasses } from "./semantic-evidence";

const valid = JSON.stringify({ claimId:"c1", verdict:"supported", passageIds:["p1"], rationale:"The passage states the same condition and period.", confidence:0.91 });
describe("semantic evidence assessment", () => {
  it("accepts a valid supported assessment referencing only supplied passages", () => {
    const parsed = parseSemanticEvidenceAssessment(valid,"c1",["p1"]);
    expect(semanticEvidencePasses(parsed)).toBe(true);
  });
  it("fails closed for malformed JSON, wrong claim, and invented passage IDs", () => {
    expect(parseSemanticEvidenceAssessment("{","c1",["p1"])).toBeNull();
    expect(parseSemanticEvidenceAssessment(valid,"c2",["p1"])).toBeNull();
    expect(parseSemanticEvidenceAssessment(valid,"c1",["p2"])).toBeNull();
  });
  it("never treats insufficient, ambiguous, contradicted, or low confidence as proof", () => {
    for (const verdict of ["insufficient","ambiguous","contradicted"]) {
      const raw = JSON.stringify({ claimId:"c1", verdict, passageIds:["p1"], rationale:"Evidence does not establish this.", confidence:0.99 });
      expect(semanticEvidencePasses(parseSemanticEvidenceAssessment(raw,"c1",["p1"]))).toBe(false);
    }
    const low = JSON.stringify({ claimId:"c1", verdict:"supported", passageIds:["p1"], rationale:"The passage appears to support this.", confidence:0.4 });
    expect(semanticEvidencePasses(parseSemanticEvidenceAssessment(low,"c1",["p1"]))).toBe(false);
  });
  it("rejects duplicate or empty passage references", () => {
    const raw = JSON.stringify({ claimId:"c1", verdict:"supported", passageIds:["p1","p1"], rationale:"A sufficiently long explanation.", confidence:0.9 });
    expect(parseSemanticEvidenceAssessment(raw,"c1",["p1"])).toBeNull();
  });
});
