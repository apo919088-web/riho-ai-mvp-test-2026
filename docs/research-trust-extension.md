# Research trust extension — staging implementation

This branch adds reusable, bounded trust-analysis primitives for the RIHO research pipeline.

## OCR

- Uses the Cloudflare Workers AI Moondream 3.1 vision model on a server-provided image data URI.
- Rejects non-image inputs and images over 1.5 MB.
- Returns distinct `ocr_extracted`, `ocr_empty`, and `ocr_failed` states.
- OCR text is a transcription candidate, not independently verified evidence. Page provenance and PDF completeness must be retained by the caller.

## Semantic claim assessment

- Uses the configured Gemma 4 model with a constrained JSON verdict: supported, contradicted, or insufficient.
- Requires confidence >= 0.82 to surface supported/contradicted as a candidate.
- Malformed responses, model errors, and low confidence fail closed to insufficient.
- Model verdicts are not proof; numeric/date/unit checks and exact citation locators remain mandatory.

## Publisher relationship analysis

- Normalizes registrable publisher domains, including common multi-label suffixes.
- Detects same-domain relationships and likely syndicated/near-identical text using 3-token Jaccard similarity.
- Does not infer corporate ownership. Unknown ownership remains explicitly unverified.

## Cross-source conflict candidates

- Extracts line-scoped unit-bearing values and dates with shared textual context.
- Reports candidates only when differing values occur across at least two sources.
- This is a candidate generator, not full natural-language contradiction proof.

## Acceptance boundaries

These helpers are integrated on this staging branch: the managed PDF reader renders bounded page images for OCR; the Worker invokes Moondream for up to eight scanned pages; the research route returns semantic citation-audit results, publisher relationship signals, deterministic numeric/date conflict candidates, and bounded textual/historical contradiction candidates. The live RIHO system is untouched. Corporate ownership remains unverified because no authoritative ownership registry is configured. Model-based semantic results are advisory and fail closed; Preview acceptance and real-world OCR/semantic evaluation are still required before production readiness. Tests in this branch cover deterministic helpers and mocked model responses only.
