# RIHO Agent State — Acceptance and Safety

## Scope

This is a private SQLite-backed task metadata foundation for future RIHO AI agents. It is not an agent runtime, orchestration layer, memory store, or public API.

## Data minimization

Only task ID, task kind, SHA-256 input fingerprint, status, creation/update timestamps, and expiry timestamp are persisted. Prompts, chat history, credentials, research documents, and personal information must not be stored here.

## Limits and lifecycle

- Only the `research_quality` task kind is accepted.
- Task IDs must be 16–80 characters from the allowlisted ASCII set.
- Input fingerprints must be 64 hexadecimal characters.
- Allowed transitions: `queued → running → completed` or `queued → running → failed`.
- Maximum 100 active tasks per Durable Object.
- Maximum 500 retained rows per Durable Object, including terminal tasks.
- Each task expires after 24 hours.
- A Durable Object alarm deletes expired rows and schedules the next expiry. Creation also performs opportunistic cleanup as a fallback.
- At the retained-row limit, creation fails closed with `TASK_STORAGE_CAP_REACHED`; unexpired records are not silently discarded.

## Security boundary

No Worker route exposes this Durable Object. Do not add a public route or accept caller-controlled Durable Object IDs until authentication, authorization, ownership checks, abuse controls, and privacy review are implemented.

## Required validation

The `agent-state.test.ts` suite covers input validation, metadata-only persistence shape, alarm scheduling, duplicate IDs, database error propagation, active/retained limits, state transitions, expiry cleanup, and rescheduling. CI must also pass TypeScript checks and Wrangler dry-run. A Cloudflare Preview deployment is a configuration/deployment check, not proof that production data or authentication is ready.
