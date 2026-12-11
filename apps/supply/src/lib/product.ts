import { z } from "zod/mini"

/** Item status, as written in each item's front matter. */
export const Status = z.enum(["owned", "wishlist", "retired"])
export type Status = z.infer<typeof Status>

/** Categories, in display order; each item has exactly one. A new one needs an entry here and an icon in `components/controls.tsx`. */
export const Tag = z.enum([
  "books",
  "technology",
  "office",
  "apparel",
  "carry",
  "bedroom",
  "bathroom",
  "kitchen",
  "supplements"
])
export type Tag = z.infer<typeof Tag>

/** Sub groups, in display order. Each belongs to one tag in `TAG_GROUPS` and needs an icon in `components/controls.tsx`. */
export const Group = z.enum([
  "outerwear",
  "layers",
  "knitwear",
  "shirts",
  "tees",
  "bottoms",
  "basics",
  "shoes",
  "sunglasses",
  "watches",
  "accessories",
  "bags",
  "packing",
  "carry-accessories",
  "skin",
  "oral",
  "towels",
  "hair",
  "laundry",
  "bed",
  "bedding",
  "blankets",
  "vitamins",
  "workout"
])
export type Group = z.infer<typeof Group>

/** The sub groups an item with this tag may use; tags without an entry have none. */
export const TAG_GROUPS: Partial<Record<Tag, Group[]>> = {
  apparel: [
    "outerwear",
    "layers",
    "knitwear",
    "shirts",
    "tees",
    "bottoms",
    "basics",
    "shoes",
    "sunglasses",
    "watches",
    "accessories"
  ],
  // Apparel already has "accessories", and ids double as section anchors, so Carry's gets its own.
  carry: ["bags", "packing", "carry-accessories"],
  bathroom: ["skin", "oral", "towels", "hair", "laundry"],
  bedroom: ["bed", "bedding", "blankets"],
  supplements: ["vitamins", "workout"]
}

/** Display names that the id alone can't give, e.g. when an id is prefixed to stay unique. */
const LABELS: Partial<Record<Status | Tag | Group, string>> = {
  "carry-accessories": "Accessories"
}

/** Display name for a status, tag or group id, e.g. "technology" → "Technology". */
export const label = (id: Status | Tag | Group) =>
  LABELS[id] ?? id[0].toUpperCase() + id.slice(1).replaceAll("-", " ")

/** An item's folder name and URL segment. */
export const Slug = z.string().check(z.maxLength(150), z.regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/))

export interface ProductSummary {
  slug: string
  /** Shown above the name in the brand's own casing, e.g. "lululemon"; books have none. */
  brand: string | null
  /**
   * A book's author, shortened from the Author spec in its notes, e.g. "Katie Hafner & Matthew
   * Lyon"; shown where the brand goes. Null for everything else.
   */
  author: string | null
  /** The product's name without its brand, e.g. "Smooth Spacer Jogger", or a book's title. */
  name: string
  status: Status
  tag: Tag
  /** Optional sub group within the tag, e.g. bathroom → skin. */
  group: Group | null
  /** Optional position within the item's group (or tag, without one): 1 is first. Unordered items follow, by name. */
  order: number | null
  /** URL of the item's image, content-addressed so it can be cached forever. */
  image: string
}

export interface ProductDetail extends ProductSummary {
  /** Color, size or edition, shown under the name on the item page. */
  variant: string | null
  link: string | null
  /** Notes rendered to HTML at build time from the item's markdown. */
  notes: string
  /** URL of the item's Open Graph card, rendered at build time. */
  og: string
}

/** The muted line above the name: the brand, or a book's author. */
export const byline = ({ brand, author }: Pick<ProductSummary, "brand" | "author">) =>
  brand ?? author

/**
 * The item on one line, for titles, alt text and search: "lululemon Smooth Spacer Jogger", or
 * "1984 by George Orwell" for a book.
 */
export const fullName = ({
  brand,
  author,
  name
}: Pick<ProductSummary, "brand" | "author" | "name">) =>
  brand ? `${brand} ${name}` : author ? `${name} by ${author}` : name

const sortName = ({ brand, name }: ProductSummary) => (brand ? `${brand} ${name}` : name)

/** Sorts by brand, then name, the way they read (books by title); numbers in names sort by value. */
export const byBrandAndName = (a: ProductSummary, b: ProductSummary) =>
  sortName(a).localeCompare(sortName(b), "en", { numeric: true, sensitivity: "base" })

/** Catalog views, one per status. Collection is the default and carries no URL value. */
export const VIEWS = [
  {
    id: "collection",
    label: "Collection",
    status: "owned",
    // Short enough for one line, so it breaks by hand to match the others.
    headline: "Things I currently\nown and use."
  },
  {
    id: "wishlist",
    label: "Wishlist",
    status: "wishlist",
    headline: "I won't tell anyone when I make it, but there will be signs."
  },
  {
    id: "archive",
    label: "Archive",
    status: "retired",
    headline: "Everything that got replaced by something better."
  }
] as const satisfies { id: string; label: string; status: Status; headline: string }[]
export type View = (typeof VIEWS)[number]["id"]

export const viewOf = (view: View = "collection") => VIEWS.find(({ id }) => id === view)!

export const viewStatus = (view?: View): Status => viewOf(view).status

export const statusView = (status: Status): View => VIEWS.find((view) => view.status === status)!.id
