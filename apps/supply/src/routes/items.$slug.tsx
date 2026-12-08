import { createFileRoute, Link, notFound, useCanGoBack, useRouter } from "@tanstack/react-router"
import { useEffect } from "react"
import { useSuspenseQuery } from "@tanstack/react-query"
import { ArrowLeft, ArrowUpRight } from "lucide-react"
import { productQuery } from "../read/queries"
import { CatalogFilters } from "../lib/filters"
import { fullName, Slug, statusView } from "../lib/product"
import { ProductImage, ProductTitle, setCurrentItem } from "../components/product"
import { TagLabel, ViewLabel } from "../components/controls"

export const Route = createFileRoute("/items/$slug")({
  validateSearch: CatalogFilters,
  loader: async ({ context, params }) => {
    if (!Slug.safeParse(params.slug).success) throw notFound()
    const product = await context.queryClient.fetchQuery(productQuery(params.slug))
    if (!product) throw notFound()
    return product
  },
  headers: () => ({ "Cache-Control": "no-store" }),
  head: ({ loaderData: product, match: { context } }) => {
    if (!product) return {}
    const name = fullName(product)
    return {
      meta: [
        { title: `${name} | Supply` },
        { name: "description", content: `${name} in Alexandru's personal collection.` },
        { property: "og:title", content: `${name} | Supply` },
        {
          property: "og:description",
          content: `${name} in Alexandru's personal collection.`
        },
        { property: "og:url", content: `${context.origin}/items/${product.slug}` },
        { property: "og:image", content: `${context.origin}${product.og}` }
      ],
      links: [{ rel: "canonical", href: `${context.origin}/items/${product.slug}` }]
    }
  },
  component: Product
})

function Product() {
  const { slug } = Route.useParams()
  const filters = Route.useSearch()
  const { data: product } = useSuspenseQuery(productQuery(slug))
  const canGoBack = useCanGoBack()
  const router = useRouter()
  // Opened directly too: going back to the grid should land on this item's card.
  useEffect(() => setCurrentItem(slug), [slug])
  if (!product) throw notFound()
  // Links back into the catalog stay in this product's view, even when it was opened directly.
  const productView = statusView(product.status)
  const view = productView === "collection" ? undefined : productView
  return (
    <main id="main" className="page-width pb-16">
      <Link
        to="/"
        search={{ ...filters, view }}
        // A real back restores the grid's scroll, so the image can zoom back into its card;
        // opened directly, it's a plain link home, without the zoom.
        onClick={(event) => {
          if (!canGoBack) return
          event.preventDefault()
          router.history.back()
        }}
        viewTransition={false}
        aria-label="Back to collection"
        className="mt-2 inline-flex size-9 items-center justify-center rounded-full bg-surface transition-opacity hover:opacity-80"
      >
        <ArrowLeft size={16} />
      </Link>
      {/* Stacked on phones; from lg the image sits on the left and stays in view while the details scroll. */}
      <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(360px,440px)] lg:items-start lg:gap-12 xl:grid-cols-[minmax(0,1fr)_480px]">
        <div className="product-stage aspect-square w-full rounded-3xl lg:sticky lg:top-6 lg:max-h-[calc(100svh-9rem)]">
          <ProductImage src={product.image} name={fullName(product)} priority morph />
        </div>
        <div className="min-w-0 lg:pt-2">
          <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted">
            {/* A breadcrumb back into the catalog, styled like the catalog's section headings. */}
            <Link to="/" search={{ view }} className="flex items-center gap-1.5 text-link">
              <ViewLabel view={productView} />
            </Link>
            <span aria-hidden="true">/</span>
            <Link
              to="/"
              search={{ tag: product.tag, view }}
              className="flex items-center gap-1.5 text-link"
            >
              <TagLabel tag={product.tag} />
            </Link>
            {product.group && (
              <>
                <span aria-hidden="true">/</span>
                <Link
                  to="/"
                  search={{ tag: product.tag, view }}
                  hash={product.group}
                  className="flex items-center gap-1.5 text-link"
                >
                  <TagLabel tag={product.group} />
                </Link>
              </>
            )}
          </p>
          <ProductTitle
            product={product}
            as="h1"
            className="mt-1 break-words"
            brandClassName="mt-4 mb-1 text-base leading-6"
            nameClassName="display"
          />
          {product.variant && <p className="mt-2 text-base text-muted">{product.variant}</p>}
          {product.link && (
            <a
              href={product.link}
              target="_blank"
              rel="noreferrer"
              className="mt-6 inline-flex h-10 items-center gap-1.5 rounded-full bg-ink px-4 text-sm font-medium text-page transition-opacity hover:opacity-80"
            >
              Visit product
              <ArrowUpRight size={16} />
            </a>
          )}
          {product.notes && (
            <section aria-labelledby="notes" className="mt-10 border-t border-line pt-8">
              <h2 id="notes" className="text-lg font-medium tracking-[-0.01em]">
                Notes
              </h2>
              {/* Rendered at build time from markdown in the repo, with raw HTML escaped. */}
              <div className="notes mt-4" dangerouslySetInnerHTML={{ __html: product.notes }} />
            </section>
          )}
        </div>
      </div>
    </main>
  )
}
