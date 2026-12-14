import { createRoute } from "@tanstack/react-router"
import { rootRoute } from "./__root"
import { useRef, useLayoutEffect } from "react"
import { Button } from "@base-ui/react/button"
import { Toggle } from "@base-ui/react/toggle"
import { ToggleGroup } from "@base-ui/react/toggle-group"
import { LayoutGrid, X } from "lucide-react"
import { products } from "../catalog"
import { CatalogFilters, filterCatalog, sectionsByGroup } from "../lib/filters"
import { Explore } from "../components/explore"
import { TagLabel } from "../components/controls"
import { curate, carouselOrder } from "../lib/display"
import { Tag } from "../lib/product"

export const Route = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  validateSearch: CatalogFilters,
  component: Catalog
})

function Catalog() {
  useLayoutEffect(() => {
    document.title = "Supply | Alexandru's Collection"
  }, [])
  const filters = Route.useSearch()
  const navigate = Route.useNavigate()
  const update = (values: CatalogFilters) => {
    void navigate({ search: { ...filters, focus: undefined, ...values }, resetScroll: false })
  }
  const filtered = filterCatalog(products, filters)
  const used = new Set(products.map((product) => product.tag))
  const tags = Tag.options.filter((t) => used.has(t) || t === filters.tag)
  const categories = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const strip = categories.current
    const selected = strip?.querySelector<HTMLElement>("[data-pressed]")
    if (!strip || !selected) return
    const reveal = () => {
      const button = strip.querySelector<HTMLElement>(":focus") ?? selected
      // Keep the focus outline inside the scroll area, including after a resize.
      const left = button.offsetLeft - strip.scrollLeft
      if (left < 5 || left + button.offsetWidth > strip.clientWidth - 5)
        strip.scrollLeft = button.offsetLeft - (strip.clientWidth - button.offsetWidth) / 2
    }
    const observer = new ResizeObserver(() => {
      // Let the last page snap to a whole button at the left edge as well.
      const last = strip.lastElementChild as HTMLElement
      const end = last.offsetLeft + last.offsetWidth
      const first = Array.from(strip.querySelectorAll("button")).find(
        (button) => end - button.offsetLeft <= strip.clientWidth - 12
      )
      const extra =
        first && end > strip.clientWidth - 6 ? strip.clientWidth - (end - first.offsetLeft) - 6 : 6
      strip.style.setProperty("--end-space", extra + "px")
      reveal()
    })
    observer.observe(strip, { box: "border-box" })
    strip.addEventListener("focusin", reveal)
    return () => {
      strip.removeEventListener("focusin", reveal)
      observer.disconnect()
    }
  }, [filters.tag])
  const items = filters.q
    ? filtered
    : filters.tag
      ? sectionsByGroup(filtered).flatMap((section) => section.products)
      : carouselOrder(curate(filtered))
  return (
    <main id="main" className="world">
      <div className="page-width">
        <div className="filters">
          <ToggleGroup
            ref={categories}
            aria-label="Category"
            value={[filters.tag ?? "all"]}
            onValueChange={(values) => {
              if (values[0]) update({ tag: Tag.safeParse(values[0]).data })
            }}
            className="categories relative no-scrollbar"
          >
            <Toggle value="all" className="pill">
              <LayoutGrid size={15} />
              All
            </Toggle>
            {tags.map((tag) => (
              <Toggle value={tag} key={tag} className="pill">
                <TagLabel tag={tag} />
              </Toggle>
            ))}
          </ToggleGroup>
        </div>
        {items.length ? (
          <Explore
            key={JSON.stringify([filters.tag, filters.q])}
            items={items}
            filters={filters}
            onSelect={(focus) =>
              void navigate({ search: { ...filters, focus }, replace: true, resetScroll: false })
            }
          />
        ) : (
          <div className="explore flex flex-col items-center justify-center">
            <div className="explore-sky" />
            <div className="relative rounded-lg bg-page/85 p-8 text-center">
              <h1 role="status" className="text-xl font-medium">
                No matching items.
              </h1>
              <Button
                className="pill mt-5"
                onClick={() => update({ q: undefined, tag: undefined })}
              >
                <X size={14} />
                Clear filters
              </Button>
            </div>
          </div>
        )}
      </div>
    </main>
  )
}
