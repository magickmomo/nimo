-- Keep the original index available for rollback to the earlier Worker.
CREATE INDEX IF NOT EXISTS events_garden_highlight_gallery ON events(created_at DESC)
WHERE kind='tool' AND (
  action IN ('HARVEST_CROP_OK','PLANT_SEED_OK','FLOWER_SEED_PLANTED','GALLERY_ARTWORK_HUNG')
  OR (action='SKETCH_FINISHED' AND content GLOB 'Finished drawing #[0-9]*')
);
