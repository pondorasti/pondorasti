/**
 * Synthetic Hevy API responses, shaped like the live API's (developers.hevy.com):
 * weights entered in lb come back as kg = lb / 2.20462, set fields are padded with
 * nulls, rep_range is only present on sets that have one, and routines have no notes.
 */
import { vi } from "vite-plus/test"

export const ROUTINE = {
  id: "routine-1",
  title: "Upper A · Push",
  folder_id: 42,
  updated_at: "2026-12-01T10:00:00.000Z",
  created_at: "2026-11-01T10:00:00.000Z",
  exercises: [
    {
      index: 0,
      title: "Bench Press (Barbell)",
      notes: "Pause on chest",
      exercise_template_id: "79D0BB3A",
      superset_id: null,
      sets: [
        {
          index: 0,
          type: "warmup",
          weight_kg: 20.41168092460379, // 45 lb
          reps: 10,
          distance_meters: null,
          duration_seconds: null,
          custom_metric: null
        },
        {
          index: 1,
          type: "normal",
          weight_kg: 61.235042773811365, // 135 lb
          reps: null,
          distance_meters: null,
          duration_seconds: null,
          custom_metric: null,
          rep_range: { start: 6, end: 8 }
        }
      ],
      rest_seconds: 180
    },
    {
      index: 1,
      title: "Lateral Raise (Dumbbell)",
      notes: null,
      exercise_template_id: "422B08F1",
      superset_id: 0,
      sets: [
        {
          index: 0,
          type: "normal",
          weight_kg: 9.071858188712795, // 20 lb
          reps: 12,
          distance_meters: null,
          duration_seconds: null,
          custom_metric: null,
          rep_range: null
        }
      ],
      rest_seconds: 60
    },
    {
      index: 2,
      title: "Plank",
      notes: "Squeeze glutes",
      exercise_template_id: "C6C9B8A0",
      superset_id: 0,
      sets: [
        {
          index: 0,
          type: "normal",
          weight_kg: null,
          reps: null,
          distance_meters: null,
          duration_seconds: 60,
          custom_metric: null
        }
      ],
      rest_seconds: null
    }
  ]
}

export const WORKOUT = {
  id: "workout-1",
  title: "Upper A · Push",
  routine_id: "routine-1",
  description: "Felt strong",
  start_time: "2026-12-03T01:20:59+00:00",
  end_time: "2026-12-03T02:03:50+00:00",
  updated_at: "2026-12-03T02:03:53.384Z",
  created_at: "2026-12-03T02:03:53.384Z",
  media: [],
  exercises: [
    {
      index: 0,
      title: "Bench Press (Barbell)",
      notes: "",
      exercise_template_id: "79D0BB3A",
      superset_id: null,
      sets: [
        {
          index: 0,
          type: "normal",
          weight_kg: 61.235042773811365,
          reps: 8,
          distance_meters: null,
          duration_seconds: null,
          rpe: 8,
          custom_metric: null
        },
        {
          index: 1,
          type: "normal",
          weight_kg: 61.235042773811365,
          reps: 7,
          distance_meters: null,
          duration_seconds: null,
          rpe: null,
          custom_metric: null
        }
      ]
    },
    {
      index: 1,
      title: "Treadmill",
      notes: null,
      exercise_template_id: "243710DE",
      superset_id: null,
      sets: [
        {
          index: 0,
          type: "normal",
          weight_kg: null,
          reps: null,
          distance_meters: 1600,
          duration_seconds: 600,
          rpe: null,
          custom_metric: null
        }
      ]
    }
  ]
}

export const MEASUREMENT = {
  id: 81605277,
  date: "2026-11-29",
  weight_kg: 54.29999923706055,
  lean_mass_kg: 52.127999267578126,
  fat_percent: 4,
  waist: 71,
  created_at: "2026-12-01T18:33:42.453Z"
}

/** Returns a Response, or a value to send as JSON. */
type Handler = (body: unknown, url: URL) => unknown

/**
 * fetch double for api.hevyapp.com: `routes` maps "METHOD /v1/path" to a handler whose
 * return value is sent as JSON (or as is, if it's a Response). Anything else is a 404.
 */
export function fakeHevy(routes: Record<string, Handler>) {
  return vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input)
    const handler = routes[`${init?.method ?? "GET"} ${url.pathname}`]
    if (!handler) return Response.json({ error: "Not found" }, { status: 404 })
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined
    const result = await handler(body, url)
    return result instanceof Response ? result : Response.json(result)
  })
}
