WITH pool AS (
 SELECT e.id,e.created_at,e.action,e.content,ep.outcome_json,ep.context_json,ROW_NUMBER() OVER (PARTITION BY e.action ORDER BY e.id) AS rn
 FROM events e LEFT JOIN episodic_memory ep ON ep.event_id=e.id
 WHERE e.id BETWEEN 15000 AND 16561 AND (
 (e.kind='tool' AND (ep.event_id IS NOT NULL OR e.action IN ('ORACLE_ANSWER','ORACLE_ASK','RESTED','SKETCH_REVIEWED','GALLERY_ARTWORK_HUNG')) AND e.action IN ('TRAVEL_OK','INSPECT_OK','PICK_OK','EAT_OK','SKETCH_DRAWN','SKETCH_STARTED','SKETCH_FINISHED','SKETCH_REVIEWED','RESTED','ORACLE_ASK','ORACLE_ANSWER','WRITE_ERROR','TRAVEL_ERROR','PURCHASE_ERROR','PURCHASE_OK','PLANT_SEED_OK','HARVEST_CROP_OK','WATER_PLOT_OK','FILL_CAN_OK','SELL_ITEM_OK','GALLERY_ARTWORK_HUNG','DISCARD_OK','FLOWER_DISCARDED')) OR (e.kind='system' AND e.action='ERROR' AND e.content LIKE 'Decision failed:%'))
 ), picked AS (SELECT * FROM pool WHERE rn<=8 AND (action!='ERROR' OR rn<=3) ORDER BY rn,id LIMIT 100)
 SELECT id,created_at,action,content,outcome_json,context_json FROM picked ORDER BY id;
