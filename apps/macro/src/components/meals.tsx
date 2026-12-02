import { Link } from "@tanstack/react-router"
import { Camera } from "lucide-react"
import { Fragment } from "react"
import type { Entry, MealGroup, Totals } from "../lib/nutrition"
import { grams, kcal, label } from "../lib/format"
import { MealPhotos } from "./photos"

/** "Orange juice (8 oz)" -> name "Orange juice", details "8 oz". */
function describeItem(item: string) {
  const match = /^(.*?)\s*\((.*)\)\s*$/.exec(item)
  return match ? { name: match[1], details: match[2] } : { name: item, details: undefined }
}

const Macros = ({ of }: { of: Pick<Entry, "protein" | "carbs" | "fat" | "fiber"> }) => (
  <>
    {grams(of.protein)} P · {grams(of.carbs)} C · {grams(of.fat)} F ·{" "}
    {of.fiber === null ? "–" : grams(of.fiber)} fiber
  </>
)

/** The day page's anchor for a meal, e.g. `lunch-1322`. */
const anchor = ({ meal, entries }: MealGroup) => `${meal}-${entries[0].time.replace(":", "")}`

/**
 * A day's items in one table, in time order. The meal is named under the time where it
 * changes, and a stronger rule marks the change; an item's details show on hover, and a bar
 * under its calories is its share of the day. On small screens the macro columns fold into
 * a line under the food.
 *
 * A meal's photos show as thumbnails under the items logged at their time, or, with
 * `photos="link"`, as a camera and a count under the meal's name that links to them on the
 * day's page.
 */
export function MealList({
  date,
  meals,
  totals,
  photos = "inline"
}: {
  date: string
  meals: MealGroup[]
  totals: Totals
  photos?: "inline" | "link"
}) {
  const share = (value: number) =>
    `${Math.min(100, totals.kcal ? (value / totals.kcal) * 100 : 0)}%`
  const column = "hidden text-right align-top sm:table-cell"
  return (
    <section aria-label="Meals" className="card overflow-x-auto">
      <table className="w-full text-sm tabular-nums sm:min-w-[720px]">
        <thead className="text-left text-xs text-muted">
          <tr>
            <th className="w-21 pb-3 font-normal">Time</th>
            <th className="pb-3 font-normal sm:min-w-64">Food</th>
            <th className="w-20 pb-3 pl-4 text-right font-normal sm:w-28">Calories</th>
            <th className={`${column} w-20 pb-3 font-normal`}>Protein</th>
            <th className={`${column} w-20 pb-3 font-normal`}>Carbs</th>
            <th className={`${column} w-20 pb-3 font-normal`}>Fat</th>
            <th className={`${column} w-20 pb-3 font-normal`}>Fiber</th>
          </tr>
        </thead>
        {meals.map((group, index) => {
          const { meal, entries } = group
          return (
            <tbody key={index} id={anchor(group)} className="scroll-mt-6 border-t border-muted">
              {entries.map((entry, i) => {
                const { name, details } = describeItem(entry.item)
                // Photos follow the last item logged at their time.
                const shown =
                  photos === "inline" && entries[i + 1]?.time !== entry.time
                    ? group.photos.filter((photo) => photo.time === entry.time)
                    : []
                return (
                  <Fragment key={i}>
                    <tr className={i ? "border-t border-line" : ""}>
                      <td className="py-2 pr-3 align-top">
                        {(i === 0 || entry.time !== entries[i - 1].time) && entry.time}
                        {i === 0 && (
                          <span className="block text-[11px] tracking-wide text-muted uppercase">
                            {label(meal)}
                          </span>
                        )}
                        {i === 0 && photos === "link" && group.photos.length > 0 && (
                          <Link
                            to="/days/$date"
                            params={{ date }}
                            hash={anchor(group)}
                            aria-label={`${group.photos.length} ${group.photos.length === 1 ? "photo" : "photos"} of ${label(meal).toLowerCase()}`}
                            className="mt-1 inline-flex items-center gap-1 rounded-md text-[11px] text-muted transition-colors hover:text-ink"
                          >
                            <Camera size={12} aria-hidden="true" />
                            {group.photos.length}
                          </Link>
                        )}
                      </td>
                      <td className="py-2 pr-3 align-top" title={details}>
                        {name}
                        <span className="block text-xs text-muted sm:hidden">
                          <Macros of={entry} />
                        </span>
                      </td>
                      <td className="py-2 pl-4 align-top">
                        <span className="block text-right">{kcal(entry.kcal)}</span>
                        <span className="mt-1.5 block h-1 rounded-full bg-track">
                          <span
                            className="block h-full rounded-full bg-muted"
                            style={{ width: share(entry.kcal) }}
                          />
                        </span>
                      </td>
                      <td className={`${column} py-2 text-muted`}>{grams(entry.protein)} g</td>
                      <td className={`${column} py-2 text-muted`}>{grams(entry.carbs)} g</td>
                      <td className={`${column} py-2 text-muted`}>{grams(entry.fat)} g</td>
                      <td className={`${column} py-2 text-muted`}>
                        {entry.fiber === null ? "–" : `${grams(entry.fiber)} g`}
                      </td>
                    </tr>
                    {shown.length > 0 && (
                      <tr>
                        <td />
                        <td colSpan={6} className="pt-1 pb-3">
                          <MealPhotos photos={shown} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          )
        })}
        <tfoot>
          <tr className="border-t border-muted font-medium">
            <td colSpan={2} className="pt-4">
              Total
              <span className="block text-xs font-normal text-muted sm:hidden">
                <Macros of={totals} />
              </span>
            </td>
            <td className="pt-4 pl-4 text-right align-top">{kcal(totals.kcal)}</td>
            <td className={`${column} pt-4`}>{grams(totals.protein)} g</td>
            <td className={`${column} pt-4`}>{grams(totals.carbs)} g</td>
            <td className={`${column} pt-4`}>{grams(totals.fat)} g</td>
            <td className={`${column} pt-4`}>{grams(totals.fiber)} g</td>
          </tr>
        </tfoot>
      </table>
    </section>
  )
}
