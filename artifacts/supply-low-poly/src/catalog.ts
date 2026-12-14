import collection from "./collection.json"
import type { ProductDetail } from "./lib/product"

export const items = collection as ProductDetail[]
export const products = items.map(
  ({ slug, brand, author, pages, name, status, tag, group, order, image }) => ({
    slug,
    brand,
    author,
    pages,
    name,
    status,
    tag,
    group,
    order,
    image
  })
)
