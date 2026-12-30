/**
 * Test-only shim for the Cloudflare Workers runtime module.
 *
 * Vitest's Node environment cannot load the platform-provided
 * "cloudflare:workers" module. Tests exercise the ordinary Worker handlers
 * and do not instantiate Durable Objects; Cloudflare deploys continue to use
 * the real platform module because this alias exists only in Vitest config.
 */
export class DurableObject<Env = unknown> {
  protected ctx: unknown;
  protected env: Env;

  constructor(ctx: unknown, env: Env) {
    this.ctx = ctx;
    this.env = env;
  }
}
