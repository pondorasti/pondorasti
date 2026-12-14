import { fileURLToPath } from "node:url"
import sharp from "sharp"
import { describe, expect, it } from "vite-plus/test"
import { items } from "../catalog"
import { curate, carouselOrder } from "../lib/display"
import { model } from "./index"
import { renderer } from "./render"

describe("3D inventory", () => {
  it("shows each owned item exactly once", () => {
    const slugs = carouselOrder(curate(items)).map((p) => p.slug)
    expect(slugs.sort()).toEqual(items.map((p) => p.slug).sort())
    expect(new Set(slugs).size).toBe(items.length)
    expect(items.every((p) => p.status === "owned")).toBe(true)
  })
  it.each(items)("renders $slug from the front, side and back", async (item) => {
    const { data, info } = await sharp(
      fileURLToPath(new URL("../../public" + item.image, import.meta.url))
    )
      .ensureAlpha()
      .resize(160, 160, { fit: "inside" })
      .raw()
      .toBuffer({ resolveWithObject: true })
    const mesh = model(item, {
      width: info.width,
      height: info.height,
      data: new Uint8ClampedArray(data)
    })
    expect(mesh.triangles.length).toBeGreaterThan(0)
    expect(mesh.vertices.every((point) => point.every(Number.isFinite))).toBe(true)
    const frame = { width: 80, height: 80, data: new Uint8ClampedArray(80 * 80 * 4) }
    const draw = renderer(mesh, frame)
    for (const yaw of [0, Math.PI / 2, Math.PI]) {
      draw(yaw, 0.2)
      expect(frame.data.some((v, i) => i % 4 === 3 && v === 255)).toBe(true)
    }
  })
})
