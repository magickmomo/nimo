export type GardenMilestone = {
  kind:"tool"; action:string; created_at:string; content:string;
};

// Ordinary events, raw notes and abandoned drawings are never sent by this read.
export async function readGardenMilestone(db:D1Database,now=Date.now()) {
  try {
    return await db.prepare(`SELECT 'tool' AS kind,action,created_at,
      CASE WHEN action='HARVEST_CROP_OK' THEN
        CASE WHEN content GLOB 'HARVEST_CROP OK: Harvested one turnip from plot_[0-9]*' THEN 'turnip'
             WHEN content GLOB 'HARVEST_CROP OK: Harvested one carrot from plot_[0-9]*' THEN 'carrot'
             WHEN content GLOB 'HARVEST_CROP OK: Harvested one tomato from plot_[0-9]*' THEN 'tomato'
             ELSE '' END
        WHEN action='SKETCH_FINISHED' THEN 'finished'
        ELSE '' END AS content
      FROM events INDEXED BY events_garden_highlight_gallery
      WHERE kind='tool' AND (
        action IN ('HARVEST_CROP_OK','PLANT_SEED_OK','FLOWER_SEED_PLANTED','GALLERY_ARTWORK_HUNG')
        OR (action='SKETCH_FINISHED' AND content GLOB 'Finished drawing #[0-9]*')
      ) AND created_at BETWEEN ? AND ?
      ORDER BY created_at DESC LIMIT 1`)
      .bind(new Date(now-7*86400000).toISOString(),new Date(now).toISOString())
      .first<GardenMilestone>();
  } catch(error) {
    // A Worker released without the optional index should still serve the garden.
    console.warn("Garden highlight unavailable",error);
    return null;
  }
}
