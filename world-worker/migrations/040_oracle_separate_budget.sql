-- Null price preserves the legacy path during rollout and for older runners.
-- Live pricing is computed by the INSERT itself, in the same write as the charge.
ALTER TABLE oracle_queries ADD COLUMN coin_price INTEGER CHECK(coin_price IN (0,10));
ALTER TABLE oracle_queries ADD COLUMN budget_day TEXT;
ALTER TABLE oracle_queries ADD COLUMN budget_reserved INTEGER NOT NULL DEFAULT 0;
CREATE INDEX oracle_budget_by_day ON oracle_queries(budget_day,budget_reserved) WHERE budget_day IS NOT NULL;

DROP TRIGGER nimo_oracle_daily_limit;
CREATE TRIGGER nimo_oracle_daily_limit
BEFORE INSERT ON oracle_queries
WHEN NEW.coin_price IS NULL AND (
  SELECT COUNT(*) FROM oracle_queries
  WHERE asked_at >= strftime('%Y-%m-%dT00:00:00','now')
    AND asked_at < strftime('%Y-%m-%dT00:00:00','now','+1 day')
    AND status != 'failed'
) >= 3
BEGIN
  SELECT RAISE(ABORT,'Oracle daily limit reached (3 consultations per UTC day)');
END;

CREATE TRIGGER nimo_oracle_one_managed_question
BEFORE INSERT ON oracle_queries
WHEN NEW.coin_price IS NOT NULL AND EXISTS (
  SELECT 1 FROM oracle_queries WHERE status IN ('pending','researching')
)
BEGIN
  SELECT RAISE(ABORT,'The Oracle is already researching a question');
END;

DROP TRIGGER nimo_oracle_charge_on_insert;
CREATE TRIGGER nimo_oracle_charge_on_insert
AFTER INSERT ON oracle_queries
WHEN COALESCE(NEW.coin_price,10)=10
BEGIN
  SELECT RAISE(ABORT,'Oracle costs 10 coins')
  WHERE NOT EXISTS (SELECT 1 FROM vending_state WHERE id=1 AND coins>=10);
  UPDATE vending_state SET coins=coins-10 WHERE id=1 AND coins>=10;
  INSERT INTO oracle_charges(query_id,amount) VALUES (NEW.id,10);
END;
