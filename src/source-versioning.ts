export type SourceVersionState = "first_seen" | "unchanged" | "changed";
export function compareSourceVersion(previousHash: string | null, currentHash: string): SourceVersionState {
  if (!/^[a-f0-9]{64}$/iu.test(currentHash)) throw new Error("INVALID_CONTENT_HASH");
  if (previousHash === null) return "first_seen";
  if (!/^[a-f0-9]{64}$/iu.test(previousHash)) throw new Error("INVALID_PREVIOUS_HASH");
  return previousHash.toLowerCase() === currentHash.toLowerCase() ? "unchanged" : "changed";
}
