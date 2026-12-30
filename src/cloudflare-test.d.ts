declare module "cloudflare:test" {
  export function runInDurableObject<R>(
    stub: unknown,
    callback: (
      instance: import("./agent-state").RihoAgentState,
      state: DurableObjectState,
    ) => R | Promise<R>,
  ): Promise<R>;
}
