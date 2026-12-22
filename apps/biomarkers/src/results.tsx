import { Link } from "@tanstack/react-router"
import { CATS, formatDate, latestByCategory, type Marker, type Reading } from "./labs"
import { Icon, markerIcon } from "./icons"
import { RangeBar, ResultTrend, Value } from "./charts"
import { resultCounts, resultTypes } from "./distribution"

type CategoryProps = {
  groups: typeof latestByCategory
  inReport?: boolean
}

export function CategorySections({ groups, inReport }: CategoryProps) {
  return groups.map(({ cat, group }) => (
    <section key={cat}>
      <div className="heading">
        <h2 id={`category-${cat}`} className="category-heading" data-color={cat}>
          <Icon name={cat} size={20} />
          {CATS[cat].name}
        </h2>
      </div>
      <div className="card group">
        {group.map(({ marker, reading }) => (
          <ResultRow
            key={marker.id}
            marker={marker}
            panelReading={inReport ? reading : undefined}
          />
        ))}
      </div>
    </section>
  ))
}

function ResultRow({
  marker,
  panelReading,
  showIcon
}: {
  marker: Marker
  panelReading?: Reading
  showIcon?: boolean
}) {
  const reading = panelReading ?? marker.latest
  const { measure } = reading
  return (
    <Link
      className={panelReading ? "row report-result" : "row marker-row"}
      to="/results/$id"
      params={{ id: marker.id }}
      state={panelReading ? { sampleKey: reading.reportKey } : undefined}
      data-color={marker.cat}
    >
      {showIcon && <Icon name={markerIcon(marker)} />}
      <div className="marker-info">
        <div className="row-name">
          {marker.name}
          {panelReading ? (
            measure && (
              <small>
                Range {measure.range} {measure.unit}
              </small>
            )
          ) : (
            <small>{formatDate(reading.date)}</small>
          )}
        </div>
        {panelReading ? <RangeBar reading={panelReading} /> : <ResultTrend marker={marker} />}
      </div>
      <div className="result">
        <Value reading={reading} />
      </div>
      <Icon name="next" size={14} />
    </Link>
  )
}

export function MarkerList({ items }: { items: Marker[] }) {
  return (
    <div className="card group">
      {items.map((marker) => (
        <ResultRow key={marker.id} marker={marker} showIcon />
      ))}
      {!items.length && <p className="empty">No matching results</p>}
    </div>
  )
}

const largestCategory = Math.max(...latestByCategory.map(({ group }) => group.length))

export function CategoryOverview({ groups, inReport }: CategoryProps) {
  return (
    <section className="summary-categories">
      <div className="heading">
        <h2>Categories</h2>
      </div>
      <div className="card group">
        <div className="category-grid">
          {groups.map(({ cat, group }) => {
            const counts = resultCounts(group).filter(({ count }) => count > 0)
            return (
              <Link
                key={cat}
                className="row category-row"
                {...(inReport
                  ? {
                      to: "." as const,
                      hash: `category-${cat}`,
                      activeOptions: { includeHash: true },
                      replace: true,
                      state: true
                    }
                  : { to: "/categories/$category" as const, params: { category: cat } })}
                data-color={cat}
                aria-label={[
                  CATS[cat].name,
                  ...counts.map(({ label, count }) => `${count} ${label}`)
                ].join(", ")}
              >
                <Icon name={cat} size={24} />
                <div className="row-name">
                  {CATS[cat].name}
                  <div className="category-counts">
                    {counts.map(({ label, count, color }) => (
                      <span key={label} title={`${count} ${label}`}>
                        <i
                          style={{
                            backgroundColor: color,
                            width: `calc((100cqi - 68px) * ${count / largestCategory})`
                          }}
                        />
                        {count}
                      </span>
                    ))}
                  </div>
                </div>
              </Link>
            )
          })}
        </div>
        <div className="legend category-legend">
          {resultTypes.map(({ label, color }) => (
            <span key={label}>
              <i style={{ backgroundColor: color }} />
              {label}
            </span>
          ))}
        </div>
      </div>
    </section>
  )
}
