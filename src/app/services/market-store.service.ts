import { DestroyRef, Injectable, computed, effect, inject, signal } from '@angular/core';
import {
  CachedQuote,
  CandleBar,
  ChartDataSource,
  ChartSettings,
  ChartSheet,
  NewsBatchStatus,
  NightlyJobStatus,
  PriceBatchStatus,
  SkinSettings,
  SymbolMeta,
  UpdateAllMode,
} from '../../types';
import { SYMBOLS, WATCHLIST_GROUPS, getBarsForSymbol } from '../../data/sampleData';
import {
  aggregateDailyToWeekly,
  isIntradayTimeframe,
  synthesizeIntradayFromDaily,
} from '../../utils/timeframes';
import {
  DEFAULT_CHART_SETTINGS,
  GENIUSSTOCKS_SHEETS,
  createSheet,
} from '../constants/chart-defaults';
import { normalizeIndicatorConfig } from '../../utils/indicators';
import { MarketApiService } from './market-api.service';

export const STORAGE_KEY = 'geniusstocks_web_v2';
const LEGACY_STORAGE_KEYS = ['geniusstocks_web_v1', 'keystocks_web_exact_v2'];
const MA44_MIGRATION_KEY = 'geniusstocks_ma44_migrated_v1';

export interface UpdateStatusState {
  running: boolean;
  done: number;
  total: number;
  lastUpdated: string | null;
  error: string | null;
}

export interface SymbolQuoteDisplay {
  price: number;
  priceText: string;
  chgText: string;
  isUp: boolean;
}

function loadInitialSheets(): ChartSheet[] {
  try {
    const currentSaved = localStorage.getItem(STORAGE_KEY);
    const legacySaved = currentSaved
      ? null
      : LEGACY_STORAGE_KEYS.map((k) => localStorage.getItem(k)).find(Boolean) ?? null;
    const saved = currentSaved ?? legacySaved;
    const isLegacyMigration = !currentSaved && Boolean(legacySaved);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const needsMa44Migration = !localStorage.getItem(MA44_MIGRATION_KEY);
        const migrated: ChartSheet[] = parsed.map((sh: ChartSheet): ChartSheet => {
          const baseInds = isLegacyMigration
            ? (sh.indicators ?? []).filter((ind) => ind.kind !== 'RSI')
            : (sh.indicators ?? []);
          const normalized = baseInds.map((ind) => normalizeIndicatorConfig(ind));
          const indicators =
            needsMa44Migration &&
            normalized.length === 1 &&
            normalized[0].kind === 'MA' &&
            (normalized[0].maType ?? 'SMA') === 'SMA' &&
            normalized[0].length === 20
              ? [{ ...normalized[0], length: 44 }]
              : normalized;
          return {
            ...sh,
            indicators,
            chartSettings: {
              ...DEFAULT_CHART_SETTINGS,
              ...sh.chartSettings,
              ...(isLegacyMigration ? { showVolume: true } : {}),
              dataType: isIntradayTimeframe(sh.chartSettings?.timeframe ?? 'D')
                ? 'Intraday'
                : 'EOD',
            },
          };
        });
        if (needsMa44Migration) {
          localStorage.setItem(MA44_MIGRATION_KEY, '1');
        }
        return migrated;
      }
    }
  } catch {
    // ignore storage errors
  }
  return GENIUSSTOCKS_SHEETS.map((s) => createSheet(s.title, s.symbol));
}

@Injectable({ providedIn: 'root' })
export class MarketStoreService {
  private readonly api = inject(MarketApiService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly initialSheets = loadInitialSheets();
  readonly sheets = signal<ChartSheet[]>(this.initialSheets);
  readonly activeSheetId = signal<string>(this.initialSheets[0].id);

  readonly mainView = signal<'main' | 'multi' | 'news' | 'ai'>('main');
  readonly quadSymbols = signal<string[]>(['RELIANCE', 'TCS', 'HDFCBANK', 'NIFTY50']);
  readonly watchlist = signal<string>(WATCHLIST_GROUPS[0]);

  readonly dbStocks = signal<SymbolMeta[] | null>(null);
  readonly customBars = signal<Record<string, CandleBar[]>>({});
  readonly marketBars = signal<Record<string, CandleBar[]>>({});
  readonly marketQuotes = signal<Record<string, CachedQuote>>({});
  readonly timeframeBars = signal<
    Record<string, { bars: CandleBar[]; source: ChartDataSource; fetchedAtMs: number }>
  >({});
  readonly loadingCharts = signal<Record<string, boolean>>({});
  readonly refreshNonce = signal<number>(0);

  readonly updateStatus = signal<UpdateStatusState>({
    running: false,
    done: 0,
    total: 0,
    lastUpdated: null,
    error: null,
  });
  readonly priceStatus = signal<PriceBatchStatus | null>(null);
  readonly newsStatus = signal<NewsBatchStatus | null>(null);
  readonly nightlyStatus = signal<NightlyJobStatus | null>(null);
  readonly newsCacheVersion = signal<number>(0);
  readonly quoteRefreshing = signal<boolean>(false);

  private readonly attemptedFetch = new Map<string, number>();
  private lastPriceBatchKey: string | null = null;
  private lastNewsBatchKey: string | null = null;

  readonly activeSheet = computed<ChartSheet>(() => {
    const list = this.sheets();
    const id = this.activeSheetId();
    return list.find((s) => s.id === id) ?? list[0];
  });

  readonly mergedBarsBySymbol = computed<Record<string, CandleBar[]>>(() => ({
    ...this.marketBars(),
    ...this.customBars(),
  }));

  readonly allSymbols = computed<SymbolMeta[]>(() => {
    const baseList = this.dbStocks() && this.dbStocks()!.length > 0 ? this.dbStocks()! : SYMBOLS;
    const existingSet = new Set(baseList.map((s) => s.symbol));
    const custom = this.customBars();
    const wl = this.watchlist();
    const customList: SymbolMeta[] = Object.keys(custom)
      .filter((sym) => !existingSet.has(sym))
      .map((sym) => ({
        symbol: sym,
        name: 'Imported EOD Symbol',
        sector: 'Custom',
        watchlists: [wl],
        basePrice: custom[sym][custom[sym].length - 1]?.close ?? 100,
      }));
    return [...customList, ...baseList];
  });

  readonly activeSymbolMeta = computed<SymbolMeta | undefined>(() => {
    const sym = this.activeSheet().symbol;
    return this.allSymbols().find((s) => s.symbol === sym);
  });

  readonly symbolQuotes = computed<Map<string, SymbolQuoteDisplay>>(() => {
    const map = new Map<string, SymbolQuoteDisplay>();
    const customMap = this.customBars();
    const quotesMap = this.marketQuotes();
    const barsMap = this.marketBars();

    for (const item of this.allSymbols()) {
      const custom = customMap[item.symbol];
      if (custom && custom.length > 0) {
        const last = custom[custom.length - 1];
        const prev = custom[custom.length - 2] ?? last;
        const chg = prev.close ? ((last.close - prev.close) / prev.close) * 100 : 0;
        map.set(item.symbol, {
          price: last.close,
          priceText: last.close.toFixed(2),
          chgText: `${chg >= 0 ? '+' : ''}${chg.toFixed(2)}%`,
          isUp: chg >= 0,
        });
        continue;
      }
      const q = quotesMap[item.symbol];
      if (q) {
        map.set(item.symbol, {
          price: q.price,
          priceText: q.price.toFixed(2),
          chgText: `${q.changePct >= 0 ? '+' : ''}${q.changePct.toFixed(2)}%`,
          isUp: q.changePct >= 0,
        });
        continue;
      }
      const bars = barsMap[item.symbol];
      if (bars && bars.length > 0) {
        const last = bars[bars.length - 1];
        const prev = bars[bars.length - 2] ?? last;
        const chg = prev.close ? ((last.close - prev.close) / prev.close) * 100 : 0;
        map.set(item.symbol, {
          price: last.close,
          priceText: last.close.toFixed(2),
          chgText: `${chg >= 0 ? '+' : ''}${chg.toFixed(2)}%`,
          isUp: chg >= 0,
        });
        continue;
      }
      const b = getBarsForSymbol(item.symbol, 260);
      const last = b[b.length - 1];
      const prev = b[b.length - 2] ?? last;
      const chg = prev.close ? ((last.close - prev.close) / prev.close) * 100 : 0;
      map.set(item.symbol, {
        price: last.close,
        priceText: last.close.toFixed(2),
        chgText: `${chg >= 0 ? '+' : ''}${chg.toFixed(2)}%`,
        isUp: chg >= 0,
      });
    }
    return map;
  });

  readonly targetChartSymbols = computed<string[]>(() => {
    const view = this.mainView();
    if (view === 'multi') return Array.from(new Set(this.quadSymbols()));
    if (view === 'main') return [this.activeSheet().symbol];
    return [];
  });

  constructor() {
    this.setupStoragePersistence();
    this.loadInitialMarketData();
    this.setupBatchPolling();
    this.setupTimeframeFetching();
  }

  private setupStoragePersistence(): void {
    effect((onCleanup) => {
      const currentSheets = this.sheets();
      const timer = window.setTimeout(() => {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(currentSheets));
        } catch {
          // ignore
        }
      }, 250);
      onCleanup(() => window.clearTimeout(timer));
    });
  }

  private loadInitialMarketData(): void {
    let active = true;
    this.destroyRef.onDestroy(() => {
      active = false;
    });

    this.api
      .loadStocks()
      .then((res) => {
        if (!active) return;
        if (res.stocks.length > 0) {
          this.dbStocks.set(res.stocks);
        } else {
          this.dbStocks.set(SYMBOLS);
          void this.api.syncStocks(SYMBOLS).catch(() => {});
        }
      })
      .catch(() => {
        // Fall back to bundled SYMBOLS if DB is unavailable
      });

    this.api
      .loadCachedMarketPrices()
      .then((cache) => {
        if (!active) return;
        if (Object.keys(cache.barsBySymbol).length > 0) {
          this.marketBars.set(cache.barsBySymbol);
        }
        if (Object.keys(cache.quotesBySymbol).length > 0) {
          this.marketQuotes.set(cache.quotesBySymbol);
        }
        if (cache.updatedAt) {
          this.updateStatus.update((prev) => ({ ...prev, lastUpdated: cache.updatedAt }));
        }
      })
      .catch(() => {
        // Ignore if cache does not exist yet
      });

    this.api
      .fetchPriceBatchStatus()
      .then((st) => {
        if (!active) return;
        this.lastPriceBatchKey = `${st.lastBatchAt ?? ''}:${st.done}:${st.running}`;
        this.applyPriceBatchStatus(st);
      })
      .catch(() => {
        // Ignore if price status is unavailable
      });

    this.api
      .fetchNewsBatchStatus()
      .then((st) => {
        if (!active) return;
        this.newsStatus.set(st);
        this.lastNewsBatchKey = `${st.lastBatchAt ?? ''}:${st.done}:${st.running}`;
      })
      .catch(() => {
        // Ignore if news status is unavailable
      });

    this.api
      .fetchNightlyStatus()
      .then((st) => {
        if (!active) return;
        this.nightlyStatus.set(st);
      })
      .catch(() => {
        // Ignore if nightly status is unavailable
      });

    this.api
      .fetchNifty500Data()
      .then((res) => {
        if (!active) return;
        if (res.source === 'nse' && Object.keys(res.quotesBySymbol).length > 0) {
          this.marketQuotes.update((prev) => ({ ...prev, ...res.quotesBySymbol }));
          this.updateStatus.update((prev) => ({
            ...prev,
            lastUpdated: res.fetchedAt ?? prev.lastUpdated,
          }));
        }
      })
      .catch(() => {
        // Ignore if live Nifty 500 feed is unavailable
      });
  }

  private setupBatchPolling(): void {
    effect((onCleanup) => {
      const running = this.priceStatus()?.running;
      if (!running) return;
      let active = true;
      const poll = () => {
        this.api
          .fetchPriceBatchStatus()
          .then((st) => {
            if (!active) return;
            this.applyPriceBatchStatus(st);
            const nextKey = `${st.lastBatchAt ?? ''}:${st.done}:${st.running}`;
            if (this.lastPriceBatchKey !== nextKey && (st.lastBatchAt || !st.running)) {
              this.lastPriceBatchKey = nextKey;
              this.api
                .loadCachedMarketPrices()
                .then((cache) => {
                  if (!active) return;
                  if (Object.keys(cache.barsBySymbol).length > 0) {
                    this.marketBars.set(cache.barsBySymbol);
                  }
                  if (Object.keys(cache.quotesBySymbol).length > 0) {
                    this.marketQuotes.set(cache.quotesBySymbol);
                  }
                  if (!st.running) {
                    this.attemptedFetch.clear();
                    this.timeframeBars.set({});
                    this.refreshNonce.update((n) => n + 1);
                    this.api
                      .fetchNightlyStatus()
                      .then((ns) => {
                        if (active) this.nightlyStatus.set(ns);
                      })
                      .catch(() => {});
                  }
                })
                .catch(() => {});
            }
          })
          .catch(() => {});
      };
      const firstTimer = window.setTimeout(poll, 1500);
      const timer = window.setInterval(poll, 3000);
      onCleanup(() => {
        active = false;
        window.clearTimeout(firstTimer);
        window.clearInterval(timer);
      });
    });

    effect((onCleanup) => {
      const running = this.newsStatus()?.running;
      if (!running) return;
      let active = true;
      const poll = () => {
        this.api
          .fetchNewsBatchStatus()
          .then((st) => {
            if (!active) return;
            this.newsStatus.set(st);
            const nextKey = `${st.lastBatchAt ?? ''}:${st.done}:${st.running}`;
            if (this.lastNewsBatchKey !== nextKey && (st.lastBatchAt || !st.running)) {
              this.lastNewsBatchKey = nextKey;
              this.newsCacheVersion.update((v) => v + 1);
            }
          })
          .catch(() => {});
      };
      const timer = window.setInterval(poll, 5000);
      onCleanup(() => {
        active = false;
        window.clearInterval(timer);
      });
    });
  }

  private setupTimeframeFetching(): void {
    effect((onCleanup) => {
      const symbols = this.targetChartSymbols();
      const activeTf = this.activeSheet().chartSettings.timeframe;
      const custom = this.customBars();
      const dailyMarket = this.marketBars();
      const nonce = this.refreshNonce();

      if (symbols.length === 0) return;

      const ttlMs = isIntradayTimeframe(activeTf) ? 60_000 : 300_000;
      const now = Date.now();
      const toFetch = symbols.filter((sym) => {
        if (custom[sym]) return false;
        if (activeTf === 'D' && (dailyMarket[sym]?.length ?? 0) > 260) return false;
        const key = `${sym}:${activeTf}`;
        const lastAttempt = this.attemptedFetch.get(key);
        return !lastAttempt || now - lastAttempt >= ttlMs;
      });

      if (toFetch.length === 0) return;

      const controller = new AbortController();
      let cancelled = false;

      for (const sym of toFetch) {
        const key = `${sym}:${activeTf}`;
        this.loadingCharts.update((prev) => ({ ...prev, [key]: true }));
        this.api
          .fetchTimeframeBars(sym, activeTf, {
            refresh: nonce > 0,
            signal: controller.signal,
          })
          .then((res) => {
            if (cancelled) return;
            const fetchedAtMs = Date.now();
            this.attemptedFetch.set(key, fetchedAtMs);
            if (res.bars.length > 0) {
              this.timeframeBars.update((prev) => ({
                ...prev,
                [key]: { bars: res.bars, source: res.source, fetchedAtMs },
              }));
            }
            if (res.quote && (activeTf === 'D' || !this.marketQuotes()[sym])) {
              this.marketQuotes.update((prev) => ({ ...prev, [sym]: res.quote! }));
            }
          })
          .catch((err) => {
            if (cancelled || (err instanceof DOMException && err.name === 'AbortError')) return;
            this.attemptedFetch.set(key, Date.now());
          })
          .finally(() => {
            if (cancelled) return;
            this.loadingCharts.update((prev) => {
              if (!prev[key]) return prev;
              const next = { ...prev };
              delete next[key];
              return next;
            });
          });
      }

      onCleanup(() => {
        cancelled = true;
        controller.abort();
      });
    });
  }

  private applyPriceBatchStatus(st: PriceBatchStatus): void {
    this.priceStatus.set(st);
    this.updateStatus.update((prev) => ({
      running: st.running,
      done: st.done,
      total: st.total,
      lastUpdated: st.updatedAt ?? prev.lastUpdated,
      error:
        !st.running && st.failed.length > 0
          ? `${st.failed.length} symbol(s) unavailable`
          : null,
    }));
  }

  updateActiveSheet(updater: (prev: ChartSheet) => ChartSheet): void {
    const id = this.activeSheet().id;
    this.sheets.update((prev) => prev.map((s) => (s.id === id ? updater(s) : s)));
  }

  applySkin(nextSkin: SkinSettings): void {
    if (nextSkin.applyToAllSheets) {
      this.sheets.update((prev) => prev.map((s) => ({ ...s, skin: nextSkin })));
    } else {
      this.updateActiveSheet((s) => ({ ...s, skin: nextSkin }));
    }
  }

  openSymbolInActiveSheet(symbol: string): void {
    this.updateActiveSheet((s) => (s.symbol === symbol ? s : { ...s, symbol }));
  }

  resolveChartData(
    symbol: string,
    tf: ChartSettings['timeframe']
  ): { bars: CandleBar[]; source: ChartDataSource; isLoading: boolean } {
    const key = `${symbol}:${tf}`;
    const isLoading = Boolean(this.loadingCharts()[key]);
    const custom = this.customBars()[symbol];
    if (custom) {
      if (tf === 'D') return { bars: custom, source: 'cache', isLoading: false };
      if (tf === 'W') return { bars: aggregateDailyToWeekly(custom), source: 'cache', isLoading: false };
      return {
        bars: synthesizeIntradayFromDaily(symbol, tf, custom),
        source: 'derived',
        isLoading: false,
      };
    }

    const tfEntry = this.timeframeBars()[key];
    if (tfEntry && tfEntry.bars.length > 0) {
      return { bars: tfEntry.bars, source: tfEntry.source, isLoading };
    }

    const merged = this.mergedBarsBySymbol();
    const cachedFullDaily = this.timeframeBars()[`${symbol}:D`]?.bars;
    const daily =
      (cachedFullDaily && cachedFullDaily.length > (merged[symbol]?.length ?? 0)
        ? cachedFullDaily
        : merged[symbol]) ?? getBarsForSymbol(symbol, 260);
    const dailySource: ChartDataSource =
      cachedFullDaily || merged[symbol] ? 'cache' : 'derived';
    if (tf === 'D') return { bars: daily, source: dailySource, isLoading };
    if (tf === 'W') return { bars: aggregateDailyToWeekly(daily), source: dailySource, isLoading };
    return {
      bars: synthesizeIntradayFromDaily(symbol, tf, daily),
      source: 'derived',
      isLoading,
    };
  }

  async updateData(scope: 'all' | 'watchlist' | 'missing' = 'all'): Promise<void> {
    if (this.updateStatus().running) return;
    const all = this.allSymbols();
    const wl = this.watchlist();
    const targetList =
      scope === 'watchlist' ? all.filter((s) => s.watchlists.includes(wl)) : all;
    const syms = Array.from(new Set(targetList.map((s) => s.symbol)));
    if (syms.length === 0) return;

    const symbolNames: Record<string, string> = {};
    for (const item of targetList) {
      if (item.name && item.name !== 'Imported EOD Symbol') {
        symbolNames[item.symbol] = item.name;
      }
    }
    const mode: UpdateAllMode = scope === 'missing' ? 'missing-only' : 'all';
    this.updateStatus.update((prev) => ({
      ...prev,
      running: true,
      done: 0,
      total: syms.length,
      error: null,
    }));

    try {
      const res = await this.api.updateAllMarketPrices(syms, symbolNames, mode);
      this.lastPriceBatchKey = `${res.priceStatus.lastBatchAt ?? ''}:${res.priceStatus.done}:${res.priceStatus.running}`;
      this.applyPriceBatchStatus(res.priceStatus);
      this.newsStatus.set(res.newsStatus);
      this.lastNewsBatchKey = `${res.newsStatus.lastBatchAt ?? ''}:${res.newsStatus.done}:${res.newsStatus.running}`;
    } catch (err) {
      this.updateStatus.update((prev) => ({
        ...prev,
        running: false,
        error: err instanceof Error ? err.message : 'Update failed',
      }));
    }
  }

  async refreshAllQuotes(): Promise<void> {
    if (this.quoteRefreshing()) return;
    const syms = Array.from(new Set(this.allSymbols().map((s) => s.symbol)));
    this.quoteRefreshing.set(true);
    try {
      const res = await this.api.refreshMarketQuotes(syms, 'NIFTY 500');
      if (Object.keys(res.quotesBySymbol).length > 0) {
        this.marketQuotes.update((prev) => ({ ...prev, ...res.quotesBySymbol }));
      }
      this.updateStatus.update((prev) => ({
        ...prev,
        lastUpdated: res.updatedAt ?? prev.lastUpdated,
        error: null,
      }));
    } catch (err) {
      this.updateStatus.update((prev) => ({
        ...prev,
        error: err instanceof Error ? err.message : 'Quote refresh failed',
      }));
    } finally {
      this.quoteRefreshing.set(false);
    }
  }

  async cancelUpdate(): Promise<void> {
    try {
      const res = await this.api.cancelMarketUpdate();
      this.applyPriceBatchStatus(res.priceStatus);
      this.newsStatus.set(res.newsStatus);
    } catch (err) {
      this.updateStatus.update((prev) => ({
        ...prev,
        error: err instanceof Error ? err.message : 'Failed to cancel update',
      }));
    }
  }

  importCustomBars(symbol: string, bars: CandleBar[]): void {
    const cleanSym = symbol.trim().toUpperCase();
    this.customBars.update((prev) => ({ ...prev, [cleanSym]: bars }));
    this.marketBars.update((prev) => ({ ...prev, [cleanSym]: bars }));
    const last = bars[bars.length - 1];
    const prevBar = bars[bars.length - 2] ?? last;
    if (last) {
      const prevClose = prevBar.close || last.close;
      const changePct = prevClose ? ((last.close - prevClose) / prevClose) * 100 : 0;
      this.marketQuotes.update((prev) => ({
        ...prev,
        [cleanSym]: {
          price: Number(last.close.toFixed(2)),
          prevClose: Number(prevClose.toFixed(2)),
          changePct: Number(changePct.toFixed(2)),
        },
      }));
    }
    this.openSymbolInActiveSheet(cleanSym);

    void this.api
      .importStockBars(cleanSym, bars)
      .then((res) => {
        this.dbStocks.update((prev) => {
          const current = prev ?? SYMBOLS;
          if (current.some((s) => s.symbol === cleanSym)) return prev;
          return [
            {
              symbol: cleanSym,
              name: 'Imported EOD Symbol',
              sector: 'Custom',
              watchlists: [this.watchlist()],
              basePrice: res.quote.price,
            },
            ...current,
          ];
        });
      })
      .catch(() => {
        // Keep local in-memory import if backend persistence fails
      });
  }
}
