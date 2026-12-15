import { Client, InMemoryTransport } from "@modelcontextprotocol/client"
import { McpServer } from "@modelcontextprotocol/server"
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test"
import { FakeD1 } from "../health/fakes"
import { CARD_MIME, CARD_URI } from "./cards"
import { WORKOUT, fakeHevy } from "./fixtures"
import { registerHevy } from "./hevy"
import { LB_PER_KG } from "./units"

let client: Client
let server: McpServer
let request: ReturnType<typeof vi.fn<typeof fetch>>
let routines = 0

beforeEach(async () => {
  routines = 0
  request = fakeHevy({
    "GET /v1/exercise_templates/79D0BB3A": () => ({
      id: "79D0BB3A",
      title: "Bench Press (Barbell)"
    }),
    "GET /v1/exercise_templates/422B08F1": () => ({
      id: "422B08F1",
      title: "Lateral Raise (Dumbbell)"
    }),
    "GET /v1/routine_folders/42": () => ({ id: 42, title: "Push Pull Legs" }),
    "GET /v1/user/info": () => ({ data: { weight_unit: "lbs" } }),
    "GET /v1/workouts": () => ({ page: 1, page_count: 4, workouts: [WORKOUT] }),
    "GET /v1/workouts/workout-1": () => WORKOUT,
    "POST /v1/routine_folders": () => ({ routine_folder: { id: 9, title: "Block 2" } }),
    "POST /v1/routines": (body) => ({
      routine: {
        id: `r${++routines}`,
        title: (body as { routine: { title: string } }).routine.title
      }
    })
  })
  vi.stubGlobal("fetch", request)
  server = new McpServer({ name: "hevy-test", version: "1.0.0" })
  registerHevy(server, {
    HEVY_API_KEY: "hevy-test-key",
    HEALTH_DB: new FakeD1() as unknown as D1Database
  })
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

const writes = () =>
  request.mock.calls
    .filter(([, init]) => init?.method !== "GET")
    .map(([url, init]) => `${init?.method} ${(url as URL).pathname}`)

async function callTool(name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args })
  const [content] = result.content as { text: string }[]
  return {
    result,
    text: content.text,
    card: result.structuredContent as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
  }
}

const bench = {
  exercise_template_id: "79D0BB3A",
  rest_seconds: 180,
  sets: [
    { type: "warmup", weight: 45, reps: 10 },
    { weight: 135, rep_range: { start: 6, end: 8 } }
  ]
}
const raise = { exercise_template_id: "422B08F1", superset_id: 0, sets: [{ weight: 20, reps: 12 }] }

test("card tools point at the card, which is served as an MCP App", async () => {
  const { tools } = await client.listTools()
  const cards = tools.filter((tool) => tool._meta?.ui)
  expect(cards.map((tool) => tool.name).sort()).toEqual([
    "hevy_preview_plan",
    "hevy_preview_routine",
    "hevy_show_workouts"
  ])
  for (const tool of cards) {
    expect(tool._meta).toMatchObject({ ui: { resourceUri: CARD_URI }, "ui/resourceUri": CARD_URI })
    expect(tool.annotations?.readOnlyHint).toBe(true)
  }

  const { contents } = await client.readResource({ uri: CARD_URI })
  expect(contents[0]).toMatchObject({ uri: CARD_URI, mimeType: CARD_MIME })
  const html = (contents[0] as { text: string }).text
  expect(html).toContain("ui/initialize")
  expect(html).toContain("tools/call")
  expect(html).not.toContain("innerHTML")
})

test("preview_routine shows the routine with titles and saves nothing", async () => {
  const { result, text, card } = await callTool("hevy_preview_routine", {
    title: "Upper A",
    folder_id: 42,
    unit: "lb",
    exercises: [bench, raise]
  })
  expect(result.isError).not.toBe(true)
  expect(writes()).toEqual([])
  expect(card).toMatchObject({
    kind: "routine",
    weight_unit: "lb",
    folder: { id: 42, title: "Push Pull Legs" },
    routine: {
      title: "Upper A",
      exercises: [
        { title: "Bench Press (Barbell)", rest_seconds: 180 },
        { title: "Lateral Raise (Dumbbell)" }
      ]
    }
  })
  // The Save button sends kg, so it doesn't depend on the unit the model used.
  const save = card.save
  expect(save.tool).toBe("hevy_create_routine")
  expect(save.arguments.unit).toBeUndefined()
  expect(save.arguments.exercises[0].sets[1]).toEqual({
    type: "normal",
    weight_kg: 135 / LB_PER_KG,
    reps: null,
    rep_range: { start: 6, end: 8 }
  })
  expect(JSON.parse(text).next).toContain(save.arguments.save_id)
})

test("the card's Save button saves the routine once, however often it's pressed", async () => {
  const { card } = await callTool("hevy_preview_routine", {
    title: "Upper A",
    unit: "lb",
    exercises: [bench]
  })
  const first = await callTool(card.save.tool, card.save.arguments)
  const second = await callTool(card.save.tool, card.save.arguments)
  expect(first.result.isError).not.toBe(true)
  expect(writes()).toEqual(["POST /v1/routines"])
  expect(JSON.parse(second.text)).toMatchObject({ already_saved: true, routine: { id: "r1" } })
  const posted = JSON.parse(request.mock.calls.at(-1)?.[1]?.body as string)
  expect(posted.routine.exercises[0].sets[0].weight_kg).toBe(45 / LB_PER_KG)
})

test("preview_routine rejects unknown exercise ids before anything is shown", async () => {
  const { result, text } = await callTool("hevy_preview_routine", {
    title: "Upper A",
    exercises: [{ exercise_template_id: "NOPE", sets: [{ reps: 5 }] }]
  })
  expect(result.isError).toBe(true)
  expect(text).toContain("Unknown exercise_template_id: NOPE")
})

test("preview_plan shows every routine and its Save button saves the plan", async () => {
  const { card, text } = await callTool("hevy_preview_plan", {
    folder_title: "Block 2",
    routines: [
      { title: "Day 1", exercises: [bench] },
      { title: "Day 2", exercises: [raise] }
    ],
    unit: "lb"
  })
  expect(writes()).toEqual([])
  expect(card).toMatchObject({
    kind: "plan",
    folder: { title: "Block 2", is_new: true },
    routines: [{ title: "Day 1" }, { title: "Day 2" }]
  })
  expect(JSON.parse(text).preview.routines[1]).toEqual({
    title: "Day 2",
    exercises: ["Lateral Raise (Dumbbell): 1 sets"]
  })

  const saved = await callTool(card.save.tool, card.save.arguments)
  expect(saved.result.isError).not.toBe(true)
  expect(writes()).toEqual(["POST /v1/routine_folders", "POST /v1/routines", "POST /v1/routines"])
  await callTool(card.save.tool, card.save.arguments)
  expect(writes()).toHaveLength(3)
})

test("show_workouts renders the latest workouts and tells the model only a summary", async () => {
  const { card, text } = await callTool("hevy_show_workouts")
  expect((request.mock.calls[0][0] as URL).search).toBe("?page=1&pageSize=3")
  expect(card).toMatchObject({
    kind: "workouts",
    weight_unit: "lb",
    workouts: [{ id: "workout-1" }]
  })
  expect(JSON.parse(text)).toEqual({
    shown_to_user: [
      {
        id: "workout-1",
        title: "Upper A · Push",
        start_time: WORKOUT.start_time,
        minutes: 43,
        exercises: WORKOUT.exercises.length,
        sets: WORKOUT.exercises.reduce((sum, exercise) => sum + exercise.sets.length, 0),
        volume_kg: Math.round(61.235042773811365 * 15)
      }
    ]
  })

  const byId = await callTool("hevy_show_workouts", { workoutIds: ["workout-1"] })
  expect(byId.card.workouts).toHaveLength(1)
})
