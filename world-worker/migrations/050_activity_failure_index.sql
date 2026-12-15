-- Date-bounded public journal windows should not walk old hidden events by ID.
-- Keep the predicate in sync with the journal's public visibility filter.
CREATE INDEX IF NOT EXISTS events_public_activity_by_time ON events(created_at DESC, id DESC)
WHERE (kind IN ('thought','tool','belief','identity') OR (kind='world' AND action='ORACLE_WHISPER') OR (kind='system' AND action IN ('WAKE','SLEEP','ERROR')))
  AND (action IS NULL OR action <> 'REQUEST');
