# RIHO AI — Integrated Research Quality Acceptance Standard

This document defines one shared acceptance boundary for web research. It is a test contract, not a claim that any live source has already been verified.

## 1. Evidence states

Every source must retain its direct URL, title, originating query, publication/update date when available, source type, evidence stage, and extraction state.

- `extracted`: readable source text was actually obtained.
- `pdf_page_reader_required`: PDF identified; page-separated text must come from the server-controlled page-aware reader.
- `extracted_partial`: server-controlled PDF extraction succeeded for some pages, but unread/scanned/truncated pages remain; this is not a complete-document extraction.
- `attempted_failed`: retrieval/extraction was attempted but did not produce readable text.
- `blocked_unsupported`: source was rejected by URL safety or unsupported-format policy before retrieval.
- `not_attempted`: source was selected but not opened, for example because the per-run extraction limit was reached.
- Legacy `failed` values may still appear in older saved/test fixtures; new runtime output uses `attempted_failed`.

## 1.1 Source extraction behavior

The extraction stage applies to every selected public HTTPS HTML source, including secondary/reference sources, not only government domains. Official-source status is a separate evidence-quality rule: extracting a secondary source makes its text readable, but never turns it into official or competent-authority evidence. Search snippets alone never satisfy a full-text evidence requirement.

Before provider extraction, RIHO rejects non-HTTPS URLs, embedded credentials, IP-literal hosts, and local/internal/test hostnames. Only official HTTPS `.gov.tr` / Resmî Gazete PDFs enter the page-aware PDF reader path; other PDF hosts are marked `blocked_unsupported`. For an eligible PDF, the Worker starts a Cloudflare Browser Run session, opens RIHO's own reader page, and that page fetches the PDF through the Worker allowlisted proxy before pinned PDF.js extracts page text. User-browser-submitted text is never promoted to verified evidence. The proxy caps PDFs at 12 MB; extraction is bounded to 40 pages and 36,000 characters. Scanned/empty pages, truncated pages, or pages beyond the cap remain unread and produce `extracted_partial`; OCR is not claimed. If Browser Run is unavailable, the PDF remains `pdf_page_reader_required`. Each attempted source receives an explicit result state; sources beyond the bounded per-run extraction limit remain `not_attempted`. URL matching ignores fragments and sorts query parameters without dropping meaningful query values.

A search snippet, title, domain suffix, or source-register entry is never equivalent to extracted evidence.

## 1.2 General-topic relevance and publisher eligibility

For ordinary research topics, search-result selection and extracted-text coverage must share a conservative topical-overlap check. Long queries require more than one distinctive topic anchor; broad words such as sunlight or energy cannot alone make an unrelated solar-panel page relevant. If a query contains no distinctive topic anchor, it cannot pass the general full-text coverage gate.

Social-network pages (including Facebook, Instagram, LinkedIn, TikTok, X/Twitter, YouTube, Threads, Pinterest, and Snapchat) are excluded from factual publisher coverage even if an extraction provider returns readable text. They may be useful as discovery leads in future community-specific workflows, but do not count as factual full-text publishers here.

Two distinct publisher domains establish only a minimum source-coverage floor. They do not establish editorial independence, semantic claim entailment, or truth.

## 2. Critical checks for broad GES support questions

| Check | Required evidence | Cannot substitute |
|---|---|---|
| Investment incentives | Current official investment-incentive/tax document from the competent authority | General brochure, old incentive regime, unrelated municipal page |
| Unlicensed generation | Current EPDK or legislation text for rooftop/self-consumption and application rules | Generic ministry explainer without the operative rule |
| YEKA annual notice | Annual official notice/specification and its dates | Final results announcement |
| YEKA final results | Official results with final awards after cancellations | Original planned site/capacity count |
| YEKDEM | Applicable EPDK/legal list or tariff record, with exact period and unit | YEKA contract, application notice, or a tariff with a mismatched unit |

IPARD is added when the question asks about IPARD/TKDK/302-7. It requires two distinct records: the current call notice and the current call's measure-specific 302-7 guide. A previous call's guide cannot establish the current call's rate, eligibility, eligible costs, caps, or technical conditions.

## 3. IPARD call/version firewall

The system must capture call number, publication date, guide title/version, measure code, and stated validity period. The notice may establish announcement and submission dates; only the applicable guide/decision can establish beneficiaries, project eligibility, eligible expenditure, support rate, ceilings, and technical criteria. If the current guide is missing or unread, those fields remain unverified.

## 4. PDF and table reading

- Keep PDF viewer page numbers attached to extracted text. For automated research, page text must be produced by the managed Browser Run path, not by the end user's browser.
- Do not infer page locations from printed page labels or search snippets.
- Record which pages were actually read and the total page count.
- Detect empty/scanned pages and report OCR limitations.
- Preserve table headers, row labels, units, footnotes, and all categories. A partial table extraction must be labelled partial.
- An unread PDF is a document lead, not evidence for a rate, date, eligibility rule, or numeric result.
- `extracted_partial` permits page-specific use only for the pages actually returned by the server-controlled reader; it never satisfies a full-document coverage requirement. The source register must disclose every unread page.

## 5. Claim-to-source audit

Material claims (rates, amounts, dates, deadlines, capacities, eligibility, legal conditions, prices, units, and named winners) must link to the exact source and extracted heading or PDF page. The cited passage must support the full wording and scope of the claim. Split compound claims when different sources support different parts. Conflicts remain visible and unresolved until the governing current source resolves them.

## 6. Freshness and applicability

Track publication date separately from effective date, call period, event date, and access date. Check for amendments, replacement documents, expired calls, and future application windows. A recent page that reproduces an old guide is still historical evidence. Never infer non-publication from an unsuccessful search.

## 7. Completion rule

A report may be structurally well-written and still be incomplete. The server must keep it partial when any critical required search, official full-text extraction, current-call guide, or material claim locator is missing. The report must name the missing checks and may still provide clearly labelled partial findings. No model-generated completion percentage is permitted.

## 8. Runtime acceptance scenarios

1. Broad 2026 GES support question: all five GES checks are independently represented.
2. YEKA: annual notice and final results are separate; initial planned capacity is not reported as final awards.
3. IPARD 13th call: current notice dates may be reported, but a 7th-call guide cannot supply 13th-call rates or eligibility.
4. IPARD PDF: a matching title with `pdf_page_reader_required` does not pass; `extracted_partial` does not satisfy a full-document gate; a fully extracted server-controlled PDF must preserve page markers and pass the same claim-to-excerpt audit.
5. Unlicensed rooftop GES: current EPDK/legal full text is required for conditions and documents.
6. YEKDEM: application notice, final list, and monthly producer tariff remain separate; exact unit and every extracted table category are preserved.
7. Investment incentives: current tax/incentive instruments and eligibility must be source-backed; no generic list of benefits is presented as confirmed applicability.
8. Numeric claim mismatch: a rate/date/amount absent from the cited extracted passage is rejected.
9. Stale source: a prior call/year is historical only and cannot fill a current-period field.
10. Retrieval failure: report the failure; do not turn it into a claim that a programme or document does not exist.

## 9. Release boundary

This package is staging-only. Automated checks and a Cloudflare Preview must pass before the runtime scenarios are tested. Production RIHO is not changed, and no PR is merged without explicit user approval.
