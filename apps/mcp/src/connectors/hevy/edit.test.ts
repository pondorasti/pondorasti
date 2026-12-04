import { expect, test } from "vite-plus/test"
import { type RoutineChange, applyChanges, routineChange, routineChanges } from "./edit"
import { ROUTINE } from "./fixtures"
import { routineExercisesFromHevy } from "./schemas"

const current = routineExercisesFromHevy(ROUTINE.exercises)
const titles = ROUTINE.exercises.map((exercise) => exercise.title)
const run = (changes: unknown[], unit?: "kg" | "lb") =>
  applyChanges(
    current,
    titles,
    routineChanges(
      changes.map((change) => routineChange.parse(change) as RoutineChange),
      unit
    )
  )

test("reading a routine back keeps every field PUT takes, minus nulls PUT rejects", () => {
  expect(current[0]).toEqual({
    exercise_template_id: "79D0BB3A",
    superset_id: null,
    rest_seconds: 180,
    notes: "Pause on chest",
    sets: [
      { type: "warmup", weight_kg: 20.41168092460379, reps: 10 },
      { type: "normal", weight_kg: 61.235042773811365, reps: null, rep_range: { start: 6, end: 8 } }
    ]
  })
  expect(current[2].sets).toEqual([
    { type: "normal", weight_kg: null, reps: null, duration_seconds: 60 }
  ])
})

test("update changes only the fields given, on only the target", () => {
  const result = run(
    [
      {
        action: "update",
        target: { index: 1, exercise_template_id: "422B08F1" },
        sets: [
          { weight: 25, reps: 10 },
          { weight: 25, reps: 10 }
        ]
      }
    ],
    "lb"
  )
  expect(result[1]).toEqual({
    ...current[1],
    sets: [
      { type: "normal", weight_kg: 25 / 2.20462, reps: 10 },
      { type: "normal", weight_kg: 25 / 2.20462, reps: 10 }
    ]
  })
  expect([result[0], result[2]]).toEqual([current[0], current[2]])
})

test("notes can be set or cleared without touching sets", () => {
  const result = run([
    { action: "update", target: { index: 0 }, notes: "Touch and go" },
    { action: "update", target: { exercise_template_id: "C6C9B8A0" }, notes: null }
  ])
  expect(result[0]).toEqual({ ...current[0], notes: "Touch and go" })
  expect(result[2]).toEqual({ ...current[2], notes: null })
})

test("swap keeps sets, rest, superset and notes unless given", () => {
  const result = run([
    {
      action: "swap",
      target: { index: 0, exercise_template_id: "79D0BB3A" },
      exercise_template_id: "DUMBBELL"
    }
  ])
  expect(result[0]).toEqual({ ...current[0], exercise_template_id: "DUMBBELL" })
  const withNotes = run([
    { action: "swap", target: { index: 0 }, exercise_template_id: "DUMBBELL", notes: null }
  ])
  expect(withNotes[0]).toEqual({ ...current[0], exercise_template_id: "DUMBBELL", notes: null })
})

test("targets refer to the list as read, so add and remove don't shift them", () => {
  const added = { exercise_template_id: "NEW", sets: [{ reps: 15 }] }
  const result = run([
    { action: "remove", target: { index: 0 } },
    { action: "add", exercise: added, before: { index: 2 } },
    { action: "update", target: { index: 2 }, notes: "Last" },
    { action: "add", exercise: { ...added, exercise_template_id: "END" } }
  ])
  expect(result.map((exercise) => exercise.exercise_template_id)).toEqual([
    "422B08F1",
    "NEW",
    "C6C9B8A0",
    "END"
  ])
  expect(result[1]).toEqual({
    exercise_template_id: "NEW",
    superset_id: null,
    rest_seconds: null,
    notes: null,
    sets: [{ type: "normal", weight_kg: null, reps: 15 }]
  })
  expect(result[2].notes).toBe("Last")
})

test.each([
  [
    "a stale index",
    [{ action: "remove", target: { index: 1, exercise_template_id: "79D0BB3A" } }],
    /index 1 is Lateral Raise \(Dumbbell\) \(422B08F1\) at index 1, not 79D0BB3A/
  ],
  [
    "an index out of range",
    [{ action: "remove", target: { index: 3 } }],
    /no exercise at index 3; there are 3/
  ],
  [
    "an unknown template",
    [{ action: "remove", target: { exercise_template_id: "NOPE" } }],
    /no exercise with template id NOPE/
  ],
  [
    "two changes to one exercise",
    [
      { action: "update", target: { index: 0 }, notes: "a" },
      { action: "swap", target: { exercise_template_id: "79D0BB3A" }, exercise_template_id: "X" }
    ],
    /changes\[1\] \(swap\) and changes\[0\] \(update\) both target index 0/
  ],
  [
    "an update that changes nothing",
    [{ action: "update", target: { index: 0 } }],
    /changes nothing/
  ],
  [
    "removing everything",
    [0, 1, 2].map((index) => ({ action: "remove", target: { index } })),
    /remove every exercise/
  ],
  [
    "weight without a unit",
    [{ action: "update", target: { index: 0 }, sets: [{ weight: 135, reps: 5 }] }],
    /Pass unit/
  ]
])("refuses %s", (_, changes, message) => {
  expect(() => run(changes)).toThrow(message)
})

test("a template id used twice needs an index", () => {
  const twice = [...current, current[0]]
  expect(() =>
    applyChanges(
      twice,
      [...titles, titles[0]],
      [{ action: "remove", target: { exercise_template_id: "79D0BB3A" } }]
    )
  ).toThrow(/appears at indexes 0, 3; pass index too/)
})

test("a target needs an index or a template id", () => {
  expect(routineChange.safeParse({ action: "remove", target: {} }).success).toBe(false)
})
