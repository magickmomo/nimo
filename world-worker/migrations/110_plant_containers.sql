-- Preserve the entire existing bag and its identity sequence.
ALTER TABLE garden_inventory RENAME TO garden_inventory_before_pot;
CREATE TABLE garden_inventory (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 kind TEXT NOT NULL CHECK(kind IN ('seed_packet','watering_can','crop','carrot_seeds','tomato_seeds','carrot','tomato','trowel','amber_tree_seed','blue_tree_seed','red_tree_seed','plant_pot')),
 water_units INTEGER NOT NULL DEFAULT 0 CHECK(water_units BETWEEN 0 AND 3),
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
INSERT INTO garden_inventory(id,kind,water_units,created_at)
 SELECT id,kind,water_units,created_at FROM garden_inventory_before_pot;
INSERT INTO sqlite_sequence(name,seq)
 SELECT 'garden_inventory',seq FROM sqlite_sequence
 WHERE name='garden_inventory_before_pot'
   AND NOT EXISTS (SELECT 1 FROM sqlite_sequence WHERE name='garden_inventory');
UPDATE sqlite_sequence
 SET seq=max(seq,coalesce((SELECT seq FROM sqlite_sequence WHERE name='garden_inventory_before_pot'),0))
 WHERE name='garden_inventory';
DROP TABLE garden_inventory_before_pot;

-- Container identity is the persistent g:<legacy id>, regardless of location.
CREATE TABLE plant_containers (
 id INTEGER PRIMARY KEY,
 soil INTEGER NOT NULL DEFAULT 0 CHECK(soil IN (0,1)),
 species TEXT CHECK(species IN ('amber','blue','red')),
 seed_id TEXT UNIQUE,
 planted_at INTEGER,
 watered_at INTEGER,
 CHECK((species IS NULL AND seed_id IS NULL AND planted_at IS NULL AND watered_at IS NULL) OR
       (soil=1 AND species IS NOT NULL AND seed_id IS NOT NULL AND planted_at IS NOT NULL)),
 CHECK(watered_at IS NULL OR watered_at>=planted_at)
);
