import { Marked } from "marked"
import { parse as parseYaml } from "yaml"
import { z } from "zod"
import { Group, type ProductDetail, Slug, Status, TAG_GROUPS, Tag } from "../lib/product"

const FrontMatter = z
  .strictObject({
    brand: z.string().trim().min(1).optional(),
    name: z.string().trim().min(1),
    variant: z.string().trim().min(1).optional(),
    status: Status,
    tag: Tag,
    group: z.optional(Group),
    order: z.int().min(1).optional(),
    link: z.url({ protocol: /^https?$/ }).optional()
  })
  .refine(({ tag, group }) => !group || TAG_GROUPS[tag]?.includes(group), {
    path: ["group"],
    message: "group must be one of the tag's groups in TAG_GROUPS"
  })
  // Books show just their title; everything else shows its brand above the name.
  .refine(({ tag, brand }) => (tag === "books") === !brand, {
    path: ["brand"],
    message: "brand is required, except for books, which have none"
  })

const FENCE = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/

const AUTHOR_SPEC = /^- Author:[^\S\r\n]*(.*?)\s*$/m
// Post-nominals after a comma, e.g. "MD", "PhD", "MSCI", "Ph.D.", "Jr.".
const CREDENTIAL = /^(?:(?:[A-Z][a-z]?\.?){2,}|Jr\.?|Sr\.?)$/
const HONORIFIC = /^(?:Dr|Prof)\.?\s+/

/**
 * Shortens a book's Author spec to fit the line above its title: drops translator, editor,
 * illustrator and "with" co-writer clauses, honorifics, post-nominals and romanizations in
 * parentheses, then joins two authors with " & " and cuts three or more to the first "et al.".
 */
export function shortAuthor(spec: string) {
  const main = spec
    .split(";")[0]
    .split(/,?\s+(?:with|translated by|edited by|illustrated by)\s/i)[0]
  const names = main
    .split(/\s*,\s*(?:(?:and|&)\s+)?|\s+(?:and|&)\s+/)
    .map((name) =>
      name
        .replace(HONORIFIC, "")
        .replace(/\s*\([^)]*\)/g, "")
        .trim()
    )
    .filter((name) => name && !CREDENTIAL.test(name))
  if (names.length > 2) return `${names[0]} et al.`
  return names.join(" & ")
}

/** Resolves a file in the item's folder to its public URL, or undefined if it isn't a usable image. */
export type ImageResolver = (file: string) => string | undefined

const escape = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!
  )

/** Parses one `content/<slug>/index.md`; throws a readable error for anything the site can't show. */
/** The item as written; its Open Graph card is added once the whole catalog is loaded. */
export function parseItem(
  slug: string,
  source: string,
  image: ImageResolver
): Omit<ProductDetail, "og"> {
  if (!Slug.safeParse(slug).success)
    throw new Error("folder name must be lowercase words joined by hyphens")
  const match = FENCE.exec(source)
  if (!match) throw new Error("index.md must start with --- front matter ---")
  const result = FrontMatter.safeParse(parseYaml(match[1]))
  if (!result.success) throw new Error(z.prettifyError(result.error))
  const cover = image("image.webp")
  if (!cover) throw new Error("missing image.webp")
  const { brand, name, variant, status, tag, group, order, link } = result.data
  const notes = match[2]
  // A book's author stands in for the brand, taken from the Author spec its notes already have.
  const spec = tag === "books" ? AUTHOR_SPEC.exec(notes)?.[1] : undefined
  const author = spec ? shortAuthor(spec) : ""
  if (tag === "books" && !author) throw new Error("books need an `- Author: …` spec in their notes")
  return {
    slug,
    brand: brand ?? null,
    author: author || null,
    name,
    status,
    tag,
    group: group ?? null,
    order: order ?? null,
    variant: variant ?? null,
    link: link ?? null,
    image: cover,
    notes: renderNotes(notes, image)
  }
}

export function renderNotes(markdown: string, image: ImageResolver): string {
  const missing: string[] = []
  const marked = new Marked({
    gfm: true,
    renderer: {
      // Item pages already use h1 for the name and h2 for "Notes".
      heading({ tokens, depth }) {
        const level = Math.min(depth + 1, 6)
        return `<h${level}>${this.parser.parseInline(tokens)}</h${level}>\n`
      },
      link({ href, tokens }) {
        const text = this.parser.parseInline(tokens)
        return /^https?:\/\//.test(href)
          ? `<a href="${escape(href)}" target="_blank" rel="noreferrer">${text}</a>`
          : text
      },
      image({ href, text }) {
        const src = image(href)
        if (!src) missing.push(href)
        return src ? `<img src="${src}" alt="${escape(text)}" loading="lazy">` : ""
      },
      // Notes are markdown only; raw HTML is shown as text.
      html({ text }) {
        return escape(text)
      }
    }
  })
  const html = marked.parse(markdown, { async: false })
  if (missing.length) throw new Error(`notes reference missing images: ${missing.join(", ")}`)
  return html.trim()
}
