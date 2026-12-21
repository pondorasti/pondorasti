import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { defineConfig } from "vite-plus"
import react from "@vitejs/plugin-react"
import { symbols } from "./src/symbols"

// The development server asks AppKit for a fixed set of icons once per session.
// The regular web build uses the React fallbacks and contains no Apple assets.
export default defineConfig({
  server: { host: "localhost", port: 5190, strictPort: true },
  plugins: [
    react(),
    {
      name: "local-system-symbols",
      apply: "serve",
      configureServer(server) {
        if (process.platform !== "darwin") return
        const icons = promisify(execFile)(
          "swift",
          ["symbols.swift", ...new Set(Object.values(symbols))],
          { cwd: server.config.root }
        )
          .then(({ stdout }) => stdout)
          .catch(() => "")
        server.middlewares.use("/system-symbols.css", async (_req, res) => {
          res.setHeader("Content-Type", "text/css")
          res.end(await icons)
        })
      },
      transformIndexHtml(html) {
        return process.platform === "darwin"
          ? html.replace("</head>", '<link rel="stylesheet" href="/system-symbols.css" /></head>')
          : html
      }
    }
  ]
})
