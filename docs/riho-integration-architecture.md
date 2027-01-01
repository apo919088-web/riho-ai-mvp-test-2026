# RIHO AI — Integration Architecture

## Direction

RIHO uses proven external capabilities first, grows its own product and infrastructure around them, and considers training an independent RIHO model only after technical and economic capacity is sufficient. The integration layer is the boundary between RIHO orchestration and provider-specific implementations.

## Contract

- Provider adapters implement stable RIHO request/result contracts.
- Credentials remain server-side and are never sent to browser code.
- Adapters validate model identifiers, message roles, request sizes and output limits.
- Provider-specific errors are normalized; upstream response bodies and secrets are not exposed.
- Orchestration owns provider selection, permissions, task lifecycle, cost budgets, rate limits, audit and fallback policy.
- Integrations run where they are supported: Workers binding, Durable Object, server API, separate service or external runtime. They are not forced into one runtime.

## Current inventory

| Technology | State | Role | Remaining gate |
|---|---|---|---|
| Cloudflare Workers AI | Active | Current chat and multilingual embeddings | Continue model quality and cost evaluation |
| Cloudflare Agents SDK | Foundation | Private task lifecycle | Authenticated task ownership and execution policy |
| RuVector WASM | Foundation | Vector search and persistence | Tenant isolation, consent, retention and authorized access |
| OpenAI API | Adapter-ready | Optional external chat provider | Server secret, model policy, spend caps, user consent and authenticated routing |
| Ruflo | Planned | Agent orchestration candidate | Verify upstream API, license, runtime, security and deployment |
| RuView | Hardware-dependent | Sensing/vision candidate | Verify supported hardware, sensor data policy and separate service architecture |
| Flash-MoE | Planned | Efficient model inference candidate | Verify model/license, hardware memory, accelerator and hosting economics |

A lifecycle label is an engineering status, not a claim that the external service is connected or available in production.

## Provider selection policy

- Omitted provider preference always resolves to Cloudflare Workers AI, preserving current behavior.
- OpenAI selection fails closed unless trusted server context confirms authentication, explicit provider consent, an available budget, and an allow-list entry.
- The access context must never be accepted from request JSON, query parameters, browser storage or other client-controlled input.
- The policy helper is not authentication, authorization storage, or a financial reservation system. It must only receive verified context from those future server-side systems.
- No provider-selection route is mounted yet; the existing anonymous chat endpoint continues to use Workers AI only.

## OpenAI adapter safety

The initial adapter is a server-only module with a fixed official API endpoint and injectable fetch for tests. It is not mounted on a public Worker route. Do not expose it to anonymous callers until RIHO has authentication, per-user authorization, spend limits, abuse controls, provider consent and monitoring. The API key must be configured as a Cloudflare secret; never add it to source control, browser code, logs or chat.

## Release and data boundaries

- This branch is staging-only and stacked on the current RuVector draft branch.
- No production Worker, production secret or production data is changed.
- The RuVector Durable Object remains private; embeddings are sensitive derived data even when raw text is not stored.
- No merge or deployment to production is authorized by this package.
- Before production use, add tenant-aware access, consent, retention/deletion controls, observability, incident handling and documented provider data handling.

## Next integration steps

1. Complete the end-to-end source extraction regression suite and verify ordinary secondary-source research in Cloudflare Preview.
2. Validate the OpenAI adapter contract with mocked tests and type checks; add authenticated provider routing and user-level budgets only after RIHO authentication exists.
3. Review Ruflo and Flash-MoE against actual runtime, model/license and hosting constraints before adding runtime dependencies.
4. Keep RuView isolated until compatible hardware and data-protection feasibility are proven.
5. Add end-to-end staging tests for the integrated agent, embedding and vector-memory flow.

## Integrated runtime path (staging)

- Chat requests pass the requested provider through `resolveChatProvider`. Omitted provider and explicit Workers AI stay on the existing streaming Workers AI route. Browser JSON cannot manufacture trusted identity, consent, or budget context; OpenAI fails closed until those server-side systems exist.
- Each configured web-research execution creates a private SQLite agent task, transitions queued to running to completed/failed, and retains only a SHA-256 query fingerprint plus bounded lifecycle metadata.
- Extracted public-source text (official and secondary) is embedded transiently with BGE-M3 and ranked in a task-isolated RuVector namespace. Extraction eligibility does not confer official status: critical policy claims still require extracted text from a competent primary source. Raw text is not persisted. The namespace is deleted after ranking; the task-expiry lifecycle job clears orphaned vectors if execution terminates unexpectedly.
- Tavily extraction is attempted for selected safe public HTTPS HTML sources across both official and secondary source types. Official PDFs are fetched through the Worker allowlisted proxy and parsed page-by-page in a Cloudflare-managed Browser Run session using RIHO's own reader page and pinned PDF.js. End-user browser text remains untrusted fallback context. Runtime states distinguish `not_attempted`, `attempted_failed`, `extracted`, `extracted_partial`, `blocked_unsupported`, and `pdf_page_reader_required`; URL matching ignores fragments and sorts query parameters. PDF parsing is bounded to 12 MB, 40 pages, and 36,000 characters; OCR is not yet provided.
- Vector memory is currently a per-research-run semantic evidence index, not cross-session personal memory. Persistent user memory must wait for authenticated tenant identity, explicit opt-in, retention/deletion policy, and user-facing controls.
- Tavily search, source extraction, PDF page reading, evidence checks, and answer generation remain one research pipeline. Research is marked complete only when deterministic coverage/evidence checks pass.

## Release gates still intentionally closed

OpenAI is not user-callable until RIHO has a verified identity/session source, stored provider consent, per-user budget reservation/settlement, abuse controls, and the server secret. Ruflo, RuView, and Flash-MoE remain candidates pending independent runtime, license, hardware, and security validation.
