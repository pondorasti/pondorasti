import { lazy, Suspense, useEffect, useState, type ReactNode } from "react"
import { Dialog } from "@base-ui/react/dialog"
import { Drawer } from "@base-ui/react/drawer"
import { useMediaQuery } from "@base-ui/react/unstable-use-media-query"
import { Outlet, useLocation } from "@tanstack/react-router"
import { CATS, formatDate, type Marker, type Reading } from "./labs"
import type { HealthRecord } from "./records"
import { DashboardToolbar } from "./toolbar"
import { nav, Sidebar } from "./sidebar"

const CommandPalette = lazy(() => import("./palette"))

type LayoutProps = {
  marker?: Marker
  reading?: Reading
  report?: HealthRecord
  category?: Marker["cat"]
  children?: ReactNode
}

export function Layout({ marker, reading, report, category, children }: LayoutProps) {
  const mobile = useMediaQuery("(max-width: 820px)", { noSsr: true })
  const [collapsed, setCollapsed] = useState(false)
  const [overlay, setOverlay] = useState<"drawer" | "palette" | null>(null)
  const openPalette = () => setOverlay("palette")
  const close = () => setOverlay(null)
  if (!mobile && overlay === "drawer") close()
  const pathname = useLocation({ select: (location) => location.pathname })
  const title =
    (reading && formatDate(reading.date, !mobile)) ??
    marker?.name ??
    report?.title ??
    (category && CATS[category].name) ??
    nav.find(([path]) => path === pathname)?.[1] ??
    (pathname === "/search" ? "Search" : "Biomarkers")
  const expanded = !mobile && !collapsed

  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        if (e.repeat) return
        setOverlay((current) => (current === "palette" ? null : "palette"))
      }
    }
    window.addEventListener("keydown", shortcut)
    return () => window.removeEventListener("keydown", shortcut)
  }, [])
  return (
    <div className="app" data-expanded={expanded}>
      <Dialog.Root
        open={overlay === "palette"}
        onOpenChange={(open) => setOverlay(open ? "palette" : null)}
      >
        <Dialog.Portal>
          <Suspense fallback={null}>
            <Dialog.Backdrop className="scrim" />
            <CommandPalette close={close} />
          </Suspense>
        </Dialog.Portal>
      </Dialog.Root>
      <Drawer.Root
        open={overlay === "drawer"}
        onOpenChange={(open) => setOverlay(open ? "drawer" : null)}
        swipeDirection="left"
      >
        <DashboardToolbar
          mobile={mobile}
          expanded={expanded}
          toggle={() => setCollapsed((value) => !value)}
          search={openPalette}
          title={title}
          marker={marker}
          reading={reading}
          report={report}
        >
          {children}
        </DashboardToolbar>
        <div className="workspace">
          {mobile ? (
            <Drawer.Portal>
              <Drawer.Backdrop className="scrim drawer-scrim" />
              <Drawer.Viewport className="drawer-viewport">
                <Drawer.Popup
                  finalFocus={overlay !== "palette"}
                  className="sidebar drawer"
                  aria-label="Biomarkers navigation"
                >
                  <Sidebar openPalette={openPalette} category={marker?.cat} close={close} />
                </Drawer.Popup>
              </Drawer.Viewport>
            </Drawer.Portal>
          ) : (
            <aside className="sidebar" inert={collapsed}>
              <Sidebar openPalette={openPalette} category={marker?.cat} />
            </aside>
          )}
          <main data-scroll-restoration-id="biomarkers">
            <div className={"page" + (marker || report ? " detail" : "")}>
              <Outlet />
            </div>
          </main>
        </div>
      </Drawer.Root>
    </div>
  )
}
