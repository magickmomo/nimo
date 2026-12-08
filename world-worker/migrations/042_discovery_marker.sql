-- One pending or placed discovery marker. Approval and its journal event are atomic.
CREATE TABLE IF NOT EXISTS discovery_marker (
  id INTEGER PRIMARY KEY CHECK(id=1),
  proposal_id TEXT NOT NULL,
  x INTEGER NOT NULL CHECK(x BETWEEN 0 AND 15),
  y INTEGER NOT NULL CHECK(y BETWEEN 0 AND 15),
  note TEXT NOT NULL CHECK(length(note) BETWEEN 1 AND 180),
  proposed_at TEXT NOT NULL,
  approved_at TEXT
);
CREATE TRIGGER IF NOT EXISTS discovery_marker_approved
AFTER UPDATE OF approved_at ON discovery_marker
WHEN OLD.approved_at IS NULL AND NEW.approved_at IS NOT NULL
BEGIN
  INSERT INTO events(kind,content,action,created_at)
  VALUES('tool','Discovery marker placed at ('||(NEW.x+1)||', '||(NEW.y+1)||'). Nimo can visit and inspect it.',
         'DISCOVERY_MARKER_PLACED',NEW.approved_at);
END;
