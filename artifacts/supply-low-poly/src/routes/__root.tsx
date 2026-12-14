import {
  createRootRoute,
  Link,
  Outlet,
  useNavigate,
  useMatch,
  useSearch
} from "@tanstack/react-router"
import { Tooltip } from "@base-ui/react/tooltip"
import { ArrowLeft, Search, X } from "lucide-react"
import { useEffect, useRef, type RefObject } from "react"
import { GitHubMark, IconLink } from "../components/controls"
export const rootRoute = createRootRoute({
  component: Root,
  notFoundComponent: NotFound
})

function NotFound() {
  return (
    <main id="main" className="page-width py-24">
      <p className="mb-3 text-sm text-muted">404</p>
      <h1 className="display">This item is no longer here.</h1>
      <Link to="/" className="control mt-8">
        <ArrowLeft size={16} />
        Back to the collection
      </Link>
    </main>
  )
}

function SearchBox() {
  const ref = useRef<HTMLInputElement>(null)
  useSearchShortcut(ref)
  const navigate = useNavigate()
  const search = useSearch({ strict: false })
  const product = useMatch({ from: "/items/$slug", shouldThrow: false })
  const update = (q: string) =>
    void navigate({
      to: "/",
      search: {
        tag: search.tag,
        q: q || undefined
      },
      replace: !product
    })
  return (
    <label className="search-box">
      <Search size={16} />
      <input
        ref={ref}
        type="search"
        aria-label="Search collection"
        placeholder="Search items..."
        value={search.q ?? ""}
        onChange={(e) => update(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault()
            update("")
            ref.current?.blur()
          }
        }}
      />
      {search.q ? (
        <button type="button" aria-label="Clear search" onClick={() => update("")}>
          <X size={16} />
        </button>
      ) : (
        <kbd>/</kbd>
      )}
    </label>
  )
}

/** ⌘K / Ctrl+K anywhere, or "/" outside a text field, focuses the search box. */
function useSearchShortcut(ref: RefObject<HTMLInputElement | null>) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const command = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k"
      const slash =
        event.key === "/" &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !(
          event.target instanceof HTMLElement &&
          event.target.closest("input, textarea, select, [contenteditable]")
        )
      if (!command && !slash) return
      event.preventDefault()
      ref.current?.focus()
      ref.current?.select()
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [ref])
}

function Root() {
  return (
    <Tooltip.Provider delay={350}>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-5 focus:top-5 focus:z-50 focus:rounded-full focus:bg-surface focus:px-4 focus:py-2"
      >
        Skip to content
      </a>
      <header className="site-header">
        <div className="page-width toolbar">
          <Link to="/" className="wordmark">
            <img width="36" height="36" src="/favicon.svg" alt="" />
            Supply
          </Link>
          <SearchBox />
          <IconLink
            label="Original Supply project on GitHub"
            href="https://github.com/pondorasti/pondorasti/tree/main/apps/supply"
          >
            <GitHubMark size={21} />
          </IconLink>
        </div>
      </header>
      <Outlet />
      <footer className="page-width flex items-center justify-between border-t border-line py-6 font-mono text-xs text-muted">
        <a className="text-link" href="https://alexandru.so">
          alexandru.so ↗
        </a>
        <a className="text-link" href="#main">
          Back to top ↑
        </a>
      </footer>
    </Tooltip.Provider>
  )
}
