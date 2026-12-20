-- GeniusStocks Cloudflare D1 schema
-- Stores all stock metadata, EOD daily OHLCV bars, live/latest quotes,
-- multi-timeframe chart caches, stock details/fundamentals, news, and job metadata.

CREATE TABLE IF NOT EXISTS stocks (
  symbol TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sector TEXT NOT NULL,
  watchlists_json TEXT NOT NULL,
  base_price REAL NOT NULL DEFAULT 0,
  is_custom INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS price_bars (
  symbol TEXT PRIMARY KEY,
  bars_json TEXT NOT NULL,
  bar_count INTEGER NOT NULL DEFAULT 0,
  last_bar_date TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS price_quotes (
  symbol TEXT PRIMARY KEY,
  price REAL NOT NULL,
  prev_close REAL NOT NULL,
  change_pct REAL NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS timeframe_bars (
  symbol TEXT NOT NULL,
  timeframe TEXT NOT NULL,
  yahoo_symbol TEXT NOT NULL,
  bars_json TEXT NOT NULL,
  quote_json TEXT,
  fetched_at TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  PRIMARY KEY (symbol, timeframe)
);

CREATE TABLE IF NOT EXISTS stock_details (
  symbol TEXT PRIMARY KEY,
  company_name TEXT,
  details_json TEXT NOT NULL,
  fetched_at TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS news_items (
  symbol TEXT PRIMARY KEY,
  query TEXT NOT NULL,
  items_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS meta_kv (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ephemeral_cache (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_stocks_sector ON stocks(sector);
CREATE INDEX IF NOT EXISTS idx_timeframe_bars_expires ON timeframe_bars(expires_at);
CREATE INDEX IF NOT EXISTS idx_stock_details_expires ON stock_details(expires_at);
CREATE INDEX IF NOT EXISTS idx_ephemeral_cache_expires ON ephemeral_cache(expires_at);
