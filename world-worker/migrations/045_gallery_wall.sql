-- One replaceable exhibition slot for a finished drawing chosen by Nimo.
CREATE TABLE IF NOT EXISTS nimo_gallery_wall (
  id INTEGER PRIMARY KEY CHECK(id=1),
  sketch_id INTEGER NOT NULL REFERENCES nimo_sketches(id) ON DELETE CASCADE
);
