/**
 * Saves that must not happen twice. Hevy's API can't delete routines or folders, so a
 * create that runs again leaves a duplicate the user has to remove in the app. A
 * save_id names one intended save: its progress is kept in D1 (hevy_saves), so a
 * repeat returns what was already saved, and a plan that failed halfway resumes where
 * it stopped instead of starting over. Preview cards send one with their Save button.
 *
 * If D1 can't be read or written, the save still goes ahead without this protection:
 * failing a save the user asked for is worse than the rare duplicate.
 */

export type SaveRecord<S> = { state: S; done: boolean }

export function hevySaves(db: D1Database) {
  return {
    async read<S>(saveId: string, tool: string): Promise<SaveRecord<S> | undefined> {
      try {
        const row = await db
          .prepare("SELECT tool, state, done FROM hevy_saves WHERE save_id = ?")
          .bind(saveId)
          .first<{ tool: string; state: string; done: number }>()
        if (!row) return undefined
        if (row.tool !== tool) {
          throw new SaveIdError(`save_id ${saveId} was already used by ${row.tool}; use a new one.`)
        }
        return { state: JSON.parse(row.state) as S, done: row.done === 1 }
      } catch (error) {
        if (error instanceof SaveIdError) throw error
        console.error("Hevy save record unavailable", error)
        return undefined
      }
    },

    async write<S>(saveId: string, tool: string, state: S, done: boolean) {
      try {
        await db
          .prepare(
            "INSERT INTO hevy_saves (save_id, tool, state, done, updated_at) VALUES (?, ?, ?, ?, ?) " +
              "ON CONFLICT (save_id) DO UPDATE SET state = excluded.state, done = excluded.done, " +
              "updated_at = excluded.updated_at"
          )
          .bind(saveId, tool, JSON.stringify(state), done ? 1 : 0, Date.now())
          .run()
      } catch (error) {
        console.error("Hevy save record not written", error)
      }
    }
  }
}

export class SaveIdError extends Error {}

export const newSaveId = () => crypto.randomUUID()
