import { useState } from "react"
import type { Entry, MealGroup, Totals } from "../lib/nutrition"
import { grams, kcal, label } from "../lib/format"
import { createPhotoViewer, DayPhotos, PhotoViewer } from "./photos"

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
 * The day's photos sit in the total row, beside "Total" (on a line of their own under it on
 * small screens), in time order; each opens full size over the page, and the viewer steps
 * through all of them.
 */
export function MealList({ meals, totals }: { meals: MealGroup[]; totals: Totals }) {
  const [viewer] = useState(createPhotoViewer)
  const photos = meals.flatMap((group) => group.photos)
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
            <th className="w-24 pb-3 pl-4 text-right font-normal sm:w-28">Calories</th>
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
                return (
                  <tr key={i} className={i ? "border-t border-line" : ""}>
                    <td className="py-2 pr-3 align-top">
                      {(i === 0 || entry.time !== entries[i - 1].time) && entry.time}
                      {i === 0 && (
                        <span className="block text-[11px] tracking-wide text-muted uppercase">
                          {label(meal)}
                        </span>
                      )}
                    </td>
                    <td className="py-2 pr-3 align-top" title={details}>
                      {name}
                      <span className="block text-xs text-muted sm:hidden">
                        <Macros of={entry} />
                      </span>
                    </td>
                    <td className="py-2 pl-4 align-top">
                      <span className="block text-right">{kcal(entry.kcal)} kcal</span>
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
                )
              })}
            </tbody>
          )
        })}
        <tfoot>
          <tr className="border-t border-muted font-medium">
            {/* Small screens: "Total" spans the food column too, over the macros line. */}
            <td colSpan={2} className="pt-4 sm:hidden">
              Total
              <span className="block text-xs font-normal text-muted">
                <Macros of={totals} />
              </span>
            </td>
            <td className="hidden pt-4 align-top sm:table-cell">Total</td>
            <td className="hidden pt-4 pr-3 align-top sm:table-cell">
              {photos.length > 0 && <DayPhotos photos={photos} viewer={viewer} />}
            </td>
            <td className="pt-4 pl-4 text-right align-top">{kcal(totals.kcal)} kcal</td>
            <td className={`${column} pt-4`}>{grams(totals.protein)} g</td>
            <td className={`${column} pt-4`}>{grams(totals.carbs)} g</td>
            <td className={`${column} pt-4`}>{grams(totals.fat)} g</td>
            <td className={`${column} pt-4`}>{grams(totals.fiber)} g</td>
          </tr>
          {photos.length > 0 && (
            <tr className="sm:hidden">
              <td colSpan={3} className="pt-3">
                <DayPhotos photos={photos} viewer={viewer} />
              </td>
            </tr>
          )}
        </tfoot>
      </table>
      <PhotoViewer viewer={viewer} />
    </section>
  )
}
