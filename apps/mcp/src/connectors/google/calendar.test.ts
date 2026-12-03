import { afterEach, describe, expect, test, vi } from "vite-plus/test"
import { instanceId, seriesId } from "./calendar"
import calendarTools from "./fixtures/calendar-mcp-tools.fixture.json"
import { connectClient, ok, startGateway, text, type Rest } from "./workspace-fake"

afterEach(() => vi.unstubAllGlobals())

const API = "https://www.googleapis.com/calendar/v3/calendars/primary/events"

test("every Google Calendar tool is exposed, plus calendar_free_busy, keeping the original names", async () => {
  startGateway({})
  const { client } = await connectClient()
  const names = (await client.listTools()).tools
    .map((tool) => tool.name)
    .filter((name) => name.startsWith("calendar_"))

  expect(names.sort()).toEqual(
    [...calendarTools.map((tool) => `calendar_${tool.name}`), "calendar_free_busy"].sort()
  )
  for (const original of ["list_calendars", "list_events", "free_busy", "create_event"]) {
    expect(names).toContain(`calendar_${original}`)
  }
})

describe("original tool arguments", () => {
  test("list_events maps timeMin/timeMax/query/maxResults to Google's names", async () => {
    const gateway = startGateway({ calendar: { list_events: () => ok({ events: [] }) } })
    const { client } = await connectClient()

    await client.callTool({
      name: "calendar_list_events",
      arguments: {
        calendarId: "work@example.com",
        timeMin: "2026-12-07T00:00:00-08:00",
        timeMax: "2026-12-14T00:00:00-08:00",
        query: "standup",
        maxResults: 20
      }
    })

    expect(gateway.calls[0].args).toEqual({
      calendarId: "work@example.com",
      startTime: "2026-12-07T00:00:00-08:00",
      endTime: "2026-12-14T00:00:00-08:00",
      fullText: "standup",
      pageSize: 20
    })
  })

  test("create_event takes start/end, attendee emails, and still doesn't email anyone by default", async () => {
    const gateway = startGateway({ calendar: { create_event: () => ok({ id: "e1" }) } })
    const { client } = await connectClient()

    await client.callTool({
      name: "calendar_create_event",
      arguments: {
        summary: "Offsite",
        start: "2026-12-10",
        end: "2026-12-12",
        attendees: ["ana@acme.com"]
      }
    })
    await client.callTool({
      name: "calendar_create_event",
      arguments: {
        summary: "Sync",
        start: "2026-12-10T10:00:00-08:00",
        end: "2026-12-10T10:30:00-08:00",
        notifyAttendees: true
      }
    })
    await client.callTool({
      name: "calendar_create_event",
      arguments: {
        summary: "Native",
        startTime: "2026-12-10T10:00:00",
        endTime: "2026-12-10T11:00:00"
      }
    })

    expect(gateway.calls.map((call) => call.args)).toEqual([
      {
        summary: "Offsite",
        startTime: "2026-12-10T00:00:00",
        endTime: "2026-12-12T00:00:00",
        allDay: true,
        attendees: [{ email: "ana@acme.com" }],
        notificationLevel: "NONE"
      },
      {
        summary: "Sync",
        startTime: "2026-12-10T10:00:00-08:00",
        endTime: "2026-12-10T10:30:00-08:00",
        notificationLevel: "ALL"
      },
      { summary: "Native", startTime: "2026-12-10T10:00:00", endTime: "2026-12-10T11:00:00" }
    ])
  })
})

describe("recurring events", () => {
  test("ids: instance ids are the series id plus the occurrence's UTC start", () => {
    expect(instanceId("abc123", "2026-12-08T09:00:00-08:00")).toBe("abc123_20261208T170000Z")
    expect(instanceId("abc123", "2026-12-08")).toBe("abc123_20261208")
    expect(seriesId("abc123_20261208T170000Z")).toBe("abc123")
    expect(seriesId("abc123_20261208")).toBe("abc123")
    expect(seriesId("imported_event_id")).toBe("imported_event_id")
  })

  test("thisEventOnly targets one occurrence and all targets the series, for update, delete and respond", async () => {
    const gateway = startGateway({})
    const { client } = await connectClient()

    await client.callTool({
      name: "calendar_respond_to_event",
      arguments: {
        eventId: "abc123",
        responseStatus: "accepted",
        modificationScope: "thisEventOnly",
        originalStartTime: "2026-12-08T09:00:00-08:00"
      }
    })
    await client.callTool({
      name: "calendar_update_event",
      arguments: {
        eventId: "abc123_20261208T170000Z",
        summary: "Standup",
        modificationScope: "all"
      }
    })
    await client.callTool({
      name: "calendar_delete_event",
      arguments: { eventId: "abc123_20261215T170000Z" }
    })
    const missing = await client.callTool({
      name: "calendar_delete_event",
      arguments: { eventId: "abc123", modificationScope: "thisEventOnly" }
    })

    expect(gateway.calls.map((call) => [call.name, call.args])).toEqual([
      ["respond_to_event", { eventId: "abc123_20261208T170000Z", responseStatus: "accepted" }],
      ["update_event", { eventId: "abc123", summary: "Standup" }],
      ["delete_event", { eventId: "abc123_20261215T170000Z" }]
    ])
    expect(text(missing)).toContain("needs originalStartTime")
  })

  const weekly = {
    id: "abc123",
    summary: "Standup",
    start: { dateTime: "2026-12-01T09:00:00-08:00", timeZone: "America/Los_Angeles" },
    end: { dateTime: "2026-12-01T09:15:00-08:00", timeZone: "America/Los_Angeles" },
    recurrence: [
      "RRULE:FREQ=WEEKLY;BYDAY=TU;COUNT=20",
      "EXDATE;TZID=America/Los_Angeles:20261222T090000"
    ],
    attendees: [{ email: "ana@acme.com" }],
    htmlLink: "https://calendar.google.com/e/abc123"
  }

  function restCalendar(fail?: "create"): {
    rest: Rest
    requests: { method: string; url: string; body?: unknown }[]
  } {
    const requests: { method: string; url: string; body?: unknown }[] = []
    const rest: Rest = async (request) => {
      const body = request.method === "GET" ? undefined : await request.json()
      requests.push({ method: request.method, url: request.url, body })
      if (request.method === "GET") return Response.json(weekly)
      if (request.method === "POST" && fail === "create") {
        return Response.json({ error: { message: "Invalid recurrence" } }, { status: 400 })
      }
      return Response.json({
        ...weekly,
        ...(body as object),
        id: request.method === "POST" ? "new456" : "abc123"
      })
    }
    return { rest, requests }
  }

  test("thisAndFollowing ends the series before the occurrence and starts an edited copy there", async () => {
    const { rest, requests } = restCalendar()
    const gateway = startGateway({ rest })
    const { client } = await connectClient()

    const result = await client.callTool({
      name: "calendar_update_event",
      arguments: {
        eventId: "abc123_20261215T170000Z",
        modificationScope: "thisAndFollowing",
        futureStartDate: "2026-12-15T09:00:00-08:00",
        summary: "Standup (new room)",
        notificationLevel: "NONE"
      }
    })

    expect(result.isError).not.toBe(true)
    expect(gateway.calls).toEqual([])
    expect(requests).toEqual([
      { method: "GET", url: `${API}/abc123`, body: undefined },
      {
        method: "PATCH",
        url: `${API}/abc123?sendUpdates=none`,
        body: {
          recurrence: [
            "RRULE:FREQ=WEEKLY;BYDAY=TU;UNTIL=20261215T165959Z",
            "EXDATE;TZID=America/Los_Angeles:20261222T090000"
          ]
        }
      },
      {
        method: "POST",
        url: `${API}?sendUpdates=none`,
        body: expect.objectContaining({
          summary: "Standup (new room)",
          start: { dateTime: "2026-12-15T09:00:00-08:00", timeZone: "America/Los_Angeles" },
          end: { dateTime: "2026-12-15T17:15:00.000Z", timeZone: "America/Los_Angeles" },
          recurrence: [
            "RRULE:FREQ=WEEKLY;BYDAY=TU",
            "EXDATE;TZID=America/Los_Angeles:20261222T090000"
          ],
          attendees: [{ email: "ana@acme.com" }]
        })
      }
    ])
  })

  test("thisAndFollowing restores the series if the new one can't be created", async () => {
    const { rest, requests } = restCalendar("create")
    startGateway({ rest })
    const { client } = await connectClient()

    const result = await client.callTool({
      name: "calendar_update_event",
      arguments: {
        eventId: "abc123",
        modificationScope: "thisAndFollowing",
        futureStartDate: "2026-12-15T09:00:00-08:00",
        summary: "x"
      }
    })

    expect(result.isError).toBe(true)
    expect(text(result)).toContain("Invalid recurrence")
    expect(requests.at(-1)).toEqual({
      method: "PATCH",
      url: `${API}/abc123?sendUpdates=none`,
      body: { recurrence: weekly.recurrence }
    })
  })

  test("thisAndFollowing refuses changes it can't carry over", async () => {
    const { rest, requests } = restCalendar()
    startGateway({ rest })
    const { client } = await connectClient()

    const result = await client.callTool({
      name: "calendar_update_event",
      arguments: {
        eventId: "abc123",
        modificationScope: "thisAndFollowing",
        futureStartDate: "2026-12-15T09:00:00-08:00",
        addedAttendeeEmails: ["bo@acme.com"]
      }
    })

    expect(text(result)).toContain("can't change addedAttendeeEmails")
    expect(requests).toEqual([])
  })
})

test("free_busy still queries several calendars at once", async () => {
  const rest: Rest = async (request) => {
    expect(await request.json()).toEqual({
      timeMin: "2026-12-07T09:00:00-08:00",
      timeMax: "2026-12-07T17:00:00-08:00",
      items: [{ id: "primary" }, { id: "ana@acme.com" }]
    })
    return Response.json({ calendars: { primary: { busy: [] }, "ana@acme.com": { busy: [] } } })
  }
  startGateway({ rest })
  const { client } = await connectClient()

  const result = await client.callTool({
    name: "calendar_free_busy",
    arguments: {
      timeMin: "2026-12-07T09:00:00-08:00",
      timeMax: "2026-12-07T17:00:00-08:00",
      calendarIds: ["primary", "ana@acme.com"]
    }
  })

  expect(JSON.parse(text(result))).toEqual({ primary: { busy: [] }, "ana@acme.com": { busy: [] } })
})
