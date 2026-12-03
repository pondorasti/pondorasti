-- Apple Health data sent by Health Auto Export (src/connectors/health).
-- Times are Unix seconds (UTC); `tz` is the UTC offset in minutes that HAE reported.

-- Health metrics, one row per HAE time bucket (a minute with Summarize Data on).
-- Resends replace a bucket's values; unchanged rows aren't rewritten.
CREATE TABLE metric_samples (
  metric TEXT NOT NULL,
  ts INTEGER NOT NULL,
  tz INTEGER NOT NULL,
  unit TEXT NOT NULL,
  qty REAL,
  min REAL,
  avg REAL,
  max REAL,
  extra TEXT,
  source TEXT,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (metric, ts)
) WITHOUT ROWID;

-- Sleep Analysis with Summarize Data off: one row per stage segment.
CREATE TABLE sleep_segments (
  start INTEGER NOT NULL,
  end INTEGER NOT NULL,
  tz INTEGER NOT NULL,
  stage TEXT NOT NULL,
  source TEXT NOT NULL,
  hours REAL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (start, stage, source)
) WITHOUT ROWID;

CREATE TABLE workouts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  start INTEGER NOT NULL,
  end INTEGER NOT NULL,
  tz INTEGER NOT NULL,
  duration_s REAL,
  location TEXT,
  source TEXT,
  active_kcal REAL,
  total_kcal REAL,
  distance_km REAL,
  elevation_up_m REAL,
  elevation_down_m REAL,
  min_hr REAL,
  avg_hr REAL,
  max_hr REAL,
  route_points INTEGER,
  route_key TEXT,
  details TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX workouts_start ON workouts (start);

-- Per-workout time series (heart rate, recovery, steps, energy, distance, power...).
CREATE TABLE workout_series (
  workout_id TEXT NOT NULL,
  series TEXT NOT NULL,
  ts INTEGER NOT NULL,
  unit TEXT,
  qty REAL,
  min REAL,
  avg REAL,
  max REAL,
  source TEXT,
  PRIMARY KEY (workout_id, series, ts)
) WITHOUT ROWID;

-- Symptoms, state of mind, medications, ECG, heart rate notifications, cycle tracking.
-- `key` is HAE's id when the entry has one, otherwise a hash of its identifying fields.
CREATE TABLE events (
  kind TEXT NOT NULL,
  key TEXT NOT NULL,
  start INTEGER NOT NULL,
  end INTEGER,
  tz INTEGER,
  name TEXT,
  value TEXT,
  data TEXT NOT NULL,
  blob_key TEXT,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (kind, key)
);
CREATE INDEX events_start ON events (kind, start);

-- Earliest and latest data per type ("metric:step_count", "workouts", "event:ecg"...),
-- so freshness doesn't scan the sample tables.
CREATE TABLE coverage (
  type TEXT PRIMARY KEY,
  unit TEXT,
  first_ts INTEGER NOT NULL,
  last_ts INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- One row per request HAE sent; the raw body stays in R2 (inbox/) for 30 days.
CREATE TABLE ingests (
  id TEXT PRIMARY KEY,
  received_at INTEGER NOT NULL,
  automation_id TEXT,
  automation_name TEXT,
  period TEXT,
  aggregation TEXT,
  session_id TEXT,
  bytes INTEGER NOT NULL,
  r2_key TEXT NOT NULL,
  status TEXT NOT NULL,
  counts TEXT,
  error TEXT,
  processed_at INTEGER
);
CREATE INDEX ingests_received ON ingests (received_at);
