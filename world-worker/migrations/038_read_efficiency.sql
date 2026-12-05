-- Cover the ordered, bounded sketchbook query without sorting the entire library.
CREATE INDEX IF NOT EXISTS nimo_sketches_updated ON nimo_sketches(updated_at DESC, id ASC);

-- Ledger remains authoritative. Rollups are updated in the same SQL transaction
-- as the reservation or settlement and can be rebuilt by rerunning this migration.
CREATE TABLE IF NOT EXISTS api_budget_totals (
 period TEXT NOT NULL,
 purpose TEXT NOT NULL,
 charged INTEGER NOT NULL CHECK(charged >= 0),
 PRIMARY KEY(period,purpose)
) WITHOUT ROWID;
INSERT INTO api_budget_totals(period,purpose,charged)
 SELECT day,purpose,SUM(charged) FROM api_budget_calls WHERE true GROUP BY 1,2
 ON CONFLICT(period,purpose) DO UPDATE SET charged=excluded.charged;
INSERT INTO api_budget_totals(period,purpose,charged)
 SELECT month,purpose,SUM(charged) FROM api_budget_calls WHERE true GROUP BY 1,2
 ON CONFLICT(period,purpose) DO UPDATE SET charged=excluded.charged;
CREATE TRIGGER IF NOT EXISTS api_budget_accumulate AFTER INSERT ON api_budget_calls
BEGIN
 INSERT INTO api_budget_totals VALUES(NEW.day,NEW.purpose,NEW.charged)
   ON CONFLICT(period,purpose) DO UPDATE SET charged=charged+excluded.charged;
 INSERT INTO api_budget_totals VALUES(NEW.month,NEW.purpose,NEW.charged)
   ON CONFLICT(period,purpose) DO UPDATE SET charged=charged+excluded.charged;
END;
CREATE TRIGGER IF NOT EXISTS api_budget_reconcile AFTER UPDATE OF charged ON api_budget_calls
 WHEN OLD.charged<>NEW.charged
BEGIN
 UPDATE api_budget_totals SET charged=charged+NEW.charged-OLD.charged
  WHERE purpose=NEW.purpose AND period IN (NEW.day,NEW.month);
END;
CREATE TRIGGER IF NOT EXISTS api_budget_subtract AFTER DELETE ON api_budget_calls
BEGIN
 UPDATE api_budget_totals SET charged=charged-OLD.charged
  WHERE purpose=OLD.purpose AND period IN (OLD.day,OLD.month);
END;
CREATE TRIGGER IF NOT EXISTS api_budget_immutable_period BEFORE UPDATE OF day,month,purpose ON api_budget_calls
 WHEN NEW.day<>OLD.day OR NEW.month<>OLD.month OR NEW.purpose<>OLD.purpose
BEGIN SELECT RAISE(ABORT,'Budget accounting fields cannot change'); END;
