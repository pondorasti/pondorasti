import { useEffect, type ReactNode } from "react"
import {
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  notFound,
  useLocation
} from "@tanstack/react-router"
import {
  hasChart,
  markerById,
  categories,
  CATS,
  formatDate,
  findReport,
  markers,
  latestByCategory,
  searchMarkers
} from "./labs"
import { findRecord } from "./records"
import { StudyDetails } from "./study"
import { Layout } from "./layout"
import { ChartTools } from "./toolbar"
import type { ChartOptions } from "./plot"
import { Summary } from "./summary"
import { CategorySections, MarkerList } from "./results"
import { MarkerDetails, ReadingDetails } from "./details"
import { Reports, ReportDetails } from "./reports"
import { Allergies } from "./allergies"

function Page({
  title,
  documentTitle = title,
  children
}: {
  title: string
  documentTitle?: string
  children: ReactNode
}) {
  useEffect(() => {
    document.title = documentTitle + " · Biomarkers"
  }, [documentTitle])
  return (
    <>
      <header>
        <h1>{title}</h1>
      </header>
      {children}
    </>
  )
}

function useChartOptions(): ChartOptions {
  const { period = "All", range = true } = resultRoute.useSearch()
  return { period, range }
}

function ResultTools() {
  const current = useChartOptions()
  const navigate = resultRoute.useNavigate()
  return (
    <ChartTools
      {...current}
      change={(options) =>
        void navigate({
          search: {
            period: options.period === "All" ? undefined : options.period,
            range: options.range ? undefined : false
          },
          state: (prev) => prev,
          replace: true,
          resetScroll: false
        })
      }
    />
  )
}

function ResultPage() {
  const marker = resultRoute.useLoaderData()
  const options = useChartOptions()
  const sampleKey = useLocation({ select: (location) => location.state.sampleKey })
  return (
    <Page title={marker.name}>
      <MarkerDetails key={marker.id} marker={marker} sampleKey={sampleKey} {...options} />
    </Page>
  )
}

function App() {
  const record = readingRoute.useMatch({ shouldThrow: false })?.loaderData
  const marker = resultRoute.useMatch({ shouldThrow: false })?.loaderData ?? record?.marker
  const report = reportRoute.useMatch({ shouldThrow: false })?.loaderData
  const cat = categoryRoute.useMatch({ shouldThrow: false })?.loaderData
  const sampleKey = useLocation({ select: (location) => location.state.sampleKey })
  return (
    <Layout marker={marker} reading={record?.reading} report={report} category={cat}>
      {marker && !record && hasChart(marker, sampleKey) && <ResultTools />}
    </Layout>
  )
}

const rootRoute = createRootRoute({
  component: App,
  notFoundComponent: () => (
    <Page title="Page not found">
      <Link to="/">Return to Summary</Link>
    </Page>
  )
})
const parent = () => rootRoute
const summaryRoute = createRoute({
  getParentRoute: parent,
  path: "/",
  component: () => (
    <Page title="Summary">
      <Summary />
    </Page>
  )
})
const allRoute = createRoute({
  getParentRoute: parent,
  path: "/results",
  component: () => (
    <Page title="All Results">
      <CategorySections groups={latestByCategory} />
    </Page>
  )
})
const reportsRoute = createRoute({
  getParentRoute: parent,
  path: "/reports",
  validateSearch: (params: Record<string, unknown>): { view?: "counts" } =>
    params.view === "counts" ? { view: "counts" } : {},
  component: function ReportsPage() {
    const { view } = reportsRoute.useSearch()
    return (
      <Page title="Records">
        <Reports view={view ?? "bars"} />
      </Page>
    )
  }
})
const reportRoute = createRoute({
  getParentRoute: parent,
  path: "/reports/$source/$date",
  loader: ({ params }) => {
    const report = findRecord(params.source, params.date)
    if (!report) throw notFound()
    return report
  },
  component: function ReportPage() {
    const report = reportRoute.useLoaderData()
    return (
      <Page title={report.title}>
        {"kind" in report ? (
          <StudyDetails key={report.key} study={report} />
        ) : (
          <ReportDetails report={report} />
        )}
      </Page>
    )
  }
})
const foodRoute = createRoute({
  getParentRoute: parent,
  path: "/allergies",
  component: () => (
    <Page title="Allergies & Food">
      <Allergies />
    </Page>
  )
})
const categoryRoute = createRoute({
  getParentRoute: parent,
  path: "/categories/$category",
  loader: ({ params }) => {
    const cat = categories.find((c) => c === params.category)
    if (!cat) throw notFound()
    return cat
  },
  component: function CategoryPage() {
    const cat = categoryRoute.useLoaderData()
    const items = markers.filter((m) => m.cat === cat)
    return (
      <Page title={CATS[cat].name}>
        <MarkerList items={items} />
      </Page>
    )
  }
})
const searchRoute = createRoute({
  getParentRoute: parent,
  path: "/search",
  validateSearch: (params: Record<string, unknown>) => ({
    q: typeof params.q === "string" ? params.q : ""
  }),
  component: function SearchPage() {
    const { q } = searchRoute.useSearch()
    return (
      <Page title="Search">
        <MarkerList items={searchMarkers(q)} />
      </Page>
    )
  }
})
const resultRoute = createRoute({
  getParentRoute: parent,
  path: "/results/$id",
  validateSearch: (params: Record<string, unknown>): Partial<ChartOptions> => ({
    period: params.period === "1Y" || params.period === "3Y" ? params.period : undefined,
    range: params.range === false ? false : undefined
  }),
  loader: ({ params }) => {
    const marker = markerById.get(params.id)
    if (!marker) throw notFound()
    return marker
  },
  component: ResultPage
})
const readingRoute = createRoute({
  getParentRoute: parent,
  path: "/results/$id/$source/$date",
  loader: ({ params: { id, source, date } }) => {
    const report = findReport(source, date)
    const result = report?.results.find(({ marker }) => marker.id === id)
    if (!report || !result) throw notFound()
    return { ...result, report }
  },
  component: function ReadingPage() {
    const { marker, reading, report } = readingRoute.useLoaderData()
    return (
      <Page title={marker.name} documentTitle={`${marker.name} · ${formatDate(reading.date)}`}>
        <ReadingDetails reading={reading} report={report} />
      </Page>
    )
  }
})

const smoothScroll = window.matchMedia("(prefers-reduced-motion: no-preference)")
export const router = createRouter({
  routeTree: rootRoute.addChildren([
    summaryRoute,
    allRoute,
    reportsRoute,
    reportRoute,
    foodRoute,
    categoryRoute,
    searchRoute,
    resultRoute,
    readingRoute
  ]),
  scrollRestoration: true,
  defaultHashScrollIntoView: false,
  scrollToTopSelectors: ["main"]
})
// Only follow a section link within the current page. Back restores the exact reading position.
router.subscribe("onRendered", ({ fromLocation, toLocation }) => {
  if (fromLocation?.pathname !== toLocation.pathname || !toLocation.hash) return
  document.getElementById(toLocation.hash)?.scrollIntoView({
    behavior: smoothScroll.matches ? "smooth" : "instant"
  })
})
declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router
  }
  interface HistoryState {
    sampleKey?: string
  }
}
