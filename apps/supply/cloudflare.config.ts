import type { CloudflareConfig } from "@cloudflare/vite-plugin"

export default {
  worker: {
    name: "alexandru-supply",
    entrypoint: "./src/worker.ts",
    compatibilityDate: "2026-09-13",
    compatibilityFlags: ["nodejs_compat"],
    env: {
      PUBLIC_ORIGIN: { type: "text", value: "https://supply.alexandru.so" }
    },
    workersDev: false,
    previewUrls: false
  }
} satisfies CloudflareConfig
