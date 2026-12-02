// Prepares the meal photos in content/photos/ the way apps/supply prepares its images: each one
// is saved as WebP at most 1600px on its long side, in place, rotated upright and with its
// metadata (EXIF and XMP, where a phone keeps the place a photo was taken) stripped. Drop a photo
// into content/photos/, run `bun run images`, then list the name it prints in content/photos.csv.
// Names become lowercase letters, digits and hyphens: "Photo 2026-10-27 at 13.22.03.jpeg" →
// photo-2026-10-27-at-13-22-03.webp. Photos that are already clean are left alone, or only
// renamed. JPEG, PNG and WebP work everywhere; HEIC, AVIF, TIFF and GIF need macOS or Windows.
import { existsSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs"
import path from "node:path"
import { PHOTOS } from "../src/content/load"
import { PHOTO_MAX_SIDE, PHOTO_QUALITY, readWebp } from "../src/content/webp"

const SOURCE = /\.(avif|gif|heic|jpe?g|png|tiff?|webp)$/i
const folder = path.join(import.meta.dirname, "../content", PHOTOS)

const slug = (name: string) =>
  name
    .replace(SOURCE, "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")

const files = existsSync(folder) ? readdirSync(folder).filter((file) => SOURCE.test(file)) : []
for (const file of files) {
  const source = path.join(folder, file)
  const target = path.join(folder, `${slug(file)}.webp`)
  const info = readWebp(readFileSync(source))
  const clean = info && !info.metadata && Math.max(info.width, info.height) <= PHOTO_MAX_SIDE
  if (clean && source === target) continue
  if (source !== target && existsSync(target)) {
    throw new Error(`${PHOTOS}/${file} would replace ${path.basename(target)}; rename one of them`)
  }
  if (clean) {
    renameSync(source, target)
    console.log(`${PHOTOS}/${file} → ${PHOTOS}/${path.basename(target)}`)
    continue
  }
  // Encode fully before writing, since the target may be the source itself. Bun.Image applies
  // the EXIF orientation and writes no EXIF or XMP of its own.
  const output = await new Bun.Image(source)
    .resize(PHOTO_MAX_SIDE, PHOTO_MAX_SIDE, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: PHOTO_QUALITY })
    .bytes()
  if (readWebp(output)?.metadata !== false) throw new Error(`${file}: metadata survived`)
  await Bun.write(target, output)
  if (target !== source) rmSync(source)
  console.log(`${PHOTOS}/${file} → ${PHOTOS}/${path.basename(target)}`)
}
