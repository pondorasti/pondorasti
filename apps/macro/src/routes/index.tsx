import { createFileRoute, notFound } from "@tanstack/react-router"
import { useQuery, useSuspenseQuery } from "@tanstack/react-query"
import type { ReactNode } from "react"
import { ESTIMATE_DAYS, PROJECT_DAYS, ROLLING_DAYS, TARGETS } from "../config"
import { BalanceBars, DailyBars, type Projection, WeightChart } from "../components/charts"
import { DayNav, dayName, DayTargets } from "../components/day"
import { MealList } from "../components/meals"
import { dashboardQuery, dayQuery } from "../read/queries"
import { count, dateIn, dateLong, dateShort, grams, kcal, kg, signedKcal } from "../lib/format"
import { daysBetween, IsoDate } from "../lib/nutrition"

export const Route = createFileRoute("/")({
  // `?day=YYYY-MM-DD` shows a past day in place of the latest one.
  validateSearch: (search: Record<string, unknown>): { day?: string } =>
    typeof search.day === "string" ? { day: search.day } : {},
  loaderDeps: ({ search }) => ({ day: search.day }),
  loader: async ({ context: { queryClient }, deps: { day }, cause }) => {
    if (day !== undefined && !IsoDate.safeParse(day).success) throw notFound()
    const [, logged] = await Promise.all([
      // Refetched when the page is entered; switching days reuses it, so the charts below
      // the day stay as they are.
      cause === "enter"
        ? queryClient.fetchQuery(dashboardQuery)
        : queryClient.ensureQueryData(dashboardQuery),
      day === undefined ? null : queryClient.ensureQueryData(dayQuery(day))
    ])
    if (day !== undefined && !logged) throw notFound()
    return { day }
  },
  headers: () => ({ "Cache-Control": "no-store" }),
  head: ({ loaderData, match }) => {
    const day = loaderData?.day
    return {
      meta: day ? [{ title: `${dateLong(day)} | Macro` }] : [],
      links: [
        {
          rel: "canonical",
          href: `${match.context.origin}/${day ? `?day=${day}` : ""}`
        }
      ]
    }
  },
  component: Dashboard
})

function Dashboard() {
  const { data } = useSuspenseQuery(dashboardQuery)
  const { today, latest, recent, balance, weights, progress, weeks, steps } = data
  const search = Route.useSearch()
  // The loader has already fetched it, so this never waits; the latest day comes with the
  // dashboard.
  const { data: picked } = useQuery({
    ...dayQuery(search.day ?? ""),
    enabled: search.day !== undefined
  })
  if (!latest) {
    return (
      <main id="main" className="page-width py-24">
        <h1 className="display">Nothing logged yet.</h1>
        <p className="mt-3 text-muted">Add rows to content/meals.csv to get started.</p>
      </main>
    )
  }
  const day = search.day === undefined ? latest : picked
  if (!day) throw notFound()
  const rate = progress?.estimate.rate ?? null
  const next = progress?.goals.find(
    (goal) =>
      progress.current.kg < goal.kg && daysBetween(progress.current.date, goal.by) <= PROJECT_DAYS
  )
  const projection: Projection | undefined =
    progress && next && rate !== null
      ? { from: progress.current, rate, to: next.by, goal: next }
      : undefined
  const balanced = balance.filter((day) => day.balance !== null)
  return (
    <main id="main" className="page-width space-y-12 pb-16">
      <section aria-labelledby="day" className="pt-6 sm:pt-10">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          {/* Announced when the toggles switch days. */}
          <div aria-live="polite" aria-atomic="true">
            <p className="eyebrow">{dateLong(day.date)}</p>
            <h1 id="day" className="display mt-1">
              {dayName(day.date, today)}
            </h1>
          </div>
          <DayNav day={day} latest={latest.date} today={today} />
        </div>
        <DayTargets totals={day.totals} />
        <div className="mt-3">
          {/* Keyed so the photo viewer starts closed on each day. */}
          <MealList key={day.date} meals={day.meals} totals={day.totals} />
        </div>
      </section>

      <Section id="weight" title="Morning weight">
        {progress && (
          <div className="mb-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat
              label="Weight trend"
              value={rate === null ? "–" : `${rate < 0 ? "−" : "+"}${kg(Math.abs(rate * 7))} kg/wk`}
              note={`Trend over the last ${ESTIMATE_DAYS} days`}
            />
            <Stat
              label="Maintenance"
              value={
                progress.estimate.maintenance === null
                  ? "–"
                  : `${kcal(progress.estimate.maintenance)} kcal`
              }
              note={
                progress.estimate.burned === null
                  ? "From intake and weight change"
                  : `From intake and weight change · watch says ${kcal(progress.estimate.burned)}`
              }
            />
            {progress.goals.map((goal) => (
              <Stat
                key={goal.label}
                label={`${goal.label} by ${dateIn(goal.by, progress.current.date.slice(0, 4))}`}
                value={
                  goal.eta === null
                    ? "–"
                    : goal.eta === progress.current.date
                      ? "Reached"
                      : dateIn(goal.eta, progress.current.date.slice(0, 4))
                }
                note={goalNote(goal.eta, goal.by, progress.current.date)}
              />
            ))}
          </div>
        )}
        <div className="card">
          <WeightChart points={weights} projection={projection} />
          <p className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted">
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-muted/70" /> First weigh-in before noon
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-4 rounded-full bg-accent" /> {ROLLING_DAYS}-day rolling
              average
            </span>
            {projection && (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-4 border-t-2 border-dotted border-accent" /> At the current pace
              </span>
            )}
          </p>
        </div>
      </Section>

      <div className="space-y-3">
        {balanced.length > 0 && (
          <ChartCard id="balance" title="Energy balance">
            <BalanceBars days={balance} />
          </ChartCard>
        )}

        <ChartCard id="calories" title="Calories">
          <DailyBars
            days={recent.map(({ date, totals }) => ({ date, value: totals?.kcal ?? null }))}
            label="Calories"
            goal={TARGETS.kcal}
            unit="kcal"
            format={kcal}
          />
        </ChartCard>

        <ChartCard id="protein" title="Protein">
          <DailyBars
            days={recent.map(({ date, totals }) => ({ date, value: totals?.protein ?? null }))}
            label="Protein"
            goal={TARGETS.protein}
            unit="g"
            format={grams}
          />
        </ChartCard>

        <ChartCard id="fiber" title="Fiber">
          <DailyBars
            days={recent.map(({ date, totals }) => ({ date, value: totals?.fiber ?? null }))}
            label="Fiber"
            goal={TARGETS.fiber}
            unit="g"
            format={grams}
          />
        </ChartCard>

        {steps.length > 0 && (
          <ChartCard id="steps" title="Steps">
            <DailyBars
              days={steps.map(({ date, steps }) => ({ date, value: steps }))}
              label="Steps"
              goal={TARGETS.steps}
              unit="steps"
              format={count}
              link={false}
              empty="No steps recorded"
            />
          </ChartCard>
        )}
      </div>

      <Section id="weeks" title="Weekly averages">
        <div className="card overflow-x-auto p-0 sm:p-0">
          <table className="w-full min-w-[760px] text-sm tabular-nums">
            <thead className="text-left text-muted">
              <tr className="border-b border-line">
                <th className="px-5 py-3 font-normal sm:px-6">Week of</th>
                <th className="px-3 py-3 text-right font-normal">Days</th>
                <th className="px-3 py-3 text-right font-normal">Calories</th>
                <th className="px-3 py-3 text-right font-normal">Protein</th>
                <th className="px-3 py-3 text-right font-normal">Fiber</th>
                <th className="px-3 py-3 text-right font-normal">Burned</th>
                <th className="px-3 py-3 text-right font-normal">Balance</th>
                <th className="px-5 py-3 text-right font-normal sm:px-6">Morning weight</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {weeks.map((week) => (
                <tr key={week.week}>
                  <td className="px-5 py-3 sm:px-6">{dateShort(week.week)}</td>
                  <td className="px-3 py-3 text-right text-muted">{week.days}</td>
                  <Cell value={week.kcal} goal={TARGETS.kcal} format={kcal} unit="kcal" />
                  <Cell value={week.protein} goal={TARGETS.protein} format={grams} unit="g" />
                  <Cell value={week.fiber} goal={TARGETS.fiber} format={grams} unit="g" />
                  <td className="px-3 py-3 text-right">
                    {week.burned === null ? (
                      <span className="text-muted">–</span>
                    ) : (
                      `${kcal(week.burned)} kcal`
                    )}
                  </td>
                  <td className="px-3 py-3 text-right">
                    {week.balance === null ? (
                      <span className="text-muted">–</span>
                    ) : (
                      `${signedKcal(week.balance)} kcal`
                    )}
                  </td>
                  <td className="px-5 py-3 text-right sm:px-6">
                    {week.kg === null ? <span className="text-muted">–</span> : `${kg(week.kg)} kg`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </main>
  )
}

function Section({
  id,
  title,
  aside,
  children
}: {
  id: string
  title: string
  aside?: ReactNode
  children: ReactNode
}) {
  return (
    <section aria-labelledby={id}>
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h2 id={id} className="section-title">
          {title}
        </h2>
        {aside && <p className="text-sm text-muted">{aside}</p>}
      </div>
      {children}
    </section>
  )
}

/** When a goal is due against when the trend reaches it. */
function goalNote(eta: string | null, by: string, today: string) {
  if (eta === null) return "The trend isn't rising"
  if (eta === today) return `Due ${dateIn(by, today.slice(0, 4))}`
  const days = daysBetween(eta, by)
  if (days === 0) return "Right on the due date"
  const weeks = Math.round(Math.abs(days) / 7)
  const amount =
    Math.abs(days) < 14 ? `${Math.abs(days)} days` : `${weeks} week${weeks === 1 ? "" : "s"}`
  return `Projected · ${amount} ${days > 0 ? "early" : "late"}`
}

function Stat({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="card">
      <p className="eyebrow">{label}</p>
      <p className="mt-3 text-[28px] leading-none font-medium tracking-[-0.02em]">{value}</p>
      <p className="mt-2 text-xs text-muted">{note}</p>
    </div>
  )
}

/** A chart in its own card, titled inside the card rather than above it. */
function ChartCard({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="card">
      <h2 id={id} className="mb-4 eyebrow">
        {title}
      </h2>
      {children}
    </section>
  )
}

function Cell({
  value,
  goal,
  format,
  unit
}: {
  value: number | null
  goal: number
  format: (value: number) => string
  unit: string
}) {
  if (value === null) return <td className="px-3 py-3 text-right text-muted">–</td>
  return (
    <td className={`px-3 py-3 text-right ${value >= goal ? "text-accent" : ""}`}>
      {format(value)} {unit}
    </td>
  )
}
