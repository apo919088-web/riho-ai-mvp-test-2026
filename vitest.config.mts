import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: [
      {
        find: /^cloudflare:workers$/,
        replacement: fileURLToPath(new URL("./src/test-cloudflare-workers.ts", import.meta.url)),
      },
    ],
  },
  // The Agents SDK imports platform modules. Inline it so the test-only
  // cloudflare:workers alias is applied by Vite instead of native Node ESM.
  ssr: {
    noExternal: ["agents"],
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    exclude: ["src/agent-state.test.ts", "src/ruvector-wasm.test.ts", "src/agent-vector-memory.test.ts"],
  },
});
