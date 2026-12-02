import { createHash } from "node:crypto"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import type { EnergyDay, Entry, Photo, WeighIn } from "../lib/nutrition"
import { parseEnergy, parseMeals, parsePhotos, parseWeighIns, type PhotoRow } from "./parse"
import { PHOTO_MAX_SIDE, readWebp } from "./webp"

export interface Content {
  /** Oldest first; rows at the same date and time keep their file order. */
  meals: Entry[]
  /** Oldest first. */
  weighIns: WeighIn[]
  /** Oldest first, one row per day. */
  energy: EnergyDay[]
  /** Oldest first; photos of the same meal keep their file order. */
  photos: Photo[]
}

/** The photos' folder, inside `content/`. */
export const PHOTOS = "photos"
const PHOTO_NAME = /^[\w-]+\.webp$/

const byTime = <T extends { date: string; time?: string }>(a: T, b: T) =>
  a.date.localeCompare(b.date) || (a.time ?? "").localeCompare(b.time ?? "")

/**
 * Reads and validates every CSV and photo; throws once, listing every problem in any file.
 * `images` maps each photo's public URL to the file it serves.
 */
export function loadContent(dir: string): Content & { images: Map<string, string> } {
  const errors: string[] = []
  const read = <T extends { date: string; time?: string }>(
    file: string,
    parse: (text: string, file: string) => T[]
  ): T[] => {
    try {
      return parse(readFileSync(path.join(dir, file), "utf8"), `content/${file}`).sort(byTime)
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error))
      return []
    }
  }
  const meals = read("meals.csv", parseMeals)
  const weighIns = read("weigh-ins.csv", parseWeighIns)
  const energy = read("energy.csv", parseEnergy)
  const rows = read("photos.csv", parsePhotos)
  const { photos, images } = resolvePhotos(dir, rows, meals, errors)
  if (errors.length) throw new Error(`Invalid content:\n${errors.join("\n")}`)
  return { meals, weighIns, energy, photos, images }
}

/**
 * Checks each `photos.csv` row against its file and `meals.csv`, and every file in `photos/`
 * against `photos.csv`, so a photo can't point at nothing or sit in the repo unused.
 */
function resolvePhotos(dir: string, rows: PhotoRow[], meals: Entry[], errors: string[]) {
  const folder = path.join(dir, PHOTOS)
  const photos: Photo[] = []
  const images = new Map<string, string>()
  const listed = new Set<string>()
  const logged = new Set(meals.map((entry) => `${entry.date} ${entry.time} ${entry.meal}`))
  for (const { line, date, time, meal, file } of rows) {
    const at = `content/photos.csv:${line}`
    if (listed.has(file)) {
      errors.push(`${at}: file: ${file} is listed more than once`)
      continue
    }
    listed.add(file)
    if (!logged.has(`${date} ${time} ${meal}`)) {
      errors.push(`${at}: meal: no ${meal} is logged at ${date} ${time} in meals.csv`)
    }
    if (!PHOTO_NAME.test(file)) {
      errors.push(`${at}: file: expected a .webp name of letters, digits, - and _, got ${file}`)
      continue
    }
    const source = path.join(folder, file)
    if (!existsSync(source)) {
      errors.push(`${at}: file: content/${PHOTOS}/${file} doesn't exist`)
      continue
    }
    const bytes = readFileSync(source)
    const info = readWebp(bytes)
    if (!info) {
      errors.push(`${at}: file: content/${PHOTOS}/${file} isn't a WebP image`)
      continue
    }
    if (info.metadata || Math.max(info.width, info.height) > PHOTO_MAX_SIDE) {
      errors.push(
        `${at}: file: content/${PHOTOS}/${file} ${info.metadata ? "has EXIF or XMP metadata" : `is over ${PHOTO_MAX_SIDE}px`}; run \`bun run images\``
      )
      continue
    }
    const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 16)
    const src = `/images/${hash}.webp`
    images.set(src, source)
    photos.push({ date, time, meal, src, width: info.width, height: info.height })
  }
  if (existsSync(folder)) {
    for (const file of readdirSync(folder).sort()) {
      if (file.startsWith(".") || listed.has(file)) continue
      errors.push(
        PHOTO_NAME.test(file)
          ? `content/${PHOTOS}/${file}: not listed in photos.csv`
          : `content/${PHOTOS}/${file}: not a WebP yet; run \`bun run images\``
      )
    }
  }
  // Stable, so photos of one meal keep their file order.
  return { photos: photos.sort(byTime), images }
}
