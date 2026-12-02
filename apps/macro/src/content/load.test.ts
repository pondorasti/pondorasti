import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vite-plus/test"
import { loadContent } from "./load"

describe("repo content", () => {
  it("loads every CSV and photo, sorted oldest first", () => {
    const { meals, weighIns, energy, photos, images } = loadContent(
      fileURLToPath(new URL("../../content", import.meta.url))
    )
    expect(meals.length).toBeGreaterThan(0)
    expect(weighIns.length).toBeGreaterThan(0)
    expect(energy.length).toBeGreaterThan(0)
    expect(photos.length).toBeGreaterThan(0)
    for (const rows of [meals, weighIns, energy, photos]) {
      const keys = rows.map((row) => `${row.date} ${"time" in row ? row.time : ""}`)
      expect(keys).toEqual([...keys].sort())
    }
    expect(new Set(photos.map((photo) => photo.src))).toEqual(new Set(images.keys()))
  })
})

/** The smallest WebP `readWebp` accepts: a VP8X canvas of `width` × `height`, and `extra` chunks. */
function webp(width: number, height: number, extra = "") {
  const uint24 = (value: number) => [value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff]
  const vp8x = [0, 0, 0, 0, ...uint24(width - 1), ...uint24(height - 1)]
  const chunk = (type: string, data: number[]) => [
    ...Buffer.from(type),
    data.length,
    0,
    0,
    0,
    ...data
  ]
  const body = [
    ...chunk("VP8X", vp8x),
    ...chunk("VP8 ", []),
    ...(extra ? chunk(extra, [0, 0]) : [])
  ]
  return Buffer.from([
    ...Buffer.from("RIFF"),
    4 + body.length,
    0,
    0,
    0,
    ...Buffer.from("WEBP"),
    ...body
  ])
}

function fixture(photosCsv: string, files: Record<string, Buffer>) {
  const dir = mkdtempSync(path.join(tmpdir(), "macro-content-"))
  writeFileSync(
    path.join(dir, "meals.csv"),
    "date,time,meal,item,kcal,protein_g,carbs_g,fat_g,fiber_g\n2026-10-27,13:22,lunch,Schnitzel,784,46,44,46.3,4\n"
  )
  writeFileSync(path.join(dir, "weigh-ins.csv"), "date,time,kg\n")
  writeFileSync(path.join(dir, "energy.csv"), "date,resting_kcal,active_kcal\n")
  writeFileSync(path.join(dir, "photos.csv"), `date,time,meal,file\n${photosCsv}`)
  mkdirSync(path.join(dir, "photos"))
  for (const [name, bytes] of Object.entries(files))
    writeFileSync(path.join(dir, "photos", name), bytes)
  return dir
}

describe("photos", () => {
  it("serves each photo at a content-addressed URL with its size", () => {
    const { photos, images } = loadContent(
      fixture("2026-10-27,13:22,lunch,a.webp\n", { "a.webp": webp(1200, 1600) })
    )
    expect(photos).toEqual([
      {
        date: "2026-10-27",
        time: "13:22",
        meal: "lunch",
        src: expect.stringMatching(/^\/images\/[0-9a-f]{16}\.webp$/),
        width: 1200,
        height: 1600
      }
    ])
    expect([...images.keys()]).toEqual([photos[0].src])
  })

  it("lists every row and file that doesn't line up", () => {
    const dir = fixture(
      [
        "2026-10-27,13:22,dinner,a.webp",
        "2026-10-27,13:22,lunch,a.webp",
        "2026-10-27,13:22,lunch,missing.webp",
        "2026-10-27,13:22,lunch,Photo 1.jpg",
        "2026-10-27,13:22,lunch,big.webp",
        "2026-10-27,13:22,lunch,located.webp",
        ""
      ].join("\n"),
      {
        "a.webp": webp(1200, 1600),
        "big.webp": webp(3024, 4032),
        "located.webp": webp(1200, 1600, "EXIF"),
        "unlisted.webp": webp(1200, 1600),
        "IMG_0001.HEIC": Buffer.from("heic")
      }
    )
    expect(() => loadContent(dir)).toThrow(
      [
        "Invalid content:",
        "content/photos.csv:2: meal: no dinner is logged at 2026-10-27 13:22 in meals.csv",
        "content/photos.csv:3: file: a.webp is listed more than once",
        "content/photos.csv:4: file: content/photos/missing.webp doesn't exist",
        "content/photos.csv:5: file: expected a .webp name of letters, digits, - and _, got Photo 1.jpg",
        "content/photos.csv:6: file: content/photos/big.webp is over 1600px; run `bun run images`",
        "content/photos.csv:7: file: content/photos/located.webp has EXIF or XMP metadata; run `bun run images`",
        "content/photos/IMG_0001.HEIC: not a WebP yet; run `bun run images`",
        "content/photos/unlisted.webp: not listed in photos.csv"
      ].join("\n")
    )
  })
})
