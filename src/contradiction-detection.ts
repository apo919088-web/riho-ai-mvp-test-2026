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
/** Conservative pairwise conflict detection; mismatched scope is not compared. */
export function detectClaimContradictions(claims: NormalizedClaim[]): ClaimConflict[] {
  const conflicts: ClaimConflict[] = [];
  for (let i=0;i<claims.length;i++) for (let j=i+1;j<claims.length;j++) {
    const a=claims[i], b=claims[j];
    if (norm(a.entity)!==norm(b.entity) || norm(a.predicate)!==norm(b.predicate) ||
        norm(a.period)!==norm(b.period) || norm(a.geography)!==norm(b.geography) || norm(a.unit)!==norm(b.unit)) continue;
    if (a.polarity !== "neutral" && b.polarity !== "neutral" && a.polarity !== b.polarity) conflicts.push({leftClaimId:a.id,rightClaimId:b.id,kind:"opposite_polarity",passageIds:[a.passageId,b.passageId]});
    else if (a.value !== null && a.value !== undefined && b.value !== null && b.value !== undefined && (() => {
      const numeric = (value: string | number) => typeof value === "number" ? value :
        /^-?\d+(?:[.,]\d+)?$/u.test(value.trim()) ? Number(value.replace(",", ".")) : null;
      const av = numeric(a.value), bv = numeric(b.value);
      return av !== null && bv !== null ? av !== bv : norm(String(a.value)) !== norm(String(b.value));
    })()) {
      conflicts.push({leftClaimId:a.id,rightClaimId:b.id,kind:"different_value",passageIds:[a.passageId,b.passageId]});
    }
  }
  return conflicts;
}
