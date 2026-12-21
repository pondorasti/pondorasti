import { flagged, latestByCategory, latestReport, recentlyBackInRange } from "./labs"
import { CategoryOverview, MarkerList } from "./results"
import { ReportRow } from "./reports"

export function Summary() {
  const backInRange = recentlyBackInRange()
  return (
    <>
      <div className="heading">
        <h2>Latest Panel</h2>
      </div>
      <ReportRow report={latestReport} view="summary" />
      {flagged.length > 0 && (
        <>
          <div className="heading">
            <h2>Out of Range</h2>
          </div>
          <MarkerList items={flagged} />
        </>
      )}
      {backInRange.length > 0 && (
        <>
          <div className="heading">
            <h2>Back in Range</h2>
            <span className="muted">Past 12 months</span>
          </div>
          <MarkerList items={backInRange} />
        </>
      )}
      <CategoryOverview groups={latestByCategory} />
    </>
  )
}
