import { Link } from "@tanstack/react-router"
import { ChevronLeft, ChevronRight, ChevronsRight } from "lucide-react"
import { TARGETS } from "../config"
import { addDays, type Totals } from "../lib/nutrition"
import { dateIn, dateLong, dateShort, grams, kcal } from "../lib/format"
import type { Day } from "../read/log"
import { TargetBar } from "./progress"

/** "Today" or "Yesterday" in `TIME_ZONE` when it is one, otherwise the short date. */
export const dayName = (date: string, today: string) =>
  date === today
    ? "Today"
    : date === addDays(today, -1)
      ? "Yesterday"
      : dateIn(date, today.slice(0, 4))

/**
 * Steps to the logged days on either side, in place on the dashboard. The latest day has no
 * `?day=`, so stepping onto it, or jumping back to it from further away, clears the param.
 */
export function DayNav({ day, latest, today }: { day: Day; latest: string; today: string }) {
  const away = day.next !== null && day.next !== latest
  return (
    <nav aria-label="Other days" className="flex flex-wrap items-center gap-2">
      <DayLink
        date={day.prev}
        direction="prev"
        label={day.prev && dateShort(day.prev)}
        latest={latest}
      />
      <DayLink
        date={day.next}
        direction="next"
        label={day.next && (day.next === latest ? dayName(latest, today) : dateShort(day.next))}
        latest={latest}
      />
      {away && (
        <Link
          to="/"
          resetScroll={false}
          aria-label={`Latest day, ${dateLong(latest)}`}
          className="control"
        >
          {latest === today ? "Today" : latest === addDays(today, -1) ? "Yesterday" : "Latest"}
          <ChevronsRight size={16} />
        </Link>
      )}
    </nav>
  )
}

function DayLink({
  date,
  direction,
  label,
  latest
}: {
  date: string | null
  direction: "prev" | "next"
  label: string | null
  latest: string
}) {
  const Icon = direction === "prev" ? ChevronLeft : ChevronRight
  const text = direction === "prev" ? "Previous day" : "Next day"
  if (!date) {
    return (
      <span
        role="link"
        aria-disabled="true"
        aria-label={`No ${text.toLowerCase()} logged`}
        className="control cursor-default opacity-35 hover:opacity-35"
      >
        {direction === "prev" && <Icon size={16} />}
        {direction === "prev" ? "Earlier" : "Later"}
        {direction === "next" && <Icon size={16} />}
      </span>
    )
  }
  return (
    <Link
      to="/"
      search={date === latest ? {} : { day: date }}
      // Only the day section changes, so the page stays where it is.
      resetScroll={false}
      aria-label={`${text}, ${dateLong(date)}`}
      className="control"
    >
      {direction === "prev" && <Icon size={16} />}
      {label}
      {direction === "next" && <Icon size={16} />}
    </Link>
  )
}

/** Calories, protein and fiber against their targets, with carbs and fat alongside. */
export function DayTargets({ totals }: { totals: Totals }) {
  return (
    <div className="grid gap-3 md:grid-cols-3">
      <TargetBar
        label="Calories"
        value={totals.kcal}
        goal={TARGETS.kcal}
        unit="kcal"
        format={kcal}
        note={`${grams(totals.carbs)} g carbs · ${grams(totals.fat)} g fat`}
      />
      <TargetBar
        label="Protein"
        value={totals.protein}
        goal={TARGETS.protein}
        unit="g"
        format={grams}
        note={
          totals.protein >= TARGETS.protein
            ? "Target reached"
            : `${grams(TARGETS.protein - totals.protein)} g to go`
        }
      />
      <TargetBar
        label="Fiber"
        value={totals.fiber}
        goal={TARGETS.fiber}
        unit="g"
        format={grams}
        note={
          totals.fiberUnknown
            ? `${totals.fiberUnknown} ${totals.fiberUnknown === 1 ? "item has" : "items have"} no fiber logged`
            : `${totals.entries} ${totals.entries === 1 ? "item" : "items"} logged`
        }
      />
    </div>
  )
}
