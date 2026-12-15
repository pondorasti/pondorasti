-- Progress of saves made with a save_id (src/connectors/hevy/saves.ts). Hevy's API can't
-- delete routines or folders, so a repeated save must not create them twice: a preview
-- card's button clicked again, or a plan retried after failing halfway. `state` is the
-- JSON the tool needs to resume or to answer again; `done` is 1 once it finished.
CREATE TABLE hevy_saves (
  save_id TEXT PRIMARY KEY,
  tool TEXT NOT NULL,
  state TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
) WITHOUT ROWID;
