import { z } from "zod"
import { type EnergyDay, type Entry, IsoDate, Meal, Time, type WeighIn } from "../lib/nutrition"
import { parseCsv } from "./csv"

export const MEALS_HEADER = [
  "date",
  "time",
  "meal",
  "item",
  "kcal",
  "protein_g",
  "carbs_g",
  "fat_g",
  "fiber_g"
] as const
export const WEIGH_INS_HEADER = ["date", "time", "kg"] as const
export const ENERGY_HEADER = ["date", "resting_kcal", "active_kcal"] as const
export const PHOTOS_HEADER = ["date", "time", "meal", "file"] as const

/** A row of `photos.csv`; the loader checks its file and meal against the rest of `content/`. */
export interface PhotoRow {
  /** Where the row starts in the file, for errors that need the other files to find. */
  line: number
  date: string
  time: string
  meal: Meal
  file: string
}

const amount = (max: number) =>
  z
    .string()
    .trim()
    .regex(/^\d+(\.\d+)?$/, "expected a non-negative number")
    .transform(Number)
    .pipe(z.number().max(max))

const MealRow = z
  .strictObject({
    date: IsoDate,
    time: Time,
    meal: Meal,
    item: z.string().trim().min(1, "item is required"),
    kcal: amount(10_000),
    protein_g: amount(1_000),
    carbs_g: amount(2_000),
    fat_g: amount(1_000),
    fiber_g: z.union([z.literal("").transform(() => null), amount(500)])
  })
  .transform((row): Entry => ({
    date: row.date,
    time: row.time,
    meal: row.meal,
    item: row.item,
    kcal: row.kcal,
    protein: row.protein_g,
    carbs: row.carbs_g,
    fat: row.fat_g,
    fiber: row.fiber_g
  }))

const WeighInRow = z.strictObject({
  date: IsoDate,
  time: Time,
  kg: amount(500).pipe(z.number().min(20, "kg looks wrong"))
})

const EnergyRow = z
  .strictObject({
    date: IsoDate,
    resting_kcal: amount(5_000),
    active_kcal: amount(10_000)
  })
  .transform((row): EnergyDay => ({
    date: row.date,
    resting: row.resting_kcal,
    active: row.active_kcal
  }))

const PhotoRow = z.strictObject({
  date: IsoDate,
  time: Time,
  meal: Meal,
  file: z.string().trim().min(1, "file is required")
})

/**
 * Parses a CSV with an exact header into validated rows, each with the line it starts on.
 * Every bad row is reported, as `<file>:<line>: <problem>`, in one error.
 */
function parseRows<T>(
  file: string,
  text: string,
  header: readonly string[],
  schema: z.ZodType<T>
): { line: number; row: T }[] {
  let records
  try {
    records = parseCsv(text)
  } catch (error) {
    throw new Error(
      `${file}:${(error instanceof Error ? error.message : String(error)).replace(/^line /, "")}`
    )
  }
  const [head, ...rows] = records
  if (!head || head.fields.join(",") !== header.join(",")) {
    throw new Error(`${file}:${head?.line ?? 1}: header must be exactly ${header.join(",")}`)
  }
  const errors: string[] = []
  const parsed: { line: number; row: T }[] = []
  for (const { line, fields } of rows) {
    if (fields.length !== header.length) {
      errors.push(`${file}:${line}: expected ${header.length} fields, got ${fields.length}`)
      continue
    }
    const result = schema.safeParse(Object.fromEntries(header.map((key, i) => [key, fields[i]])))
    if (result.success) parsed.push({ line, row: result.data })
    else {
      for (const issue of result.error.issues) {
        errors.push(`${file}:${line}: ${issue.path.join(".") || "row"}: ${issue.message}`)
      }
    }
  }
  if (errors.length) throw new Error(errors.join("\n"))
  return parsed
}

const withoutLines = <T>(parsed: { row: T }[]) => parsed.map(({ row }) => row)

export const parseMeals = (text: string, file = "meals.csv") =>
  withoutLines(parseRows(file, text, MEALS_HEADER, MealRow))

export const parseWeighIns = (text: string, file = "weigh-ins.csv"): WeighIn[] =>
  withoutLines(parseRows(file, text, WEIGH_INS_HEADER, WeighInRow))

export const parsePhotos = (text: string, file = "photos.csv"): PhotoRow[] =>
  parseRows(file, text, PHOTOS_HEADER, PhotoRow).map(({ line, row }) => ({ line, ...row }))

/** One row per day, so a date logged twice is an error rather than a silent double count. */
export function parseEnergy(text: string, file = "energy.csv"): EnergyDay[] {
  const days = withoutLines(parseRows(file, text, ENERGY_HEADER, EnergyRow))
  const seen = new Set<string>()
  const repeated = days.filter((day) => seen.size === seen.add(day.date).size)
  if (repeated.length) {
    throw new Error(
      repeated.map((day) => `${file}: date: ${day.date} is logged more than once`).join("\n")
    )
  }
  return days
}
