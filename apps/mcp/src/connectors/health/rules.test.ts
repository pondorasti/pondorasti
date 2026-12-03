import { expect, test } from "vite-plus/test"
import { energyDay, morningReading } from "./rules"

const at = (time: string, kg: number) => {
  const [h, m] = time.split(":").map(Number)
  return { ts: h * 3600 + m * 60, time, kg }
}

test("the morning weight is the first reading before noon", () => {
  expect(morningReading([at("09:30", 53.2), at("07:10", 53.512)])).toEqual(at("07:10", 53.51))
  expect(morningReading([at("12:00", 53), at("19:00", 54)])).toBeNull()
  expect(morningReading([])).toBeNull()
})

test("re-weighs within five minutes replace the reading before, even in a chain", () => {
  expect(morningReading([at("08:00", 53.4), at("08:04", 53.3), at("08:08", 53.25)])).toEqual(
    at("08:08", 53.25)
  )
  // Six minutes apart is a separate weigh-in; the first one stands.
  expect(morningReading([at("08:00", 53.4), at("08:06", 53.3)])).toEqual(at("08:00", 53.4))
})

test("energy days are complete once over, with full resting and some active energy", () => {
  expect(energyDay("2026-11-29", 1560.4, 549.6, "2026-12-01")).toEqual({
    date: "2026-11-29",
    resting_kcal: 1560,
    active_kcal: 550,
    complete: true
  })
  expect(energyDay("2026-12-01", 1600, 500, "2026-12-01")).toMatchObject({
    complete: false,
    reason: "not over yet"
  })
  expect(energyDay("2026-11-29", 1499, 500, "2026-12-01").complete).toBe(false)
  expect(energyDay("2026-11-29", 1500, 99, "2026-12-01")).toMatchObject({
    complete: false,
    reason: "active under 100 kcal: partial day"
  })
})
