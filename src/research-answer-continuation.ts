/** Bounded continuation helpers for research answers cut off by generation limits. */
export function shouldContinueResearchAnswer(
  finishReason: unknown,
  diagnostics: string[],
  attempt: number,
  maxAttempts = 2,
): boolean {
  if (attempt >= maxAttempts) return false;
  const reason = typeof finishReason === "string" ? finishReason.toLowerCase() : "";
  if (reason === "length" || reason === "max_tokens" || reason === "token_limit") return true;
  return diagnostics.some((item) =>
    item === "missing_terminal_punctuation" || item === "unfinished_ending"
  );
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
