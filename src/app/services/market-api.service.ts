import { Injectable } from '@angular/core';
import {
  AiPredictionData,
  CachedMarketNews,
  CachedMarketPrices,
  ChartSettings,
  ImportBarsResponse,
  IndianMarketApiStatus,
  NewsBatchStatus,
  Nifty500Response,
  NightlyJobStatus,
  PriceBatchStatus,
  QuoteRefreshResponse,
  StockCatalogItem,
  StockCatalogResponse,
  StockDetailsData,
  TimeframeChartResponse,
  UpdateAllMode,
} from '../../types';
import type { CandleBar } from '../../types';

@Injectable({ providedIn: 'root' })
export class MarketApiService {
  async loadStocks(): Promise<StockCatalogResponse> {
    const res = await fetch('/api/market/stocks');
    if (!res.ok) {
      throw new Error(`Failed to load stocks from DB (HTTP ${res.status})`);
    }
    return res.json();
  }

  async syncStocks(
    stocks: StockCatalogItem[]
  ): Promise<{ ok: boolean; updatedAt: string; upserted: number }> {
    const res = await fetch('/api/market/stocks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stocks }),
    });
    if (!res.ok) {
      throw new Error(`Failed to sync stocks to DB (HTTP ${res.status})`);
    }
    return res.json();
  }

  async importStockBars(
    symbol: string,
    bars: CandleBar[]
  ): Promise<ImportBarsResponse> {
    const res = await fetch('/api/market/import-bars', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbol, bars }),
    });
    if (!res.ok) {
      throw new Error(`Failed to save imported bars (HTTP ${res.status})`);
    }
    return res.json();
  }

  async loadCachedMarketPrices(): Promise<CachedMarketPrices> {
    const res = await fetch('/api/market/cached-prices');
    if (!res.ok) {
      throw new Error(`Failed to load cached prices (HTTP ${res.status})`);
    }
    return res.json();
  }

  async updateAllMarketPrices(
    symbols: string[],
    symbolNames?: Record<string, string>,
    mode: UpdateAllMode = 'all'
  ): Promise<{ priceStatus: PriceBatchStatus; newsStatus: NewsBatchStatus }> {
    const res = await fetch('/api/market/update-all', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbols, symbolNames, mode }),
    });
    if (!res.ok) {
      throw new Error(`Market update failed (HTTP ${res.status})`);
    }
    return res.json();
  }

  async refreshMarketQuotes(
    symbols: string[],
    index?: string
  ): Promise<QuoteRefreshResponse> {
    const res = await fetch('/api/market/refresh-quotes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbols, index }),
    });
    if (!res.ok) {
      throw new Error(`Quote refresh failed (HTTP ${res.status})`);
    }
    return res.json();
  }

  async cancelMarketUpdate(): Promise<{
    priceStatus: PriceBatchStatus;
    newsStatus: NewsBatchStatus;
  }> {
    const res = await fetch('/api/market/cancel-update', {
      method: 'POST',
    });
    if (!res.ok) {
      throw new Error(`Failed to cancel update (HTTP ${res.status})`);
    }
    return res.json();
  }

  async fetchNifty500Data(
    options?: { refresh?: boolean; signal?: AbortSignal }
  ): Promise<Nifty500Response> {
    const params = new URLSearchParams();
    if (options?.refresh) params.set('refresh', '1');
    const qs = params.toString();
    const res = await fetch(`/api/market/nifty500${qs ? `?${qs}` : ''}`, {
      signal: options?.signal,
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch Nifty 500 data (HTTP ${res.status})`);
    }
    return res.json();
  }

  async fetchPriceBatchStatus(
    options?: { signal?: AbortSignal }
  ): Promise<PriceBatchStatus> {
    const res = await fetch('/api/market/price-status', {
      signal: options?.signal,
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch price batch status (HTTP ${res.status})`);
    }
    return res.json();
  }

  async fetchTimeframeBars(
    symbol: string,
    timeframe: ChartSettings['timeframe'],
    options?: { refresh?: boolean; signal?: AbortSignal }
  ): Promise<TimeframeChartResponse> {
    const params = new URLSearchParams({ symbol, timeframe });
    if (options?.refresh) params.set('refresh', '1');
    const res = await fetch(`/api/market/chart?${params.toString()}`, {
      signal: options?.signal,
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch ${timeframe} data for ${symbol} (HTTP ${res.status})`);
    }
    return res.json();
  }

  async fetchStockDetails(
    symbol: string,
    options?: { name?: string; refresh?: boolean; signal?: AbortSignal }
  ): Promise<StockDetailsData> {
    const params = new URLSearchParams({ symbol });
    if (options?.name) params.set('name', options.name);
    if (options?.refresh) params.set('refresh', '1');
    const res = await fetch(`/api/market/stock-details?${params.toString()}`, {
      signal: options?.signal,
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch stock details (HTTP ${res.status})`);
    }
    return res.json();
  }

  async fetchNewsBatchStatus(
    options?: { signal?: AbortSignal }
  ): Promise<NewsBatchStatus> {
    const res = await fetch('/api/market/news-status', {
      signal: options?.signal,
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch news batch status (HTTP ${res.status})`);
    }
    return res.json();
  }

  async fetchNightlyStatus(
    options?: { signal?: AbortSignal }
  ): Promise<NightlyJobStatus> {
    const res = await fetch('/api/market/nightly-status', {
      signal: options?.signal,
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch nightly schedule status (HTTP ${res.status})`);
    }
    return res.json();
  }

  async loadCachedMarketNews(): Promise<CachedMarketNews> {
    const res = await fetch('/api/market/cached-news');
    if (!res.ok) {
      throw new Error(`Failed to load cached news (HTTP ${res.status})`);
    }
    return res.json();
  }

  async fetchIndianMarketStatus(
    options?: { refresh?: boolean; signal?: AbortSignal }
  ): Promise<IndianMarketApiStatus> {
    const params = new URLSearchParams();
    if (options?.refresh) params.set('refresh', '1');
    const qs = params.toString();
    const res = await fetch(`/api/market/status${qs ? `?${qs}` : ''}`, {
      signal: options?.signal,
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch market status (HTTP ${res.status})`);
    }
    return res.json();
  }

  async fetchAiPrediction(
    symbol: string,
    options?: { name?: string; model?: string; refresh?: boolean; signal?: AbortSignal }
  ): Promise<AiPredictionData> {
    const params = new URLSearchParams({ symbol });
    if (options?.name) params.set('name', options.name);
    if (options?.model && options.model !== 'auto') params.set('model', options.model);
    if (options?.refresh) params.set('refresh', '1');
    const res = await fetch(`/api/market/ai-prediction?${params.toString()}`, {
      signal: options?.signal,
    });
    if (!res.ok) {
      const errBody = await res.json().catch(() => null);
      throw new Error(
        errBody?.error || `Failed to generate AI prediction (HTTP ${res.status})`
      );
    }
    return res.json();
  }
}
