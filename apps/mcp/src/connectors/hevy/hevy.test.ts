import { Client, InMemoryTransport } from "@modelcontextprotocol/client"
import { McpServer } from "@modelcontextprotocol/server"
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test"
import { FakeD1 } from "../health/fakes"
import { MEASUREMENT, ROUTINE, WORKOUT, fakeHevy } from "./fixtures"
import { registerHevy } from "./hevy"

let client: Client
let server: McpServer
let db: FakeD1
let request: ReturnType<typeof vi.fn<typeof fetch>>

/** Installs a Hevy double for this test. */
function hevy(routes: Parameters<typeof fakeHevy>[0]) {
  request = fakeHevy(routes)
  vi.stubGlobal("fetch", request)
}

beforeEach(async () => {
  hevy({
    "GET /v1/routines": () => ({ page: 1, page_count: 1, routines: [] }),
    "POST /v1/routines": () => ({ routine: { id: "r1" } }),
    "PUT /v1/routines/abc%2Fdef": () => ({ routine: { id: "r1" } }),
    "GET /v1/routines/r1": () => ({ routine: { id: "r1" } }),
    "POST /v1/routine_folders": () => ({ id: 7, title: "Block 1" }),
    "POST /v1/exercise_templates": () => ({ id: 123 })
  })
  db = new FakeD1()
  server = new McpServer({ name: "hevy-test", version: "1.0.0" })
  registerHevy(server, { HEVY_API_KEY: "hevy-test-key", HEALTH_DB: db as unknown as D1Database })
  client = new Client({ name: "test", version: "1.0.0" })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await server.connect(serverTransport)
  await client.connect(clientTransport)
})

afterEach(async () => {
  await client.close()
  await server.close()
  vi.unstubAllGlobals()
})

const sentBody = (n = 0) => JSON.parse(request.mock.calls[n][1]?.body as string)
/** The body of the most recent write. */
const lastWrite = () => {
  const writes = request.mock.calls.filter(([, init]) => init?.method !== "GET")
  return JSON.parse(writes.at(-1)?.[1]?.body as string)
}
const calls = () =>
  request.mock.calls.map(([url, init]) => `${init?.method} ${(url as URL).pathname}`)

async function callTool(name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args })
  const [content] = result.content as { text: string }[]
  return { result, data: result.isError ? content.text : JSON.parse(content.text) }
}

const exercises = [
  {
    exercise_template_id: "D04AC939",
    rest_seconds: 90,
    sets: [
      { type: "warmup", weight_kg: 40, reps: 10, rep_range: null, duration_seconds: null },
      { weight_kg: 80, rep_range: { start: 8, end: 12 } },
      { duration_seconds: 60 }
    ]
  }
]

test("reads keep sending GET with only the api key", async () => {
  await client.callTool({ name: "hevy_list_routines", arguments: {} })
  const [url, init] = request.mock.calls[0]
  expect((url as URL).href).toBe("https://api.hevyapp.com/v1/routines?page=1&pageSize=10")
  expect(init).toMatchObject({ method: "GET", headers: { "api-key": "hevy-test-key" } })
  expect(init?.body).toBeUndefined()
})

test("update omits null optional set fields that Hevy's PUT rejects", async () => {
  const result = await client.callTool({
    name: "hevy_update_routine",
    arguments: { routineId: "abc/def", title: "Push", exercises }
  })
  expect(result.isError).not.toBe(true)
  const [url, init] = request.mock.calls[0]
  expect((url as URL).href).toBe("https://api.hevyapp.com/v1/routines/abc%2Fdef")
  expect(init).toMatchObject({
    method: "PUT",
    headers: { "api-key": "hevy-test-key", "Content-Type": "application/json" }
  })
  expect(sentBody()).toEqual({
    routine: {
      title: "Push",
      exercises: [
        {
          exercise_template_id: "D04AC939",
          superset_id: null,
          rest_seconds: 90,
          notes: null,
          sets: [
            { type: "warmup", weight_kg: 40, reps: 10 },
            { type: "normal", weight_kg: 80, reps: null, rep_range: { start: 8, end: 12 } },
            { type: "normal", weight_kg: null, reps: null, duration_seconds: 60 }
          ]
        }
      ]
    }
  })
})

test("create posts the routine with folder_id defaulting to My Routines", async () => {
  await client.callTool({
    name: "hevy_create_routine",
    arguments: { title: "Pull", notes: "Week 1", exercises }
  })
  expect(request.mock.calls[0][1]?.method).toBe("POST")
  expect(sentBody().routine).toMatchObject({ title: "Pull", folder_id: null, notes: "Week 1" })
  expect(Object.keys(sentBody().routine)).not.toContain("routineId")
})

test("folders and custom exercises post the bodies Hevy expects", async () => {
  const folder = await client.callTool({
    name: "hevy_create_routine_folder",
    arguments: { title: "Block 1" }
  })
  const template = await client.callTool({
    name: "hevy_create_exercise_template",
    arguments: {
      title: "Banded Face Pull",
      exercise_type: "reps_only",
      equipment_category: "resistance_band",
      muscle_group: "shoulders"
    }
  })
  expect((request.mock.calls[0][0] as URL).href).toBe("https://api.hevyapp.com/v1/routine_folders")
  expect(sentBody(0)).toEqual({ routine_folder: { title: "Block 1" } })
  expect((request.mock.calls[1][0] as URL).href).toBe(
    "https://api.hevyapp.com/v1/exercise_templates"
  )
  expect(sentBody(1)).toEqual({
    exercise: {
      title: "Banded Face Pull",
      exercise_type: "reps_only",
      equipment_category: "resistance_band",
      muscle_group: "shoulders",
      other_muscles: []
    }
  })
  expect(folder.isError).not.toBe(true)
  expect(template.isError).not.toBe(true)
})

test("a successful write with a non-JSON body is still reported as success", async () => {
  hevy({ "POST /v1/exercise_templates": () => new Response("9F1A2B3C", { status: 200 }) })
  const result = await client.callTool({
    name: "hevy_create_exercise_template",
    arguments: {
      title: "Banded Face Pull",
      exercise_type: "reps_only",
      equipment_category: "resistance_band",
      muscle_group: "shoulders"
    }
  })
  expect(result).toMatchObject({
    content: [{ text: JSON.stringify({ status: 200, body: "9F1A2B3C" }) }]
  })
  expect(result.isError).not.toBe(true)
})

test("redirects fail without forwarding the api key", async () => {
  hevy({
    "GET /v1/routines/r1": () =>
      new Response(null, { status: 302, headers: { Location: "https://other.example/" } })
  })
  const result = await client.callTool({ name: "hevy_get_routine", arguments: { routineId: "r1" } })
  expect(result).toMatchObject({
    isError: true,
    content: [{ text: expect.stringContaining("Hevy 302") }]
  })
  expect(request).toHaveBeenCalledTimes(1)
  expect(request.mock.calls[0][1]?.redirect).toBe("manual")
})

test.each([
  ["no sets", []],
  ["an inverted rep_range", [{ rep_range: { start: 12, end: 8 } }]],
  ["a weight without a unit", [{ weight: 135, reps: 5 }]],
  ["both weight and weight_kg", [{ weight: 135, weight_kg: 60, reps: 5 }]]
])("routines with %s are rejected before reaching Hevy", async (_, sets) => {
  const result = await client.callTool({
    name: "hevy_create_routine",
    arguments: { title: "Bad", exercises: [{ exercise_template_id: "X", sets }] }
  })
  expect(result.isError).toBe(true)
  expect(request).not.toHaveBeenCalled()
})

test("weights given in lb are stored as the Hevy app stores them", async () => {
  await client.callTool({
    name: "hevy_create_routine",
    arguments: {
      title: "Lb",
      unit: "lb",
      exercises: [{ exercise_template_id: "X", sets: [{ weight: 65, reps: 5 }, { weight_kg: 30 }] }]
    }
  })
  expect(sentBody().routine.exercises[0].sets).toEqual([
    { type: "normal", weight_kg: 29.483539113316585, reps: 5 },
    { type: "normal", weight_kg: 30, reps: null }
  ])
})

test("reads show every kg weight in lb too", async () => {
  hevy({
    "GET /v1/workouts": () => ({ page: 1, page_count: 1, workouts: [WORKOUT] }),
    "GET /v1/exercise_history/79D0BB3A": () => ({
      exercise_history: [{ weight_kg: 61.235042773811365, reps: 8 }]
    })
  })
  const { data } = await callTool("hevy_list_workouts")
  expect(data.workouts[0].exercises[0].sets[0]).toMatchObject({
    weight_kg: 61.235042773811365,
    weight_lb: 135,
    rpe: 8
  })
  const history = await callTool("hevy_get_exercise_history", { exerciseTemplateId: "79D0BB3A" })
  expect(history.data.exercise_history[0]).toMatchObject({ weight_lb: 135 })
})

test("update_routine moves the routine only when folder_id is given", async () => {
  hevy({ "PUT /v1/routines/r1": () => ({ routine: { ...ROUTINE, id: "r1" } }) })
  const base = { routineId: "r1", title: "Push", notes: "", exercises }
  await callTool("hevy_update_routine", { ...base, folder_id: 7 })
  await callTool("hevy_update_routine", { ...base, folder_id: null })
  await callTool("hevy_update_routine", base)
  expect(sentBody(0).routine.folder_id).toBe(7)
  expect(sentBody(1).routine).toHaveProperty("folder_id", null)
  expect(sentBody(2).routine).not.toHaveProperty("folder_id")
})

type Sent = {
  title: string
  folder_id?: number | null
  exercises: { exercise_template_id: string; sets: object[] }[]
}

/** A Hevy double holding one routine that PUT replaces, like the real API. */
function routineStore() {
  let stored: Omit<typeof ROUTINE, "folder_id"> & { folder_id: number | null } =
    structuredClone(ROUTINE)
  let clock = 0
  const touch = () => `2026-12-04T00:00:0${++clock}.000Z`
  hevy({
    "GET /v1/routines/routine-1": () => ({ routine: stored }),
    "PUT /v1/routines/routine-1": (body) => {
      const { routine } = body as { routine: Sent }
      stored = {
        ...stored,
        title: routine.title,
        folder_id: routine.folder_id === undefined ? stored.folder_id : routine.folder_id,
        updated_at: touch(),
        exercises: routine.exercises.map((exercise, index) => ({
          index,
          title: `title of ${exercise.exercise_template_id}`,
          ...exercise,
          sets: exercise.sets.map((set, i) => ({ index: i, ...set }))
        })) as typeof ROUTINE.exercises
      }
      return { routine: stored }
    },
    "POST /v1/routines": (body) => {
      const { routine } = body as { routine: typeof ROUTINE }
      stored = { ...stored, ...routine, id: "routine-1", updated_at: touch() }
      return { routine: stored }
    }
  })
  return {
    /** An edit made in the Hevy app: only updated_at is visible through the API. */
    editInApp: () => void (stored = { ...stored, updated_at: touch() })
  }
}

test("edit_routine changes one exercise and keeps the rest as read", async () => {
  routineStore()
  const { result, data } = await callTool("hevy_edit_routine", {
    routineId: "routine-1",
    unit: "lb",
    changes: [
      {
        action: "update",
        target: { index: 0, exercise_template_id: "79D0BB3A" },
        sets: [{ weight: 140, rep_range: { start: 6, end: 8 } }]
      }
    ]
  })
  expect(result.isError).not.toBe(true)
  expect(calls()).toEqual(["GET /v1/routines/routine-1", "PUT /v1/routines/routine-1"])
  const sent = sentBody(1).routine
  expect(sent).not.toHaveProperty("folder_id")
  expect(sent).not.toHaveProperty("notes")
  expect(sent.title).toBe(ROUTINE.title)
  expect(sent.exercises[0]).toEqual({
    exercise_template_id: "79D0BB3A",
    superset_id: null,
    rest_seconds: 180,
    notes: "Pause on chest",
    sets: [
      { type: "normal", weight_kg: 140 / 2.20462, reps: null, rep_range: { start: 6, end: 8 } }
    ]
  })
  expect(sent.exercises.slice(1)).toEqual([
    {
      exercise_template_id: "422B08F1",
      superset_id: 0,
      rest_seconds: 60,
      notes: null,
      sets: [{ type: "normal", weight_kg: 9.071858188712795, reps: 12 }]
    },
    {
      exercise_template_id: "C6C9B8A0",
      superset_id: 0,
      rest_seconds: null,
      notes: "Squeeze glutes",
      sets: [{ type: "normal", weight_kg: null, reps: null, duration_seconds: 60 }]
    }
  ])
  expect(data.routine.exercises[0].sets[0].weight_lb).toBe(140)
  expect(data.routine_notes).toMatchObject({ status: "unknown", warning: expect.any(String) })
})

test("edit_routine can just move a routine to another folder", async () => {
  routineStore()
  await callTool("hevy_edit_routine", { routineId: "routine-1", folder_id: 7 })
  expect(sentBody(1).routine).toMatchObject({ title: ROUTINE.title, folder_id: 7 })
  expect(sentBody(1).routine.exercises).toHaveLength(3)
})

test("a rejected edit doesn't write anything", async () => {
  routineStore()
  const { result, data } = await callTool("hevy_edit_routine", {
    routineId: "routine-1",
    changes: [{ action: "remove", target: { index: 0, exercise_template_id: "422B08F1" } }]
  })
  expect(result.isError).toBe(true)
  expect(data).toMatch(/index 0 is Bench Press \(Barbell\)/)
  expect(calls()).toEqual(["GET /v1/routines/routine-1"])
})

test("routine notes written here are shown, kept across edits, and flagged once stale", async () => {
  const app = routineStore()
  await callTool("hevy_create_routine", {
    title: "Push",
    notes: "Deload week",
    exercises
  })

  const read = await callTool("hevy_get_routine", { routineId: "routine-1" })
  expect(read.data.routine).toMatchObject({ notes: "Deload week", notes_status: "known" })
  expect(read.data).not.toHaveProperty("notes_help")

  const kept = await callTool("hevy_edit_routine", {
    routineId: "routine-1",
    changes: [{ action: "update", target: { index: 0 }, notes: "Brace" }]
  })
  expect(lastWrite().routine.notes).toBe("Deload week")
  expect(kept.data.routine_notes).toEqual({ status: "kept", notes: "Deload week" })
  expect(kept.data.routine).toMatchObject({ notes: "Deload week", notes_status: "known" })

  // A full replace without notes re-sends them too, after checking nothing changed.
  await callTool("hevy_update_routine", { routineId: "routine-1", title: "Push", exercises })
  expect(lastWrite().routine.notes).toBe("Deload week")

  app.editInApp()
  const stale = await callTool("hevy_get_routine", { routineId: "routine-1" })
  expect(stale.data.routine).toMatchObject({ notes: "Deload week", notes_status: "possibly_stale" })
  expect(stale.data.notes_help).toMatch(/doesn't return routine notes/)

  const unknown = await callTool("hevy_edit_routine", { routineId: "routine-1", title: "Push 2" })
  expect(lastWrite().routine).not.toHaveProperty("notes")
  expect(unknown.data.routine_notes).toMatchObject({ status: "unknown" })
  expect(unknown.data.routine).toMatchObject({ notes_status: "unknown" })
  expect(db.rows("SELECT * FROM hevy_routine_notes")).toEqual([])

  const set = await callTool("hevy_edit_routine", { routineId: "routine-1", notes: "" })
  expect(lastWrite().routine.notes).toBe("")
  expect(set.data.routine).toMatchObject({ notes: "", notes_status: "known" })
})

test("a D1 outage never fails a Hevy write; it reports notes as unknown", async () => {
  routineStore()
  db.failing = true
  const { result, data } = await callTool("hevy_edit_routine", {
    routineId: "routine-1",
    notes: "Deload week"
  })
  expect(result.isError).not.toBe(true)
  expect(sentBody(1).routine.notes).toBe("Deload week")
  expect(data.warning).toMatch(/couldn't record its notes/)
  expect(data.routine.notes_status).toBe("unknown")
})

test("when D1 can't be read, an edit leaves the saved notes alone", async () => {
  routineStore()
  await callTool("hevy_create_routine", { title: "Push", notes: "Deload week", exercises })
  const prepare = db.prepare.bind(db)
  db.prepare = (sql: string) => {
    if (sql.startsWith("SELECT")) throw new Error("D1_ERROR: timeout")
    return prepare(sql)
  }
  const { data } = await callTool("hevy_edit_routine", { routineId: "routine-1", title: "Push 2" })
  expect(lastWrite().routine).not.toHaveProperty("notes")
  expect(data.routine_notes).toMatchObject({ status: "unknown", warning: /couldn't read/ })
  expect(db.rows("SELECT notes FROM hevy_routine_notes")).toEqual([{ notes: "Deload week" }])
  db.prepare = prepare
  const read = await callTool("hevy_get_routine", { routineId: "routine-1" })
  expect(read.data.routine).toMatchObject({ notes: "Deload week", notes_status: "possibly_stale" })
})

test("get_routine passes through a response without a routine", async () => {
  hevy({ "GET /v1/routines/r1": () => new Response("upstream hiccup", { status: 200 }) })
  const { result, data } = await callTool("hevy_get_routine", { routineId: "r1" })
  expect(result.isError).not.toBe(true)
  expect(data).toEqual({ status: 200, body: "upstream hiccup" })
})

test("edit_workout with only is_private changes just its privacy", async () => {
  hevy({
    "GET /v1/workouts/workout-1": () => WORKOUT,
    "PUT /v1/workouts/workout-1": () => WORKOUT
  })
  const { result } = await callTool("hevy_edit_workout", {
    workoutId: "workout-1",
    is_private: true
  })
  expect(result.isError).not.toBe(true)
  expect(lastWrite().workout).toMatchObject({
    title: WORKOUT.title,
    description: WORKOUT.description,
    is_private: true
  })
  expect(lastWrite().workout.exercises).toHaveLength(2)
})

test("a workout update that changes nothing names the fields workouts have", async () => {
  hevy({ "GET /v1/workouts/workout-1": () => WORKOUT })
  const { data } = await callTool("hevy_edit_workout", {
    workoutId: "workout-1",
    is_private: false,
    changes: [{ action: "update", target: { index: 0 } }]
  })
  expect(data).toMatch(/give sets, notes or superset_id\.$/)
})

test("edit_workout fixes one set and keeps the rest of the workout", async () => {
  hevy({
    "GET /v1/workouts/workout-1": () => WORKOUT,
    "PUT /v1/workouts/workout-1": (body) => ({
      ...WORKOUT,
      ...(body as { workout: object }).workout
    })
  })
  const fixed = [
    { weight: 135, reps: 8, rpe: 8 },
    { weight: 135, reps: 6, rpe: 9.5 }
  ]
  const { result } = await callTool("hevy_edit_workout", {
    workoutId: "workout-1",
    is_private: false,
    unit: "lb",
    changes: [
      { action: "update", target: { index: 0, exercise_template_id: "79D0BB3A" }, sets: fixed }
    ]
  })
  expect(result.isError).not.toBe(true)
  expect(sentBody(1)).toEqual({
    workout: {
      title: WORKOUT.title,
      description: "Felt strong",
      start_time: WORKOUT.start_time,
      end_time: WORKOUT.end_time,
      is_private: false,
      exercises: [
        {
          exercise_template_id: "79D0BB3A",
          superset_id: null,
          notes: "",
          sets: [
            { type: "normal", weight_kg: 61.235042773811365, reps: 8, rpe: 8 },
            { type: "normal", weight_kg: 61.235042773811365, reps: 6, rpe: 9.5 }
          ]
        },
        {
          exercise_template_id: "243710DE",
          superset_id: null,
          notes: null,
          sets: [
            {
              type: "normal",
              weight_kg: null,
              reps: null,
              distance_meters: 1600,
              duration_seconds: 600
            }
          ]
        }
      ]
    }
  })
})

test("workout edits need an explicit privacy choice, since Hevy doesn't return it", async () => {
  hevy({})
  const { result } = await callTool("hevy_edit_workout", { workoutId: "workout-1", title: "x" })
  expect(result.isError).toBe(true)
  expect(request).not.toHaveBeenCalled()
})

test("create_workout posts the workout and unwraps Hevy's one-element array", async () => {
  hevy({
    "POST /v1/workouts": (body) => ({
      workout: [{ id: "w9", ...(body as { workout: object }).workout }]
    })
  })
  const { data } = await callTool("hevy_create_workout", {
    title: "Extra arms",
    start_time: "2026-12-03T18:00:00-08:00",
    end_time: "2026-12-03T18:30:00-08:00",
    unit: "lb",
    exercises: [{ exercise_template_id: "37FCC2BB", sets: [{ weight: 30, reps: 12, rpe: 8 }] }]
  })
  expect(sentBody()).toEqual({
    workout: {
      title: "Extra arms",
      description: null,
      start_time: "2026-12-03T18:00:00-08:00",
      end_time: "2026-12-03T18:30:00-08:00",
      is_private: false,
      exercises: [
        {
          exercise_template_id: "37FCC2BB",
          superset_id: null,
          notes: null,
          sets: [{ type: "normal", weight_kg: 30 / 2.20462, reps: 12, rpe: 8 }]
        }
      ]
    }
  })
  expect(data.workout).toMatchObject({ id: "w9", title: "Extra arms" })
})

test.each([
  ["an end before the start", { end_time: "2026-12-03T17:00:00-08:00" }],
  [
    "an RPE Hevy doesn't allow",
    { exercises: [{ exercise_template_id: "X", sets: [{ reps: 5, rpe: 6.5 }] }] }
  ]
])("workouts with %s are rejected before reaching Hevy", async (_, override) => {
  hevy({})
  const { result } = await callTool("hevy_create_workout", {
    title: "Bad",
    start_time: "2026-12-03T18:00:00-08:00",
    end_time: "2026-12-03T18:30:00-08:00",
    exercises: [{ exercise_template_id: "X", sets: [{ reps: 5 }] }],
    ...override
  })
  expect(result.isError).toBe(true)
  expect(request).not.toHaveBeenCalled()
})

test("logging a body measurement merges into the day's entry", async () => {
  hevy({
    "GET /v1/body_measurements/2026-11-29": () => MEASUREMENT,
    "PUT /v1/body_measurements/2026-11-29": () => new Response(null, { status: 200 })
  })
  const { data } = await callTool("hevy_log_body_measurement", {
    date: "2026-11-29",
    unit: "lb",
    weight: 120,
    fat_percent: null
  })
  expect(sentBody(1)).toEqual({
    weight_kg: 120 / 2.20462,
    lean_mass_kg: 52.127999267578126,
    fat_percent: null,
    neck_cm: null,
    shoulder_cm: null,
    chest_cm: null,
    left_bicep_cm: null,
    right_bicep_cm: null,
    left_forearm_cm: null,
    right_forearm_cm: null,
    abdomen: null,
    waist: 71,
    hips: null,
    left_thigh: null,
    right_thigh: null,
    left_calf: null,
    right_calf: null
  })
  expect(data).toMatchObject({ action: "updated", body_measurement: { weight_lb: 119.71 } })
})

test("null clears a body measurement given in a unit", async () => {
  hevy({
    "GET /v1/body_measurements/2026-11-29": () => MEASUREMENT,
    "PUT /v1/body_measurements/2026-11-29": () => new Response(null, { status: 200 })
  })
  await callTool("hevy_log_body_measurement", { date: "2026-11-29", unit: "lb", lean_mass: null })
  expect(lastWrite()).toMatchObject({ weight_kg: MEASUREMENT.weight_kg, lean_mass_kg: null })
})

test("a body measurement that saved but can't be read back isn't an error", async () => {
  let saved = false
  hevy({
    "GET /v1/body_measurements/2026-12-03": () =>
      saved
        ? new Response("busy", { status: 503 })
        : Response.json({ error: "not found" }, { status: 404 }),
    "POST /v1/body_measurements": () => {
      saved = true
      return new Response(null, { status: 201 })
    }
  })
  const { result, data } = await callTool("hevy_log_body_measurement", {
    date: "2026-12-03",
    weight_kg: 54.3
  })
  expect(result.isError).not.toBe(true)
  expect(data).toMatchObject({
    action: "created",
    warning: expect.stringContaining("Don't resend")
  })
})

test("logging a body measurement creates the day's entry when there is none", async () => {
  let created: unknown
  hevy({
    "GET /v1/body_measurements/2026-12-03": () =>
      created ?? Response.json({ error: "Body measurement not found" }, { status: 404 }),
    "POST /v1/body_measurements": (body) => {
      created = body
      return new Response(null, { status: 201 })
    }
  })
  const { data } = await callTool("hevy_log_body_measurement", {
    date: "2026-12-03",
    weight_kg: 54.3
  })
  expect(sentBody(1)).toEqual({ date: "2026-12-03", weight_kg: 54.3 })
  expect(data).toMatchObject({ action: "created", body_measurement: { weight_kg: 54.3 } })
})

test("new read tools call the endpoints in Hevy's public API", async () => {
  hevy({
    "GET /v1/workouts/count": () => ({ workout_count: 37 }),
    "GET /v1/workouts/events": () => ({ page: 1, page_count: 1, events: [] }),
    "GET /v1/exercise_templates/D04AC939": () => ({ id: "D04AC939" }),
    "GET /v1/routine_folders/42": () => ({ id: 42 }),
    "GET /v1/body_measurements": () => ({ page: 1, page_count: 1, body_measurements: [] }),
    "GET /v1/body_measurements/2026-11-29": () => MEASUREMENT,
    "GET /v1/user/info": () => ({ data: { weight_unit: "lbs" } })
  })
  const results = await Promise.all([
    callTool("hevy_get_workout_count"),
    callTool("hevy_list_workout_events", { since: "2026-12-02T00:00:00-08:00" }),
    callTool("hevy_get_exercise_template", { exerciseTemplateId: "D04AC939" }),
    callTool("hevy_get_routine_folder", { folderId: 42 }),
    callTool("hevy_list_body_measurements"),
    callTool("hevy_get_body_measurement", { date: "2026-11-29" }),
    callTool("hevy_get_user_info")
  ])
  expect(results.map(({ result }) => result.isError)).not.toContain(true)
  const events = request.mock.calls
    .map(([url]) => url as URL)
    .find((url) => url.pathname === "/v1/workouts/events")
  expect(events?.search).toBe("?since=2026-12-02T00%3A00%3A00-08%3A00&page=1&pageSize=5")
  expect(results[6].data).toEqual({ data: { weight_unit: "lbs" } })
})

test("write tools are annotated as writes", async () => {
  const { tools } = await client.listTools()
  const hints = Object.fromEntries(tools.map((t) => [t.name, t.annotations]))
  for (const name of [
    "hevy_create_routine",
    "hevy_update_routine",
    "hevy_edit_routine",
    "hevy_create_routine_folder",
    "hevy_create_exercise_template",
    "hevy_create_workout",
    "hevy_update_workout",
    "hevy_edit_workout",
    "hevy_log_body_measurement"
  ]) {
    expect(hints[name]?.readOnlyHint).toBe(false)
  }
  expect(hints.hevy_update_routine).toMatchObject({ idempotentHint: true })
  expect(hints.hevy_edit_routine).toMatchObject({ destructiveHint: true, idempotentHint: false })
  expect(hints.hevy_create_routine).toMatchObject({ destructiveHint: false })
  expect(hints.hevy_get_routine).toMatchObject({ readOnlyHint: true })
  const reads = tools.filter((tool) => !/_(create|update|edit|log)_/.test(tool.name))
  expect(reads.map((tool) => tool.annotations?.readOnlyHint)).toEqual(reads.map(() => true))
})

const planRoutines = [
  { title: "Day 1", notes: "Heavy", exercises },
  { title: "Day 2", exercises }
]

/** Routes for a plan save; Day 2's first POST fails when `failDay2` is set. */
function planHevy({ failDay2 = false } = {}) {
  let routineCount = 0
  let day2Failed = false
  hevy({
    "POST /v1/routine_folders": () => ({ routine_folder: { id: 9, title: "Block 2" } }),
    "POST /v1/routines": (body) => {
      const { routine } = body as { routine: { title: string } }
      if (failDay2 && routine.title === "Day 2" && !day2Failed) {
        day2Failed = true
        return Response.json({ error: "busy" }, { status: 503 })
      }
      routineCount++
      return {
        routine: {
          id: `r${routineCount}`,
          title: routine.title,
          updated_at: "2026-12-14T10:00:00Z"
        }
      }
    }
  })
}

test("create_plan makes the folder, then each routine in it, in order", async () => {
  planHevy()
  const { result, data } = await callTool("hevy_create_plan", {
    folder_title: "Block 2",
    routines: planRoutines
  })
  expect(result.isError).not.toBe(true)
  expect(calls()).toEqual(["POST /v1/routine_folders", "POST /v1/routines", "POST /v1/routines"])
  expect(sentBody(0)).toEqual({ routine_folder: { title: "Block 2" } })
  expect(sentBody(1).routine).toMatchObject({ title: "Day 1", folder_id: 9, notes: "Heavy" })
  expect(sentBody(2).routine).toMatchObject({ title: "Day 2", folder_id: 9, notes: "" })
  expect(data).toMatchObject({
    folder: { id: 9, title: "Block 2" },
    routines: [
      { id: "r1", title: "Day 1" },
      { id: "r2", title: "Day 2" }
    ]
  })
  expect(data.save_id).toEqual(expect.any(String))
})

test("create_plan resumes from its save_id after failing partway, without duplicates", async () => {
  planHevy({ failDay2: true })
  const first = await callTool("hevy_create_plan", {
    folder_title: "Block 2",
    routines: planRoutines
  })
  expect(first.result.isError).toBe(true)
  expect(first.data).toContain('folder "Block 2" (id 9), "Day 1"')
  const saveId = /save_id "([^"]+)"/.exec(first.data)?.[1]
  expect(saveId).toBeDefined()

  request.mockClear()
  const retry = await callTool("hevy_create_plan", {
    folder_title: "Block 2",
    routines: planRoutines,
    save_id: saveId
  })
  expect(retry.result.isError).not.toBe(true)
  expect(calls()).toEqual(["POST /v1/routines"])
  expect(sentBody(0).routine).toMatchObject({ title: "Day 2", folder_id: 9 })
  expect(retry.data.routines.map((routine: { title: string }) => routine.title)).toEqual([
    "Day 1",
    "Day 2"
  ])

  request.mockClear()
  const again = await callTool("hevy_create_plan", {
    folder_title: "Block 2",
    routines: planRoutines,
    save_id: saveId
  })
  expect(calls()).toEqual([])
  expect(again.data).toMatchObject({ already_saved: true, folder: { id: 9 } })
})

test("create_plan uses an existing folder and checks everything before saving", async () => {
  planHevy()
  await callTool("hevy_create_plan", { folder_id: 42, routines: planRoutines })
  expect(calls()).toEqual(["POST /v1/routines", "POST /v1/routines"])
  expect(sentBody(0).routine.folder_id).toBe(42)

  request.mockClear()
  const both = await callTool("hevy_create_plan", {
    folder_id: 42,
    folder_title: "Block 2",
    routines: planRoutines
  })
  const neither = await callTool("hevy_create_plan", { routines: planRoutines })
  const unitless = await callTool("hevy_create_plan", {
    folder_title: "Block 2",
    routines: [
      ...planRoutines,
      { title: "Day 3", exercises: [{ ...exercises[0], sets: [{ weight: 135, reps: 5 }] }] }
    ]
  })
  for (const attempt of [both, neither, unitless]) expect(attempt.result.isError).toBe(true)
  expect(unitless.data).toContain("Pass unit")
  expect(calls()).toEqual([])
})

test("create_routine with a save_id saves once", async () => {
  const args = { title: "Pull", exercises, save_id: "card-save-1" }
  const first = await callTool("hevy_create_routine", args)
  const second = await callTool("hevy_create_routine", args)
  expect(calls().filter((call) => call.startsWith("POST"))).toEqual(["POST /v1/routines"])
  expect(first.data.routine.id).toBe("r1")
  expect(second.data).toMatchObject({ already_saved: true, routine: { id: "r1" } })

  const reused = await callTool("hevy_create_plan", {
    folder_id: null,
    routines: planRoutines,
    save_id: "card-save-1"
  })
  expect(reused.result.isError).toBe(true)
  expect(reused.data).toContain("already used by hevy_create_routine")
})
