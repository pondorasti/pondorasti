import type { CloudflareConfig } from "@cloudflare/vite-plugin"

export default {
  worker: {
    name: "alexandru-macro",
    entrypoint: "./src/worker.ts",
    compatibilityDate: "2026-09-13",
    compatibilityFlags: ["nodejs_compat"],
    env: {
      PUBLIC_ORIGIN: { type: "text", value: "https://macro.alexandru.so" },
      HEALTH: { type: "worker", worker: "alexandru-mcp", exportName: "MacroHealth" }
    },
    workersDev: false,
    previewUrls: false
  }
} satisfies CloudflareConfig
