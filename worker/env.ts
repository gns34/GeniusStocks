import type { MarketCoordinatorDO } from './durable/market-coordinator';

export interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  MARKET_COORDINATOR: DurableObjectNamespace<MarketCoordinatorDO>;
  SEED_TOKEN?: string;
  NSE_PROXY_URL?: string;
}
