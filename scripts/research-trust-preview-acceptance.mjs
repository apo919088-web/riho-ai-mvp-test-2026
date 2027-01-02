import assert from "node:assert/strict";

const base = (process.env.PREVIEW_URL || "").replace(/\/+$/u, "");
if (!/^https:\/\//u.test(base)) throw new Error("PREVIEW_URL must be an HTTPS Preview URL");

const query = process.env.RESEARCH_QUERY || "Fotosentez: yeşil bitkiler güneş ışığını kullanarak su ve karbondioksitten nasıl şeker üretir ve oksijen açığa çıkarır?";
const response = await fetch(base + "/api/research", {
  method: "POST",
  headers: { "content-type": "application/json", accept: "application/json", "x-riho-debug": "1" },
  body: JSON.stringify({
    query,
    messages: [{ role: "user", content: query + " Lütfen yalnızca getirilen kaynaklara dayan; hangi sayfaların tam metninin okunduğunu ve hangi noktaların doğrulanamadığını açıkça belirt." }],
    assistant_mode: "personal",
    response_style: "balanced",
    preferred_language: "tr",
  }),
  signal: AbortSignal.timeout(180000),
});
const rawReport = await response.text();
let report;
try { report = JSON.parse(rawReport); }
catch { report = { raw_response: rawReport.slice(0, 3000) }; }
assert.equal(response.status, 200, "Research endpoint must return HTTP 200. Response: " + JSON.stringify(report).slice(0, 3000));
assert.equal(report.completion_status, "complete", "Report must pass strict structural and semantic completion gates");
assert.equal(report.research_quality?.complete, true, "Research quality gate must pass");
assert.ok(Array.isArray(report.sources), "Source register must be returned");
const extracted = report.sources.filter((source) => source.extraction_status === "extracted" && source.extracted_content);
assert.ok(extracted.length >= 2, "At least two full-text sources must be extracted");
assert.ok(Array.isArray(report.semantic_claim_audit?.items), "Semantic claim audit must return structured items");
assert.ok(Array.isArray(report.publisher_relationships), "Publisher relationship analysis must be returned");
assert.ok(Array.isArray(report.cross_source_conflicts), "Cross-source conflict analysis must be returned");
assert.ok(Array.isArray(report.cross_source_text_audit), "Textual/historical contradiction audit must be returned");
assert.ok(Number.isInteger(report.semantic_claim_audit?.checked) && report.semantic_claim_audit.checked > 0, "At least one cited claim must be semantically audited");
assert.equal(report.semantic_claim_audit.contradicted, 0, "No cited claim may be contradicted");
assert.equal(report.semantic_claim_audit.insufficient, 0, "No audited claim may remain semantically inconclusive");
assert.equal(report.publisher_ownership_status, "not_verified_registry_not_configured", "Publisher ownership must remain explicitly unverified without an authoritative registry");
assert.ok(report.sources.every((source) => !/facebook|instagram|tiktok|twitter|x\.com|youtube/i.test(source.url)), "Social platforms must not be treated as factual sources");

console.log(JSON.stringify({
  status: "research_preview_passed",
  completion_status: report.completion_status,
  quality: report.research_quality,
  extracted_sources: extracted.length,
  semantic_claim_audit: report.semantic_claim_audit,
  publisher_relationship_pairs: report.publisher_relationships.length,
  conflict_candidates: report.cross_source_conflicts.length,
}, null, 2));

const pdfUrl = process.env.PDF_URL;
if (pdfUrl) {
  const pdfResponse = await fetch(base + "/api/document", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      query: "Bu resmî PDF belgesinin içeriğini sayfa numaralarıyla özetle.",
      document_title: "Preview OCR acceptance fixture",
      document_url: pdfUrl,
    }),
    signal: AbortSignal.timeout(180000),
  });
  const pdf = await pdfResponse.json();
  assert.equal(pdfResponse.status, 200, "PDF document endpoint must return HTTP 200");
  assert.ok(["server_extracted_verified", "server_extracted_partial", "server_ocr_transcribed"].includes(pdf.document_status), "PDF must be fetched and parsed in managed Browser Run");
  assert.ok(Array.isArray(pdf.document?.ocr_pages), "PDF response must include OCR page provenance");
  if (process.env.REQUIRE_OCR === "true") {
    assert.ok(pdf.document.ocr_pages.length > 0, "Scanned PDF fixture must produce at least one OCR page");
  }
  console.log(JSON.stringify({
    status: "pdf_preview_passed",
    document_status: pdf.document_status,
    pages_read: pdf.document?.pages_read,
    pages_unread: pdf.document?.pages_unread,
    ocr_pages: pdf.document?.ocr_pages,
    ocr_failed_pages: pdf.document?.ocr_failed_pages,
  }, null, 2));
}
