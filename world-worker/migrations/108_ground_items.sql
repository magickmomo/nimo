-- Ground items are loose, walkable overlays. Existing inventory IDs are
-- preserved on transfer; table-specific state stays with the instance.
CREATE TABLE IF NOT EXISTS ground_items (
 id TEXT PRIMARY KEY,
 kind TEXT NOT NULL,
 legacy_id INTEGER NOT NULL CHECK(legacy_id>0),
 x INTEGER NOT NULL CHECK(x BETWEEN 0 AND 15),
 y INTEGER NOT NULL CHECK(y BETWEEN 0 AND 15),
 water_units INTEGER NOT NULL DEFAULT 0 CHECK(water_units BETWEEN 0 AND 3),
 acquired_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ground_items_position ON ground_items(x,y,id);
