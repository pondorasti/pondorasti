/** Photos are saved at most this many pixels on their long side, by `bun run images`. */
export const PHOTO_MAX_SIDE = 1600
/** WebP quality: plenty for a plate or a label at that size, at about 125 KB a photo. */
export const PHOTO_QUALITY = 75

export interface WebpInfo {
  width: number
  height: number
  /** Whether the file carries EXIF or XMP, where a phone keeps the place a photo was taken. */
  metadata: boolean
}

const ascii = (bytes: Uint8Array, at: number) => String.fromCharCode(...bytes.subarray(at, at + 4))
const uint24 = (bytes: Uint8Array, at: number) =>
  bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16)

/**
 * Reads a WebP's dimensions and whether it carries metadata from its RIFF chunks, without
 * decoding it, so the build can check photos without an image library. Undefined if the bytes
 * aren't a WebP.
 */
export function readWebp(bytes: Uint8Array): WebpInfo | undefined {
  if (bytes.length < 20 || ascii(bytes, 0) !== "RIFF" || ascii(bytes, 8) !== "WEBP") return
  let size: { width: number; height: number } | undefined
  let metadata = false
  for (let at = 12; at + 8 <= bytes.length;) {
    const type = ascii(bytes, at)
    const length = uint24(bytes, at + 4) + bytes[at + 7] * 2 ** 24
    const data = at + 8
    if (type === "VP8X" && !size) {
      size = { width: uint24(bytes, data + 4) + 1, height: uint24(bytes, data + 7) + 1 }
    } else if (type === "VP8 " && !size) {
      size = {
        width: (bytes[data + 6] | (bytes[data + 7] << 8)) & 0x3fff,
        height: (bytes[data + 8] | (bytes[data + 9] << 8)) & 0x3fff
      }
    } else if (type === "VP8L" && !size) {
      // After the 0x2f signature: 14 bits of width − 1, then 14 bits of height − 1.
      const bits = uint24(bytes, data + 1) + bytes[data + 4] * 2 ** 24
      size = { width: (bits & 0x3fff) + 1, height: (Math.floor(bits / 2 ** 14) & 0x3fff) + 1 }
    } else if (type === "EXIF" || type === "XMP ") {
      metadata = true
    }
    // Chunks are padded to an even length.
    at = data + length + (length % 2)
  }
  return size && { ...size, metadata }
}
