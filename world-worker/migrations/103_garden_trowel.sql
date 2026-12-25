-- Preserve the entire existing bag and its identity sequence.
ALTER TABLE garden_inventory RENAME TO garden_inventory_before_trowel;
CREATE TABLE garden_inventory (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 kind TEXT NOT NULL CHECK(kind IN ('seed_packet','watering_can','crop','carrot_seeds','tomato_seeds','carrot','tomato','trowel')),
 water_units INTEGER NOT NULL DEFAULT 0 CHECK(water_units BETWEEN 0 AND 3),
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
INSERT INTO garden_inventory(id,kind,water_units,created_at)
 SELECT id,kind,water_units,created_at FROM garden_inventory_before_trowel;
INSERT INTO sqlite_sequence(name,seq)
 SELECT 'garden_inventory',seq FROM sqlite_sequence
 WHERE name='garden_inventory_before_trowel'
   AND NOT EXISTS (SELECT 1 FROM sqlite_sequence WHERE name='garden_inventory');
UPDATE sqlite_sequence
 SET seq=max(seq,coalesce((SELECT seq FROM sqlite_sequence WHERE name='garden_inventory_before_trowel'),0))
 WHERE name='garden_inventory';
DROP TABLE garden_inventory_before_trowel;
