/**
 * Type definitions for RIHO AI.
 */
export interface Env {
  /** Cloudflare Workers AI binding. */
  AI: Ai;

  /** Static asset binding. */
  ASSETS: { fetch: (request: Request) => Promise<Response> };

  /** Optional server-side Cloudflare secret; never expose to browser code. */
  TAVILY_API_KEY?: string;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}
