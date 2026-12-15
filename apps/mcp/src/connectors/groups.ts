/**
 * What an approved MCP client may use, chosen on the consent page: one checkbox per
 * group. Every connector belongs to one group (see registry.ts); several can share one.
 */
export const SCOPE_GROUPS = {
  google: {
    name: "Gmail and Calendar",
    description: "Read, organize, draft and send mail; read and edit calendar events."
  },
  notion: {
    name: "Notion",
    description: "Read and edit Notion: the pages shared with the gateway, or the workspace."
  },
  health: { name: "Health and fitness", description: "Workouts, routines and health data." },
  yc: { name: "YC", description: "Y Combinator's tools for your account." },
  luma: { name: "Luma", description: "Events you host or manage on Luma." },
  robinhood: {
    name: "Robinhood",
    description: "Brokerage accounts, positions, market data and placing orders."
  }
} as const satisfies Record<string, { name: string; description: string }>

export type ScopeGroup = keyof typeof SCOPE_GROUPS

export const ALL_GROUPS = Object.keys(SCOPE_GROUPS) as ScopeGroup[]

export const isScopeGroup = (value: unknown): value is ScopeGroup =>
  typeof value === "string" && Object.hasOwn(SCOPE_GROUPS, value)

/**
 * Grants approved before groups existed carry none. They keep the groups that existed
 * then, so a connector added to one of these (Apple Health joining "health") shows up
 * for them, but a new group (bank data) needs the client approved again.
 */
export const GROUPS_BEFORE_SCOPES: readonly ScopeGroup[] = [
  "google",
  "notion",
  "health",
  "yc",
  "luma",
  "robinhood"
]

/**
 * The groups a grant's props allow. Props are set by authorize.ts and encrypted by the
 * OAuth library, so a client can't change them. Unknown groups are ignored; anything
 * malformed allows nothing.
 */
export function grantedGroups(props: unknown): ScopeGroup[] {
  if (typeof props !== "object" || props === null) return []
  if (!("groups" in props)) return [...GROUPS_BEFORE_SCOPES]
  const { groups } = props as { groups: unknown }
  return Array.isArray(groups) ? groups.filter(isScopeGroup) : []
}
