import { z } from "zod"
import {
  type RoutineRequestExercise,
  routineExercises,
  routineRequestExercise,
  unit
} from "./schemas"

/**
 * Arguments shared by the tools that save a new routine or plan and the preview tools
 * that show one first (cards.ts): a preview takes exactly what the save takes, so its
 * Save button can send the same arguments.
 */

export const folderId = z
  .number()
  .int()
  .nullable()
  .describe("Routine folder id from hevy_list_routine_folders; null is 'My Routines'")

export const saveId = z
  .string()
  .min(8)
  .max(100)
  .optional()
  .describe(
    "Names this save so it can't happen twice: called again with the same save_id, it " +
      "returns what was already saved (and a plan resumes where it stopped). Preview " +
      "results include one; pass it through"
  )

const title = z.string().min(1)

export const newRoutine = {
  title,
  folder_id: folderId.default(null),
  notes: z.string().default("").describe("Notes for the whole routine"),
  unit,
  exercises: routineExercises
}

export const newPlan = {
  folder_title: title.optional().describe("Create a new folder with this title for the plan"),
  folder_id: folderId
    .optional()
    .describe("Or put the routines in this existing folder (null is 'My Routines')"),
  unit,
  routines: z
    .array(
      z.object({
        title,
        notes: z.string().default("").describe("Notes for the whole routine"),
        exercises: routineExercises
      })
    )
    .min(1)
    .max(12)
    .describe("In the order they should appear, e.g. Day 1, Day 2")
}

const routineArgs = z.object(newRoutine)
const planArgs = z.object(newPlan)
export type NewRoutineArgs = z.infer<typeof routineArgs>
export type NewPlanArgs = z.infer<typeof planArgs>

/** A routine as Hevy's POST takes it, weights already in kg. */
export type RoutineRequest = {
  title: string
  folder_id: number | null
  notes: string
  exercises: RoutineRequestExercise[]
}

export const routineRequest = ({
  unit,
  exercises,
  ...routine
}: NewRoutineArgs): RoutineRequest => ({
  ...routine,
  exercises: exercises.map((exercise) => routineRequestExercise(exercise, unit))
})

export type PlanRequest = {
  folder: { title: string } | { id: number | null }
  routines: Omit<RoutineRequest, "folder_id">[]
}

/**
 * Checks and converts a whole plan before anything is saved, so a mistake in the last
 * routine (a weight without its unit) can't leave a half-created plan behind.
 */
export function planRequest({ folder_title, folder_id, unit, routines }: NewPlanArgs): PlanRequest {
  if ((folder_title === undefined) === (folder_id === undefined)) {
    throw new Error("Give folder_title for a new folder or folder_id for an existing one.")
  }
  return {
    folder: folder_title !== undefined ? { title: folder_title } : { id: folder_id ?? null },
    routines: routines.map(({ exercises, ...routine }) => ({
      ...routine,
      exercises: exercises.map((exercise) => routineRequestExercise(exercise, unit))
    }))
  }
}

/** A plan request turned back into hevy_create_plan arguments (weights in kg, no unit). */
export const planArguments = ({ folder, routines }: PlanRequest) => ({
  ...("title" in folder ? { folder_title: folder.title } : { folder_id: folder.id }),
  routines
})
