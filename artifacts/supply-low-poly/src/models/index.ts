import type { ProductSummary } from "../lib/product"
import { apparel, carry } from "./apparel"
import { book, household, linens, packageModel } from "./household"
import { Mesh, type Texture } from "./mesh"
import { office } from "./office"
import { technology } from "./technology"
export { renderer } from "./render"

export function model(product: ProductSummary, texture: Texture) {
  const m = new Mesh(texture)
  const { slug, tag, group } = product
  if (tag === "books") book(m, product.pages ?? 320)
  else if (group === "watches" || (tag === "technology" && slug !== "aranet4")) technology(m, slug)
  else if (tag === "office") office(m, slug)
  else if (tag === "apparel") apparel(m, product)
  else if (tag === "carry") carry(m, slug)
  else if (group === "towels" || group === "bedding" || group === "blankets") linens(m, slug)
  else if (household(m, slug) === false) packageModel(m, slug)
  // A triangle across a curved edge can sample just outside the cutout.
  // Extend the nearest opaque texels there after extracting the silhouette.
  if (m.triangles.some((t) => t[3] === -1) && tag !== "books")
    extendEdges(texture, group === "shoes")
  return m
}

function extendEdges({ width, height, data }: Texture, vertical: boolean) {
  const stride = vertical ? width : 1
  const length = vertical ? height : width
  const lines = vertical ? width : height
  for (let i = 0; i < lines; i++) {
    const base = vertical ? i : i * width
    let nearest = -1
    for (let j = 0; j < length; j++) {
      const at = 4 * (base + j * stride)
      if (data[at + 3] > 128) {
        for (let k = nearest + 1; k < j; k++) {
          const src = nearest < 0 || j - k < k - nearest ? at : 4 * (base + nearest * stride)
          data.copyWithin(4 * (base + k * stride), src, src + 4)
        }
        nearest = j
      }
    }
    if (nearest >= 0 && nearest < length - 1) {
      const src = 4 * (base + nearest * stride)
      for (let j = nearest + 1; j < length; j++)
        data.copyWithin(4 * (base + j * stride), src, src + 4)
    }
  }
}
