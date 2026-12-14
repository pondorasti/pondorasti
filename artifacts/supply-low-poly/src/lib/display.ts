import type { ProductSummary } from "./product"
import { sectionsByGroup, sectionsByTag } from "./filters"

// First items on the landing page and their palette rows in ramps.png.
const featured: Record<string, number> = {
  "apple-macbook-pro-14-inch-m4-max": 0,
  "patagonia-down-sweater-hoody-coal-orange": 1,
  "herman-miller-aeron-chair": 2,
  "asics-megablast-white-orange-glow": 3,
  "apple-watch-series-10": 4,
  "animal-farm": 7,
  "peak-design-everyday-backpack-20l-charcoal": 5,
  "cerave-daily-moisturizing-lotion-19-fl-oz": 6,
  "apple-airpods-pro-3": 1,
  "cremo-body-wash-bourbon-oak": 2,
  "nike-free-metcon-6-total-orange-photo-blue": 0,
  "dyson-purifier-hot-cool-gen1-hp10-white": 3
}
export function stageColor(slug: string) {
  const index =
    featured[slug] ?? Array.from(slug).reduce((hash, c) => (hash * 31 + c.charCodeAt(0)) | 0, 0) & 7
  return { backgroundPositionY: (index * 100) / 7 + "%" }
}

// Mix categories on the landing page. Then deal one item from each tag at
// a time, keeping the catalog's ordering within each group.
export function curate(products: ProductSummary[]) {
  const items = new Map(products.map((p) => [p.slug, p]))
  const result: ProductSummary[] = []
  for (const slug of Object.keys(featured)) {
    const p = items.get(slug)
    if (p) {
      result.push(p)
      items.delete(slug)
    }
  }
  const queues = sectionsByTag([...items.values()]).map((section) =>
    sectionsByGroup(section.products).flatMap((s) => s.products)
  )
  for (let i = 0; i < Math.max(...queues.map((q) => q.length)); i++)
    for (const q of queues) if (q[i]) result.push(q[i])
  return result
}

// The carousel wraps in both directions, so place two picks to the left of
// the opening item as well as those on the right.
export function carouselOrder(products: ProductSummary[]) {
  const picks = ["animal-farm", "asics-megablast-white-orange-glow"]
  const tail = picks.flatMap((slug) => products.find((p) => p.slug === slug) ?? [])
  return [...products.filter((p) => !tail.includes(p)), ...tail]
}
