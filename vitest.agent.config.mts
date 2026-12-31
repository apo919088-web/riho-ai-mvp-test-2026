import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      remoteBindings: false,
    }),
  ],
  test: {
    include: ["src/agent-state.test.ts", "src/ruvector-wasm.test.ts", "src/agent-vector-memory.test.ts"],
  },
});
