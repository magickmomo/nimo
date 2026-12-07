-- Widen the original inventory and crop CHECK constraints. These two tables
-- hold only the current bag and three plots; keep held items and planted crops.
ALTER TABLE garden_inventory RENAME TO garden_inventory_before_varieties;
CREATE TABLE garden_inventory (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 kind TEXT NOT NULL CHECK(kind IN ('seed_packet','watering_can','crop','carrot_seeds','tomato_seeds','carrot','tomato')),
 water_units INTEGER NOT NULL DEFAULT 0 CHECK(water_units BETWEEN 0 AND 3),
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
INSERT INTO garden_inventory(id,kind,water_units,created_at)
 SELECT id,kind,water_units,created_at FROM garden_inventory_before_varieties;
INSERT INTO sqlite_sequence(name,seq)
 SELECT 'garden_inventory',seq FROM sqlite_sequence
 WHERE name='garden_inventory_before_varieties'
   AND NOT EXISTS (SELECT 1 FROM sqlite_sequence WHERE name='garden_inventory');
UPDATE sqlite_sequence
 SET seq=max(seq,coalesce((SELECT seq FROM sqlite_sequence WHERE name='garden_inventory_before_varieties'),0))
 WHERE name='garden_inventory';
DROP TABLE garden_inventory_before_varieties;

ALTER TABLE garden_plots RENAME TO garden_plots_before_varieties;
CREATE TABLE garden_plots (
 id TEXT PRIMARY KEY,
 x INTEGER NOT NULL,
 y INTEGER NOT NULL,
 planted_at INTEGER,
 watered_at INTEGER,
 crop TEXT NOT NULL DEFAULT 'turnip' CHECK(crop IN ('turnip','carrot','tomato'))
);
INSERT INTO garden_plots(id,x,y,planted_at,watered_at,crop)
 SELECT id,x,y,planted_at,watered_at,crop FROM garden_plots_before_varieties;
DROP TABLE garden_plots_before_varieties;
