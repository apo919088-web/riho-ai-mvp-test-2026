export type NormalizedClaim = {
  id: string;
  entity: string;
  predicate: string;
  period: string;
  geography: string;
  unit: string;
  value?: string | number | null;
  polarity: "positive" | "negative" | "neutral";
  passageId: string;
};
export type ClaimConflict = { leftClaimId: string; rightClaimId: string; kind: "opposite_polarity" | "different_value" | "source_disagreement"; passageIds: [string,string] };
const norm = (s: string) => s.toLocaleLowerCase("tr-TR").normalize("NFD").replace(/\p{Diacritic}/gu,"").replace(/ı/g,"i").replace(/\s+/gu," ").trim();

function numericValue(value: string | number): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const cleaned = value.trim().replace(/%$/u, "").replace(/,/gu, ".");
  return /^-?\d+(?:\.\d+)?$/u.test(cleaned) ? Number(cleaned) : null;
}
function unitInfo(raw: string): { family: string; factor: number } {
  const value = norm(raw).replace(/\s+/gu, "");
  const factors: Record<string, number> = { w: 1, kw: 1_000, mw: 1_000_000, gw: 1_000_000_000 };
  if (value in factors) return { family: "power", factor: factors[value] };
  return { family: value, factor: 1 };
}
function comparableValues(a: NormalizedClaim, b: NormalizedClaim): { comparable: boolean; different: boolean } {
  const av = a.value, bv = b.value;
  if (av === null || av === undefined || bv === null || bv === undefined) return { comparable: false, different: false };
  const ua = unitInfo(a.unit), ub = unitInfo(b.unit);
  if (ua.family !== ub.family) return { comparable: false, different: false };
  const na = numericValue(av), nb = numericValue(bv);
  if (na !== null && nb !== null) return { comparable: true, different: na * ua.factor !== nb * ub.factor };
  if (norm(a.unit) !== norm(b.unit)) return { comparable: false, different: false };
  return { comparable: true, different: norm(String(av)) !== norm(String(bv)) };
}

/** Compare only claims with matching scope; compatible power units are normalized before comparison. */
export function detectClaimContradictions(claims: NormalizedClaim[]): ClaimConflict[] {
  const conflicts: ClaimConflict[] = [];
  for (let i=0;i<claims.length;i++) for (let j=i+1;j<claims.length;j++) {
    const a=claims[i], b=claims[j];
    if (norm(a.entity)!==norm(b.entity) || norm(a.predicate)!==norm(b.predicate) ||
        norm(a.period)!==norm(b.period) || norm(a.geography)!==norm(b.geography)) continue;
    if (a.polarity !== "neutral" && b.polarity !== "neutral" && a.polarity !== b.polarity) {
      conflicts.push({leftClaimId:a.id,rightClaimId:b.id,kind:"opposite_polarity",passageIds:[a.passageId,b.passageId]});
      continue;
    }
    const comparison = comparableValues(a,b);
    if (comparison.comparable && comparison.different) {
      conflicts.push({leftClaimId:a.id,rightClaimId:b.id,kind:"different_value",passageIds:[a.passageId,b.passageId]});
    }
  }
  return conflicts;
}
