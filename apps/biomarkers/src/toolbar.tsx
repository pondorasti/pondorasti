import { Drawer } from "@base-ui/react/drawer"
import { Toolbar } from "@base-ui/react/toolbar"
import { Toggle } from "@base-ui/react/toggle"
import { ToggleGroup } from "@base-ui/react/toggle-group"
import { Link, useCanGoBack, useRouter } from "@tanstack/react-router"
import { lazy, Suspense, useEffect, useState, type ReactNode } from "react"
import { Icon } from "./icons"
import { CATS, type Marker, type Reading, type Report } from "./labs"
import type { ChartOptions } from "./plot"

const toolbarIconSize = 18

// Explicit tab stops keep every control reachable by Tab alongside Base UI's arrow navigation.
export function ChartTools({
  period,
  range,
  change
}: ChartOptions & { change: (value: ChartOptions) => void }) {
  return (
    <>
      <ToggleGroup
        className="tool-segments"
        data-period={period}
        aria-label="Time period"
        value={[period]}
        onValueChange={([next]) => {
          if (next) change({ period: next, range })
        }}
      >
        <Toggle tabIndex={0} value="1Y" title="Last year">
          1Y
        </Toggle>
        <Toggle tabIndex={0} value="3Y" title="Last three years">
          3Y
        </Toggle>
        <Toggle tabIndex={0} value="All" title="All measurements">
          All
        </Toggle>
      </ToggleGroup>
      <Toolbar.Button
        tabIndex={0}
        className="tool tool-range"
        aria-label="Reference range"
        aria-pressed={range}
        title={range ? "Hide reference range" : "Show reference range"}
        onClick={() => change({ period, range: !range })}
      >
        <svg
          width={toolbarIconSize}
          height={toolbarIconSize}
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <rect x="2" y="7" width="20" height="10" rx="1" fill="currentColor" opacity=".35" />
          <path
            d="M3 6.5h18M3 17.5h18"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
        <span>Range</span>
      </Toolbar.Button>
    </>
  )
}

function HistoryButtons() {
  const { history } = useRouter()
  const canGoBack = useCanGoBack()
  const [canGoForward, setCanGoForward] = useState(() => window.navigation?.canGoForward ?? false)
  useEffect(() => {
    const navigation = window.navigation
    if (navigation) {
      const update = () => setCanGoForward(navigation.canGoForward)
      navigation.addEventListener("currententrychange", update)
      return () => navigation.removeEventListener("currententrychange", update)
    }
    // Older browsers expose no forward count. A push discards the old forward branch.
    let lastIndex = history.location.state.__TSR_index
    return history.subscribe(({ location, action }) => {
      const index = location.state.__TSR_index
      lastIndex = action.type === "PUSH" ? index : Math.max(lastIndex, index)
      setCanGoForward(index < lastIndex)
    })
  }, [history])
  return (
    <Toolbar.Group className="tool-history" aria-label="History">
      <Toolbar.Button
        tabIndex={0}
        className="back"
        aria-label="Back"
        title="Back"
        disabled={!canGoBack}
        focusableWhenDisabled={false}
        onClick={() => history.back()}
      >
        <Icon name="back" size={toolbarIconSize} />
      </Toolbar.Button>
      <Toolbar.Button
        tabIndex={0}
        className="forward"
        aria-label="Forward"
        title="Forward"
        disabled={!canGoForward}
        focusableWhenDisabled={false}
        onClick={() => history.forward()}
      >
        <Icon name="next" size={toolbarIconSize} />
      </Toolbar.Button>
    </Toolbar.Group>
  )
}

function SidebarButton({
  expanded,
  mobile,
  toggle
}: {
  expanded: boolean
  mobile?: boolean
  toggle: () => void
}) {
  const label = expanded ? "Hide sidebar" : "Show sidebar"
  return (
    <Toolbar.Button
      tabIndex={0}
      className="tool tool-circle"
      title={label}
      aria-label={label}
      aria-expanded={expanded}
      render={mobile ? <Drawer.Trigger /> : undefined}
      onClick={mobile ? undefined : toggle}
    >
      <Icon name="sidebar" size={toolbarIconSize} />
    </Toolbar.Button>
  )
}

function SearchButton({ search }: { search: () => void }) {
  return (
    <Toolbar.Button
      tabIndex={0}
      className="tool tool-circle"
      aria-label="Search"
      title="Search (⌘K)"
      aria-haspopup="dialog"
      onClick={search}
    >
      <Icon name="search" size={toolbarIconSize} />
    </Toolbar.Button>
  )
}

export function DrawerToolbar({ close, search }: { close: () => void; search: () => void }) {
  return (
    <Toolbar.Root className="dashboard-toolbar" aria-label="Sidebar">
      <div className="toolbar-side">
        <SidebarButton expanded toggle={close} />
        <SearchButton search={search} />
      </div>
    </Toolbar.Root>
  )
}

const DocumentMenu = lazy(() => import("./document-menu"))

function OriginalPDF({ href }: { href: string }) {
  return (
    <Toolbar.Link
      tabIndex={0}
      href={href}
      target="_blank"
      rel="noreferrer"
      className="tool source-button"
      aria-label="Open Original PDF"
      title="Open Original PDF"
    >
      <span>
        <span className="pdf-prefix">Open Original </span>PDF
      </span>
      <Icon name="external" size={toolbarIconSize} />
    </Toolbar.Link>
  )
}

function ReportDocuments({ report }: { report: Report }) {
  if (report.documents.length === 1) {
    return <OriginalPDF href={report.documents[0].href} />
  }
  return (
    <Suspense fallback={null}>
      <DocumentMenu report={report} />
    </Suspense>
  )
}

type ToolbarProps = {
  expanded: boolean
  mobile: boolean
  toggle: () => void
  search: () => void
  title: string
  marker?: Marker
  reading?: Reading
  report?: Report
  children?: ReactNode
}

export function DashboardToolbar({
  expanded,
  mobile,
  toggle,
  search,
  title,
  marker,
  reading,
  report,
  children
}: ToolbarProps) {
  const detail = !!(marker || report)
  return (
    <Toolbar.Root className="dashboard-toolbar" aria-label="Biomarkers toolbar">
      <div className="toolbar-side">
        <SidebarButton expanded={expanded} mobile={mobile} toggle={toggle} />
        <SearchButton search={search} />
      </div>
      <div className="toolbar-main" data-detail={detail}>
        <HistoryButtons />
        <div className="toolbar-path">
          {marker && reading ? (
            <Toolbar.Link
              tabIndex={0}
              render={
                <Link
                  to="/results/$id"
                  params={{ id: marker.id }}
                  state={{ sampleKey: reading.reportKey }}
                />
              }
            >
              {marker.name}
            </Toolbar.Link>
          ) : (
            marker && (
              <Toolbar.Link
                tabIndex={0}
                render={<Link to="/categories/$category" params={{ category: marker.cat }} />}
              >
                {CATS[marker.cat].name}
              </Toolbar.Link>
            )
          )}
          {report && (
            <Toolbar.Link tabIndex={0} render={<Link to="/reports" />}>
              Lab Reports
            </Toolbar.Link>
          )}
          {detail && <Icon name="next" size={12} />}
          <span className="toolbar-title">{title}</span>
        </div>
        <div className="toolbar-actions">
          {children}
          {report && <ReportDocuments report={report} />}
        </div>
      </div>
    </Toolbar.Root>
  )
}
