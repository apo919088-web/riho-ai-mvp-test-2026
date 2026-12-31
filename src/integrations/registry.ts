import type { RihoIntegrationDescriptor } from "./contracts";

/**
 * Capability inventory, not a claim that every candidate is connected.
 * Update lifecycle only after runtime and security acceptance tests pass.
 */
export const RIHO_INTEGRATIONS: readonly RihoIntegrationDescriptor[] = [
  {
    id: "cloudflare-workers-ai",
    name: "Cloudflare Workers AI",
    lifecycle: "active",
    capabilities: ["chat.completion", "text.embedding"],
    execution: "workers-binding",
    notes: "Existing server-side AI binding; chat and multilingual embedding are implemented.",
  },
  {
    id: "cloudflare-agents",
    name: "Cloudflare Agents SDK",
    lifecycle: "foundation",
    capabilities: ["agent.lifecycle"],
    execution: "durable-object",
    notes: "Private SQLite task state and lifecycle foundation; no public agent execution route.",
  },
  {
    id: "ruvector",
    name: "RuVector WASM",
    lifecycle: "foundation",
    capabilities: ["vector.search"],
    execution: "durable-object",
    notes: "Private vector index and SQLite persistence foundation; tenant authorization is still required before public access.",
  },
  {
    id: "openai",
    name: "OpenAI API",
    lifecycle: "adapter-ready",
    capabilities: ["chat.completion"],
    execution: "server-api",
    notes: "Server-side adapter is available; provider credentials, budget controls, consent and authenticated routing are not configured here.",
  },
  {
    id: "ruflo",
    name: "Ruflo",
    lifecycle: "planned",
    capabilities: ["agent.lifecycle"],
    execution: "external-runtime",
    notes: "Compatibility, license, deployment model and security review required before adapter work.",
  },
  {
    id: "ruview",
    name: "RuView",
    lifecycle: "hardware-dependent",
    capabilities: [],
    execution: "separate-service",
    notes: "Requires a separate feasibility review of supported sensors, hardware, runtime and data protections.",
  },
  {
    id: "flash-moe",
    name: "Flash-MoE",
    lifecycle: "planned",
    capabilities: ["chat.completion"],
    execution: "external-runtime",
    notes: "Model, license, memory requirements, accelerator support and hosting economics must be verified.",
  },
];

export function getRihoIntegration(id: string): RihoIntegrationDescriptor | undefined {
  return RIHO_INTEGRATIONS.find((integration) => integration.id === id);
}
