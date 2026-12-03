import type { GrantSummary } from "@cloudflare/workers-oauth-provider"
import { beforeEach, expect, test, vi } from "vite-plus/test"
import { getSession } from "./auth"
import { clients } from "./clients"

vi.mock("./auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./auth")>()),
  getSession: vi.fn<() => Promise<{ email: string } | undefined>>()
}))

const origin = "https://mcp.example.com"
let grants: GrantSummary[]
const oauth = {
  listUserGrants:
    vi.fn<
      (
        userId: string,
        options?: { cursor?: string }
      ) => Promise<{ items: GrantSummary[]; cursor?: string }>
    >(),
  revokeGrant: vi.fn<(grantId: string, userId: string) => Promise<void>>(async (id) => {
    grants = grants.filter((grant) => grant.id !== id)
  }),
  lookupClient: vi.fn<(clientId: string) => Promise<{ clientName?: string } | null>>(
    async (clientId) => {
      if (clientId === "https://claude.ai/oauth/metadata.json") return { clientName: "Claude" }
      throw new Error("metadata document unreachable")
    }
  )
}
const env = { PUBLIC_ORIGIN: origin, OAUTH_PROVIDER: oauth } as unknown as Env

const grant = (
  id: string,
  clientId: string,
  metadata: unknown,
  createdAt: number
): GrantSummary => ({
  id,
  clientId,
  userId: "alexandru",
  scope: ["mcp"],
  metadata,
  createdAt,
  expiresAt: createdAt + 365 * 24 * 60 * 60,
  redirectUri: "https://claude.ai/api/mcp/auth_callback"
})

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getSession).mockResolvedValue({ email: "pondorasti@gmail.com", sub: "s", expiresAt: 0 })
  grants = [
    grant("g-old", "dcr-client-1", { email: "pondorasti@gmail.com" }, 1_780_000_000),
    grant(
      "g-new",
      "https://claude.ai/oauth/metadata.json",
      { email: "pondorasti@gmail.com", groups: ["google", "health"] },
      1_790_000_000
    )
  ]
  // Two pages, to check the list follows the cursor.
  oauth.listUserGrants.mockImplementation(async (_, options) =>
    options?.cursor ? { items: grants.slice(1) } : { items: grants.slice(0, 1), cursor: "next" }
  )
})

const revoke = (grantId: string, from = origin) =>
  new Request(`${origin}/clients`, {
    method: "POST",
    headers: { Origin: from, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant: grantId, action: "revoke" })
  })

test("the owner sees every approved client, newest first, with what it can use", async () => {
  const response = await clients(new Request(`${origin}/clients`), env)
  expect(response.status).toBe(200)
  expect(response.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'")
  const body = await response.text()
  expect(oauth.listUserGrants).toHaveBeenCalledWith("alexandru", { cursor: undefined })
  expect(oauth.listUserGrants).toHaveBeenCalledWith("alexandru", { cursor: "next" })
  expect(body.indexOf("Claude")).toBeLessThan(body.indexOf("dcr-client-1"))
  expect(body).toContain("Can use: Gmail and Calendar, Health and fitness")
  // A grant from before groups existed, from a client whose name can't be looked up.
  expect(body).toContain("<b>dcr-client-1</b>")
  expect(body).toContain("approved before access could be narrowed")
  expect(body).toContain("tokens sent to claude.ai")
  expect(body).toContain('name="grant" value="g-new"')
})

test("revoking a client deletes its grant and returns to the list", async () => {
  const response = await clients(revoke("g-new"), env)
  expect(response.status).toBe(303)
  expect(response.headers.get("Location")).toBe("/clients")
  expect(oauth.revokeGrant).toHaveBeenCalledWith("g-new", "alexandru")
  const body = await (await clients(new Request(`${origin}/clients`), env)).text()
  expect(body).not.toContain("g-new")
  expect(body).toContain("g-old")
})

test("only the owner's session can list or revoke, and only from the gateway's own form", async () => {
  vi.mocked(getSession).mockResolvedValue(undefined)
  const page = await clients(new Request(`${origin}/clients`), env)
  expect(await page.text()).toContain('name="returnTo" value="/clients"')
  expect(oauth.listUserGrants).not.toHaveBeenCalled()
  expect((await clients(revoke("g-new"), env)).status).toBe(401)

  vi.mocked(getSession).mockResolvedValue({ email: "pondorasti@gmail.com", sub: "s", expiresAt: 0 })
  expect((await clients(revoke("g-new", "https://evil.example.com"), env)).status).toBe(403)
  expect((await clients(revoke("../token:x"), env)).status).toBe(400)
  expect(oauth.revokeGrant).not.toHaveBeenCalled()
})
