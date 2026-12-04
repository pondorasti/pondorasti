/**
 * Routine-level notes. Hevy's public API takes them on create and update but never
 * returns them, and its update replaces the whole routine, so a routine's notes can't
 * be read back or reliably kept. The gateway keeps the notes it last wrote, with the
 * routine's updated_at from that write. While Hevy still reports that updated_at,
 * nothing has changed the routine since, so the copy is current: it is shown on reads
 * and re-sent by updates that don't pass notes. Once the routine has changed elsewhere
 * (for example in the app), the copy may be out of date, and the tools say so instead of
 * guessing.
 */

type Record = { notes: string; routine_updated_at: string }

export type NotesStatus = "known" | "possibly_stale" | "unknown"

/** What a read shows for one routine's notes. */
export type NotesView = { notes?: string; notes_status: NotesStatus }

export const NOTES_HELP =
  "Hevy's API doesn't return routine notes. notes_status 'known': these are the notes " +
  "this gateway last wrote and the routine hasn't changed since. 'possibly_stale': last " +
  "written here, but the routine changed since (e.g. edited in the app). 'unknown': not " +
  "written through this gateway; it may or may not have notes."

/** How an update handled routine notes, returned with its result. */
export type NotesOutcome = {
  status: "set" | "kept" | "unknown"
  notes?: string
  warning?: string
}

export const UNKNOWN_NOTES_WARNING =
  "Routine notes were not sent: Hevy's API can't read them and this gateway has no " +
  "current copy, so Hevy may have kept or cleared them. If this routine should have " +
  "notes, call hevy_edit_routine with notes."

export const UNREADABLE_NOTES_WARNING =
  "Routine notes were not sent: the gateway couldn't read its copy of them just now, so " +
  "Hevy may have kept or cleared them. The copy is kept and hevy_get_routine shows it as " +
  "possibly_stale; if Hevy cleared them, re-send it with hevy_edit_routine notes."

export function routineNotes(db: D1Database) {
  return {
    /**
     * Records for these routines, or undefined if D1 couldn't be read. Callers must tell
     * the two apart: "no record" may clear one, "couldn't read" must leave it alone.
     */
    async read(ids: readonly string[]): Promise<Map<string, Record> | undefined> {
      const found = new Map<string, Record>()
      if (ids.length === 0) return found
      try {
        const { results } = await db
          .prepare(
            "SELECT routine_id, notes, routine_updated_at FROM hevy_routine_notes " +
              "WHERE routine_id IN (SELECT value FROM json_each(?))"
          )
          .bind(JSON.stringify(ids))
          .all<Record & { routine_id: string }>()
        for (const { routine_id, ...record } of results) found.set(routine_id, record)
        return found
      } catch (error) {
        console.error("Hevy routine notes unavailable", error)
        return undefined
      }
    },

    /** Returns a warning instead of throwing: the Hevy write already succeeded. */
    async write(routineId: string, notes: string | null, updatedAt: string | undefined) {
      try {
        if (notes === null || !updatedAt) {
          await db
            .prepare("DELETE FROM hevy_routine_notes WHERE routine_id = ?")
            .bind(routineId)
            .run()
        } else {
          await db
            .prepare(
              "INSERT INTO hevy_routine_notes (routine_id, notes, routine_updated_at, written_at) " +
                "VALUES (?, ?, ?, ?) ON CONFLICT (routine_id) DO UPDATE SET notes = excluded.notes, " +
                "routine_updated_at = excluded.routine_updated_at, written_at = excluded.written_at"
            )
            .bind(routineId, notes, updatedAt, Date.now())
            .run()
        }
        return undefined
      } catch (error) {
        console.error("Hevy routine notes not saved", error)
        return "The routine was saved, but the gateway couldn't record its notes, so later reads show them as unknown."
      }
    }
  }
}

export function notesView(routine: { updated_at?: string }, record: Record | undefined): NotesView {
  if (!record) return { notes_status: "unknown" }
  const status = record.routine_updated_at === routine.updated_at ? "known" : "possibly_stale"
  return { notes: record.notes, notes_status: status }
}
