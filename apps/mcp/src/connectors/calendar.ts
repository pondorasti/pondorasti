import type { Tool } from "@modelcontextprotocol/client"
import type { McpServer } from "@modelcontextprotocol/server"
import { z } from "zod"
import { googleApi } from "./google"
import { call } from "./result"
import {
  type WorkspaceToolOptions,
  extendSchema,
  registerWorkspaceTool,
  workspaceTools
} from "./workspace"

const API = "https://www.googleapis.com/calendar/v3"
const dateOnly = /^\d{4}-\d{2}-\d{2}$/

/**
 * Google Calendar through Google's Calendar MCP server: every Google tool as
 * `calendar_<name>`, with Google's arguments. On top of Google's tools:
 *
 * - calendar_list_events and calendar_create_event still accept the gateway's older
 *   arguments (timeMin/timeMax/query/maxResults; start/end/attendee emails/
 *   notifyAttendees). calendar_list_calendars needs no adapting.
 * - update, delete and respond take a `modificationScope` for recurring events:
 *   one instance, the whole series, or (update only) this and following instances.
 * - calendar_free_busy, which Google's server has no equivalent of.
 *
 * calendar_free_busy and "this and following" edits call the Calendar REST API, which
 * Google's agent policy rules out from 2027-02-01; move them when Google's server can.
 */
export async function registerCalendar(server: McpServer, env: Env) {
  for (const tool of await workspaceTools(env, "calendar")) {
    registerWorkspaceTool(server, env, "calendar", tool, calendarOptions(tool, env))
  }
  registerFreeBusy(server, env)
}

function calendarOptions(tool: Tool, env: Env): WorkspaceToolOptions | undefined {
  switch (tool.name) {
    case "list_events":
      return listEvents(tool)
    case "create_event":
      return createEvent(tool)
    case "update_event":
      return recurring(tool, env, ["thisEventOnly", "thisAndFollowing", "all"])
    case "delete_event":
    case "respond_to_event":
      return recurring(tool, env, ["thisEventOnly", "all"])
  }
  return undefined
}

function listEvents(tool: Tool): WorkspaceToolOptions {
  return {
    inputSchema: extendSchema(tool.inputSchema, {
      timeMin: { type: "string", description: "Same as startTime." },
      timeMax: { type: "string", description: "Same as endTime." },
      query: { type: "string", description: "Same as fullText." },
      maxResults: { type: "integer", minimum: 1, maximum: 250, description: "Same as pageSize." }
    }),
    handle: ({ timeMin, timeMax, query, maxResults, ...args }, relay) =>
      relay.forward("list_events", {
        ...args,
        startTime: args.startTime ?? timeMin,
        endTime: args.endTime ?? timeMax,
        fullText: args.fullText ?? query,
        pageSize: args.pageSize ?? maxResults
      })
  }
}

function createEvent(tool: Tool): WorkspaceToolOptions {
  const attendees = tool.inputSchema.properties?.attendees as { items?: object } | undefined
  return {
    inputSchema: extendSchema(
      tool.inputSchema,
      {
        start: { type: "string", description: "Same as startTime; YYYY-MM-DD makes it all-day." },
        end: { type: "string", description: "Same as endTime; YYYY-MM-DD is exclusive." },
        attendees: {
          ...attendees,
          items: { anyOf: [{ type: "string", description: "Email address" }, attendees?.items] }
        },
        notifyAttendees: {
          type: "boolean",
          description: "true for notificationLevel ALL, false for NONE."
        }
      },
      { optional: ["startTime", "endTime"] }
    ),
    handle: ({ start, end, notifyAttendees, ...args }, relay) => {
      const legacy = start !== undefined || end !== undefined
      const event = {
        ...args,
        startTime: args.startTime ?? localTime(start),
        endTime: args.endTime ?? localTime(end),
        allDay: args.allDay ?? (dateOnly.test(String(start)) || undefined),
        attendees: (args.attendees as unknown[] | undefined)?.map((attendee) =>
          typeof attendee === "string" ? { email: attendee } : attendee
        ),
        // The old tool emailed attendees only when asked; Google's default is ALL.
        notificationLevel:
          args.notificationLevel ??
          (notifyAttendees !== undefined
            ? notifyAttendees
              ? "ALL"
              : "NONE"
            : legacy
              ? "NONE"
              : undefined)
      }
      if (!event.startTime || !event.endTime) throw new Error("startTime and endTime are required.")
      return relay.forward("create_event", event)
    }
  }
}

type Scope = "thisEventOnly" | "thisAndFollowing" | "all"

function recurring(tool: Tool, env: Env, scopes: Scope[]): WorkspaceToolOptions {
  const following = scopes.includes("thisAndFollowing")
  return {
    inputSchema: extendSchema(tool.inputSchema, {
      modificationScope: {
        type: "string",
        enum: scopes,
        description:
          "For recurring events: thisEventOnly (needs originalStartTime), all (the whole " +
          "series)" +
          (following ? ", or thisAndFollowing (needs futureStartDate)" : "") +
          ". Leave out to act on eventId as given; an instance id from list_events " +
          "already targets one occurrence."
      },
      originalStartTime: {
        type: "string",
        description:
          "With thisEventOnly: the occurrence's original start, as an ISO 8601 time with " +
          "offset, or YYYY-MM-DD for all-day series."
      },
      ...(following && {
        futureStartDate: {
          type: "string",
          description:
            "With thisAndFollowing: original start of the first occurrence to change " +
            "(ISO 8601 with offset, or YYYY-MM-DD for all-day series)."
        }
      })
    }),
    handle: async ({ modificationScope, originalStartTime, futureStartDate, ...args }, relay) => {
      const eventId = String(args.eventId)
      switch (modificationScope as Scope | undefined) {
        case "thisEventOnly":
          if (typeof originalStartTime !== "string") {
            throw new Error("thisEventOnly needs originalStartTime.")
          }
          return relay.forward(tool.name, {
            ...args,
            eventId: instanceId(seriesId(eventId), originalStartTime)
          })
        case "all":
          return relay.forward(tool.name, { ...args, eventId: seriesId(eventId) })
        case "thisAndFollowing":
          if (typeof futureStartDate !== "string") {
            throw new Error("thisAndFollowing needs futureStartDate.")
          }
          return call(() => updateFollowing(env, { ...args, eventId, futureStartDate }))({})
        default:
          return relay.forward(tool.name, args)
      }
    }
  }
}

/** Instance ids are `<series>_<UTC start>`; strip that suffix to get the series. */
export function seriesId(eventId: string) {
  return eventId.replace(/_\d{8}(T\d{6}Z)?$/, "")
}

export function instanceId(series: string, originalStart: string) {
  if (dateOnly.test(originalStart)) return `${series}_${originalStart.replace(/-/g, "")}`
  const start = new Date(originalStart)
  if (Number.isNaN(start.getTime())) throw new Error(`Can't read "${originalStart}" as a time.`)
  return `${series}_${basicUtc(start)}`
}

const basicUtc = (time: Date) => `${time.toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`

/** YYYY-MM-DD → local midnight, which is how Google's tools take all-day bounds. */
function localTime(value: unknown) {
  if (typeof value !== "string") return undefined
  return dateOnly.test(value) ? `${value}T00:00:00` : value
}

// "This and following" over REST: end the series before the given occurrence, then
// start a copy of it there with the changes applied. Google's update_event can't
// change a series' recurrence, so this can't go through the MCP server yet.

type EventTime = { dateTime?: string; date?: string; timeZone?: string }
type Event = {
  id: string
  summary?: string
  description?: string
  location?: string
  colorId?: string
  visibility?: string
  transparency?: string
  start: EventTime
  end: EventTime
  recurrence?: string[]
  attendees?: unknown[]
  reminders?: unknown
  guestsCanModify?: boolean
  guestsCanInviteOthers?: boolean
  guestsCanSeeOtherGuests?: boolean
  htmlLink: string
}

const FOLLOWING_FIELDS = [
  "calendarId",
  "eventId",
  "futureStartDate",
  "notificationLevel",
  "summary",
  "description",
  "location",
  "colorId",
  "visibility",
  "availability",
  "startTime",
  "endTime",
  "timeZone"
]

export async function updateFollowing(env: Env, args: Record<string, unknown>) {
  const unsupported = Object.keys(args).filter((key) => !FOLLOWING_FIELDS.includes(key))
  if (unsupported.length) {
    throw new Error(
      `thisAndFollowing can't change ${unsupported.join(", ")}; it supports ` +
        `${FOLLOWING_FIELDS.slice(4).join(", ")}.`
    )
  }
  const calendarId = typeof args.calendarId === "string" ? args.calendarId : "primary"
  const cut = String(args.futureStartDate)
  const level = typeof args.notificationLevel === "string" ? args.notificationLevel : "ALL"
  const sendUpdates =
    ({ ALL: "all", EXTERNAL_ONLY: "externalOnly", NONE: "none" } as Record<string, string>)[
      level
    ] ?? "all"
  const events = `${API}/calendars/${encodeURIComponent(calendarId)}/events`
  const query = `?sendUpdates=${sendUpdates}`

  const series = await googleApi<Event>(
    env,
    `${events}/${encodeURIComponent(seriesId(String(args.eventId)))}`
  )
  if (!series.recurrence?.some((rule) => rule.startsWith("RRULE:"))) {
    throw new Error("This event isn't recurring; update it without modificationScope.")
  }
  const allDay = series.start.date !== undefined
  if (allDay !== dateOnly.test(cut)) {
    throw new Error(
      allDay
        ? "This series is all-day: give futureStartDate as YYYY-MM-DD."
        : "Give futureStartDate as an ISO 8601 time with offset."
    )
  }
  const cutAt = new Date(allDay ? `${cut}T00:00:00Z` : cut)
  if (Number.isNaN(cutAt.getTime())) throw new Error(`Can't read "${cut}" as a time.`)

  // UNTIL is inclusive, so end the old series just before the cut.
  const until = allDay
    ? new Date(cutAt.getTime() - 86_400_000).toISOString().slice(0, 10).replace(/-/g, "")
    : basicUtc(new Date(cutAt.getTime() - 1000))
  const capped = series.recurrence.map((rule) =>
    rule.startsWith("RRULE:") ? `${rule.replace(/;(UNTIL|COUNT)=[^;]*/g, "")};UNTIL=${until}` : rule
  )
  const duration =
    Date.parse(series.end.dateTime ?? `${series.end.date}T00:00:00Z`) -
    Date.parse(series.start.dateTime ?? `${series.start.date}T00:00:00Z`)

  const timeZone = (args.timeZone as string | undefined) ?? series.start.timeZone
  const time = (value: string): EventTime =>
    allDay ? { date: value.slice(0, 10) } : { dateTime: value, timeZone }
  const startValue = (args.startTime as string | undefined) ?? cut
  const endValue = (args.endTime as string | undefined) ?? shift(startValue, duration, allDay)
  const next = {
    summary: args.summary ?? series.summary,
    description: args.description ?? series.description,
    location: args.location ?? series.location,
    colorId: args.colorId ?? series.colorId,
    visibility: args.visibility ?? series.visibility,
    transparency:
      args.availability === "AVAILABILITY_FREE"
        ? "transparent"
        : args.availability === "AVAILABILITY_BUSY"
          ? "opaque"
          : series.transparency,
    start: time(startValue),
    end: time(endValue),
    // A COUNT applied to the whole series; the remainder can't be worked out reliably.
    recurrence: series.recurrence.map((rule) => rule.replace(/;COUNT=[^;]*/g, "")),
    attendees: series.attendees,
    reminders: series.reminders,
    guestsCanModify: series.guestsCanModify,
    guestsCanInviteOthers: series.guestsCanInviteOthers,
    guestsCanSeeOtherGuests: series.guestsCanSeeOtherGuests
  }

  await googleApi(env, `${events}/${encodeURIComponent(series.id)}${query}`, {
    method: "PATCH",
    body: { recurrence: capped }
  })
  let created: Event
  try {
    created = await googleApi<Event>(env, `${events}${query}`, { method: "POST", body: next })
  } catch (error) {
    // Put the series back rather than silently dropping its later occurrences.
    await googleApi(env, `${events}/${encodeURIComponent(series.id)}?sendUpdates=none`, {
      method: "PATCH",
      body: { recurrence: series.recurrence }
    })
    throw error
  }
  return {
    endedSeries: { id: series.id, recurrence: capped },
    newSeries: { id: created.id, start: created.start, end: created.end, link: created.htmlLink }
  }
}

/** Adds a duration to a start time, keeping its form (date, local, or with offset). */
function shift(start: string, duration: number, allDay: boolean) {
  if (allDay) {
    return new Date(Date.parse(`${start.slice(0, 10)}T00:00:00Z`) + duration)
      .toISOString()
      .slice(0, 10)
  }
  const local = !/(Z|[+-]\d{2}:\d{2})$/.test(start)
  const shifted = new Date(Date.parse(local ? `${start}Z` : start) + duration).toISOString()
  return local ? shifted.slice(0, 19) : shifted
}

function registerFreeBusy(server: McpServer, env: Env) {
  const dateTime = z.iso.datetime({ offset: true })
  server.registerTool(
    "calendar_free_busy",
    {
      title: "Check free/busy",
      description:
        "Busy intervals across one or more calendars, including other people's calendars " +
        "shared with free/busy access, for finding open slots. To get suggested meeting " +
        "times instead, use calendar_suggest_time.",
      inputSchema: z.object({
        timeMin: dateTime,
        timeMax: dateTime,
        calendarIds: z.array(z.string()).min(1).default(["primary"])
      }),
      annotations: { readOnlyHint: true, openWorldHint: true }
    },
    call(async ({ timeMin, timeMax, calendarIds }) => {
      const result = await googleApi<{
        calendars: Record<string, { busy: { start: string; end: string }[]; errors?: unknown[] }>
      }>(env, `${API}/freeBusy`, {
        method: "POST",
        body: { timeMin, timeMax, items: calendarIds.map((id) => ({ id })) }
      })
      return result.calendars
    })
  )
}
