# RIHO AI — Research Security, Resource and Integration Audit

Audit scope: the staging branch `feature/riho-unified-runtime-integration`. This document records enforced limits and remaining controls; it does not claim a provider-dollar cost calculation.

## Enforced request and provider bounds

| Resource | Current enforced bound | Notes |
|---|---:|---|
| Request JSON body | 64,000 bytes | Checked from declared length and actual UTF-8 body size. |
| Research query | 5,000 characters | Rejected before provider work when exceeded. |
| Chat messages | 40 messages; 12,000 characters each | Only user/assistant roles are accepted from the browser. |
| Research planning | Up to 16 search queries | Tavily search currently uses up to 10 results per query and at most 4 concurrent provider requests. |
| Tavily extraction | Up to 20 selected URLs per run | Basic extraction, up to 5 chunks/source, 20-second provider timeout, 25-second client timeout; extracted text is truncated to 6,000 characters/source. |
| Model output | 8,192 max tokens per research answer | This is an output cap, not a measured token charge. |
| Official PDFs | Up to 2 per run, sequentially | Each PDF proxy is capped at 12 MiB; page reader accepts at most 40 pages and 36,000 characters per PDF. |
| Browser Run | 60-second script timeout; 60-second keep-alive | Session is closed when a session ID is returned. |
| Anonymous rate limits | Research: 5 requests/minute/IP; chat: 20 requests/minute/IP | Cloudflare edge rate limits are approximate and per-IP, not authenticated per-user budgets. |

## Security controls verified in code

- Research extraction accepts HTTPS URLs only, rejects credentials, non-default ports, IP-literal hosts and local/internal hostnames.
- Cloudflare Worker uses `global_fetch_strictly_public` compatibility flag.
- Official HTML/PDF fallback routes validate the allowlisted `.gov.tr` / Resmî Gazete host boundary and revalidate every redirect.
- PDF proxy supports a single byte range, rejects upstream responses that ignore range requests, checks PDF content type, and enforces the 12 MiB cap from both Content-Length and the full-object size in Content-Range (including streamed-byte enforcement).
- Browser-provided PDF text is never upgraded to verified evidence. Only server-controlled Browser Run extraction can mark PDF text as extracted.
- Browser Run output is checked for page order, duplicate/out-of-range pages, page count, per-page text size and total extracted text size.
- Tavily credentials are sent server-side in the Authorization Bearer header; they are not included in browser payloads.
- EPUB is currently unsupported. It is explicitly marked `blocked_unsupported` rather than being misrepresented as extracted HTML.

## Cost controls and gaps

The code enforces request, URL-count, text, token, PDF and rate limits. It does **not** currently calculate or enforce an exact USD budget per user or request. Provider billing depends on the connected Tavily, Cloudflare Workers AI and Browser Run account/pricing and is not inferred from these resource caps.

Remaining cost-control work before a paid/public launch:
1. Add authenticated account-level daily/monthly quotas in addition to approximate per-IP limits.
2. Capture provider-reported token/usage metadata where available and persist per-request cost telemetry.
3. Add a server-side hard budget circuit breaker for Tavily, Workers AI and Browser Run.
4. Add overload/backpressure tests for the four-request Tavily concurrency bound.
5. Alert on repeated 429/5xx, extraction timeouts, PDF limit hits and abnormal per-IP spend patterns.

## Integration compatibility

- Cloudflare Workers AI is the active model runtime in the Worker.
- Cloudflare Browser Run is used for server-controlled official PDF extraction.
- Cloudflare Agents SDK / Durable Object task state and RuVector WASM are separate, testable foundations; private task/vector routes must remain server-side.
- OpenAI-compatible provider code is adapter-ready but policy-gated; it is not a callable provider until RIHO authentication, explicit consent, server-side budget controls and secrets are implemented.
- Ruflo and Flash-MoE remain candidates requiring runtime, license and hardware validation; RuView remains hardware-dependent. They are not described as active Worker integrations.
- No staging validation authorizes a merge to production or a change to the older live RIHO deployment.

## Acceptance gate

The live Preview acceptance script must fail if the required research report is incomplete, if source coverage/PDF checks fail, or if any selected source URL is unsafe. A passing GitHub status is not sufficient unless it includes the exact PR head commit and the live Preview acceptance result.
