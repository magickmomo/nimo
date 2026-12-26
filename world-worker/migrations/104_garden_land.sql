-- Widen coordinates without changing existing positions or history. Apply while paused.
CREATE TABLE world_position_032 (
  id INTEGER PRIMARY KEY CHECK(id=1),
  x INTEGER NOT NULL CHECK(x BETWEEN 0 AND 31),
  y INTEGER NOT NULL CHECK(y BETWEEN 0 AND 31),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
INSERT INTO world_position_032(id,x,y,updated_at)
  SELECT id,x,y,updated_at FROM world_position;
DROP TABLE world_position;
ALTER TABLE world_position_032 RENAME TO world_position;

CREATE TABLE world_visited_032 (
  x INTEGER NOT NULL CHECK(x BETWEEN 0 AND 31),
  y INTEGER NOT NULL CHECK(y BETWEEN 0 AND 31),
  visit_count INTEGER NOT NULL DEFAULT 1,
  first_visited TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_visited TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY(x,y)
);
INSERT INTO world_visited_032(x,y,visit_count,first_visited,last_visited)
  SELECT x,y,visit_count,first_visited,last_visited FROM world_visited;
DROP TABLE world_visited;
ALTER TABLE world_visited_032 RENAME TO world_visited;

CREATE TABLE world_inspected_032 (
  x INTEGER NOT NULL CHECK(x BETWEEN 0 AND 31),
  y INTEGER NOT NULL CHECK(y BETWEEN 0 AND 31),
  kind TEXT NOT NULL,
  description TEXT NOT NULL,
  inspection_count INTEGER NOT NULL DEFAULT 1,
  last_inspected TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY(x,y)
);
INSERT INTO world_inspected_032(x,y,kind,description,inspection_count,last_inspected)
  SELECT x,y,kind,description,inspection_count,last_inspected FROM world_inspected;
DROP TABLE world_inspected;
ALTER TABLE world_inspected_032 RENAME TO world_inspected;

CREATE TABLE world_seen_032 (
  x INTEGER NOT NULL CHECK(x BETWEEN 0 AND 31),
  y INTEGER NOT NULL CHECK(y BETWEEN 0 AND 31),
  first_seen TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY(x,y)
);
INSERT INTO world_seen_032(x,y,first_seen)
  SELECT x,y,first_seen FROM world_seen;
DROP TABLE world_seen;
ALTER TABLE world_seen_032 RENAME TO world_seen;

CREATE TABLE wildflower_patches_032 (
 id TEXT PRIMARY KEY, x INTEGER NOT NULL CHECK(x BETWEEN 0 AND 31),
 y INTEGER NOT NULL CHECK(y BETWEEN 0 AND 31), blooms INTEGER NOT NULL DEFAULT 0 CHECK(blooms BETWEEN 0 AND 3),
 regrow_at INTEGER, planted_at INTEGER NOT NULL, UNIQUE(x,y)
);
INSERT INTO wildflower_patches_032 SELECT * FROM wildflower_patches;
DROP TABLE wildflower_patches;
ALTER TABLE wildflower_patches_032 RENAME TO wildflower_patches;
CREATE TABLE garden_land (
 direction TEXT PRIMARY KEY CHECK(direction IN ('east','south')),
 acquired_at TEXT NOT NULL,
 terrain TEXT NOT NULL DEFAULT 'grass' CHECK(terrain='grass'),
 objects TEXT NOT NULL CHECK(json_valid(objects))
);

-- Table rebuilds remove their triggers; restore the pre-existing revision ledger hooks.
CREATE TRIGGER IF NOT EXISTS nimo_revision_world_visited_insert
AFTER INSERT ON world_visited
BEGIN
 INSERT INTO world_revision_history(source_table,source_key,operation,payload_json)
 VALUES('world_visited',CAST(NEW.x AS TEXT)||':'||CAST(NEW.y AS TEXT),'insert',json_object('x',NEW.x,'y',NEW.y,'visit_count',NEW.visit_count,'first_visited',NEW.first_visited,'last_visited',NEW.last_visited));
END;

CREATE TRIGGER IF NOT EXISTS nimo_revision_world_visited_update
AFTER UPDATE ON world_visited
BEGIN
 INSERT INTO world_revision_history(source_table,source_key,operation,payload_json)
 VALUES('world_visited',CAST(NEW.x AS TEXT)||':'||CAST(NEW.y AS TEXT),'update',json_object('x',NEW.x,'y',NEW.y,'visit_count',NEW.visit_count,'first_visited',NEW.first_visited,'last_visited',NEW.last_visited));
END;

CREATE TRIGGER IF NOT EXISTS nimo_revision_world_visited_delete
AFTER DELETE ON world_visited
BEGIN
 INSERT INTO world_revision_history(source_table,source_key,operation,payload_json)
 VALUES('world_visited',CAST(OLD.x AS TEXT)||':'||CAST(OLD.y AS TEXT),'delete',json_object('x',OLD.x,'y',OLD.y,'visit_count',OLD.visit_count,'first_visited',OLD.first_visited,'last_visited',OLD.last_visited));
END;

CREATE TRIGGER IF NOT EXISTS nimo_revision_world_inspected_insert
AFTER INSERT ON world_inspected
BEGIN
 INSERT INTO world_revision_history(source_table,source_key,operation,payload_json)
 VALUES('world_inspected',CAST(NEW.x AS TEXT)||':'||CAST(NEW.y AS TEXT),'insert',json_object('x',NEW.x,'y',NEW.y,'kind',NEW.kind,'description',NEW.description,'inspection_count',NEW.inspection_count,'last_inspected',NEW.last_inspected));
END;

CREATE TRIGGER IF NOT EXISTS nimo_revision_world_inspected_update
AFTER UPDATE ON world_inspected
BEGIN
 INSERT INTO world_revision_history(source_table,source_key,operation,payload_json)
 VALUES('world_inspected',CAST(NEW.x AS TEXT)||':'||CAST(NEW.y AS TEXT),'update',json_object('x',NEW.x,'y',NEW.y,'kind',NEW.kind,'description',NEW.description,'inspection_count',NEW.inspection_count,'last_inspected',NEW.last_inspected));
END;

CREATE TRIGGER IF NOT EXISTS nimo_revision_world_inspected_delete
AFTER DELETE ON world_inspected
BEGIN
 INSERT INTO world_revision_history(source_table,source_key,operation,payload_json)
 VALUES('world_inspected',CAST(OLD.x AS TEXT)||':'||CAST(OLD.y AS TEXT),'delete',json_object('x',OLD.x,'y',OLD.y,'kind',OLD.kind,'description',OLD.description,'inspection_count',OLD.inspection_count,'last_inspected',OLD.last_inspected));
END;
