import type { Env as RihoEnv } from "./types";

declare global {
  interface Env extends RihoEnv {}
}
