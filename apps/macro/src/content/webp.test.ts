import { describe, expect, it } from "vite-plus/test"
import { readWebp } from "./webp"

const bytes = (text: string) => Array.from(new TextEncoder().encode(text))
const uint32 = (value: number) => [0, 8, 16, 24].map((shift) => (value >> shift) & 0xff)

/** A RIFF WebP of the given chunks, each `[fourcc, data]`. */
function webp(...chunks: [string, number[]][]) {
  const body = chunks.flatMap(([type, data]) => [
    ...bytes(type),
    ...uint32(data.length),
    ...data,
    ...(data.length % 2 ? [0] : [])
  ])
  return new Uint8Array([...bytes("RIFF"), ...uint32(4 + body.length), ...bytes("WEBP"), ...body])
}

const uint24 = (value: number) => [value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff]

describe("readWebp", () => {
  it("reads the canvas of an extended WebP and spots EXIF and XMP", () => {
    const vp8x = (flags: number) => [flags, 0, 0, 0, ...uint24(1199), ...uint24(1599)]
    expect(readWebp(webp(["VP8X", vp8x(0x20)], ["ICCP", [1, 2, 3]], ["VP8 ", []]))).toEqual({
      width: 1200,
      height: 1600,
      metadata: false
    })
    expect(readWebp(webp(["VP8X", vp8x(0x08)], ["VP8 ", []], ["EXIF", [1]]))?.metadata).toBe(true)
    expect(readWebp(webp(["VP8X", vp8x(0x04)], ["VP8 ", []], ["XMP ", [1]]))?.metadata).toBe(true)
  })

  it("reads simple lossy and lossless WebPs", () => {
    // Frame tag, start code, then 14-bit width and height.
    const lossy = [0, 0, 0, 0x9d, 0x01, 0x2a, 0x40, 0x06, 0xb0, 0x04]
    expect(readWebp(webp(["VP8 ", lossy]))).toEqual({ width: 1600, height: 1200, metadata: false })
    // Signature, then 14 bits of width − 1 and 14 bits of height − 1.
    const bits = 99 + 49 * 2 ** 14
    const lossless = [0x2f, bits & 0xff, (bits >> 8) & 0xff, (bits >> 16) & 0xff, bits >>> 24]
    expect(readWebp(webp(["VP8L", lossless]))).toEqual({ width: 100, height: 50, metadata: false })
  })

  it("rejects anything else", () => {
    expect(readWebp(new TextEncoder().encode("\x89PNG\r\n\x1a\n not a webp at all"))).toBe(
      undefined
    )
  })
})
