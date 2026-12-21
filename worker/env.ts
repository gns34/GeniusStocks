import type { MarketCoordinatorDO } from './durable/market-coordinator';

export interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  MARKET_COORDINATOR: DurableObjectNamespace<MarketCoordinatorDO>;
  SEED_TOKEN?: string;
  NSE_PROXY_URL?: string;
  Gemini_API?: string;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  GEMINI_FALLBACK_MODEL?: string;
}
