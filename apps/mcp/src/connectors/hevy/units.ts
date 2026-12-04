/**
 * Hevy stores every weight in kg and converts pounds with kg = lb / 2.20462 (not the
 * exact 0.45359237): 65 lb entered in the app is stored as 29.483539113316585. Using the
 * same factor means a weight sent in lb here is stored bit-for-bit as the app would store
 * it, so it shows as the round number and compares equal in history and PRs.
 */
export const LB_PER_KG = 2.20462

export type WeightUnit = "kg" | "lb"

export const toKg = (value: number, unit: WeightUnit) => (unit === "kg" ? value : value / LB_PER_KG)

/** Rounded to 0.01 lb, which maps back to the exact kg value Hevy stored for lb entries. */
export const toLb = (kg: number) => Math.round(kg * LB_PER_KG * 100) / 100

/**
 * The kg value for a weight given either as `<name>_kg` (always kg) or as `<name>` in
 * `unit`. `unit` is required with the unit-less field, so a forgotten unit can't turn
 * 135 lb into 135 kg.
 */
export function resolveKg(
  kg: number | null | undefined,
  value: number | null | undefined,
  unit: WeightUnit | undefined,
  name = "weight"
): number | null | undefined {
  if (value == null) return kg === undefined ? value : kg
  if (kg != null) throw new Error(`Give ${name} or ${name}_kg, not both.`)
  if (!unit) {
    throw new Error(`Pass unit ("kg" or "lb") when giving ${name}; ${name}_kg is always kg.`)
  }
  return toKg(value, unit)
}

/** Adds `<name>_lb` beside every numeric `<name>_kg`, at any depth. */
export function withPounds<T>(value: T): T {
  if (Array.isArray(value)) return value.map(withPounds) as T
  if (value === null || typeof value !== "object") return value
  const out: Record<string, unknown> = {}
  for (const [key, field] of Object.entries(value)) {
    out[key] = withPounds(field)
    if (key.endsWith("_kg") && typeof field === "number")
      out[`${key.slice(0, -3)}_lb`] = toLb(field)
  }
  return out as T
}
