import { defineConfig } from "vite-plus"
import react from "@vitejs/plugin-react"

export default defineConfig({
  server: { host: "localhost", port: 5190, strictPort: true },
  plugins: [react()]
})
