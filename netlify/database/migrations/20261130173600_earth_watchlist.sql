CREATE TABLE earth_watchlist_observations (
  parcel_key TEXT NOT NULL,
  scene_id TEXT NOT NULL,
  acquired_at BIGINT NOT NULL,
  detected_at BIGINT NOT NULL,
  is_initial BOOLEAN NOT NULL,
  evidence JSONB NOT NULL,
  PRIMARY KEY (parcel_key, scene_id)
);

CREATE UNIQUE INDEX earth_watchlist_initial_observation
  ON earth_watchlist_observations (parcel_key)
  WHERE is_initial;

CREATE INDEX earth_watchlist_recent_observations
  ON earth_watchlist_observations (parcel_key, acquired_at DESC, scene_id);

CREATE TABLE earth_watchlist_checks (
  parcel_key TEXT PRIMARY KEY,
  checked_at BIGINT NOT NULL,
  next_check_at BIGINT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('recorded', 'no_new', 'no_usable', 'error'))
);
