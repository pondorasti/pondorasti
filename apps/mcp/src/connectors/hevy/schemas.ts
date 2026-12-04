import { z } from "zod"
import { type WeightUnit, resolveKg } from "./units"

export const id = z.string().min(1)
export const count = z.number().int().min(0)
const load = z.number().min(0)

export const unit = z
  .enum(["kg", "lb"])
  .optional()
  .describe(
    'Unit of every `weight` field in this call ("lb" is converted to kg exactly as the Hevy ' +
      "app does). Required whenever a `weight` is given; `weight_kg` is always kg."
  )

const setType = z.enum(["normal", "warmup", "failure", "dropset"]).default("normal")
const setFields = {
  type: setType,
  weight_kg: load.nullish().describe("Load in kg; null for bodyweight. Or give weight + unit"),
  weight: load.nullish().describe('Load in `unit`, e.g. 135 with unit "lb"; replaces weight_kg'),
  reps: count.nullish(),
  duration_seconds: count.nullish().describe("For timed sets (planks, carries)"),
  distance_meters: count.nullish().describe("For distance sets (rows, runs)"),
  custom_metric: z.number().min(0).nullish().describe("Steps or floors on stair machines")
}

export const routineSet = z.object({
  ...setFields,
  reps: setFields.reps.describe("Fixed rep target; null when using rep_range"),
  rep_range: z
    .object({ start: count, end: count })
    .refine((range) => range.start <= range.end, "rep_range start must not exceed end")
    .nullish()
    .describe("Rep target range, e.g. { start: 8, end: 12 }")
})

const RPE = [6, 7, 7.5, 8, 8.5, 9, 9.5, 10]
export const workoutSet = z.object({
  ...setFields,
  reps: setFields.reps.describe("Reps performed"),
  rpe: z
    .number()
    .refine((value) => RPE.includes(value), `rpe must be one of ${RPE.join(", ")}`)
    .nullish()
    .describe(`Rate of perceived exertion: ${RPE.join(", ")}`)
})

const templateId = id.describe("Template id from hevy_search_exercises")
const supersetId = count.nullable().describe("Exercises sharing an id form a superset")
const restSeconds = count.nullable().describe("Rest after each set")
const exerciseNotes = z.string().nullable().describe("Notes on this exercise (coaching cues)")

export const routineExercise = z.object({
  exercise_template_id: templateId,
  superset_id: supersetId.default(null),
  rest_seconds: restSeconds.default(null),
  notes: exerciseNotes.default(null),
  sets: z.array(routineSet).min(1).describe("Each set planned individually, so 3x10 is three sets")
})

export const workoutExercise = z.object({
  exercise_template_id: templateId,
  superset_id: supersetId.default(null),
  notes: exerciseNotes.default(null),
  sets: z.array(workoutSet).min(1).describe("Each set as performed, in order")
})

export const routineExercises = z
  .array(routineExercise)
  .min(1)
  .describe("In order. Each set is planned individually, so 3x10 is three sets.")

export const workoutExercises = z.array(workoutExercise).min(1).describe("In order, as performed")

export type RoutineSetInput = z.infer<typeof routineSet>
export type WorkoutSetInput = z.infer<typeof workoutSet>

/** Sets as Hevy's POST/PUT bodies take them, weights in kg. */
type RequestSet = {
  type: string
  weight_kg: number | null
  reps: number | null
  rep_range?: { start: number | null; end: number | null }
  duration_seconds?: number
  distance_meters?: number
  custom_metric?: number
  rpe?: number
}

export type RoutineRequestExercise = {
  exercise_template_id: string
  superset_id: number | null
  rest_seconds: number | null
  notes: string | null
  sets: RequestSet[]
}

export type WorkoutRequestExercise = {
  exercise_template_id: string
  superset_id: number | null
  notes: string | null
  sets: RequestSet[]
}

/**
 * Hevy's routine PUT rejects `rep_range: null` and `duration_seconds: null` (POST accepts
 * them), so optional set fields are omitted rather than sent as null. Omitting them on a
 * recreated set means the same as null.
 */
function requestSet(
  set: {
    type?: string
    weight_kg?: number | null
    weight?: number | null
    reps?: number | null
    rep_range?: { start: number | null; end: number | null } | null
    duration_seconds?: number | null
    distance_meters?: number | null
    custom_metric?: number | null
    rpe?: number | null
  },
  unit: WeightUnit | undefined
): RequestSet {
  const { rep_range, duration_seconds, distance_meters, custom_metric, rpe } = set
  return {
    type: set.type ?? "normal",
    weight_kg: resolveKg(set.weight_kg, set.weight, unit) ?? null,
    reps: set.reps ?? null,
    ...(rep_range != null && (rep_range.start != null || rep_range.end != null) && { rep_range }),
    ...(duration_seconds != null && { duration_seconds }),
    ...(distance_meters != null && { distance_meters }),
    ...(custom_metric != null && { custom_metric }),
    ...(rpe != null && { rpe })
  }
}

export const requestSets = (
  sets: readonly (RoutineSetInput | WorkoutSetInput | HevySet)[],
  unit: WeightUnit | undefined
) => sets.map((set) => requestSet(set, unit))

export function routineRequestExercise(
  exercise: z.infer<typeof routineExercise>,
  unit: WeightUnit | undefined
): RoutineRequestExercise {
  return {
    exercise_template_id: exercise.exercise_template_id,
    superset_id: exercise.superset_id,
    rest_seconds: exercise.rest_seconds,
    notes: exercise.notes,
    sets: requestSets(exercise.sets, unit)
  }
}

export function workoutRequestExercise(
  exercise: z.infer<typeof workoutExercise>,
  unit: WeightUnit | undefined
): WorkoutRequestExercise {
  return {
    exercise_template_id: exercise.exercise_template_id,
    superset_id: exercise.superset_id,
    notes: exercise.notes,
    sets: requestSets(exercise.sets, unit)
  }
}

/** A set as Hevy returns it in a routine or workout. */
export type HevySet = {
  index?: number
  type: string
  weight_kg: number | null
  reps: number | null
  rep_range?: { start: number | null; end: number | null } | null
  duration_seconds?: number | null
  distance_meters?: number | null
  custom_metric?: number | null
  rpe?: number | null
}

export type HevyExercise = {
  index?: number
  title?: string
  exercise_template_id: string
  superset_id?: number | null
  rest_seconds?: number | null
  notes?: string | null
  sets: HevySet[]
}

export type HevyRoutine = {
  id: string
  title: string
  folder_id: number | null
  updated_at: string
  created_at?: string
  exercises: HevyExercise[]
}

export type HevyWorkout = {
  id: string
  title: string
  description?: string | null
  routine_id?: string | null
  start_time: string
  end_time: string
  updated_at?: string
  exercises: HevyExercise[]
}

/** A routine as read, turned back into what PUT takes: every exercise and set kept. */
export const routineExercisesFromHevy = (exercises: HevyExercise[]): RoutineRequestExercise[] =>
  exercises.map((exercise) => ({
    exercise_template_id: exercise.exercise_template_id,
    superset_id: exercise.superset_id ?? null,
    rest_seconds: exercise.rest_seconds ?? null,
    notes: exercise.notes ?? null,
    sets: requestSets(exercise.sets, "kg")
  }))

export const workoutExercisesFromHevy = (exercises: HevyExercise[]): WorkoutRequestExercise[] =>
  exercises.map((exercise) => ({
    exercise_template_id: exercise.exercise_template_id,
    superset_id: exercise.superset_id ?? null,
    notes: exercise.notes ?? null,
    sets: requestSets(exercise.sets, "kg")
  }))

export const muscle = z.enum([
  "abdominals",
  "shoulders",
  "biceps",
  "triceps",
  "forearms",
  "quadriceps",
  "hamstrings",
  "calves",
  "glutes",
  "abductors",
  "adductors",
  "lats",
  "upper_back",
  "traps",
  "lower_back",
  "chest",
  "cardio",
  "neck",
  "full_body",
  "other"
])
