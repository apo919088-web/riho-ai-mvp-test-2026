import type { RihoAgentState } from "./agent-state";

/**
 * Minimal Browser Run binding surface used for managed PDF extraction.
 */
export interface BrowserRunBinding {
  script(code: string, options?: {
    library?: "playwright";
    timeout?: number;
    keepAlive?: number;
  }): Promise<Response>;
  closeSession?(sessionId: string): Promise<void>;
}

/**
 * Type definitions for RIHO AI.
 */
export interface Env {
  /** Managed browser session used for server-controlled PDF page extraction. */
  BROWSER?: BrowserRunBinding;
  /** Cloudflare Workers AI binding. */
  AI: Ai;

  /** Approximate per-IP limit for chat requests. */
  CHAT_RATE_LIMITER: { limit: (options: { key: string }) => Promise<{ success: boolean }> };

  /** Approximate per-IP limit for web research requests. */
  RESEARCH_RATE_LIMITER: { limit: (options: { key: string }) => Promise<{ success: boolean }> };

  /** Private SQLite-backed task metadata store. Not exposed as a public route. */
  RIHO_AGENT_STATE: DurableObjectNamespace<RihoAgentState>;

  /** Static asset binding. */
  ASSETS: { fetch: (request: Request) => Promise<Response> };

  /** Optional server-side Cloudflare secret; never expose to browser code. */
  TAVILY_API_KEY?: string;

  /** Optional Preview-only Tavily secret; never expose to browser code. */
  TAVILY_API_KEY_PREVIEW?: string;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}
