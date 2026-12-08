-- Sparse index: seek directly to the latest public milestone, not the full journal.
CREATE INDEX IF NOT EXISTS events_garden_highlight ON events(created_at DESC)
WHERE kind='tool' AND (
  action IN ('HARVEST_CROP_OK','PLANT_SEED_OK','FLOWER_SEED_PLANTED')
  OR (action='SKETCH_FINISHED' AND content GLOB 'Finished drawing #[0-9]*')
);
