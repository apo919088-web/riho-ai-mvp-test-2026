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
  | "extracted_partial"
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
    if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) return null;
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
  // EPUB is not parsed by the current HTML/PDF readers. Fail closed instead
  // of sending an archive URL through generic HTML extraction and implying it
  // was read as a document.
  const isEpub = /\.epub(?:$|[?#])/i.test(url) || /\bepub\b/i.test(title);
  if (isEpub) return "blocked_unsupported";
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


export interface MutableResearchSource extends ExtractableSource {
  extracted_content: string | null;
  extraction_error: string | null;
}

/**
 * Execute the real Tavily extraction request for every selected eligible HTML
 * source. Per-URL failures are represented independently even when HTTP 200
 * is returned for the batch.
 */
export async function extractSelectedResearchSources<T extends MutableResearchSource>(
  sources: T[],
  query: string,
  apiKey: string,
  fetcher: typeof fetch = fetch,
  limit = 20,
): Promise<{ targets: T[] }> {
  const targets = selectResearchExtractionTargets(sources, limit);
  const targetUrls = new Set(targets.map((source) => source.url));
  for (const source of sources) {
    if (source.extraction_status === "pending" && !targetUrls.has(source.url)) {
      source.extraction_status = "not_attempted";
      source.extraction_error = "per_run_extraction_limit";
    }
  }
  if (!targets.length) return { targets };

  try {
    const response = await fetcher("https://api.tavily.com/extract", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        authorization: "Bearer " + apiKey,
      },
      body: JSON.stringify({
        urls: targets.map((source) => source.url),
        extract_depth: "basic",
        format: "markdown",
        include_published_date: true,
        query: query.slice(0, 500),
        chunks_per_source: 5,
        timeout: 20,
      }),
      signal: AbortSignal.timeout(25_000),
    });

    if (!response.ok) {
      for (const source of targets) {
        source.extraction_status = "attempted_failed";
        source.extraction_error = "tavily_extract_http_" + response.status;
      }
      return { targets };
    }

    const payload = await response.json() as {
      results?: Array<{ url?: string; raw_content?: string }>;
      failed_results?: Array<{ url?: string; error?: string }>;
    };
    const results = Array.isArray(payload.results) ? payload.results : [];
    const failures = Array.isArray(payload.failed_results) ? payload.failed_results : [];

    for (const source of targets) {
      const extracted = results.find((item) =>
        typeof item.url === "string" && researchSourceUrlsMatch(item.url, source.url)
      );
      if (typeof extracted?.raw_content === "string" && extracted.raw_content.trim()) {
        source.extracted_content = extracted.raw_content.trim().slice(0, 6_000);
        source.extraction_status = "extracted";
        source.extraction_error = null;
      } else {
        const failed = failures.find((item) =>
          typeof item.url === "string" && researchSourceUrlsMatch(item.url, source.url)
        );
        source.extraction_status = "attempted_failed";
        source.extraction_error = failed ? "tavily_failed_result" : "tavily_returned_no_readable_content";
      }
    }
  } catch (error) {
    for (const source of targets) {
      source.extraction_status = "attempted_failed";
      source.extraction_error = error instanceof Error && error.name === "TimeoutError"
        ? "tavily_extract_timeout"
        : "tavily_extract_network_error";
    }
  }

  return { targets };
}
