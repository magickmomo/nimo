-- Preserve the original title-to-ID mapping for an auditable, reversible backfill.
-- Existing drawings keep their IDs, timestamps, strokes, status and gallery links.
CREATE TABLE IF NOT EXISTS nimo_sketch_title_backfill (
 sketch_id INTEGER PRIMARY KEY,
 original_title TEXT NOT NULL,
 numbered_title TEXT NOT NULL
);
INSERT OR IGNORE INTO nimo_sketch_title_backfill(sketch_id,original_title,numbered_title)
WITH ranked AS (
 SELECT id,title,
   FIRST_VALUE(title) OVER (PARTITION BY title COLLATE NOCASE ORDER BY id) AS base,
   ROW_NUMBER() OVER (PARTITION BY title COLLATE NOCASE ORDER BY id) AS iteration
 FROM nimo_sketches
), reserved AS (
 SELECT r.id,r.title,r.base,r.iteration,
   MAX(1,COALESCE((
    SELECT MAX(CAST(substr(s.title,length(r.base)+3,length(s.title)-length(r.base)-3) AS INTEGER))
    FROM nimo_sketches s
    WHERE substr(s.title,1,length(r.base)+2)=r.base||' (' COLLATE NOCASE
     AND substr(s.title,-1)=')'
     AND length(substr(s.title,length(r.base)+3,length(s.title)-length(r.base)-3)) BETWEEN 1 AND 9
     AND substr(s.title,length(r.base)+3,length(s.title)-length(r.base)-3) NOT GLOB '*[^0-9]*'
   ),1)) AS last_number
 FROM ranked r WHERE r.iteration>1
)
SELECT id,title,base||' ('||(last_number+iteration-1)||')' AS numbered_title
FROM reserved;

-- Compare the original title as well as ID so reruns never overwrite later names.
UPDATE nimo_sketches
SET title=(SELECT numbered_title FROM nimo_sketch_title_backfill b WHERE b.sketch_id=nimo_sketches.id)
WHERE EXISTS (
 SELECT 1 FROM nimo_sketch_title_backfill b
 WHERE b.sketch_id=nimo_sketches.id AND b.original_title=nimo_sketches.title
 AND b.numbered_title<>nimo_sketches.title
);
CREATE UNIQUE INDEX IF NOT EXISTS nimo_sketches_unique_title ON nimo_sketches(title COLLATE NOCASE);
