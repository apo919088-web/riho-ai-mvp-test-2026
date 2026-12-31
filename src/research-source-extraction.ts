/**
 * Safe source-selection and URL matching for RIHO's Tavily extraction stage.
 * Search results are untrusted input. Only public HTTPS hostnames are sent
 * to the extraction provider; PDF documents stay on the page-aware reader path.
 */
export type SourceExtractionState =
  | "pending"
  | "not_attempted"
  | "attempted_failed"
  | "extracted"
  | "blocked_unsupported"
  | "pdf_page_reader_required";

export interface ExtractableSource {
  url: string;
  title?: string;
  extraction_status: SourceExtractionState | string;
}

function isIpLiteral(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, "");
  return host.includes(":") || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host);
}

/** Canonicalize only URL presentation details; preserve meaningful query values. */
export function canonicalizeResearchSourceUrl(rawUrl: string): string | null {
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    url.hash = "";
    url.searchParams.sort();
    return url.toString();
  } catch {
    return null;
  }
}

/** Reject local, private-address-literal and non-web targets before provider extraction. */
export function isSafeResearchExtractionUrl(rawUrl: string): boolean {
  const canonical = canonicalizeResearchSourceUrl(rawUrl);
  if (!canonical) return false;
  const host = new URL(canonical).hostname.toLowerCase();
  if (!host.includes(".") || isIpLiteral(host)) return false;
  if (/(^|\.)(localhost|local|internal|test|onion)$/.test(host)) return false;
  if (host === "metadata.google.internal") return false;
  return true;
}

export function initialSourceExtractionState(
  url: string,
  title = "",
): SourceExtractionState {
  const canonical = canonicalizeResearchSourceUrl(url);
  if (!canonical) return "blocked_unsupported";
  const host = new URL(canonical).hostname.toLowerCase();
  const isPdf = /\.pdf(?:$|[?#])/i.test(url) || /\bpdf\b/i.test(title);
  if (isPdf) {
    const officialPdfHost = host === "resmigazete.gov.tr" ||
      host.endsWith(".resmigazete.gov.tr") || host.endsWith(".gov.tr");
    return officialPdfHost ? "pdf_page_reader_required" : "blocked_unsupported";
  }
  return isSafeResearchExtractionUrl(canonical) ? "pending" : "blocked_unsupported";
}

/** Select every eligible selected source, regardless of official/secondary type. */
export function selectResearchExtractionTargets<T extends ExtractableSource>(
  sources: T[],
  limit = 16,
): T[] {
  return sources
    .filter((source) => source.extraction_status === "pending" && isSafeResearchExtractionUrl(source.url))
    .slice(0, Math.max(0, limit));
}

export function researchSourceUrlsMatch(left: string, right: string): boolean {
  const a = canonicalizeResearchSourceUrl(left);
  const b = canonicalizeResearchSourceUrl(right);
  return Boolean(a && b && a === b);
}
