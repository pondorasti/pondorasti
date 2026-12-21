import { lazy, Suspense } from "react"
import { outside, type Reading, type Result } from "./labs"

export const resultTypes = [
  { label: "In Range", color: "var(--green)", matches: (r: Reading) => r.status === "In Range" },
  { label: "Out of Range", color: "var(--orange)", matches: outside },
  { label: "Qualitative", color: "var(--tertiary)", matches: (r: Reading) => !r.measure }
]
export function resultCounts(rows: Result[]) {
  return resultTypes.map(({ label, color, matches }) => ({
    label,
    color,
    count: rows.filter(({ reading }) => matches(reading)).length
  }))
}

export type ResultCounts = ReturnType<typeof resultCounts>

function Distribution({ counts }: { counts: ResultCounts }) {
  return (
    <span className="distribution" aria-hidden>
      {counts.map(
        ({ label, count, color }) =>
          count > 0 && <span key={label} style={{ flex: count, backgroundColor: color }} />
      )}
    </span>
  )
}

const DistributionTooltip = lazy(() => import("./distribution-tooltip"))

export function MiniDistribution({ rows }: { rows: Result[] }) {
  const counts = resultCounts(rows)
  const total = `${rows.length} ${rows.length === 1 ? "result" : "results"}`
  const bar = <Distribution counts={counts} />
  return (
    <Suspense fallback={<span className="mini-distribution">{bar}</span>}>
      <DistributionTooltip counts={counts} total={total}>
        {bar}
      </DistributionTooltip>
    </Suspense>
  )
}

export function Breakdown({ rows }: { rows: Result[] }) {
  const breakdown = resultCounts(rows)
  return (
    <div className="breakdown">
      <Distribution counts={breakdown} />
      <div className="legend">
        {breakdown.map(({ label, count, color }) => (
          <span key={label}>
            <b>
              <i style={{ backgroundColor: color }} />
              {count}
            </b>{" "}
            {label}
          </span>
        ))}
      </div>
    </div>
  )
}
