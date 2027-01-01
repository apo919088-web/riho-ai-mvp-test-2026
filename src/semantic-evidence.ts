export type SemanticEvidenceVerdict = "supported" | "contradicted" | "insufficient" | "ambiguous";
export interface SemanticEvidenceAssessment {
  claimId: string;
  verdict: SemanticEvidenceVerdict;
  passageIds: string[];
  rationale: string;
  confidence: number;
}
const verdicts = new Set<SemanticEvidenceVerdict>(["supported","contradicted","insufficient","ambiguous"]);

/** Parse model output as untrusted data. Invalid or incomplete output fails closed. */
export function parseSemanticEvidenceAssessment(raw: string, expectedClaimId: string, allowedPassageIds: string[]): SemanticEvidenceAssessment | null {
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return null; }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const item = value as Record<string, unknown>;
  if (item.claimId !== expectedClaimId || typeof item.verdict !== "string" || !verdicts.has(item.verdict as SemanticEvidenceVerdict) ||
      !Array.isArray(item.passageIds) || typeof item.rationale !== "string" ||
      item.rationale.trim().length < 8 || item.rationale.length > 1200 ||
      typeof item.confidence !== "number" || !Number.isFinite(item.confidence) ||
      item.confidence < 0 || item.confidence > 1) return null;
  const passageIds = item.passageIds.filter((id): id is string => typeof id === "string");
  if (!passageIds.length || passageIds.length !== item.passageIds.length ||
      passageIds.some((id) => !allowedPassageIds.includes(id)) ||
      new Set(passageIds).size !== passageIds.length) return null;
  return { claimId: expectedClaimId, verdict: item.verdict as SemanticEvidenceVerdict, passageIds, rationale: item.rationale.trim(), confidence: item.confidence };
}

/** Only an explicit, schema-valid supported verdict may pass this gate. */
export function semanticEvidencePasses(assessment: SemanticEvidenceAssessment | null, minimumConfidence = 0.8): boolean {
  return Boolean(assessment && assessment.verdict === "supported" && assessment.confidence >= minimumConfidence);
}
