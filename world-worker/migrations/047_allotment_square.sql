-- Stable plot IDs preserve crop, planting time and water time. If a live
-- flower patch occupies either new tile, leave both beds unchanged rather
-- than overwriting it. The deploy verifies all four coordinates.
UPDATE garden_plots SET x=10,y=11
WHERE id='plot_003' AND x=12 AND y=10
  AND NOT EXISTS (SELECT 1 FROM wildflower_patches WHERE y=11 AND x IN (10,11));
INSERT OR IGNORE INTO garden_plots(id,x,y)
  SELECT 'plot_004',11,11
  WHERE EXISTS (SELECT 1 FROM garden_plots WHERE id='plot_003' AND x=10 AND y=11)
    AND NOT EXISTS (SELECT 1 FROM wildflower_patches WHERE y=11 AND x IN (10,11));
