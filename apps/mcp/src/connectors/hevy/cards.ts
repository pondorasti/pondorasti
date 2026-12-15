import type { McpServer } from "@modelcontextprotocol/server"
import { z } from "zod"
import { type ToolResult, json, toolError } from "../shared/result"
import { CARD_HTML } from "./card-html"
import { type Hevy, HevyError, segment } from "./client"
import {
  type RoutineRequest,
  newPlan,
  newRoutine,
  planArguments,
  planRequest,
  routineRequest
} from "./inputs"
import { type HevyWorkout, type RoutineRequestExercise, id } from "./schemas"
import { newSaveId } from "./saves"
import type { WeightUnit } from "./units"

/**
 * Cards: tools whose results a host that supports MCP Apps shows as a rendered card
 * (card-html.ts) rather than JSON. Previews show a routine or plan before anything is
 * saved, with a Save button that calls hevy_create_routine / hevy_create_plan with a
 * save_id, so a second click can't save it twice. Hosts without MCP Apps just see the
 * text result, which tells the model how to save instead.
 */
export const CARD_URI = "ui://hevy/card-v1.html"
export const CARD_MIME = "text/html;profile=mcp-app"

/** Links a tool to the card. The flat key is what hosts on the first Apps drafts read. */
const showsCard = { ui: { resourceUri: CARD_URI }, "ui/resourceUri": CARD_URI }

const preview = { readOnlyHint: true, openWorldHint: true } as const

/** The model reads `text`; the card renders `card`. */
function cardResult(text: unknown, card: Record<string, unknown>): ToolResult {
  return { ...json(text), structuredContent: card }
}

const cardTool =
  <A>(fn: (args: A) => Promise<ToolResult>) =>
  async (args: A): Promise<ToolResult> => {
    try {
      return await fn(args)
    } catch (error) {
      return toolError(error)
    }
  }

type CardExercise = RoutineRequestExercise & { title: string }

export function registerHevyCards(server: McpServer, hevy: Hevy) {
  /** Exercise titles for template ids, a few requests at a time; unknown ids are an error. */
  async function templateTitles(ids: string[]) {
    const unique = [...new Set(ids)]
    const titles = new Map<string, string>()
    const unknown: string[] = []
    for (let start = 0; start < unique.length; start += 8) {
      await Promise.all(
        unique.slice(start, start + 8).map(async (templateId) => {
          try {
            const template = await hevy<{ title?: string }>(
              `/exercise_templates/${segment(templateId)}`
            )
            titles.set(templateId, template.title ?? templateId)
          } catch (error) {
            if (error instanceof HevyError && (error.status === 404 || error.status === 400)) {
              unknown.push(templateId)
            } else throw error
          }
        })
      )
    }
    if (unknown.length) {
      throw new Error(
        `Unknown exercise_template_id: ${unknown.join(", ")}. Find ids with hevy_search_exercises.`
      )
    }
    return titles
  }

  /** The unit the card shows weights in: the one the model used, else the account's. */
  async function displayUnit(given: WeightUnit | undefined): Promise<WeightUnit> {
    if (given) return given
    try {
      const info = await hevy<{ data?: { weight_unit?: string } }>("/user/info")
      return info.data?.weight_unit === "lbs" ? "lb" : "kg"
    } catch {
      return "kg"
    }
  }

  async function folderTitle(folderId: number | null) {
    if (folderId === null) return "My Routines"
    try {
      const folder = await hevy<{ title?: string; routine_folder?: { title?: string } }>(
        `/routine_folders/${segment(folderId)}`
      )
      return folder.title ?? folder.routine_folder?.title
    } catch {
      return undefined
    }
  }

  const withTitles = (
    exercises: RoutineRequestExercise[],
    titles: Map<string, string>
  ): CardExercise[] =>
    exercises.map((exercise) => ({
      ...exercise,
      title: titles.get(exercise.exercise_template_id) ?? exercise.exercise_template_id
    }))

  /** What the model is told about a routine it previewed: enough to talk about it. */
  const outline = (routine: { title: string; exercises: CardExercise[] }) => ({
    title: routine.title,
    exercises: routine.exercises.map(
      (exercise) => `${exercise.title}: ${exercise.sets.length} sets`
    )
  })

  const SAVE_HINT =
    "Shown to the user as a card with a Save in Hevy button; nothing is saved yet. If the " +
    "user asks you to save it (or can't see a card), call"

  server.registerTool(
    "hevy_preview_routine",
    {
      title: "Preview Hevy routine",
      description:
        "Show a proposed routine to the user as a card with a Save in Hevy button, without " +
        "saving it. Takes the same arguments as hevy_create_routine. Prefer this whenever " +
        "you propose a routine, unless the user asked to save it directly; it also checks " +
        "every exercise_template_id.",
      inputSchema: z.object(newRoutine),
      annotations: preview,
      _meta: showsCard
    },
    cardTool(async (args) => {
      const request: RoutineRequest = routineRequest(args)
      const [titles, weightUnit, folder] = await Promise.all([
        templateTitles(request.exercises.map((exercise) => exercise.exercise_template_id)),
        displayUnit(args.unit),
        folderTitle(request.folder_id)
      ])
      const routine = { ...request, exercises: withTitles(request.exercises, titles) }
      const save = {
        tool: "hevy_create_routine",
        arguments: { ...request, save_id: newSaveId() }
      }
      return cardResult(
        {
          preview: outline(routine),
          next: `${SAVE_HINT} hevy_create_routine with the same arguments and save_id "${save.arguments.save_id}".`
        },
        {
          kind: "routine",
          weight_unit: weightUnit,
          folder: { id: request.folder_id, title: folder },
          routine,
          save
        }
      )
    })
  )

  server.registerTool(
    "hevy_preview_plan",
    {
      title: "Preview Hevy plan",
      description:
        "Show a proposed training plan (a routine folder and its routines) to the user as " +
        "a card with a Save plan button, without saving it. Takes the same arguments as " +
        "hevy_create_plan. Prefer this whenever you propose a plan, unless the user asked " +
        "to save it directly; it also checks every exercise_template_id.",
      inputSchema: z.object(newPlan),
      annotations: preview,
      _meta: showsCard
    },
    cardTool(async (args) => {
      const plan = planRequest(args)
      const ids = plan.routines.flatMap((routine) =>
        routine.exercises.map((exercise) => exercise.exercise_template_id)
      )
      const [titles, weightUnit, existing] = await Promise.all([
        templateTitles(ids),
        displayUnit(args.unit),
        "id" in plan.folder ? folderTitle(plan.folder.id) : undefined
      ])
      const routines = plan.routines.map((routine) => ({
        ...routine,
        exercises: withTitles(routine.exercises, titles)
      }))
      const folder =
        "title" in plan.folder
          ? { title: plan.folder.title, is_new: true }
          : { id: plan.folder.id, title: existing, is_new: false }
      const save = {
        tool: "hevy_create_plan",
        arguments: { ...planArguments(plan), save_id: newSaveId() }
      }
      return cardResult(
        {
          preview: { folder, routines: routines.map(outline) },
          next: `${SAVE_HINT} hevy_create_plan with the same arguments and save_id "${save.arguments.save_id}".`
        },
        { kind: "plan", weight_unit: weightUnit, folder, routines, save }
      )
    })
  )

  server.registerTool(
    "hevy_show_workouts",
    {
      title: "Show Hevy workouts",
      description:
        "Show logged workouts to the user as cards (exercises, sets, duration, volume): " +
        "the given workoutIds, or the latest ones. For your own analysis use " +
        "hevy_list_workouts or hevy_get_workout instead; this returns only a summary to you.",
      inputSchema: z.object({
        workoutIds: z.array(id).min(1).max(10).optional().describe("Ids, in the order to show"),
        page: z.number().int().min(1).default(1).describe("Without workoutIds: 1-based page"),
        pageSize: z
          .number()
          .int()
          .min(1)
          .max(10)
          .default(3)
          .describe("Without workoutIds: workouts per page")
      }),
      annotations: preview,
      _meta: showsCard
    },
    cardTool(async ({ workoutIds, page, pageSize }) => {
      const [workouts, weightUnit] = await Promise.all([
        workoutIds
          ? Promise.all(
              workoutIds.map((workoutId) => hevy<HevyWorkout>(`/workouts/${segment(workoutId)}`))
            )
          : hevy<{ workouts?: HevyWorkout[] }>("/workouts", { query: { page, pageSize } }).then(
              (result) => result.workouts ?? []
            ),
        displayUnit(undefined)
      ])
      const summary = workouts.map((workout) => {
        const sets = workout.exercises.flatMap((exercise) => exercise.sets)
        return {
          id: workout.id,
          title: workout.title,
          start_time: workout.start_time,
          minutes: Math.round(
            (Date.parse(workout.end_time) - Date.parse(workout.start_time)) / 60000
          ),
          exercises: workout.exercises.length,
          sets: sets.length,
          volume_kg: Math.round(
            sets.reduce((sum, set) => sum + (set.weight_kg ?? 0) * (set.reps ?? 0), 0)
          )
        }
      })
      return cardResult(
        { shown_to_user: summary },
        { kind: "workouts", weight_unit: weightUnit, workouts }
      )
    })
  )

  server.registerResource(
    "hevy_card",
    CARD_URI,
    {
      title: "Hevy card",
      description: "Renders Hevy routine and plan previews and workouts.",
      mimeType: CARD_MIME,
      _meta: { ui: { prefersBorder: true } }
    },
    async () => ({
      contents: [
        {
          uri: CARD_URI,
          mimeType: CARD_MIME,
          text: CARD_HTML,
          _meta: { ui: { prefersBorder: true } }
        }
      ]
    })
  )
}
