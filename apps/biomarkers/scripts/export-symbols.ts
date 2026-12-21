import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { symbols } from "../src/symbols"

if (process.platform !== "darwin") {
  console.error("Exporting SF Symbols requires macOS and Swift. Web builds use src/icons directly.")
  process.exit(1)
}

const names = [...new Set(Object.values(symbols))]
const output = new URL("../.sf-symbols/", import.meta.url)
const temp = mkdtempSync(join(tmpdir(), "biomarkers-icons-"))
try {
  const pdf = join(temp, "symbols.pdf")
  execFileSync("swift", ["-swift-version", "6", "symbols.swift", pdf, ...names], {
    cwd: new URL("../", import.meta.url),
    stdio: "inherit"
  })
  execFileSync("mutool", ["draw", "-q", "-o", join(temp, "%d.svg"), pdf], { stdio: "inherit" })

  const files = names.map((name, i) => {
    const svg = readFileSync(join(temp, `${i + 1}.svg`), "utf8")
    if (!svg.includes("<path") || /<image|data:image/i.test(svg)) {
      throw new Error(`Expected vector paths for ${name}`)
    }
    return { name, svg }
  })
  mkdirSync(output, { recursive: true })
  for (const { name, svg } of files) writeFileSync(new URL(name + ".svg", output), svg)
  console.log(`Exported ${files.length} reference SVGs to ${output.pathname}`)
} finally {
  rmSync(temp, { recursive: true })
}
