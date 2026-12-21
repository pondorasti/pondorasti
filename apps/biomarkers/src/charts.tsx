import { Button } from "@base-ui/react/button"
import { useMemo, useState } from "react"
import { formatDate, outside, type Marker, type Reading, type Result, type Sample } from "./labs"
import { historyPlot, sparklinePlot, type ChartOptions } from "./plot"

const formatNumber = (n: number) => Number(n.toPrecision(6)).toString()

export function Value({ reading }: { reading: Reading }) {
  return (
    <span className="value">
      {reading.text}
      {reading.measure?.unit && <small> {reading.measure.unit}</small>}
    </span>
  )
}

export function Status({ reading }: { reading: Reading }) {
  if (!reading.measure) return null
  return <span className={outside(reading) ? "status attention" : "status"}>{reading.status}</span>
}

function sampleLabel(reading: Sample) {
  const { unit, range } = reading.measure
  return `${formatDate(reading.date)}, ${reading.lab}, ${reading.text} ${unit}, ${reading.status}, reference range ${range}`
}

export function ResultTrend({ marker, reading }: Result) {
  if (!reading.measure) return null
  const points = sparklinePlot(marker, reading)
  const label = points.length
    ? points.map((point) => sampleLabel(point.reading)).join("\n")
    : sampleLabel(reading)

  return (
    <span className="range-indicator" title={label}>
      <Status reading={reading} />
      {points.length > 0 && (
        <svg width="70" height="24" viewBox="0 0 70 24" role="img" aria-label={label}>
          <polyline
            points={points.map(({ x, y }) => `${x},${y}`).join(" ")}
            fill="none"
            stroke="var(--secondary)"
            strokeOpacity="0.75"
            strokeWidth="1.4"
          />
          {points.map(({ reading: sample, x, y }, i) => (
            <g key={sample.reportKey} transform={`translate(${x} ${y})`}>
              <circle
                r={i === points.length - 1 ? 3.9 : 3.3}
                fill={outside(sample) ? "var(--orange)" : "var(--green)"}
                stroke="var(--card)"
                strokeWidth="2"
                paintOrder="stroke"
              />
              {sample.measure.limit && <circle r="1.7" fill="var(--card)" />}
            </g>
          ))}
        </svg>
      )}
    </span>
  )
}

export function RangeBar({ reading }: { reading: Reading }) {
  if (!reading.measure) return null
  const { n, low, high, floor, limit, range, unit } = reading.measure
  const label = `Reference range: ${range} ${unit}`.trim()
  // Each zone has a fixed share of the bar. Use a ratio for open-ended
  // zones so the marker approaches the edge without inventing an upper limit.
  function zone(status: Sample["status"], fraction: number) {
    return (
      <span className={status === "In Range" ? "range-normal" : "range-outer"}>
        {reading.status === status && (
          <span
            className="range-marker"
            data-limit={limit}
            style={{ left: `clamp(5px, ${fraction * 100}%, 100% - 5px)` }}
          />
        )}
      </span>
    )
  }

  return (
    <span className="range-indicator">
      <Status reading={reading} />
      <span className="range-bar" role="img" aria-label={label} title={label}>
        {low > 0 && zone("Below Range", n / low)}
        {zone("In Range", floor ? 1 - low / (n || 1) : (n - low) / (high - low || 1))}
        {!floor && zone("Above Range", 1 - high / (n || 1))}
      </span>
    </span>
  )
}

export function HistoryChart({
  marker,
  sampleKey,
  period,
  range
}: { marker: Marker; sampleKey?: string } & ChartOptions) {
  const [hovered, select] = useState<number>()
  const { rows, ticks, points, band, labels, y, line, nearestIndex } = useMemo(
    () => historyPlot(marker, period),
    [marker, period]
  )
  const reportIndex = rows.findIndex((row) => row.reportKey === sampleKey)
  const selected = hovered ?? (reportIndex < 0 ? undefined : reportIndex)
  const active = selected === undefined ? points.at(-1)! : points[selected]
  const reference = active.reading.measure
  return (
    <div className="history-chart">
      <div className="chart-stat">
        <div>
          <div className="caption">{selected === undefined ? "Latest" : "Selected"}</div>
          <Value reading={active.reading} />
        </div>
        <Status reading={active.reading} />
        <div className="date">
          {formatDate(active.reading.date)} · {active.reading.lab}
        </div>
      </div>
      {rows.length === 1 ? (
        <p className="muted">One measurement in this period.</p>
      ) : (
        <div
          className="plot"
          onPointerLeave={() => select(undefined)}
          onPointerMove={(e) => {
            const bounds = e.currentTarget.getBoundingClientRect()
            const x = ((e.clientX - bounds.left) * 100) / bounds.width
            select(nearestIndex(x))
          }}
        >
          {ticks.map((t) => (
            <div key={t} className="gridline" style={{ top: y(t) + "%" }}>
              <span>{formatNumber(t)}</span>
            </div>
          ))}
          {labels.map((label, i) => (
            <div
              className={i % 2 ? "month odd" : "month"}
              key={i}
              style={{ left: (100 * i) / (labels.length - 1) + "%" }}
            >
              <span>{label}</span>
            </div>
          ))}
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
            {range && <path className="range-band" d={band} />}
            <polyline
              stroke="currentColor"
              strokeWidth="3"
              fill="none"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
              points={line}
            />
          </svg>
          {selected !== undefined && <i className="cursor" style={{ left: active.x + "%" }} />}
          {points.map(({ reading, x, y }, i) => (
            <Button
              key={reading.reportKey}
              className="point"
              data-limit={!!reading.measure.limit}
              aria-pressed={selected === i}
              aria-label={sampleLabel(reading)}
              style={{ left: x + "%", top: y + "%" }}
              onClick={() => select(i)}
              onFocus={() => select(i)}
              onBlur={() => select(undefined)}
            />
          ))}
        </div>
      )}
      <div className="range-control">
        Reference Range
        <span className="range-value">
          {reference.range} {reference.unit}
        </span>
      </div>
      {rows.some((reading) => reading.measure.limit) && (
        <p className="muted">Limits are plotted at the reported boundary.</p>
      )}
      {marker.series.length !== marker.history.length && (
        <p className="muted">The chart includes only results measured in {reference.unit}.</p>
      )}
    </div>
  )
}
