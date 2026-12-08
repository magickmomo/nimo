-- Legacy drawings retain the exact parchment they were originally rendered on.
ALTER TABLE nimo_sketches ADD COLUMN paper_color TEXT NOT NULL DEFAULT '#faf5e9'
 CHECK(length(paper_color)=7 AND substr(paper_color,1,1)='#' AND lower(substr(paper_color,2)) NOT GLOB '*[^0-9a-f]*');

DROP TRIGGER IF EXISTS nimo_revision_nimo_sketches_insert;
DROP TRIGGER IF EXISTS nimo_revision_nimo_sketches_update;
DROP TRIGGER IF EXISTS nimo_revision_nimo_sketches_delete;

CREATE TRIGGER IF NOT EXISTS nimo_revision_nimo_sketches_insert
AFTER INSERT ON nimo_sketches
BEGIN
 INSERT INTO world_revision_history(source_table,source_key,operation,payload_json)
 VALUES('nimo_sketches',CAST(NEW.id AS TEXT),'insert',json_object('id',NEW.id,'title',NEW.title,'intention',NEW.intention,'status',NEW.status,'strokes_json',NEW.strokes_json,'stroke_count',NEW.stroke_count,'paper_color',NEW.paper_color,'created_at',NEW.created_at,'updated_at',NEW.updated_at,'finished_at',NEW.finished_at));
END;

CREATE TRIGGER IF NOT EXISTS nimo_revision_nimo_sketches_update
AFTER UPDATE ON nimo_sketches
BEGIN
 INSERT INTO world_revision_history(source_table,source_key,operation,payload_json)
 VALUES('nimo_sketches',CAST(NEW.id AS TEXT),'update',json_object('id',NEW.id,'title',NEW.title,'intention',NEW.intention,'status',NEW.status,'strokes_json',NEW.strokes_json,'stroke_count',NEW.stroke_count,'paper_color',NEW.paper_color,'created_at',NEW.created_at,'updated_at',NEW.updated_at,'finished_at',NEW.finished_at));
END;

CREATE TRIGGER IF NOT EXISTS nimo_revision_nimo_sketches_delete
AFTER DELETE ON nimo_sketches
BEGIN
 INSERT INTO world_revision_history(source_table,source_key,operation,payload_json)
 VALUES('nimo_sketches',CAST(OLD.id AS TEXT),'delete',json_object('id',OLD.id,'title',OLD.title,'intention',OLD.intention,'status',OLD.status,'strokes_json',OLD.strokes_json,'stroke_count',OLD.stroke_count,'paper_color',OLD.paper_color,'created_at',OLD.created_at,'updated_at',OLD.updated_at,'finished_at',OLD.finished_at));
END;
