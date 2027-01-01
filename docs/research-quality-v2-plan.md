# RIHO AI — Integrated Research Quality v2

Status: implementation workstream opened; staging/Preview only. This document is the acceptance contract for one integrated change set, not a claim that the capabilities are already implemented.

## Goal

Deliver five coordinated research-quality capabilities in one PR while preserving the existing extraction, citation, source-safety, official-evidence, and report-completion gates:

1. Semantic claim-to-evidence verification.
2. Publisher identity, independence, and source-reliability assessment.
3. Contradiction detection across material claims and sources.
4. Secure OCR for scanned PDF pages.
5. Source freshness, change detection, and revalidation.

The five capabilities share one normalized evidence graph: source -> publisher -> document/page/section -> extracted passage -> claim -> verification result. A capability may add uncertainty or block a claim; none may silently upgrade an unverified source to verified evidence.

## Non-negotiable safety rules

- Keep all work on a feature branch and Cloudflare Preview. Do not deploy to the live RIHO Worker.
- Do not accept browser-submitted PDF text or OCR output as server-verified evidence.
- Preserve URL SSRF protections, HTTPS/host allowlists, redirect revalidation, PDF size/page/character limits, timeouts, concurrency and rate limits.
- OCR text is a derived transcription, not a source original. Preserve page number, OCR engine/version, confidence, and image/page provenance. Low-confidence or ambiguous text remains unverified.
- Never infer that a source is independent merely because its hostname differs. Shared ownership, syndication, wire copy, common originating document, and quoted-source chains must be represented where known; unknown independence stays unknown.
- Semantic model judgments are structured assessments, not ground truth. Require exact source passage references, constrained output schema, deterministic checks, and conservative fallback. If model/provider unavailable, return inconclusive; do not fall back to lexical overlap as proof.
- Contradictions must preserve both sides, dates, scope, units, and applicability. Do not resolve a conflict by majority vote.
- Publication date, effective date, event date, last-checked time, and content-change time are distinct fields.
- No relaxation of existing citation, numeric/date/unit, official-source, IPARD/GES, report completeness, or evidence-stage rules.

## Shared evidence model

Each source record should retain:
- canonical URL and final URL after redirects;
- title, publisher identity/domain, source class, and known ownership/affiliation;
- publication, update, effective, event, and retrieval timestamps separately;
- content hash / stable version fingerprint where feasible;
- extraction method/status and full/partial coverage;
- page/section locator and exact passage text;
- provenance chain (original source, syndication/republishing, cited primary source) when observed;
- freshness status and next revalidation policy;
- trust/independence assessments with reasons and unknown states explicit.

Each material claim should retain:
- normalized claim text and claim type (numeric, date, legal, descriptive, causal, comparative);
- scope, geography, period, units, qualifiers and polarity;
- exact source passage IDs and locators;
- semantic support status: supported / contradicted / insufficient / ambiguous / not_assessed;
- deterministic validation findings and model assessment metadata;
- contradiction group IDs and last verification time.

## Capability acceptance criteria

### A. Semantic claim-to-evidence verification
- Check the full claim meaning against the exact cited passage, not merely shared keywords.
- Split compound claims when one passage supports only part of the sentence.
- Validate numbers, units, dates, entities, polarity, comparison and qualifiers deterministically before/alongside semantic assessment.
- Test direct support, partial support, irrelevant citation, negation reversal, number/unit mismatch, stale-period mismatch, overbroad claim, paraphrase, Turkish morphology, multilingual text, prompt injection in source text, malformed model output, timeout and provider outage.
- Only a supported result can satisfy claim evidence; insufficient/ambiguous/contradicted remain visibly qualified or excluded.

### B. Publisher independence and reliability
- Normalize registrable publisher domains without treating domain difference as proof of independence.
- Model known parent/owner, affiliated outlets, wire services, syndication, republished text and shared primary source.
- Assess source type and competence for the claim (primary law/regulator/data owner vs reporting vs commentary vs user-generated).
- Record evidence-based reasons and confidence; unknown ownership/lineage is unknown, not independent.
- Test subdomains, country domains, shared ownership, wire copy, copied text, press-release mirrors, primary-source citations, and unknown provenance.

### C. Contradiction detection
- Compare claims only after normalizing entities, period, geography, units, scope and polarity.
- Distinguish true contradiction from different dates, populations, definitions, units, estimates, and revisions.
- Preserve each source and exact passage; create unresolved conflict records.
- Prefer neither the newest nor the most numerous source automatically; use applicable authoritative source rules only where the domain contract says so.
- Test explicit opposite values, conflicting dates, unit conversion, scope mismatch, historical/current revision, and false-positive near matches.

### D. Scanned PDF OCR
- Keep the existing server-controlled Browser Run/PDF.js path as the only trusted ingestion route.
- Detect pages with no usable text layer; render only those pages within existing PDF limits.
- OCR must run server-side or in a trusted managed execution context. Client OCR is preview-only and never evidence.
- Store page number, render dimensions, OCR engine/version, language, confidence and extraction status.
- Apply page/image byte, pixel, time, page-count, character and concurrency budgets; defend against decompression bombs and malformed PDFs.
- Low confidence, mixed columns, tables, handwriting, unreadable scans and OCR disagreement are partial/unverified; never invent missing characters or silently treat OCR output as exact original text.
- Preserve the current 12 MiB / 40-page / 36,000-character limits unless a separately tested security review justifies a change.
- Test text PDFs, image-only scans, mixed PDFs, blank pages, rotated pages, multilingual Turkish characters, tables/numbers, low resolution, malformed PDFs, oversized pages, timeout and resource exhaustion.

### E. Freshness and revalidation
- Track published_at, updated_at, effective_from/to, event_at, fetched_at, last_verified_at and content_hash independently.
- Apply claim-type-specific freshness policies; legal/current-programme/tariff/deadline claims require current authoritative evidence and amendment checks.
- Re-fetch under the same URL safety policy, compare content fingerprints, and invalidate/re-review affected claims when content changes.
- Handle 304/not-modified, redirects, unavailable pages, changed documents, expired calls and undated sources explicitly.
- Retrieval failure is not evidence that a programme/document does not exist.
- Test stale sources, undated pages, changed bytes, moved URLs, expired periods, amended legal documents and provider failures.

## Integrated test and release gates

1. Unit tests for every pure normalizer, classifier, matcher, state transition and budget guard.
2. Adversarial tests for malicious source instructions, forged client text, unsafe redirects, malformed PDF metadata and invalid model JSON.
3. Cross-feature tests: OCR passage -> semantic claim check; publisher lineage -> independent-source count; contradictory claims -> report disclosure; changed source -> claim invalidation and re-verification.
4. Existing complete test suite, Agent/task-state tests, TypeScript, Worker dry-run, RuVector bundle dry-run, dependency audit and security checks must remain green.
5. Preview live research acceptance must exercise normal HTML, official text PDF, scanned PDF OCR, claim support/mismatch, independent vs syndicated publishers, contradiction, and stale/changed source scenarios.
6. Reports must expose unsupported, inconclusive, conflicted, OCR-derived, stale and unread evidence explicitly.
7. PR remains Draft until implementation and checks are complete. Do not merge without explicit user approval.

## Delivery approach

One feature branch and one integrated PR. Work may be committed in coherent internal commits, but the five capabilities are validated together. No new external software/provider is integrated without checking runtime compatibility, license, security, cost and user approval. Existing Cloudflare Workers AI and Browser Run capabilities are preferred where technically suitable; OCR provider choice remains gated by a documented feasibility and cost test.

## OCR implementation feasibility note (2027-01-01)

Cloudflare AI Search is a first-party OCR candidate, not yet an approved runtime dependency. Its current documentation says OCR is available for scanned PDFs and images, but OCR-enabled PDFs are limited to 10 MiB; usage is billed as image-processing ingestion tokens, with monthly included ingestion/storage/query allowances and usage-based charges beyond them. RIHO's current official PDF proxy allows up to 12 MiB, so AI Search cannot silently replace the existing path or cover every currently accepted PDF. Before any integration, prove exact page-level provenance/locators, source access controls, deletion/reindex behavior, freshness semantics, account costs and a bounded Preview-only pilot. Keep the current Browser Run + PDF.js path as the primary reader and preserve all 12 MiB/40-page/36,000-character controls. If page numbers cannot be proven, AI Search OCR output may be discovery/context only, never claim evidence.

Tesseract.js is not a PDF parser; it requires PDF pages to be rendered to images first, and its own project documentation points to PDF.js or similar for that step. Any self-managed OCR option therefore needs an explicit browser/Worker execution, memory, WASM, language-pack, time and cost feasibility test. A bounded Preview implementation now uses Tesseract.js 7.0.0 (Apache-2.0) inside managed Browser Run after PDF.js renders image-only pages. The current guardrails are Turkish+English language data, at most 8 OCR pages per PDF run, a maximum 1,800-pixel longest edge / 3.24 megapixels per page, 4,000 characters per page, and a 36,000-character document ceiling. OCR confidence is carried per PDF page on Tesseract's 0–100 scale; below 85, the cited page is blocked. Numeric/date claims citing OCR pages require a non-OCR citation on the same finding. OCR-derived text remains visibly labelled and does not silently become original PDF text. Before production: verify CDN SRI or self-host pinned assets and language data, add a stable scanned-PDF fixture, test Turkish tables/numbers/rotations, measure Browser Run duration and bandwidth, and decide whether 8 pages is sufficient or a bounded multi-batch path is needed. Tesseract.js is an image OCR engine, not a PDF parser; PDF.js is responsible for rendering pages.
