import type { Env as RihoEnv } from "./types";
import type { RihoAgentState } from "./agent-state";

declare global {
  interface Env extends RihoEnv {}
}

declare module "cloudflare:workers" {
  interface ProvidedEnv extends RihoEnv {}
}

declare module "cloudflare:test" {
  export function runInDurableObject<R>(
    stub: unknown,
    callback: (instance: RihoAgentState, state: DurableObjectState) => R | Promise<R>,
  ): Promise<R>;
}
