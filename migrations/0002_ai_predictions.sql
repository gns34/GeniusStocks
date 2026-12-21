-- Cached AI next-week stock predictions generated via Gemini API
CREATE TABLE IF NOT EXISTS ai_predictions (
  symbol TEXT NOT NULL,
  horizon TEXT NOT NULL,
  model TEXT NOT NULL,
  prediction_json TEXT NOT NULL,
  generated_at TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  PRIMARY KEY (symbol, horizon)
);

CREATE INDEX IF NOT EXISTS idx_ai_predictions_expires ON ai_predictions(expires_at);
