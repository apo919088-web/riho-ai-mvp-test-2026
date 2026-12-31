/**
 * Stable contracts between RIHO orchestration and external capabilities.
 * Provider-specific SDKs and credentials must remain behind server adapters.
 */
export type RihoProviderId = "cloudflare-workers-ai" | "openai";

export type RihoCapability =
  | "chat.completion"
  | "text.embedding"
  | "agent.lifecycle"
  | "vector.search"
  | "web.research";

export interface RihoChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface RihoChatRequest {
  model: string;
  messages: RihoChatMessage[];
  maxOutputTokens?: number;
}

export interface RihoChatResult {
  provider: RihoProviderId;
  model: string;
  content: string;
}

export interface RihoProviderAdapter {
  readonly id: RihoProviderId;
  readonly capabilities: readonly RihoCapability[];
  completeChat(request: RihoChatRequest): Promise<RihoChatResult>;
}

export type IntegrationLifecycle =
  | "active"
  | "foundation"
  | "adapter-ready"
  | "planned"
  | "hardware-dependent";

export interface RihoIntegrationDescriptor {
  id: string;
  name: string;
  lifecycle: IntegrationLifecycle;
  capabilities: readonly RihoCapability[];
  execution: "workers-binding" | "server-api" | "durable-object" | "separate-service" | "external-runtime";
  notes: string;
}
