import { timedFetch } from "../shared/fetch"

const API = "https://api.hevyapp.com/v1"

export type Request = {
  method?: "GET" | "POST" | "PUT"
  query?: Record<string, string | number | undefined>
  body?: unknown
}

export class HevyError extends Error {
  constructor(
    readonly status: number,
    body: string
  ) {
    super(`Hevy ${status}: ${body.slice(0, 300)}`)
  }
}

export type Hevy = <T = unknown>(path: string, request?: Request) => Promise<T>

/** Calls Hevy's public API (https://developers.hevy.com) with the account's API key. */
export function hevyClient(apiKey: string): Hevy {
  return async <T>(path: string, { method = "GET", query = {}, body }: Request = {}) => {
    const url = new URL(`${API}${path}`)
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) url.searchParams.set(key, String(value))
    }
    const headers: Record<string, string> = { "api-key": apiKey }
    if (body !== undefined) headers["Content-Type"] = "application/json"
    const res = await timedFetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body)
    })
    const text = await res.text()
    if (!res.ok) throw new HevyError(res.status, text)
    // A write that succeeded must not read as an error, or the model retries and duplicates it.
    try {
      return JSON.parse(text) as T
    } catch {
      return { status: res.status, body: text } as T
    }
  }
}

/** Path segment for an id the model passed, so it can't escape into another endpoint. */
export const segment = (value: string | number) => encodeURIComponent(String(value))
