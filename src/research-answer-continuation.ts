/** Bounded continuation helpers for research answers cut off by generation limits. */
const STRUCTURAL_COMPLETION_DIAGNOSTICS = new Set([
  "missing_terminal_punctuation",
  "unfinished_ending",
  "missing_limits_section",
  "missing_source_register_heading",
  "missing_evidence_status_table",
  "empty_source_register",
  "required_section_missing",
]);

export function shouldContinueResearchAnswer(
  finishReason: unknown,
  diagnostics: string[],
  attempt: number,
  maxAttempts = 2,
): boolean {
  if (attempt >= maxAttempts) return false;
  const reason = typeof finishReason === "string" ? finishReason.toLowerCase() : "";
  if (reason === "length" || reason === "max_tokens" || reason === "token_limit") return true;
  // A model may stop normally after producing a syntactically valid paragraph
  // while omitting mandatory report sections. Treat those deterministic
  // structural failures like truncation and request the missing continuation.
  return diagnostics.some((item) => STRUCTURAL_COMPLETION_DIAGNOSTICS.has(item));
}

/** Append only a continuation; tolerate providers that return the whole answer again. */
export function appendResearchContinuation(existing: string, continuation: string): string {
  const current = existing.trimEnd();
  const next = continuation.trim();
  if (!next) return current;
  if (next.startsWith(current)) return next;
  if (current.endsWith(next)) return current;
  return current ? current + "\n\n" + next : next;
}
