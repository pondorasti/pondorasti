/**
 * Partial edits of a routine or workout: the tool reads the current exercise list,
 * applies a few targeted changes to it and writes the whole list back, so everything a
 * change doesn't mention (other exercises, their sets and notes, set order) is kept.
 */
import { z } from "zod"
import {
  count,
  id,
  requestSets,
  routineExercise,
  routineRequestExercise,
  routineSet,
  workoutExercise,
  workoutRequestExercise,
  workoutSet,
  type RoutineRequestExercise,
  type WorkoutRequestExercise
} from "./schemas"
import type { WeightUnit } from "./units"

export const target = z
  .object({
    index: count
      .optional()
      .describe("0-based position, the exercise's `index` as last read (before these changes)"),
    exercise_template_id: id
      .optional()
      .describe(
        "The exercise's template id. Alone, it must match exactly one exercise; with index, " +
          "both must agree, which catches a stale index"
      )
  })
  .refine(
    (t) => t.index !== undefined || t.exercise_template_id !== undefined,
    "target needs index or exercise_template_id"
  )
  .describe("Which existing exercise; give both index and exercise_template_id when you can")

type Target = z.infer<typeof target>

const notes = z.string().nullable().optional().describe("Exercise notes; null clears them")
const supersetId = count.nullable().optional().describe("null takes it out of a superset")

function changeSchema<S extends z.ZodType, X extends z.ZodType>(
  set: S,
  exercise: X,
  extra: Record<string, z.ZodType>
) {
  const edits = {
    sets: z.array(set).min(1).optional().describe("Replaces all of this exercise's sets"),
    notes,
    superset_id: supersetId,
    ...extra
  }
  return z.discriminatedUnion("action", [
    z
      .object({ action: z.literal("update"), target, ...edits })
      .describe("Change one exercise; fields left out are kept"),
    z
      .object({
        action: z.literal("swap"),
        target,
        exercise_template_id: id.describe("The replacement exercise's template id"),
        ...edits
      })
      .describe("Replace one exercise with another, keeping its sets, notes and rest unless given"),
    z.object({ action: z.literal("remove"), target }).describe("Remove one exercise"),
    z
      .object({
        action: z.literal("add"),
        exercise,
        before: target.optional().describe("Insert before this exercise; omit to append")
      })
      .describe("Add a new exercise")
  ])
}

export const routineChange = changeSchema(routineSet, routineExercise, {
  rest_seconds: count.nullable().optional().describe("Rest after each set")
})
export const workoutChange = changeSchema(workoutSet, workoutExercise, {})

export type RoutineChange = z.infer<typeof routineChange>
export type WorkoutChange = z.infer<typeof workoutChange>

type Change<E> =
  | { action: "update" | "swap"; target: Target; patch: Partial<E> }
  | { action: "remove"; target: Target }
  | { action: "add"; exercise: E; before?: Target }

const PATCHABLE = ["exercise_template_id", "notes", "superset_id", "rest_seconds"] as const

function toChange<E>(
  change: RoutineChange | WorkoutChange,
  unit: WeightUnit | undefined,
  label: string,
  fields: string,
  toExercise: (exercise: never, unit: WeightUnit | undefined) => E
): Change<E> {
  if (change.action === "remove") return change
  if (change.action === "add") {
    return { ...change, exercise: toExercise(change.exercise as never, unit) }
  }
  const patch: Record<string, unknown> = {}
  for (const key of PATCHABLE) {
    const value = (change as Record<string, unknown>)[key]
    if (value !== undefined) patch[key] = value
  }
  if (change.sets) patch.sets = requestSets(change.sets, unit)
  if (Object.keys(patch).length === 0) {
    throw new Error(`${label} changes nothing: give ${fields}.`)
  }
  return { action: change.action, target: change.target, patch: patch as Partial<E> }
}

export const routineChanges = (changes: RoutineChange[], unit: WeightUnit | undefined) =>
  changes.map((change, n) =>
    toChange<RoutineRequestExercise>(
      change,
      unit,
      label(n, change),
      "sets, notes, rest_seconds or superset_id",
      routineRequestExercise
    )
  )

export const workoutChanges = (changes: WorkoutChange[], unit: WeightUnit | undefined) =>
  changes.map((change, n) =>
    toChange<WorkoutRequestExercise>(
      change,
      unit,
      label(n, change),
      "sets, notes or superset_id",
      workoutRequestExercise
    )
  )

const label = (n: number, change: { action: string }) => `changes[${n}] (${change.action})`

type Current = { exercise_template_id: string; title?: string }

function resolve(target: Target, current: readonly Current[], label: string): number {
  const describe = (i: number) =>
    `${current[i].title ?? "exercise"} (${current[i].exercise_template_id}) at index ${i}`
  if (target.index !== undefined) {
    const found = current[target.index]
    if (!found) {
      throw new Error(
        `${label}: no exercise at index ${target.index}; there are ${current.length} ` +
          `(indexes 0-${current.length - 1}).`
      )
    }
    if (target.exercise_template_id && found.exercise_template_id !== target.exercise_template_id) {
      throw new Error(
        `${label}: index ${target.index} is ${describe(target.index)}, not ` +
          `${target.exercise_template_id}. Nothing was changed; read it again and retry.`
      )
    }
    return target.index
  }
  const matches = current.flatMap((exercise, i) =>
    exercise.exercise_template_id === target.exercise_template_id ? [i] : []
  )
  if (matches.length === 1) return matches[0]
  if (matches.length === 0) {
    throw new Error(`${label}: no exercise with template id ${target.exercise_template_id}.`)
  }
  throw new Error(
    `${label}: template id ${target.exercise_template_id} appears at indexes ` +
      `${matches.join(", ")}; pass index too.`
  )
}

/**
 * Applies changes to the list as read. Every target refers to the list before any
 * change, so indexes don't shift as earlier changes add or remove exercises. Each
 * existing exercise can be targeted by at most one update, swap or remove.
 */
export function applyChanges<E extends { exercise_template_id: string }>(
  current: readonly E[],
  titles: readonly (string | undefined)[],
  changes: readonly Change<E>[]
): E[] {
  const read: Current[] = current.map((exercise, i) => ({
    exercise_template_id: exercise.exercise_template_id,
    title: titles[i]
  }))
  const patches = new Map<number, Partial<E>>()
  const removed = new Set<number>()
  const owner = new Map<number, string>()
  const inserts = new Map<number, E[]>()
  const appended: E[] = []

  changes.forEach((change, n) => {
    const name = label(n, change)
    if (change.action === "add") {
      if (!change.before) return void appended.push(change.exercise)
      const at = resolve(change.before, read, `${name} before`)
      inserts.set(at, [...(inserts.get(at) ?? []), change.exercise])
      return
    }
    const at = resolve(change.target, read, name)
    const previous = owner.get(at)
    if (previous) {
      throw new Error(`${name} and ${previous} both target index ${at}; combine them into one.`)
    }
    owner.set(at, name)
    if (change.action === "remove") removed.add(at)
    else patches.set(at, change.patch)
  })

  const result: E[] = []
  current.forEach((exercise, i) => {
    result.push(...(inserts.get(i) ?? []))
    if (!removed.has(i)) result.push({ ...exercise, ...patches.get(i) })
  })
  result.push(...appended)
  if (result.length === 0) {
    throw new Error("These changes would remove every exercise; Hevy needs at least one.")
  }
  return result
}
