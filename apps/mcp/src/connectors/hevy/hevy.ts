import type { McpServer } from "@modelcontextprotocol/server"
import { z } from "zod"
import { call } from "../shared/result"
import { registerHevyCards } from "./cards"
import { HevyError, hevyClient, segment } from "./client"
import {
  type RoutineRequest,
  folderId,
  newPlan,
  newRoutine,
  planRequest,
  routineRequest,
  saveId
} from "./inputs"
import { applyChanges, routineChange, routineChanges, workoutChange, workoutChanges } from "./edit"
import {
  NOTES_HELP,
  type NotesOutcome,
  UNKNOWN_NOTES_WARNING,
  UNREADABLE_NOTES_WARNING,
  notesView,
  routineNotes
} from "./routine-notes"
import {
  type HevyRoutine,
  type HevyWorkout,
  type RoutineRequestExercise,
  id,
  muscle,
  routineExercisesFromHevy,
  routineExercises,
  routineRequestExercise,
  unit,
  workoutExercisesFromHevy,
  workoutExercises,
  workoutRequestExercise
} from "./schemas"
import { type SaveRecord, hevySaves, newSaveId } from "./saves"
import { resolveKg, withPounds } from "./units"

const readOnly = { readOnlyHint: true, openWorldHint: true } as const
const create = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: true
} as const
/** PUT replaces the whole record. */
const replace = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: true,
  openWorldHint: true
} as const
/** Read-modify-write: can remove exercises, and add is not idempotent. */
const edit = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: false,
  openWorldHint: true
} as const

const page = z.number().int().min(1).default(1).describe("1-based page number")
const pageSize = z.number().int().min(1).max(10).default(5).describe("Items per page (max 10)")
const datetime = z.iso.datetime({ offset: true })
const date = z.iso.date().describe("YYYY-MM-DD")
const routineNotesArg = z
  .string()
  .optional()
  .describe(
    'Notes for the whole routine ("" clears them). Hevy never returns these; see the ' +
      "tool description for what happens when omitted"
  )
const isPrivate = z
  .boolean()
  .describe(
    "Hide the workout from followers. Hevy doesn't return a workout's current setting, so " +
      "ask if unsure; workouts logged in the app are public (false) unless made private"
  )
const KEEP_NOTES =
  "Routine notes: Hevy's API never returns them. Pass notes to set them. Without notes, " +
  "the notes this gateway last wrote are re-sent if the routine hasn't changed since; " +
  "otherwise none are sent and Hevy may clear them. The result's routine_notes says which."

/** Hevy returns some created records as one-element arrays (POST /workouts does). */
const one = <T>(value: T | T[] | undefined): T | undefined =>
  Array.isArray(value) ? value[0] : value

type TemplatePage = { page_count: number; exercise_templates: { title: string }[] }
type RoutinePage = { page: number; page_count: number; routines: HevyRoutine[] }

/** Hevy's API key belongs to one account, so every tool reads and writes that account's data. */
export function registerHevy(server: McpServer, env: Pick<Env, "HEVY_API_KEY" | "HEALTH_DB">) {
  const hevy = hevyClient(env.HEVY_API_KEY)
  const notes = routineNotes(env.HEALTH_DB)
  const saves = hevySaves(env.HEALTH_DB)
  /** Every result shows each `*_kg` weight in lb too. */
  const tool = <A>(fn: (args: A) => Promise<unknown>) =>
    call(async (args: A) => withPounds(await fn(args)))

  /** A routine with its notes as far as the gateway knows them, placed before the exercises. */
  async function withRoutineNotes(routines: HevyRoutine[]) {
    const records = await notes.read(routines.map((routine) => routine.id))
    return routines.map(({ exercises, ...routine }) => ({
      ...routine,
      ...notesView(routine, records?.get(routine.id)),
      exercises
    }))
  }

  const readRoutine = (routineId: string) =>
    hevy<{ routine?: HevyRoutine | HevyRoutine[] }>(`/routines/${segment(routineId)}`)

  async function getRoutine(routineId: string) {
    const result = await readRoutine(routineId)
    const routine = one(result.routine)
    if (!routine?.exercises) {
      throw new Error(`Hevy returned no routine: ${JSON.stringify(result).slice(0, 200)}`)
    }
    return routine
  }

  /**
   * PUT a routine, deciding what to send as its notes (see routine-notes.ts). `current` is
   * the routine as just read; without it, notes that weren't passed are never re-sent.
   */
  async function putRoutine(
    routineId: string,
    body: { title: string; folder_id?: number | null; exercises: RoutineRequestExercise[] },
    given: string | undefined,
    current: () => Promise<HevyRoutine | undefined>
  ) {
    let send = given
    let outcome: NotesOutcome = { status: "set" }
    // When D1 couldn't be read, its copy is left as is (it reads as possibly_stale later).
    let leaveCopy = false
    if (given === undefined) {
      const records = await notes.read([routineId])
      const record = records?.get(routineId)
      const routine = record && (await current())
      if (record && routine && notesView(routine, record).notes_status === "known") {
        send = record.notes
        outcome = { status: "kept", notes: record.notes }
      } else {
        leaveCopy = records === undefined
        const warning = leaveCopy ? UNREADABLE_NOTES_WARNING : UNKNOWN_NOTES_WARNING
        outcome = { status: "unknown", warning }
      }
    }
    const result = await hevy<{ routine?: HevyRoutine | HevyRoutine[] }>(
      `/routines/${segment(routineId)}`,
      { method: "PUT", body: { routine: { ...body, ...(send !== undefined && { notes: send }) } } }
    )
    const saved = one(result.routine)
    const warning = leaveCopy
      ? undefined
      : await notes.write(routineId, send ?? null, saved?.updated_at)
    return {
      ...(saved ? { routine: (await withRoutineNotes([saved]))[0] } : result),
      routine_notes: outcome,
      ...(warning && { warning })
    }
  }

  server.registerTool(
    "hevy_list_workouts",
    {
      title: "List Hevy workouts",
      description:
        "Logged workouts, newest first, with every exercise and set (weights in kg, with " +
        "weight_lb beside each). Response includes page_count for paging further back.",
      inputSchema: z.object({
        page,
        pageSize: pageSize.describe("Workouts per page (max 10)")
      }),
      annotations: readOnly
    },
    tool(({ page, pageSize }) => hevy("/workouts", { query: { page, pageSize } }))
  )

  server.registerTool(
    "hevy_get_workout",
    {
      title: "Get Hevy workout",
      description: "One logged workout by id, with every exercise and set.",
      inputSchema: z.object({ workoutId: id }),
      annotations: readOnly
    },
    tool(({ workoutId }) => hevy(`/workouts/${segment(workoutId)}`))
  )

  server.registerTool(
    "hevy_get_workout_count",
    {
      title: "Count Hevy workouts",
      description: "Total number of workouts logged on the account.",
      inputSchema: z.object({}),
      annotations: readOnly
    },
    tool(() => hevy("/workouts/count"))
  )

  server.registerTool(
    "hevy_list_workout_events",
    {
      title: "List Hevy workout changes",
      description:
        "Workouts logged, edited or deleted since a time, newest first: 'updated' events " +
        "carry the full workout, 'deleted' ones its id. Use for 'what did I log since " +
        "yesterday'. Response includes page_count.",
      inputSchema: z.object({
        since: datetime.describe("ISO 8601 with offset, e.g. 2026-12-01T00:00:00-08:00"),
        page,
        pageSize: pageSize.describe("Events per page (max 10)")
      }),
      annotations: readOnly
    },
    tool(({ since, page, pageSize }) =>
      hevy("/workouts/events", { query: { since, page, pageSize } })
    )
  )

  const workoutTimes = {
    start_time: datetime.describe("When it started, ISO 8601 with offset"),
    end_time: datetime.describe("When it ended, ISO 8601 with offset")
  }
  const checkTimes = (start: string, end: string) => {
    if (Date.parse(end) < Date.parse(start)) throw new Error("end_time is before start_time.")
  }

  server.registerTool(
    "hevy_create_workout",
    {
      title: "Log Hevy workout",
      description:
        "Log a completed workout. It appears in followers' feeds unless is_private, and " +
        "Hevy's API can't delete workouts, so check hevy_list_workout_events or " +
        "hevy_list_workouts first to avoid a duplicate. Weights: weight_kg, or weight + unit.",
      inputSchema: z.object({
        title: z.string().min(1),
        description: z.string().nullable().default(null).describe("Workout notes"),
        ...workoutTimes,
        is_private: isPrivate.default(false),
        unit,
        exercises: workoutExercises
      }),
      annotations: create
    },
    tool(async ({ unit, exercises, ...workout }) => {
      checkTimes(workout.start_time, workout.end_time)
      const body = {
        ...workout,
        exercises: exercises.map((exercise) => workoutRequestExercise(exercise, unit))
      }
      const result = await hevy<{ workout?: HevyWorkout[] }>("/workouts", {
        method: "POST",
        body: { workout: body }
      })
      return result.workout ? { workout: one(result.workout) } : result
    })
  )

  server.registerTool(
    "hevy_update_workout",
    {
      title: "Replace Hevy workout",
      description:
        "Replace a logged workout's title, description, times and every exercise and set. " +
        "Anything left out is removed; to fix a few sets use hevy_edit_workout instead. " +
        "Weights: weight_kg, or weight + unit.",
      inputSchema: z.object({
        workoutId: id,
        title: z.string().min(1),
        description: z.string().nullable().default(null).describe("Workout notes"),
        ...workoutTimes,
        is_private: isPrivate,
        unit,
        exercises: workoutExercises
      }),
      annotations: replace
    },
    tool(({ workoutId, unit, exercises, ...workout }) => {
      checkTimes(workout.start_time, workout.end_time)
      const body = {
        ...workout,
        exercises: exercises.map((exercise) => workoutRequestExercise(exercise, unit))
      }
      return hevy(`/workouts/${segment(workoutId)}`, { method: "PUT", body: { workout: body } })
    })
  )

  server.registerTool(
    "hevy_edit_workout",
    {
      title: "Edit Hevy workout",
      description:
        "Fix part of a logged workout without resending it: change one exercise's sets or " +
        "notes, swap, add or remove exercises, or change the title, description or times. " +
        "The gateway reads the workout, applies the changes and saves it, keeping " +
        "everything else. Targets refer to exercise indexes as last read. With nothing " +
        "else given, it only sets is_private. Weights: weight_kg, or weight + unit.",
      inputSchema: z.object({
        workoutId: id,
        is_private: isPrivate,
        title: z.string().min(1).optional(),
        description: z.string().nullable().optional().describe("Workout notes; null clears"),
        start_time: workoutTimes.start_time.optional(),
        end_time: workoutTimes.end_time.optional(),
        unit,
        changes: z.array(workoutChange).default([]).describe("Applied together, in one save")
      }),
      annotations: edit
    },
    tool(async ({ workoutId, is_private, unit, changes, ...fields }) => {
      const pending = workoutChanges(changes, unit)
      const current = await hevy<HevyWorkout>(`/workouts/${segment(workoutId)}`)
      const exercises = applyChanges(
        workoutExercisesFromHevy(current.exercises),
        current.exercises.map((exercise) => exercise.title),
        pending
      )
      const body = {
        title: fields.title ?? current.title,
        description:
          fields.description !== undefined ? fields.description : (current.description ?? null),
        start_time: fields.start_time ?? current.start_time,
        end_time: fields.end_time ?? current.end_time,
        is_private,
        exercises
      }
      checkTimes(body.start_time, body.end_time)
      return hevy(`/workouts/${segment(workoutId)}`, { method: "PUT", body: { workout: body } })
    })
  )

  server.registerTool(
    "hevy_list_routines",
    {
      title: "List Hevy routines",
      description:
        "Saved routines (workout templates) with their planned exercises and sets (weights " +
        "in kg, with weight_lb beside each), and routine notes where the gateway knows them.",
      inputSchema: z.object({ page }),
      annotations: readOnly
    },
    tool(async ({ page }) => {
      const result = await hevy<RoutinePage>("/routines", { query: { page, pageSize: 10 } })
      const routines = await withRoutineNotes(result.routines ?? [])
      const help = routines.some((routine) => routine.notes_status !== "known")
      return { ...result, routines, ...(help && { notes_help: NOTES_HELP }) }
    })
  )

  server.registerTool(
    "hevy_get_routine",
    {
      title: "Get Hevy routine",
      description:
        "One routine by id, with its planned exercises and sets (weights in kg, with " +
        "weight_lb beside each) and its notes where the gateway knows them (notes_status).",
      inputSchema: z.object({ routineId: id }),
      annotations: readOnly
    },
    tool(async ({ routineId }) => {
      const result = await readRoutine(routineId)
      const read = one(result.routine)
      if (!read?.exercises) return result
      const [routine] = await withRoutineNotes([read])
      return { routine, ...(routine.notes_status !== "known" && { notes_help: NOTES_HELP }) }
    })
  )

  /** POST a routine and record its notes. Without an id in Hevy's answer, returns it as is. */
  async function createRoutine(routine: RoutineRequest) {
    const result = await hevy<{ routine?: HevyRoutine | HevyRoutine[] }>("/routines", {
      method: "POST",
      body: { routine }
    })
    const saved = one(result.routine)
    if (!saved?.id) return { raw: result }
    const warning = await notes.write(saved.id, routine.notes, saved.updated_at)
    return { routine: (await withRoutineNotes([saved]))[0], ...(warning && { warning }) }
  }

  server.registerTool(
    "hevy_create_routine",
    {
      title: "Create Hevy routine",
      description:
        "Save a new routine (workout template) right away. Unless the user asked to save " +
        "directly, show it first with hevy_preview_routine (same arguments). Find " +
        "exercise_template_id values with hevy_search_exercises and folder ids with " +
        "hevy_list_routine_folders. Weights: weight_kg, or weight + unit. Hevy's API can't " +
        "delete routines.",
      inputSchema: z.object({ ...newRoutine, save_id: saveId }),
      annotations: create
    },
    tool(async ({ save_id, ...args }) => {
      const request = routineRequest(args)
      const TOOL = "hevy_create_routine"
      const record = save_id ? await saves.read<object>(save_id, TOOL) : undefined
      if (record?.done) return { ...record.state, already_saved: true }
      const created = await createRoutine(request)
      const result = created.raw ?? created
      if (save_id) await saves.write(save_id, TOOL, result, true)
      return result
    })
  )

  type PlanState = {
    folder?: { id: number | null; title?: string }
    routines: ({ id: string; title: string } | null)[]
    warnings?: string[]
  }
  const planResult = (state: PlanState, save_id: string) => ({
    folder: state.folder,
    routines: state.routines,
    save_id,
    ...(state.warnings?.length && { warnings: state.warnings })
  })

  server.registerTool(
    "hevy_create_plan",
    {
      title: "Create Hevy plan",
      description:
        "Save a training plan in one call: a new routine folder (folder_title), or an " +
        "existing one (folder_id), with its routines in order. Unless the user asked to " +
        "save directly, show it first with hevy_preview_plan (same arguments). Everything " +
        "is checked before anything is saved. If it fails partway, the error says what was " +
        "saved; call again with the save_id it gives to finish without duplicates. Weights: " +
        "weight_kg, or weight + unit. Hevy's API can't delete routines or folders.",
      inputSchema: z.object({ ...newPlan, save_id: saveId }),
      annotations: create
    },
    tool(async ({ save_id, ...args }) => {
      const plan = planRequest(args)
      const TOOL = "hevy_create_plan"
      const saveIdUsed = save_id ?? newSaveId()
      const record: SaveRecord<PlanState> | undefined = await saves.read(saveIdUsed, TOOL)
      if (record?.done) return { ...planResult(record.state, saveIdUsed), already_saved: true }
      const state: PlanState = record?.state ?? { routines: [] }
      const progress = () => saves.write(saveIdUsed, TOOL, state, false)
      try {
        if (!state.folder) {
          if ("id" in plan.folder) {
            state.folder = { id: plan.folder.id }
          } else {
            const result = await hevy<{ routine_folder?: { id: number; title: string } }>(
              "/routine_folders",
              { method: "POST", body: { routine_folder: { title: plan.folder.title } } }
            )
            const folder = one(result.routine_folder) ?? (result as { id?: number; title?: string })
            if (typeof folder.id !== "number") {
              throw new Error(`Hevy returned no folder id: ${JSON.stringify(result).slice(0, 200)}`)
            }
            state.folder = { id: folder.id, title: folder.title ?? plan.folder.title }
            await progress()
          }
        }
        for (const [index, routine] of plan.routines.entries()) {
          if (state.routines[index]) continue
          const created = await createRoutine({ ...routine, folder_id: state.folder.id })
          // Saved but unidentified still counts as saved: resuming must not post it again.
          const saved = "routine" in created ? created : undefined
          state.routines[index] = { id: saved?.routine.id ?? "unknown", title: routine.title }
          if (saved?.warning) (state.warnings ??= []).push(`${routine.title}: ${saved.warning}`)
          await progress()
        }
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error)
        const saved = [
          state.folder?.title && `folder "${state.folder.title}" (id ${state.folder.id})`,
          ...state.routines.flatMap((routine) => (routine ? [`"${routine.title}"`] : []))
        ].filter(Boolean)
        throw new Error(
          `Plan not finished: ${reason}. Saved so far: ${saved.join(", ") || "nothing"}. ` +
            `Call hevy_create_plan again with the same arguments and save_id "${saveIdUsed}" ` +
            "to save the rest without duplicating these."
        )
      }
      await saves.write(saveIdUsed, TOOL, state, true)
      return planResult(state, saveIdUsed)
    })
  )

  server.registerTool(
    "hevy_update_routine",
    {
      title: "Replace Hevy routine",
      description:
        "Replace a routine's title and full exercise list: anything left out is removed. " +
        "For targeted changes (one exercise's sets or notes, a swap, a folder move) use " +
        "hevy_edit_routine instead. folder_id moves the routine; omit it to leave it where " +
        `it is. Weights: weight_kg, or weight + unit. ${KEEP_NOTES}`,
      inputSchema: z.object({
        routineId: id,
        title: z.string().min(1),
        folder_id: folderId.optional(),
        notes: routineNotesArg,
        unit,
        exercises: routineExercises
      }),
      annotations: replace
    },
    tool(({ routineId, title, folder_id, notes: given, unit, exercises }) =>
      putRoutine(
        routineId,
        {
          title,
          ...(folder_id !== undefined && { folder_id }),
          exercises: exercises.map((exercise) => routineRequestExercise(exercise, unit))
        },
        given,
        () => getRoutine(routineId)
      )
    )
  )

  server.registerTool(
    "hevy_edit_routine",
    {
      title: "Edit Hevy routine",
      description:
        "Change part of a routine without resending it: one exercise's sets, notes or rest " +
        "(update), replace an exercise (swap), add or remove exercises, rename it or move " +
        "it to another folder. The gateway reads the routine, applies every change and " +
        "saves it once, keeping everything else, including exercise notes. Targets refer to " +
        "exercise indexes as last read. Weights: weight_kg, or weight + unit. " +
        KEEP_NOTES,
      inputSchema: z.object({
        routineId: id,
        title: z.string().min(1).optional(),
        folder_id: folderId.optional().describe("Move to this folder; null is 'My Routines'"),
        notes: routineNotesArg,
        unit,
        changes: z.array(routineChange).default([]).describe("Applied together, in one save")
      }),
      annotations: edit
    },
    tool(async ({ routineId, title, folder_id, notes: given, unit, changes }) => {
      if (changes.length === 0 && [title, folder_id, given].every((v) => v === undefined)) {
        throw new Error("Nothing to change: give changes, title, folder_id or notes.")
      }
      const pending = routineChanges(changes, unit)
      const current = await getRoutine(routineId)
      const exercises = applyChanges(
        routineExercisesFromHevy(current.exercises),
        current.exercises.map((exercise) => exercise.title),
        pending
      )
      return putRoutine(
        routineId,
        {
          title: title ?? current.title,
          ...(folder_id !== undefined && { folder_id }),
          exercises
        },
        given,
        async () => current
      )
    })
  )

  server.registerTool(
    "hevy_list_routine_folders",
    {
      title: "List Hevy routine folders",
      description:
        "Routine folders in display order. Use an id as folder_id in hevy_create_routine or " +
        "hevy_edit_routine.",
      inputSchema: z.object({ page }),
      annotations: readOnly
    },
    tool(({ page }) => hevy("/routine_folders", { query: { page, pageSize: 10 } }))
  )

  server.registerTool(
    "hevy_get_routine_folder",
    {
      title: "Get Hevy routine folder",
      description: "One routine folder by id.",
      inputSchema: z.object({ folderId: z.number().int() }),
      annotations: readOnly
    },
    tool(({ folderId }) => hevy(`/routine_folders/${segment(folderId)}`))
  )

  server.registerTool(
    "hevy_create_routine_folder",
    {
      title: "Create Hevy routine folder",
      description:
        "Create a routine folder (e.g. a training block). New folders appear first in the list. " +
        "Check hevy_list_routine_folders before creating a duplicate; Hevy's API can't " +
        "rename or delete folders.",
      inputSchema: z.object({ title: z.string().min(1) }),
      annotations: create
    },
    tool(({ title }) =>
      hevy("/routine_folders", { method: "POST", body: { routine_folder: { title } } })
    )
  )

  server.registerTool(
    "hevy_search_exercises",
    {
      title: "Search Hevy exercises",
      description:
        "Find exercise templates by name (case-insensitive substring, e.g. 'bench', 'row'). " +
        "Returns template ids for routines and hevy_get_exercise_history.",
      inputSchema: z.object({ query: z.string().min(1) }),
      annotations: readOnly
    },
    tool(async ({ query }) => {
      const needle = query.toLowerCase()
      const matches: unknown[] = []
      for (let p = 1, pageCount = 1; p <= pageCount; p++) {
        const data = await hevy<TemplatePage>("/exercise_templates", {
          query: { page: p, pageSize: 100 }
        })
        pageCount = data.page_count ?? 1
        for (const t of data.exercise_templates) {
          if (t.title.toLowerCase().includes(needle)) matches.push(t)
        }
      }
      return { exercise_templates: matches }
    })
  )

  server.registerTool(
    "hevy_get_exercise_template",
    {
      title: "Get Hevy exercise",
      description:
        "One exercise template by id: title, type (which set fields it tracks), muscle " +
        "groups, equipment and whether it's custom.",
      inputSchema: z.object({ exerciseTemplateId: id }),
      annotations: readOnly
    },
    tool(({ exerciseTemplateId }) => hevy(`/exercise_templates/${segment(exerciseTemplateId)}`))
  )

  server.registerTool(
    "hevy_create_exercise_template",
    {
      title: "Create Hevy custom exercise",
      description:
        "Add a custom exercise Hevy's library lacks. Search with hevy_search_exercises first: " +
        "custom exercises count against an account limit and duplicates are not detected.",
      inputSchema: z.object({
        title: z.string().min(1),
        exercise_type: z
          .enum([
            "weight_reps",
            "reps_only",
            "bodyweight_reps",
            "bodyweight_assisted_reps",
            "duration",
            "weight_duration",
            "distance_duration",
            "short_distance_weight"
          ])
          .describe("Which set fields the exercise tracks"),
        equipment_category: z.enum([
          "none",
          "barbell",
          "dumbbell",
          "kettlebell",
          "machine",
          "plate",
          "resistance_band",
          "suspension",
          "other"
        ]),
        muscle_group: muscle.describe("Primary muscle group"),
        other_muscles: z.array(muscle).default([]).describe("Secondary muscle groups")
      }),
      annotations: create
    },
    tool((exercise) => hevy("/exercise_templates", { method: "POST", body: { exercise } }))
  )

  server.registerTool(
    "hevy_get_exercise_history",
    {
      title: "Get Hevy exercise history",
      description:
        "Every logged set of one exercise across workouts, newest first. Use for progress " +
        "questions (top weight, volume, PRs). Get the id from hevy_search_exercises.",
      inputSchema: z.object({
        exerciseTemplateId: id,
        startDate: datetime.optional().describe("ISO 8601, inclusive"),
        endDate: datetime.optional().describe("ISO 8601, inclusive")
      }),
      annotations: readOnly
    },
    tool(({ exerciseTemplateId, startDate, endDate }) =>
      hevy(`/exercise_history/${segment(exerciseTemplateId)}`, {
        query: { start_date: startDate, end_date: endDate }
      })
    )
  )

  server.registerTool(
    "hevy_list_body_measurements",
    {
      title: "List Hevy body measurements",
      description:
        "Logged body measurements (body weight, lean mass, body fat, circumferences in cm), " +
        "newest first, with weights in lb too. Response includes page_count.",
      inputSchema: z.object({
        page,
        pageSize: pageSize.default(10).describe("Entries per page (max 10)")
      }),
      annotations: readOnly
    },
    tool(({ page, pageSize }) => hevy("/body_measurements", { query: { page, pageSize } }))
  )

  server.registerTool(
    "hevy_get_body_measurement",
    {
      title: "Get Hevy body measurement",
      description: "The body measurement entry for one date, if there is one.",
      inputSchema: z.object({ date }),
      annotations: readOnly
    },
    tool(({ date }) => hevy(`/body_measurements/${segment(date)}`))
  )

  const length = z.number().min(0).nullish()
  const measurementFields = {
    fat_percent: z.number().min(0).max(100).nullish(),
    neck_cm: length,
    shoulder_cm: length,
    chest_cm: length,
    left_bicep_cm: length,
    right_bicep_cm: length,
    left_forearm_cm: length,
    right_forearm_cm: length,
    abdomen: length.describe("cm"),
    waist: length.describe("cm"),
    hips: length.describe("cm"),
    left_thigh: length.describe("cm"),
    right_thigh: length.describe("cm"),
    left_calf: length.describe("cm"),
    right_calf: length.describe("cm")
  }
  const MEASUREMENTS = ["weight_kg", "lean_mass_kg", ...Object.keys(measurementFields)]

  server.registerTool(
    "hevy_log_body_measurement",
    {
      title: "Log Hevy body measurement",
      description:
        "Record body measurements for a date. Creates the day's entry, or updates it: " +
        "fields you give replace the stored ones, fields you leave out are kept, and null " +
        "clears one. Weights: weight_kg / lean_mass_kg, or weight / lean_mass + unit. " +
        "Lengths in cm.",
      inputSchema: z.object({
        date,
        unit,
        weight_kg: z.number().min(0).nullish().describe("Body weight in kg"),
        weight: z.number().min(0).nullish().describe("Body weight in `unit`"),
        lean_mass_kg: z.number().min(0).nullish(),
        lean_mass: z.number().min(0).nullish().describe("Lean mass in `unit`"),
        ...measurementFields
      }),
      annotations: { ...replace, destructiveHint: false }
    },
    tool(async ({ date, unit, weight, weight_kg, lean_mass, lean_mass_kg, ...rest }) => {
      const given: Record<string, number | null | undefined> = {
        ...rest,
        weight_kg: resolveKg(weight_kg, weight, unit, "weight"),
        lean_mass_kg: resolveKg(lean_mass_kg, lean_mass, unit, "lean_mass")
      }
      const changes = Object.fromEntries(
        Object.entries(given).filter(([, value]) => value !== undefined)
      )
      if (Object.keys(changes).length === 0) throw new Error("Give at least one measurement.")
      const path = `/body_measurements/${segment(date)}`
      const existing = await hevy<Record<string, unknown>>(path).catch((error: unknown) => {
        if (error instanceof HevyError && error.status === 404) return undefined
        throw error
      })
      if (existing) {
        // PUT overwrites every field and nulls the ones left out, so start from what's stored.
        const kept = Object.fromEntries(MEASUREMENTS.map((key) => [key, existing[key] ?? null]))
        await hevy(path, { method: "PUT", body: { ...kept, ...changes } })
      } else {
        await hevy("/body_measurements", { method: "POST", body: { date, ...changes } })
      }
      const action = existing ? "updated" : "created"
      try {
        return { action, body_measurement: await hevy(path) }
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error)
        return { action, warning: `Saved, but reading it back failed (${reason}). Don't resend.` }
      }
    })
  )

  server.registerTool(
    "hevy_get_user_info",
    {
      title: "Get Hevy user info",
      description:
        "The Hevy account: username, profile URL, Pro status and preferred units " +
        "(weight_unit 'kg' or 'lbs', distance_unit).",
      inputSchema: z.object({}),
      annotations: readOnly
    },
    tool(() => hevy("/user/info"))
  )

  registerHevyCards(server, hevy)
}
