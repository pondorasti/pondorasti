-- Routine-level notes last written through the gateway (src/connectors/hevy).
-- Hevy's public API accepts routine notes but never returns them, so this is the only
-- way to show them or keep them across a full-replace PUT. `routine_updated_at` is the
-- routine's updated_at right after that write: if Hevy's value still matches, nobody has
-- changed the routine since, so these are still its notes.
CREATE TABLE hevy_routine_notes (
  routine_id TEXT PRIMARY KEY,
  notes TEXT NOT NULL,
  routine_updated_at TEXT NOT NULL,
  written_at INTEGER NOT NULL
) WITHOUT ROWID;
