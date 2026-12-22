import { Link } from "@tanstack/react-router"
import { formatDate, groupByCategory, outside, type Report } from "./labs"
import { records, type HealthRecord } from "./records"
import { Icon, ProviderLogo } from "./icons"
import { Breakdown, MiniDistribution } from "./distribution"
import { CategoryOverview, CategorySections } from "./results"
import { ReportAllergies } from "./allergies"

type ReportView = "bars" | "counts"
export function ReportRow({
  report,
  view
}: {
  report: HealthRecord
  view: ReportView | "summary" | "source"
}) {
  const summary = view === "summary"
  const results = "results" in report ? report.results : null
  const flagCount =
    view === "counts" && results ? results.filter(({ reading }) => outside(reading)).length : 0
  return (
    <Link
      className={summary || view === "source" ? "card group panel-link" : "row report-link"}
      to="/reports/$source/$date"
      params={{ source: report.source, date: report.date }}
    >
      <div className="row report-row">
        <ProviderLogo source={report.source} />
        <span className="report-title">
          {report.title}
          <small>{report.lab}</small>
        </span>
        {"kind" in report && <span className="study-description">{report.description}</span>}
        {results && view === "bars" && <MiniDistribution rows={results} />}
        {results && view === "counts" && (
          <span className="report-stats">
            <span>
              {results.length}
              <span className="stat-label"> {results.length === 1 ? "result" : "results"}</span>
            </span>
            {flagCount > 0 && (
              <span className="report-flag">
                {flagCount}
                <span className="stat-label"> out of range</span>
              </span>
            )}
          </span>
        )}
        {view !== "source" && (
          <time className="date" dateTime={report.date}>
            {formatDate(report.date, summary)}
          </time>
        )}
        <Icon name="next" size={14} />
      </div>
      {summary && results && <Breakdown rows={results} />}
    </Link>
  )
}

const reportsByYear = Map.groupBy(records, (report) => report.date.slice(0, 4))

export function Reports({ view }: { view: ReportView }) {
  return Array.from(reportsByYear, ([year, collections]) => (
    <section key={year} className="report-year" data-view={view}>
      <div className={view === "counts" ? "heading report-columns" : "heading"}>
        <h2>{year}</h2>
        {view === "counts" && (
          <>
            <span aria-hidden>Results</span>
            <span aria-hidden>Out of Range</span>
            <span aria-hidden>Date</span>
          </>
        )}
      </div>
      <div className="card group">
        {collections.map((report) => (
          <ReportRow report={report} key={report.key} view={view} />
        ))}
      </div>
    </section>
  ))
}

export function ReportDetails({ report }: { report: Report }) {
  const groups = groupByCategory(report.results)
  return (
    <>
      <div className="card report-summary">
        <div className="row">
          <ProviderLogo source={report.source} />
          <div>
            {report.lab}
            <small>
              {formatDate(report.date)} · {report.results.length}{" "}
              {report.results.length === 1 ? "biomarker" : "biomarkers"}
            </small>
          </div>
        </div>
        <Breakdown rows={report.results} />
      </div>
      <CategoryOverview groups={groups} inReport />
      <CategorySections groups={groups} inReport />
      <ReportAllergies reportKey={report.key} />
    </>
  )
}
