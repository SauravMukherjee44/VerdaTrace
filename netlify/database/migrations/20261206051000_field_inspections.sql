CREATE TABLE IF NOT EXISTS field_inspections (
  id UUID NOT NULL,
  owner_id TEXT NOT NULL,
  version INT NOT NULL,
  draft JSONB NOT NULL,
  run_id TEXT UNIQUE,
  dispatch_after BIGINT NOT NULL DEFAULT 0,
  dispatched_at BIGINT,
  worker_event_id TEXT,
  PRIMARY KEY (id, owner_id)
);

CREATE INDEX IF NOT EXISTS field_inspections_queue_idx
  ON field_inspections (dispatch_after) WHERE run_id IS NOT NULL AND dispatched_at IS NULL;

CREATE TABLE IF NOT EXISTS field_satellite_evidence (
  parcel_key TEXT PRIMARY KEY,
  checked_at BIGINT NOT NULL,
  comparison JSONB NOT NULL
);
