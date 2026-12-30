import type { Env } from "./types";

declare module "cloudflare:workers" {
  interface ProvidedEnv extends Env {}
}
