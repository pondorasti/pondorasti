import { Link } from "@tanstack/react-router"
import { formatDate, hasChart, type Marker, type Report, type Result } from "./labs"
import { HistoryChart, RangeBar, ResultTrend, Status, Value } from "./charts"
import type { ChartOptions } from "./plot"
import { Icon, markerIcon } from "./icons"
import { ReportRow } from "./reports"

function Label({ marker }: { marker: Marker }) {
  return (
    <span className="card-title" data-color={marker.cat}>
      <Icon name={markerIcon(marker)} />
      {marker.name}
    </span>
  )
}

export function MarkerDetails({
  marker,
  sampleKey,
  period,
  range
}: { marker: Marker; sampleKey?: string } & ChartOptions) {
  const reading = marker.history.find((row) => row.reportKey === sampleKey) ?? marker.latest
  return (
    <>
      <div className="card" data-color={marker.cat}>
        {hasChart(marker, sampleKey) ? (
          <HistoryChart
            key={period}
            marker={marker}
            sampleKey={sampleKey}
            period={period}
            range={range}
          />
        ) : (
          <div className="single">
            <Label marker={marker} />
            <Value reading={reading} />
            <Status reading={reading} />
            {reading.measure && (
              <p>
                Reference range {reading.measure.range} {reading.measure.unit}
              </p>
            )}
            <p>
              {formatDate(reading.date)} · {reading.lab}
            </p>
          </div>
        )}
      </div>
      <RecordedData marker={marker} sampleKey={sampleKey} />
    </>
  )
}

function RecordedData({ marker, sampleKey }: { marker: Marker; sampleKey?: string }) {
  const latestUnit = marker.latest.measure?.unit
  const unit = marker.history.every((row) => row.measure?.unit === latestUnit)
    ? latestUnit
    : undefined
  const hasRange = marker.history.some((reading) => reading.measure)
  return (
    <>
      <div className="heading">
        <h2 id="history-title">All Recorded Data</h2>
        {unit && <span className="shared-unit">{unit}</span>}
      </div>
      <div className="card group history">
        <table aria-labelledby="history-title" data-range={hasRange} data-shared-unit={!!unit}>
          <thead>
            <tr className="row">
              <th scope="col">Date &amp; Lab</th>
              {hasRange && (
                <>
                  <th scope="col" className="range-heading">
                    <span>Reference </span>Range
                  </th>
                  <th scope="col" className="history-status" aria-label="Status" />
                </>
              )}
              <th scope="col" className="result">
                Result
              </th>
            </tr>
          </thead>
          <tbody>
            {marker.history.map((reading) => (
              <tr
                key={reading.reportKey}
                className="row history-row"
                data-selected={reading.reportKey === sampleKey}
              >
                <th scope="row" className="collection">
                  {formatDate(reading.date)}
                  <small>{reading.lab}</small>
                </th>
                {hasRange && (
                  <>
                    <td className="ref">
                      {reading.measure ? (
                        <>
                          {reading.measure.range} <span>{reading.measure.unit}</span>
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="history-status">
                      <RangeBar reading={reading} />
                    </td>
                  </>
                )}
                <td className="result">
                  <Value reading={reading} />
                  <Link
                    className="view-reading"
                    to="/results/$id/$source/$date"
                    params={{ id: marker.id, source: reading.source, date: reading.date }}
                    aria-label={`View ${marker.name} result from ${reading.lab}, ${formatDate(reading.date)}`}
                  >
                    <Icon name="next" size={14} />
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

export function ReadingDetails({ marker, reading, report }: Result & { report: Report }) {
  const { measure } = reading
  return (
    <>
      <div className="card group reading-detail">
        <div className="row reading-value">
          <Value reading={reading} />
          <ResultTrend marker={marker} reading={reading} />
        </div>
        {measure && (
          <div className="row">
            Reference Range
            <span className="ref range-value">
              {measure.range} {measure.unit}
            </span>
          </div>
        )}
        <div className="row">
          Collection Date
          <time className="range-value" dateTime={reading.date}>
            {formatDate(reading.date)}
          </time>
        </div>
      </div>
      <div className="heading">
        <h2>Data Source</h2>
      </div>
      <ReportRow report={report} view="source" />
    </>
  )
}
