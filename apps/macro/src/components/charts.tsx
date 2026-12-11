import { Link } from "@tanstack/react-router"
import { ROLLING_DAYS } from "../config"
import { type BalanceDay, daysBetween, fromIso, type WeightPoint } from "../lib/nutrition"
import {
  dateMedium,
  dateShort,
  dayOfMonth,
  kcal,
  kg,
  signedKcal,
  weekdayInitial
} from "../lib/format"
import { ChartTip, type Tip, TipTrigger, useTip } from "./tooltip"
const pct = (value: number) => `${value}%`

/** The rolling average carried forward at the current rate, toward a goal. */
export interface Projection {
  /** Where the projection starts: the latest rolling average. */
  from: { date: string; kg: number }
  /** Kg a day. */
  rate: number
  /** The goal's due date, where the projection ends. */
  to: string
  goal: { label: string; kg: number }
}

/**
 * Morning readings as dots, with their rolling average as a line, scaled by date. A
 * projection extends the axis to its end date, drawn dashed, with the goal as a level line.
 */
export function WeightChart({
  points,
  projection
}: {
  points: WeightPoint[]
  projection?: Projection
}) {
  const tip = useTip()
  if (!points.length) {
    return <p className="py-12 text-center text-sm text-muted">No morning weigh-ins yet.</p>
  }
  const last = points.at(-1)!
  const end = projection
    ? {
        date: projection.to,
        kg: projection.from.kg + projection.rate * daysBetween(projection.from.date, projection.to)
      }
    : null
  const values = [
    ...points.flatMap((point) => [point.kg, point.average]),
    ...(projection && end ? [end.kg, projection.goal.kg] : [])
  ]
  const rawMin = Math.min(...values)
  const rawMax = Math.max(...values)
  const pad = Math.max((rawMax - rawMin) * 0.15, 0.3)
  const lo = rawMin - pad
  const hi = rawMax + pad
  const y = (value: number) => ((hi - value) / (hi - lo)) * 100
  const first = fromIso(points[0].date)
  const span = fromIso(end?.date ?? last.date) - first
  const x = (date: string) => (span ? ((fromIso(date) - first) / span) * 100 : 50)
  const ticks = [hi - pad, (hi + lo) / 2, lo + pad]
  return (
    <div>
      <ChartTip handle={tip} />
      <div className="flex gap-3">
        <div className="relative h-56 flex-1 sm:h-64">
          {ticks.map((tick) => (
            <div
              key={tick}
              className="absolute inset-x-0 border-t border-dashed border-line"
              style={{ top: pct(y(tick)) }}
            />
          ))}
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="absolute inset-0 size-full overflow-visible"
            aria-hidden="true"
          >
            <polyline
              points={points.map((point) => `${x(point.date)},${y(point.average)}`).join(" ")}
              fill="none"
              stroke="var(--color-accent)"
              strokeWidth={2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
            {projection && end && (
              <line
                x1={x(projection.from.date)}
                y1={y(projection.from.kg)}
                x2={x(end.date)}
                y2={y(end.kg)}
                stroke="var(--color-accent)"
                strokeWidth={2}
                strokeDasharray="2 6"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
            )}
          </svg>
          {points.map((point) => (
            <TipTrigger
              key={point.date}
              handle={tip}
              tip={{
                title: `${dateMedium(point.date)}, ${point.time}`,
                rows: [
                  {
                    label: "Weight",
                    value: `${kg(point.kg)} kg`,
                    swatch: "rounded-full bg-muted/70"
                  },
                  {
                    label: `${ROLLING_DAYS}-day average`,
                    value: `${kg(point.average)} kg`,
                    swatch: "rounded-full bg-accent"
                  }
                ]
              }}
              render={
                <span
                  className="group absolute flex size-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center"
                  style={{ left: pct(x(point.date)), top: pct(y(point.kg)) }}
                >
                  <span className="size-2 rounded-full bg-muted/70 transition-transform group-hover:scale-150 group-data-popup-open:scale-150" />
                </span>
              }
            />
          ))}
          {projection && end && (
            <TipTrigger
              handle={tip}
              tip={{
                title: dateMedium(end.date),
                rows: [
                  {
                    label: "At the current pace",
                    value: `${kg(end.kg)} kg`,
                    swatch: "rounded-full bg-accent"
                  }
                ]
              }}
              render={
                <span
                  className="absolute flex size-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center"
                  style={{ left: pct(x(end.date)), top: pct(y(end.kg)) }}
                >
                  <span className="size-2.5 rounded-full bg-accent ring-2 ring-surface" />
                </span>
              }
            />
          )}
          {/* Last, so it paints over the dots and lines without a z-index. */}
          {projection && (
            <div
              className="absolute inset-x-0 border-t border-dashed border-muted"
              style={{ top: pct(y(projection.goal.kg)) }}
            >
              <span className="absolute bottom-1 left-0 rounded bg-surface px-1 text-[11px] text-muted">
                {projection.goal.label} goal
              </span>
            </div>
          )}
        </div>
        <div className="relative w-9 shrink-0 text-xs text-muted tabular-nums">
          {ticks.map((tick) => (
            <span key={tick} className="absolute -translate-y-1/2" style={{ top: pct(y(tick)) }}>
              {kg(tick)}
            </span>
          ))}
        </div>
      </div>
      <div className="relative mt-3 mr-12 h-4 text-xs text-muted">
        <span className="absolute left-0">{dateShort(points[0].date)}</span>
        {end && x(last.date) > 15 && x(last.date) < 85 && (
          <span className="absolute -translate-x-1/2" style={{ left: pct(x(last.date)) }}>
            {dateShort(last.date)}
          </span>
        )}
        <span className="absolute right-0">{dateShort(end?.date ?? last.date)}</span>
      </div>
    </div>
  )
}

/**
 * One bar per calendar day against the goal, styled alike for food and steps. With `link`,
 * a day with a value opens on the dashboard.
 */
export function DailyBars({
  days,
  label,
  goal,
  unit,
  format,
  link = true,
  empty = "Nothing logged"
}: {
  /** Null where the day has nothing. */
  days: { date: string; value: number | null }[]
  label: string
  goal: number
  unit: string
  format: (value: number) => string
  link?: boolean
  /** The tooltip for a day with nothing. */
  empty?: string
}) {
  const values = days.map((day) => day.value ?? 0)
  const max = Math.max(...values, goal * 1.15)
  const h = (value: number) => (value / max) * 100
  const tip = useTip()
  return (
    <div>
      <ChartTip handle={tip} follow />
      <div className="relative h-44">
        <div className="absolute inset-0 flex items-end gap-1 sm:gap-1.5">
          {days.map(({ date, value: logged }, i) => {
            const value = values[i]
            const title =
              logged === null
                ? `${dateMedium(date)}: ${empty.toLowerCase()}`
                : `${dateMedium(date)}: ${format(value)} ${unit}`
            const met = value >= goal
            const dayTip: Tip =
              logged === null
                ? { title: dateMedium(date), rows: [], note: empty }
                : {
                    title: dateMedium(date),
                    rows: [
                      {
                        label,
                        value: `${format(value)} ${unit}`,
                        swatch: met ? "rounded-[2px] bg-accent" : "rounded-[2px] bg-ink/80"
                      },
                      { label: "Goal", value: `${format(goal)} ${unit}` }
                    ]
                  }
            const bar = (
              <span
                className={`mx-auto block w-full max-w-6 rounded-t-[4px] ${met ? "bg-accent" : "bg-ink/80"}`}
                style={{ height: logged === null ? 0 : `max(${pct(h(value))}, 3px)` }}
              />
            )
            return (
              <TipTrigger
                key={date}
                handle={tip}
                tip={dayTip}
                render={
                  logged === null ? (
                    <span className="flex h-full flex-1 items-end">
                      <span className="mx-auto block h-[3px] w-full max-w-6 rounded-full bg-track" />
                    </span>
                  ) : link ? (
                    <Link
                      to="/"
                      search={{ day: date }}
                      aria-label={title}
                      className="flex h-full flex-1 items-end transition-opacity hover:opacity-70 data-popup-open:opacity-70"
                    >
                      {bar}
                    </Link>
                  ) : (
                    <span role="img" aria-label={title} className="flex h-full flex-1 items-end">
                      {bar}
                    </span>
                  )
                }
              />
            )
          })}
        </div>
        {/* Last, so it paints over the bars without a z-index. */}
        <div
          className="absolute inset-x-0 border-t border-dashed border-muted"
          style={{ bottom: pct(h(goal)) }}
        >
          <span className="absolute right-0 bottom-1 rounded bg-surface px-1 text-[11px] text-muted">
            {format(goal)} {unit}
          </span>
        </div>
      </div>
      <div className="mt-2 flex gap-1 text-center text-[11px] leading-tight text-muted sm:gap-1.5">
        {days.map(({ date }) => (
          <span key={date} className="flex-1">
            <span className="block">{weekdayInitial(date)}</span>
            <span className="block tabular-nums">{dayOfMonth(date)}</span>
          </span>
        ))}
      </div>
    </div>
  )
}

/**
 * Each day's surplus above the zero line and deficit below it, on a scale symmetric around
 * zero so the two read as equal and opposite. Days missing food or energy draw no bar.
 */
export function BalanceBars({ days }: { days: BalanceDay[] }) {
  const values = days.map((day) => day.balance ?? 0)
  const extent = Math.ceil(Math.max(...values.map(Math.abs), 250) / 250) * 250
  const h = (value: number) => (Math.abs(value) / extent) * 50
  const ticks = [extent, 0, -extent]
  const tip = useTip()
  return (
    <div>
      <ChartTip handle={tip} follow />
      <div className="flex gap-3">
        <div className="relative h-44 flex-1">
          <div className="absolute inset-x-0 top-1/2 border-t border-line" />
          <div className="absolute inset-0 flex gap-1 sm:gap-1.5">
            {days.map((day, i) => {
              const value = values[i]
              const title =
                day.balance === null
                  ? `${dateMedium(day.date)}: ${
                      day.eaten === null
                        ? "nothing logged"
                        : `ate ${kcal(day.eaten)} kcal, burn not logged yet`
                    }`
                  : `${dateMedium(day.date)}: ate ${kcal(day.eaten!)}, burned ${kcal(day.burned!)}, ${signedKcal(value)} kcal`
              const dayTip: Tip = {
                title: dateMedium(day.date),
                rows: [
                  ...(day.eaten === null
                    ? []
                    : [{ label: "Ate", value: `${kcal(day.eaten)} kcal` }]),
                  ...(day.burned === null || day.balance === null
                    ? []
                    : [
                        { label: "Burned", value: `${kcal(day.burned)} kcal` },
                        {
                          label: value >= 0 ? "Surplus" : "Deficit",
                          value: `${signedKcal(value)} kcal`,
                          swatch:
                            value >= 0 ? "rounded-[2px] bg-surplus" : "rounded-[2px] bg-deficit"
                        }
                      ])
                ],
                note:
                  day.eaten === null
                    ? "Nothing logged"
                    : day.balance === null
                      ? "Burn not logged yet"
                      : undefined
              }
              const bar =
                day.balance === null ? (
                  <span className="absolute inset-x-0 top-1/2 mx-auto h-[3px] max-w-6 -translate-y-1/2 rounded-full bg-track" />
                ) : (
                  <span
                    className={`absolute inset-x-0 mx-auto max-w-6 ${
                      value >= 0
                        ? "bottom-1/2 rounded-t-[4px] bg-surplus"
                        : "top-1/2 rounded-b-[4px] bg-deficit"
                    }`}
                    style={{ height: `max(${pct(h(value))}, 2px)` }}
                  />
                )
              return (
                <TipTrigger
                  key={day.date}
                  handle={tip}
                  tip={dayTip}
                  render={
                    day.eaten === null ? (
                      <span className="relative h-full flex-1">{bar}</span>
                    ) : (
                      <Link
                        to="/"
                        search={{ day: day.date }}
                        aria-label={title}
                        className="relative h-full flex-1 transition-opacity hover:opacity-70 data-popup-open:opacity-70"
                      >
                        {bar}
                      </Link>
                    )
                  }
                />
              )
            })}
          </div>
        </div>
        <div className="relative w-9 shrink-0 text-xs text-muted tabular-nums">
          {ticks.map((tick) => (
            <span
              key={tick}
              className="absolute -translate-y-1/2"
              style={{ top: pct(50 - (tick / extent) * 50) }}
            >
              {signedKcal(tick)}
            </span>
          ))}
        </div>
      </div>
      <div className="mt-2 flex gap-1 pr-12 text-center text-[11px] leading-tight text-muted sm:gap-1.5">
        {days.map(({ date }) => (
          <span key={date} className="flex-1">
            <span className="block">{weekdayInitial(date)}</span>
            <span className="block tabular-nums">{dayOfMonth(date)}</span>
          </span>
        ))}
      </div>
    </div>
  )
}
