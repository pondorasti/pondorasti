import { expect, test } from "vite-plus/test"
import { resolveKg, toKg, toLb, withPounds } from "./units"

// kg values the Hevy app stored for these lb entries, read from the live API.
const STORED = [
  [5.5, 2.4947610018960185],
  [10.5, 4.762725549074217],
  [65, 29.483539113316585],
  [100, 45.35929094356398]
] as const

test.each(STORED)("%s lb converts to exactly what the Hevy app stores, and back", (lb, kg) => {
  expect(toKg(lb, "lb")).toBe(kg)
  expect(toLb(kg)).toBe(lb)
  expect(toKg(lb, "kg")).toBe(lb)
})

test("weight needs a unit, and can't be combined with weight_kg", () => {
  expect(resolveKg(80, undefined, undefined)).toBe(80)
  expect(resolveKg(null, undefined, "lb")).toBeNull()
  expect(resolveKg(undefined, null, undefined)).toBeNull()
  expect(resolveKg(undefined, undefined, "lb")).toBeUndefined()
  expect(resolveKg(undefined, 135, "lb")).toBe(135 / 2.20462)
  expect(() => resolveKg(undefined, 135, undefined)).toThrow(/Pass unit/)
  expect(() => resolveKg(60, 135, "lb")).toThrow(/not both/)
})

test("reads get an _lb value beside every numeric _kg value", () => {
  expect(
    withPounds({
      workouts: [{ sets: [{ weight_kg: 29.483539113316585, reps: 5 }, { weight_kg: null }] }],
      lean_mass_kg: 52.127999267578126,
      title: "kg_not_a_weight"
    })
  ).toEqual({
    workouts: [
      { sets: [{ weight_kg: 29.483539113316585, weight_lb: 65, reps: 5 }, { weight_kg: null }] }
    ],
    lean_mass_kg: 52.127999267578126,
    lean_mass_lb: 114.92,
    title: "kg_not_a_weight"
  })
})
