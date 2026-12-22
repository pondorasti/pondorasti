import { readdirSync, readFileSync } from "node:fs"
import { expect, test } from "vite-plus/test"
import { providerLogos } from "./icons"
import { symbols } from "./symbols"

test("the web collection has one monochrome SVG per distinct symbol", () => {
  const directory = new URL("./icons/", import.meta.url)
  const expected = new Set(Object.values(symbols).map((name) => name + ".svg"))
  const files = readdirSync(directory).filter((file) => file.endsWith(".svg"))
  expect(new Set(files)).toEqual(expected)
  for (const file of files) {
    const svg = readFileSync(new URL(file, directory), "utf8")
    expect(svg).toContain("viewBox=")
    expect(svg).toContain("currentColor")
    expect(svg).not.toMatch(/<image|<script|data:image/i)
  }
})

test("each provider has a dedicated local logo", () => {
  const files = readdirSync(new URL("../public/logos/", import.meta.url))
  const logos = Object.values(providerLogos)
  expect(new Set(logos).size).toBe(logos.length)
  expect(new Set(logos)).toEqual(new Set(files.map((file) => "/logos/" + file)))
})
