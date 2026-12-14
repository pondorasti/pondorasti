import { createRoute, Link, notFound, useCanGoBack, useRouter } from "@tanstack/react-router"
import { rootRoute } from "./__root"
import { useEffect } from "react"
import { ArrowLeft, ArrowUpRight } from "lucide-react"
import { items } from "../catalog"
import { CatalogFilters } from "../lib/filters"
import { fullName } from "../lib/product"
import { Viewer } from "../components/viewer"
import { ProductTitle } from "../components/product"
import { TagLabel, CollectionLabel } from "../components/controls"

export const Route = createRoute({
  getParentRoute: () => rootRoute,
  path: "/items/$slug",
  validateSearch: CatalogFilters,
  loader: ({ params }) => {
    const product = items.find((item) => item.slug === params.slug)
    if (!product) throw notFound()
    return product
  },
  component: Product
})

function Product() {
  const { slug } = Route.useParams()
  const filters = Route.useSearch()
  const product = Route.useLoaderData()
  useEffect(() => {
    document.title = fullName(product) + " | Supply"
  }, [product])
  const canGoBack = useCanGoBack()
  const router = useRouter()
  return (
    <main id="main" className="page-width pb-16">
      <Link
        to="/"
        search={{ ...filters, focus: slug }}
        onClick={(event) => {
          if (!canGoBack) return
          event.preventDefault()
          router.history.back()
        }}
        aria-label="Back to collection"
        className="mt-6 inline-flex gap-2 items-center text-sm text-muted hover:text-ink"
      >
        <ArrowLeft size={16} />
        Back
      </Link>
      {/* Stacked on phones; from lg the image sits on the left and stays in view while the details scroll. */}
      <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(360px,440px)] lg:items-start lg:gap-12 xl:grid-cols-[minmax(0,1fr)_480px]">
        <div className="lg:sticky lg:top-6">
          <Viewer key={slug} product={product} />
          <p className="viewer-hint mt-4 text-center text-xs font-mono text-muted">
            Drag to rotate<span className="hidden sm:inline"> or use the arrow keys</span>
          </p>
        </div>
        <div className="min-w-0 lg:pt-2">
          <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted">
            <Link to="/" className="flex items-center gap-1.5 text-link">
              <CollectionLabel />
            </Link>
            <span aria-hidden="true">/</span>
            <Link
              to="/"
              search={{ tag: product.tag }}
              className="flex items-center gap-1.5 text-link"
            >
              <TagLabel tag={product.tag} />
            </Link>
            {product.group && (
              <>
                <span aria-hidden="true">/</span>
                <Link
                  to="/"
                  search={{ tag: product.tag, focus: slug }}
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
              className="mt-6 inline-flex h-10 items-center gap-1.5 rounded-md bg-accent px-4 text-sm font-semibold text-page transition-opacity hover:opacity-80"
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
