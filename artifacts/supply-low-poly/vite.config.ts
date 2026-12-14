import { defineConfig } from "vite-plus"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"
import { copyFileSync, mkdirSync } from "node:fs"
import { join } from "node:path"
import items from "./src/collection.json"

export default defineConfig({
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: { groups: [{ name: "collection", test: /collection\.json$/ }] }
      }
    }
  },
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "supply-item-pages",
      apply: "build",
      // Give each item a direct entry point on static hosts without an SPA rewrite.
      writeBundle({ dir }) {
        if (!dir) return
        for (const { slug } of items) {
          if (!/^[a-z0-9-]+$/.test(slug)) throw new Error("Invalid item slug")
          const folder = join(dir, "items", slug)
          mkdirSync(folder, { recursive: true })
          copyFileSync(join(dir, "index.html"), join(folder, "index.html"))
        }
      }
    }
  ],
  fmt: { semi: false, trailingComma: "none", printWidth: 100 }
})
