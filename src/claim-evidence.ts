/**
 * Conservative lexical evidence anchor. This is deliberately not semantic
 * entailment: it only rejects a citation when the cited passage shares no
 * meaningful topic terms with the claim. A positive result is not proof.
 */
const CLAIM_STOP_WORDS = new Set([
  "olarak","olan","icin","gibi","daha","kadar","gore","ilgili","birlikte","ancak",
  "veya","ile","icin","olan","the","and","for","from","that","this","with","are",
  "was","were","has","have","had","into","about","than","then","also","only",
  "their","there","these","those","which","when","where","what","who","will",
]);

function claimTokens(value: string): string[] {
  return value.toLocaleLowerCase("tr-TR")
    .normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/ı/g, "i")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length >= 5 && !CLAIM_STOP_WORDS.has(token));
}

/**
 * Returns true only when at least one substantive claim term is present in
 * the exact cited excerpt. Prefix matching tolerates common Turkish suffixes.
 * Numeric/date anchors are checked separately by hasUnsupportedNumericEvidenceAnchor.
 */
export function hasLexicalEvidenceAnchor(claim: string, excerpt: string): boolean {
  const claimTerms = [...new Set(claimTokens(claim))];
  const evidenceTerms = claimTokens(excerpt);
  if (claimTerms.length === 0) return false;
  return claimTerms.some((term) => evidenceTerms.some((candidate) =>
    candidate === term ||
    (term.length >= 7 && candidate.length >= 7 &&
      (candidate.startsWith(term.slice(0, 7)) || term.startsWith(candidate.slice(0, 7))))
  ));
}
