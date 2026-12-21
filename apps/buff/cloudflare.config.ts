import type { CloudflareConfig } from "@cloudflare/vite-plugin"

export default {
  worker: {
    name: "alexandru-buff",
    entrypoint: "@tanstack/react-start/server-entry",
    compatibilityDate: "2026-09-13",
    compatibilityFlags: ["nodejs_compat"],
    workersDev: false,
    previewUrls: false
  }
} satisfies CloudflareConfig
