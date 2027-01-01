const required = ["GITHUB_TOKEN", "GITHUB_REPOSITORY", "GITHUB_PR_NUMBER", "PREVIEW_COMMIT"];
for (const key of required) {
  if (!process.env[key]) throw new Error("Missing required environment variable: " + key);
}

const { GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_PR_NUMBER, PREVIEW_COMMIT } = process.env;
const shortSha = PREVIEW_COMMIT.slice(0, 7);
const commentsUrl = `https://api.github.com/repos/${GITHUB_REPOSITORY}/issues/${GITHUB_PR_NUMBER}/comments?per_page=100`;

async function findPreviewUrl() {
  for (let attempt = 1; attempt <= 60; attempt += 1) {
    const response = await fetch(commentsUrl, {
      headers: {
        accept: "application/vnd.github+json",
        authorization: "Bearer " + GITHUB_TOKEN,
        "x-github-api-version": "2022-11-28",
      },
    });
    if (!response.ok) {
      throw new Error("GitHub PR comment lookup failed: HTTP " + response.status);
    }
    const comments = await response.json();
    const botComments = comments.filter((comment) =>
      typeof comment.body === "string" &&
      comment.body.includes("[cloudflare-bot-data]") &&
      comment.body.includes("<td>" + shortSha + "</td>")
    );
    for (const comment of botComments.reverse()) {
      const match = comment.body.match(/https:\/\/[a-z0-9-]+-riho-ai-mvp-test-2026\.apo919088\.workers\.dev/);
      if (match && comment.body.includes(">Preview</a>")) return match[0];
    }
    console.log("Waiting for Cloudflare Preview for " + shortSha + " (" + attempt + "/60)");
    await new Promise((resolve) => setTimeout(resolve, 10_000));
  }
  throw new Error("Cloudflare did not publish a Preview URL for commit " + shortSha + " within 10 minutes");
}

function publisherKey(rawUrl) {
  const host = new URL(rawUrl).hostname.toLowerCase().replace(/^www\./u, "");
  const labels = host.split(".").filter(Boolean);
  if (labels.length < 2) return host;
  const compoundSuffixes = new Set([
    "com.tr", "gov.tr", "org.tr", "net.tr", "edu.tr",
    "co.uk", "com.au", "co.nz", "com.br", "co.jp", "co.in", "com.mx",
  ]);
  const suffix = labels.slice(-2).join(".");
  return labels.slice(-(compoundSuffixes.has(suffix) ? 3 : 2)).join(".");
}

const previewUrl = await findPreviewUrl();
console.log("Preview commit: " + shortSha);
console.log("Preview URL: " + previewUrl);

const query = "Fotosentez: yeşil bitkiler güneş ışığını kullanarak su ve karbondioksitten nasıl şeker üretir ve oksijen açığa çıkarır?";
const payload = {
  query,
  messages: [{
    role: "user",
    content: query + " Lütfen yalnızca getirilen kaynaklara dayan; hangi sayfaların tam metninin okunduğunu ve hangi noktaların doğrulanamadığını açıkça belirt.",
  }],
  assistant_mode: "personal",
  response_style: "balanced",
  preferred_language: "tr",
};

const response = await fetch(previewUrl + "/api/research", {
  method: "POST",
  headers: { "content-type": "application/json", accept: "application/json", "x-riho-preview-debug": "enabled" },
  body: JSON.stringify(payload),
  signal: AbortSignal.timeout(240_000),
});
const raw = await response.text();
if (!response.ok) {
  throw new Error("Live Preview research request failed: HTTP " + response.status + "; body=" + raw.slice(0, 1200));
}

let result;
try {
  result = JSON.parse(raw);
} catch {
  throw new Error("Preview returned non-JSON research output: " + raw.slice(0, 500));
}

const sources = Array.isArray(result.sources) ? result.sources : [];
const extracted = sources.filter((source) =>
  source.extraction_status === "extracted" &&
  typeof source.extracted_content === "string" &&
  source.extracted_content.trim().length >= 250
);
const extractedSecondary = extracted.filter((source) => source.source_type === "secondary");
const verifiedPdfSources = sources.filter((source) =>
  source.extraction_status === "extracted" &&
  (/\\.pdf(?:$|[;?#])/iu.test(String(source.url || "")) || /pdf/iu.test(String(source.title || "")))
);
const socialDomains = [
  "facebook.com", "instagram.com", "linkedin.com", "tiktok.com", "x.com",
  "twitter.com", "youtube.com", "youtu.be", "threads.net", "pinterest.com", "snapchat.com",
];
const socialSources = sources.filter((source) => {
  try {
    const host = new URL(source.url).hostname.toLowerCase();
    return socialDomains.some((domain) => host === domain || host.endsWith("." + domain));
  } catch { return false; }
});
const publishers = new Set(extracted.map((source) => publisherKey(source.url)));
const quality = result.research_quality || {};
const summary = {
  http_status: response.status,
  research_status: result.research_status,
  completion_status: result.completion_status,
  completion_message: result.message,
  completion_diagnostics: result.completion_diagnostics || [],
  answer_chars: typeof result.response === "string" ? result.response.length : 0,
  answer_preview: typeof result.response === "string" ? result.response.slice(0, 9000) : null,
  answer_has_evidence_status_table: typeof result.response === "string" && result.response.includes("Konu/Alan") && result.response.includes("Kanıt durumu"),
  answer_has_register_metadata: typeof result.response === "string" && result.response.toLocaleLowerCase("tr-TR").includes("okuma durumu:") && result.response.toLocaleLowerCase("tr-TR").includes("incelenen bölüm/sayfa:"),
  answer_tail: typeof result.response === "string" ? result.response.slice(-3500) : null,
  answer_has_limits_section: typeof result.response === "string" && /doğrulanamayanlar ve araştırma sınırları/i.test(result.response),
  answer_has_source_register: typeof result.response === "string" && /kaynak kaydı/i.test(result.response),
  search_queries: Array.isArray(result.search_coverage) ? result.search_coverage.length : 0,
  selected_sources: sources.length,
  extracted_full_text_sources: extracted.length,
  extracted_secondary_sources: extractedSecondary.length,
  server_verified_pdf_sources: verifiedPdfSources.length,
  social_platform_sources: socialSources.length,
  distinct_publishers_with_full_text: publishers.size,
  research_quality: {
    required: quality.required,
    verified: quality.verified,
    complete: quality.complete,
  },
  extraction: result.source_extraction || null,
  publisher_independence: result.publisher_independence || null,
  semantic_evidence_review: result.semantic_evidence_review || null,
  source_outcomes: sources.map((source) => ({
    url: source.url,
    host: (() => { try { return new URL(source.url).hostname; } catch { return "invalid-url"; } })(),
    title: source.title,
    source_type: source.source_type,
    extraction_status: source.extraction_status,
    extracted_chars: typeof source.extracted_content === "string" ? source.extracted_content.length : 0,
    source_version_status: source.source_version_status,
    freshness_status: source.freshness_status,
    source_competence: source.source_competence,
    ocr_page_confidence: source.pdf_ocr_page_confidence || {},
    ocr_pages_attempted: source.pdf_ocr_pages_attempted || 0,
    ocr_pages_succeeded: source.pdf_ocr_pages_succeeded || 0,
    ocr_pages_low_confidence: source.pdf_ocr_pages_low_confidence || 0,
  })),
};
console.log(JSON.stringify(summary, null, 2));

if (!sources.length) throw new Error("Live research returned no sources");
const unsafeSources = sources.filter((source) => {
  try {
    const url = new URL(source.url);
    const host = url.hostname.toLowerCase();
    const ipLiteral = host.includes(":") || /^\d{1,3}(?:\.\d{1,3}){3}$/u.test(host);
    return url.protocol !== "https:" || Boolean(url.username || url.password || url.port) ||
      !host.includes(".") || ipLiteral || /(^|\.)(localhost|local|internal|test|onion)$/u.test(host);
  } catch { return true; }
});
if (unsafeSources.length) {
  throw new Error("Live research selected unsafe source URLs: " + unsafeSources.map((source) => String(source.url)).join(", "));
}
if (!result.source_extraction || result.source_extraction.html_pages_selected < 1) {
  throw new Error("Live research did not attempt HTML full-text extraction");
}
if (extractedSecondary.length < 1) {
  throw new Error("No secondary source produced at least 250 characters of extracted full text");
}
if (result.source_extraction?.pdf_pages_extracted < 1 || verifiedPdfSources.length < 1) {
  throw new Error("The live Preview did not server-extract the selected official PDF with page-aware evidence");
}
if (publishers.size < 2) {
  throw new Error("Fewer than two distinct publishers supplied extracted full text");
}
if (socialSources.length > 0) {
  throw new Error("Social-network pages were incorrectly selected as factual research sources");
}
if (result.source_extraction?.pdf_pages_require_page_reader > 0 && result.completion_status === "complete") {
  throw new Error("The report was marked complete while official PDF pages still require the page reader");
}
if (quality.complete !== true || quality.verified < 1) {
  throw new Error("The generic research full-text source-coverage gate did not pass");
}
if (!result.semantic_evidence_review || result.semantic_evidence_review.status !== "passed" ||
    !Array.isArray(result.semantic_evidence_review.assessments) || result.semantic_evidence_review.assessments.length < 1) {
  throw new Error("Semantic claim-to-passage review did not pass: " + JSON.stringify(result.semantic_evidence_review || null));
}
if (result.publisher_independence?.independentPairs !== 0) {
  throw new Error("Publisher independence was asserted without verified ownership/lineage metadata");
}
if (extracted.some((source) => source.source_version_status === "revalidation_unavailable")) {
  throw new Error("Persistent source-version revalidation was unavailable for an extracted source");
}
// A source-coverage pass is not the same as a complete, validated answer.
// The live acceptance test must fail on any incomplete report, and surface
// deterministic diagnostics so the failing gate can be fixed rather than hidden.
if (result.completion_status !== "complete") {
  const diagnostics = Array.isArray(result.completion_diagnostics)
    ? result.completion_diagnostics.join(", ")
    : "no_completion_diagnostics";
  throw new Error(
    "Live research report is not complete: " +
    String(result.completion_status || "missing_completion_status") +
    " (" + diagnostics + ")",
  );
}

console.log("PASS: live Preview search, HTML extraction, secondary-source reading, server-controlled PDF page extraction, distinct-publisher coverage, and complete report validation.");
