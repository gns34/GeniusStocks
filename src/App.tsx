import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CachedQuote,
  CandleBar,
  ChartDataSource,
  ChartSettings,
  ChartSheet,
  DrawingObject,
  DrawingProps,
  DrawingToolType,
  IndicatorConfig,
  NewsBatchStatus,
  PriceBatchStatus,
  SkinSettings,
  UpdateAllMode,
} from './types';
import { SYMBOLS, WATCHLIST_GROUPS, getBarsForSymbol } from './data/sampleData';
import {
  cancelMarketUpdate,
  fetchNewsBatchStatus,
  fetchNifty500Data,
  fetchPriceBatchStatus,
  fetchTimeframeBars,
  loadCachedMarketPrices,
  refreshMarketQuotes,
  updateAllMarketPrices,
} from './services/marketClient';
import {
  aggregateDailyToWeekly,
  isIntradayTimeframe,
  synthesizeIntradayFromDaily,
} from './utils/timeframes';
import { defaultIndicator } from './utils/indicators';
import { ANALYSIS_SEARCH_SCANS, CHART_PATTERN_SCANS } from './utils/scanners';
import { ChartCanvas } from './components/ChartCanvas';
import { MarketClock } from './components/MarketClock';
import { StockNewsView } from './components/StockNewsView';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CandlesIcon,
  FilterIcon,
  PaletteIcon,
  PlusIcon,
  SearchIcon,
  TrashIcon,
} from './components/Icons';
import {
  MarketWatchFilterPanel,
  PriceRangeFilter,
  PriceSortOrder,
  filterAndSortSymbols,
  parsePriceBound,
} from './components/MarketWatchFilter';
import {
  ChangeSkinModal,
  ChartSettingsModal,
  DARK_SKIN,
  DrawingPropsModal,
  IndicatorModal,
  LIGHT_SKIN,
} from './components/SettingsModals';
import {
  AnalyticsModal,
  DataImportModal,
  RiskCalculatorModal,
  ScannerModal,
} from './components/FeatureModals';

const STORAGE_KEY = 'geniusstocks_web_v2';
const LEGACY_STORAGE_KEYS = ['geniusstocks_web_v1', 'keystocks_web_exact_v2'];

const DEFAULT_CHART_SETTINGS: ChartSettings = {
  maxCandles: 120,
  chartStyle: 'candles',
  showGrid: true,
  showVolume: true,
  showCrosshair: true,
  dataType: 'EOD',
  timeframe: 'D',
};

const DEFAULT_DRAWING_PROPS: DrawingProps = {
  color: '#2962FF',
  thickness: 2,
  dashed: false,
  opacity: 1,
  extendLeft: false,
  extendRight: true,
  fib236: true,
  fib382: true,
  fib618: true,
  fib786: true,
};

const GENIUSSTOCKS_SHEETS: { title: string; symbol: string }[] = [
  { title: 'Tab1', symbol: 'RELIANCE' },
  { title: 'Tab2', symbol: 'TCS' },
  { title: 'LT H/L', symbol: 'HDFCBANK' },
  { title: 'DB', symbol: 'INFY' },
  { title: 'DT', symbol: 'ICICIBANK' },
  { title: 'TB', symbol: 'SBIN' },
  { title: 'TT', symbol: 'TATAMOTORS' },
  { title: 'Tab8', symbol: 'ITC' },
  { title: 'Harmonic', symbol: 'NIFTY50' },
  { title: 'CD', symbol: 'BANKNIFTY' },
  { title: 'CHP3', symbol: 'BAJFINANCE' },
  { title: 'CHP6', symbol: 'TATASTEEL' },
  { title: '4th Wave', symbol: 'HINDUNILVR' },
];

const TIMEFRAMES: { label: string; value: ChartSettings['timeframe']; title: string }[] = [
  { label: '5', value: '5m', title: '5 Min' },
  { label: '15', value: '15m', title: '15 Min' },
  { label: '1H', value: '1H', title: '1 Hour' },
  { label: 'D', value: 'D', title: 'Daily Chart' },
  { label: 'W', value: 'W', title: 'Weekly Chart' },
];

const RIGHT_DRAW_TOOLS: { id: DrawingToolType; label: string; short: string }[] = [
  { id: 'cursor', label: 'Select / Crosshair', short: '✛' },
  { id: 'rect', label: 'Add Rectangle', short: '▭' },
  { id: 'text', label: 'Write Text', short: 'T' },
  { id: 'triangle', label: 'Draw Triangle', short: '△' },
  { id: 'hline', label: 'Draw Horizontal Line', short: '─' },
  { id: 'vline', label: 'Draw Vertical Line', short: '│' },
  { id: 'tline', label: 'Draw Trend Line', short: '╱' },
  { id: 'ellipse', label: 'Draw Ellipse', short: '◯' },
  { id: 'fib', label: 'Fibonacci Retracement', short: 'Fib' },
];

const MA_ANALYSIS_ITEMS = [
  'MA Slope',
  'Moving Average Crossover',
  'MA Band Query',
  'Price and MA Crossover',
  'MA Convergance',
  'MA SAR Query',
  'MA Price Difference',
  'MA-BB-Price Convergence',
];

const EMPTY_DRAWINGS: DrawingObject[] = [];
const NOOP_DRAWING = () => {};

const MarketWatchRow = React.memo<{
  symbol: string;
  name: string;
  priceText: string;
  chgText: string;
  chgColor: string;
  isSelected: boolean;
  onSelect: (symbol: string) => void;
}>(({ symbol, name, priceText, chgText, chgColor, isSelected, onSelect }) => (
  <div
    id={`mw-item-${symbol}`}
    role="option"
    aria-selected={isSelected}
    className={`ks-list-item ${isSelected ? 'selected' : ''}`}
    onClick={() => onSelect(symbol)}
  >
    <div className="ks-sym-main">
      <div><b>{symbol}</b></div>
      <div className="ks-sym-sub">{name}</div>
    </div>
    <div className="ks-sym-price">
      <div>{priceText}</div>
      <div className="ks-sym-sub" style={{ color: chgColor }}>
        {chgText}
      </div>
    </div>
  </div>
));

function createSheet(title: string, symbol: string): ChartSheet {
  return {
    id: `sheet_${title}_${Math.random().toString(36).slice(2, 6)}`,
    title,
    symbol,
    skin: LIGHT_SKIN,
    chartSettings: { ...DEFAULT_CHART_SETTINGS },
    indicators: [defaultIndicator('MA')],
    drawings: [],
  };
}

export const App: React.FC = () => {
  const [sheets, setSheets] = useState<ChartSheet[]>(() => {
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
          return parsed.map((sh: ChartSheet) => ({
            ...sh,
            indicators: isLegacyMigration
              ? (sh.indicators ?? []).filter((ind) => ind.kind !== 'RSI')
              : (sh.indicators ?? []),
            chartSettings: {
              ...DEFAULT_CHART_SETTINGS,
              ...sh.chartSettings,
              ...(isLegacyMigration ? { showVolume: true } : {}),
              dataType: isIntradayTimeframe(sh.chartSettings?.timeframe ?? 'D')
                ? 'Intraday'
                : 'EOD',
            },
          }));
        }
      }
    } catch {
      // ignore
    }
    return GENIUSSTOCKS_SHEETS.map((s) => createSheet(s.title, s.symbol));
  });

  const [activeSheetId, setActiveSheetId] = useState<string>(sheets[0].id);
  const [mainView, setMainView] = useState<'main' | 'multi' | 'news'>('main');
  const [quadSymbols, setQuadSymbols] = useState(['RELIANCE', 'TCS', 'HDFCBANK', 'NIFTY50']);
  const [customBars, setCustomBars] = useState<Record<string, CandleBar[]>>({});
  const [marketBars, setMarketBars] = useState<Record<string, CandleBar[]>>({});
  const [marketQuotes, setMarketQuotes] = useState<Record<string, CachedQuote>>({});
  const [timeframeBars, setTimeframeBars] = useState<
    Record<string, { bars: CandleBar[]; source: ChartDataSource; fetchedAtMs: number }>
  >({});
  const [loadingCharts, setLoadingCharts] = useState<Record<string, boolean>>({});
  const [refreshNonce, setRefreshNonce] = useState(0);
  const attemptedFetchRef = useRef<Map<string, number>>(new Map());
  const [updateStatus, setUpdateStatus] = useState<{
    running: boolean;
    done: number;
    total: number;
    lastUpdated: string | null;
    error: string | null;
  }>({
    running: false,
    done: 0,
    total: 0,
    lastUpdated: null,
    error: null,
  });
  const [priceStatus, setPriceStatus] = useState<PriceBatchStatus | null>(null);
  const lastPriceBatchKeyRef = useRef<string | null>(null);
  const [newsStatus, setNewsStatus] = useState<NewsBatchStatus | null>(null);
  const [newsCacheVersion, setNewsCacheVersion] = useState(0);
  const lastNewsBatchKeyRef = useRef<string | null>(null);
  const [quoteRefreshing, setQuoteRefreshing] = useState(false);

  const applyPriceBatchStatus = useCallback((st: PriceBatchStatus) => {
    setPriceStatus(st);
    setUpdateStatus((prev) => ({
      running: st.running,
      done: st.done,
      total: st.total,
      lastUpdated: st.updatedAt ?? prev.lastUpdated,
      error:
        !st.running && st.failed.length > 0
          ? `${st.failed.length} symbol(s) unavailable`
          : null,
    }));
  }, []);
  const [watchlist, setWatchlist] = useState<string>(WATCHLIST_GROUPS[0]);
  const [search, setSearch] = useState('');
  const [showWatchlistPanel, setShowWatchlistPanel] = useState(true);
  const [showPriceFilter, setShowPriceFilter] = useState(false);
  const [priceRange, setPriceRange] = useState<PriceRangeFilter>({ min: '', max: '' });
  const [priceSortOrder, setPriceSortOrder] = useState<PriceSortOrder>('none');
  const [activeTool, setActiveTool] = useState<DrawingToolType>('cursor');
  const [openMenu, setOpenMenu] = useState<
    'datatype' | 'updatedata' | 'pattern' | 'analysis' | 'ma' | 'custom' | 'settings' | null
  >(null);

  const [showSkinModal, setShowSkinModal] = useState(false);
  const [showChartSettings, setShowChartSettings] = useState(false);
  const [indicatorModal, setIndicatorModal] = useState<{ open: boolean; editing: IndicatorConfig | null }>({
    open: false,
    editing: null,
  });
  const [editingDrawing, setEditingDrawing] = useState<DrawingObject | null>(null);
  const [scannerModal, setScannerModal] = useState<{
    open: boolean;
    mode: 'pattern' | 'analysis' | 'custom';
    scan?: string;
  }>({ open: false, mode: 'pattern' });
  const [showRiskCalc, setShowRiskCalc] = useState(false);
  const [showAnalytics, setShowAnalytics] = useState(false);
  const [showDataImport, setShowDataImport] = useState(false);

  const watchlistListRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const typeAheadRef = useRef<{ buffer: string; timer: number | null }>({ buffer: '', timer: null });

  // Debounce localStorage writes so rapid keyboard navigation stays lag-free
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(sheets));
      } catch {
        // ignore
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [sheets]);

  useEffect(() => {
    let active = true;
    loadCachedMarketPrices()
      .then((cache) => {
        if (!active) return;
        if (Object.keys(cache.barsBySymbol).length > 0) {
          setMarketBars(cache.barsBySymbol);
        }
        if (Object.keys(cache.quotesBySymbol).length > 0) {
          setMarketQuotes(cache.quotesBySymbol);
        }
        if (cache.updatedAt) {
          setUpdateStatus((prev) => ({ ...prev, lastUpdated: cache.updatedAt }));
        }
      })
      .catch(() => {
        // Ignore if cache does not exist yet
      });
    fetchPriceBatchStatus()
      .then((st) => {
        if (!active) return;
        lastPriceBatchKeyRef.current = `${st.lastBatchAt ?? ''}:${st.done}:${st.running}`;
        applyPriceBatchStatus(st);
      })
      .catch(() => {
        // Ignore if price status is unavailable
      });
    fetchNewsBatchStatus()
      .then((st) => {
        if (!active) return;
        setNewsStatus(st);
        lastNewsBatchKeyRef.current = `${st.lastBatchAt ?? ''}:${st.done}:${st.running}`;
      })
      .catch(() => {
        // Ignore if news status is unavailable
      });
    fetchNifty500Data()
      .then((res) => {
        if (!active) return;
        if (res.source === 'nse' && Object.keys(res.quotesBySymbol).length > 0) {
          setMarketQuotes((prev) => ({ ...prev, ...res.quotesBySymbol }));
          setUpdateStatus((prev) => ({
            ...prev,
            lastUpdated: res.fetchedAt ?? prev.lastUpdated,
          }));
        }
      })
      .catch(() => {
        // Ignore if live Nifty 500 feed is unavailable
      });
    return () => {
      active = false;
    };
  }, [applyPriceBatchStatus]);

  useEffect(() => {
    if (!priceStatus?.running) return;
    let active = true;
    const poll = () => {
      fetchPriceBatchStatus()
        .then((st) => {
          if (!active) return;
          applyPriceBatchStatus(st);
          const nextKey = `${st.lastBatchAt ?? ''}:${st.done}:${st.running}`;
          if (lastPriceBatchKeyRef.current !== nextKey && (st.lastBatchAt || !st.running)) {
            lastPriceBatchKeyRef.current = nextKey;
            loadCachedMarketPrices()
              .then((cache) => {
                if (!active) return;
                if (Object.keys(cache.barsBySymbol).length > 0) {
                  setMarketBars(cache.barsBySymbol);
                }
                if (Object.keys(cache.quotesBySymbol).length > 0) {
                  setMarketQuotes(cache.quotesBySymbol);
                }
                if (!st.running) {
                  attemptedFetchRef.current.clear();
                  setTimeframeBars({});
                  setRefreshNonce((n) => n + 1);
                }
              })
              .catch(() => {
                // Ignore transient cache reload errors
              });
          }
        })
        .catch(() => {
          // Ignore transient poll errors
        });
    };
    const timer = window.setInterval(poll, 3000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [priceStatus?.running, applyPriceBatchStatus]);

  useEffect(() => {
    if (!newsStatus?.running) return;
    let active = true;
    const poll = () => {
      fetchNewsBatchStatus()
        .then((st) => {
          if (!active) return;
          setNewsStatus(st);
          const nextKey = `${st.lastBatchAt ?? ''}:${st.done}:${st.running}`;
          if (lastNewsBatchKeyRef.current !== nextKey && (st.lastBatchAt || !st.running)) {
            lastNewsBatchKeyRef.current = nextKey;
            setNewsCacheVersion((v) => v + 1);
          }
        })
        .catch(() => {
          // Ignore transient poll errors
        });
    };
    const timer = window.setInterval(poll, 5000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [newsStatus?.running]);

  useEffect(() => {
    return () => {
      if (typeAheadRef.current.timer !== null) {
        window.clearTimeout(typeAheadRef.current.timer);
      }
    };
  }, []);

  const activeSheet = sheets.find((s) => s.id === activeSheetId) ?? sheets[0];
  const updateActiveSheet = useCallback(
    (updater: (prev: ChartSheet) => ChartSheet) => {
      setSheets((prev) => prev.map((s) => (s.id === activeSheet.id ? updater(s) : s)));
    },
    [activeSheet.id]
  );

  const mergedBarsBySymbol = useMemo(
    () => ({ ...marketBars, ...customBars }),
    [marketBars, customBars]
  );

  const activeTimeframe = activeSheet.chartSettings.timeframe;

  const targetChartSymbols = useMemo(() => {
    if (mainView === 'multi') return Array.from(new Set(quadSymbols));
    if (mainView === 'main') return [activeSheet.symbol];
    return [];
  }, [mainView, quadSymbols, activeSheet.symbol]);

  useEffect(() => {
    if (targetChartSymbols.length === 0) return;
    const ttlMs = isIntradayTimeframe(activeTimeframe) ? 60_000 : 300_000;
    const now = Date.now();
    const toFetch = targetChartSymbols.filter((sym) => {
      if (customBars[sym]) return false;
      if (activeTimeframe === 'D' && marketBars[sym]?.length) return false;
      const key = `${sym}:${activeTimeframe}`;
      const lastAttempt = attemptedFetchRef.current.get(key);
      return !lastAttempt || now - lastAttempt >= ttlMs;
    });

    if (toFetch.length === 0) return;

    const controller = new AbortController();
    let cancelled = false;

    for (const sym of toFetch) {
      const key = `${sym}:${activeTimeframe}`;
      setLoadingCharts((prev) => ({ ...prev, [key]: true }));
      fetchTimeframeBars(sym, activeTimeframe, {
        refresh: refreshNonce > 0,
        signal: controller.signal,
      })
        .then((res) => {
          if (cancelled) return;
          const fetchedAtMs = Date.now();
          attemptedFetchRef.current.set(key, fetchedAtMs);
          if (res.bars.length > 0) {
            setTimeframeBars((prev) => ({
              ...prev,
              [key]: { bars: res.bars, source: res.source, fetchedAtMs },
            }));
          }
          if (res.quote) {
            setMarketQuotes((prev) => ({ ...prev, [sym]: res.quote! }));
          }
        })
        .catch((err) => {
          if (cancelled || (err instanceof DOMException && err.name === 'AbortError')) return;
          attemptedFetchRef.current.set(key, Date.now());
        })
        .finally(() => {
          if (cancelled) return;
          setLoadingCharts((prev) => {
            if (!prev[key]) return prev;
            const next = { ...prev };
            delete next[key];
            return next;
          });
        });
    }

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [targetChartSymbols, activeTimeframe, customBars, marketBars, refreshNonce]);

  const resolveChartData = useCallback(
    (
      symbol: string,
      tf: ChartSettings['timeframe']
    ): { bars: CandleBar[]; source: ChartDataSource; isLoading: boolean } => {
      const key = `${symbol}:${tf}`;
      const isLoading = Boolean(loadingCharts[key]);
      const custom = customBars[symbol];
      if (custom) {
        if (tf === 'D') return { bars: custom, source: 'cache', isLoading: false };
        if (tf === 'W') return { bars: aggregateDailyToWeekly(custom), source: 'cache', isLoading: false };
        return { bars: synthesizeIntradayFromDaily(symbol, tf, custom), source: 'derived', isLoading: false };
      }

      const tfEntry = timeframeBars[key];
      if (tfEntry && tfEntry.bars.length > 0) {
        return { bars: tfEntry.bars, source: tfEntry.source, isLoading };
      }

      const daily = mergedBarsBySymbol[symbol] ?? getBarsForSymbol(symbol, 260);
      const dailySource: ChartDataSource = mergedBarsBySymbol[symbol] ? 'cache' : 'derived';
      if (tf === 'D') return { bars: daily, source: dailySource, isLoading };
      if (tf === 'W') return { bars: aggregateDailyToWeekly(daily), source: dailySource, isLoading };
      return {
        bars: synthesizeIntradayFromDaily(symbol, tf, daily),
        source: 'derived',
        isLoading,
      };
    },
    [customBars, loadingCharts, mergedBarsBySymbol, timeframeBars]
  );

  const activeChartData = useMemo(
    () => resolveChartData(activeSheet.symbol, activeTimeframe),
    [resolveChartData, activeSheet.symbol, activeTimeframe]
  );
  const activeBars = activeChartData.bars;

  const allSymbols = useMemo(() => {
    const customList = Object.keys(customBars).map((sym) => ({
      symbol: sym,
      name: 'Imported EOD Symbol',
      sector: 'Custom',
      watchlists: [watchlist],
      basePrice: customBars[sym][customBars[sym].length - 1]?.close ?? 100,
    }));
    return [...customList, ...SYMBOLS];
  }, [customBars, watchlist]);

  const activeSymbolMeta = useMemo(
    () => allSymbols.find((s) => s.symbol === activeSheet.symbol),
    [allSymbols, activeSheet.symbol]
  );

  const handleUpdateData = useCallback(
    async (scope: 'all' | 'watchlist' | 'missing' = 'all') => {
      if (updateStatus.running) return;
      const targetList =
        scope === 'watchlist'
          ? allSymbols.filter((s) => s.watchlists.includes(watchlist))
          : allSymbols;
      const syms = Array.from(new Set(targetList.map((s) => s.symbol)));
      if (syms.length === 0) return;

      const symbolNames: Record<string, string> = {};
      for (const item of targetList) {
        if (item.name && item.name !== 'Imported EOD Symbol') {
          symbolNames[item.symbol] = item.name;
        }
      }
      const mode: UpdateAllMode = scope === 'missing' ? 'missing-only' : 'all';
      setOpenMenu(null);
      setUpdateStatus((prev) => ({
        ...prev,
        running: true,
        done: 0,
        total: syms.length,
        error: null,
      }));

      try {
        const res = await updateAllMarketPrices(syms, symbolNames, mode);
        lastPriceBatchKeyRef.current = `${res.priceStatus.lastBatchAt ?? ''}:${res.priceStatus.done}:${res.priceStatus.running}`;
        applyPriceBatchStatus(res.priceStatus);
        setNewsStatus(res.newsStatus);
        lastNewsBatchKeyRef.current = `${res.newsStatus.lastBatchAt ?? ''}:${res.newsStatus.done}:${res.newsStatus.running}`;
      } catch (err) {
        setUpdateStatus((prev) => ({
          ...prev,
          running: false,
          error: err instanceof Error ? err.message : 'Update failed',
        }));
      }
    },
    [allSymbols, applyPriceBatchStatus, updateStatus.running, watchlist]
  );

  const handleRefreshAllQuotes = useCallback(async () => {
    if (quoteRefreshing) return;
    const syms = Array.from(new Set(allSymbols.map((s) => s.symbol)));
    setOpenMenu(null);
    setQuoteRefreshing(true);
    try {
      const res = await refreshMarketQuotes(syms, 'NIFTY 500');
      if (Object.keys(res.quotesBySymbol).length > 0) {
        setMarketQuotes((prev) => ({ ...prev, ...res.quotesBySymbol }));
      }
      setUpdateStatus((prev) => ({
        ...prev,
        lastUpdated: res.updatedAt ?? prev.lastUpdated,
        error: null,
      }));
    } catch (err) {
      setUpdateStatus((prev) => ({
        ...prev,
        error: err instanceof Error ? err.message : 'Quote refresh failed',
      }));
    } finally {
      setQuoteRefreshing(false);
    }
  }, [allSymbols, quoteRefreshing]);

  const handleCancelUpdate = useCallback(async () => {
    setOpenMenu(null);
    try {
      const res = await cancelMarketUpdate();
      applyPriceBatchStatus(res.priceStatus);
      setNewsStatus(res.newsStatus);
    } catch (err) {
      setUpdateStatus((prev) => ({
        ...prev,
        error: err instanceof Error ? err.message : 'Failed to cancel update',
      }));
    }
  }, [applyPriceBatchStatus]);

  // Precompute display price and change once per symbol/import instead of per render
  const symbolQuotes = useMemo(() => {
    const map = new Map<string, { price: number; priceText: string; chgText: string; isUp: boolean }>();
    for (const item of allSymbols) {
      const custom = customBars[item.symbol];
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
      const q = marketQuotes[item.symbol];
      if (q) {
        map.set(item.symbol, {
          price: q.price,
          priceText: q.price.toFixed(2),
          chgText: `${q.changePct >= 0 ? '+' : ''}${q.changePct.toFixed(2)}%`,
          isUp: q.changePct >= 0,
        });
        continue;
      }
      const bars = marketBars[item.symbol];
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
  }, [allSymbols, customBars, marketBars, marketQuotes]);

  const hasPriceRange =
    parsePriceBound(priceRange.min) !== null || parsePriceBound(priceRange.max) !== null;
  const hasActivePriceFilter = hasPriceRange || priceSortOrder !== 'none';

  const resetPriceFilter = useCallback(() => {
    setPriceRange({ min: '', max: '' });
    setPriceSortOrder('none');
  }, []);

  const filteredSymbols = useMemo(() => {
    const q = search.trim().toLowerCase();
    const baseFiltered = allSymbols.filter((s) => {
      const inWatch = q.length > 0 || s.watchlists.includes(watchlist);
      const matchesQ = !q || s.symbol.toLowerCase().includes(q) || s.name.toLowerCase().includes(q);
      return inWatch && matchesQ;
    });
    return filterAndSortSymbols(
      baseFiltered,
      (sym) => symbolQuotes.get(sym)?.price,
      priceRange,
      priceSortOrder
    );
  }, [allSymbols, watchlist, search, symbolQuotes, priceRange, priceSortOrder]);

  const quadOverlayIndicators = useMemo(
    () => activeSheet.indicators.filter((i) => i.placement === 'overlay'),
    [activeSheet.indicators]
  );

  const skin = activeSheet.skin;
  const isLight = skin.preset === 'light' || skin.chartBackground.toLowerCase().startsWith('#f');
  const cssVars = {
    '--border-color': isLight ? '#E0E3EB' : '#2A2E39',
    '--btn-bg': skin.buttonsBackground,
    '--btn-fg': skin.buttonsForeground,
    '--modal-bg': skin.toolbarColor,
  } as React.CSSProperties;

  const handleApplySkin = (nextSkin: SkinSettings) => {
    if (nextSkin.applyToAllSheets) {
      setSheets((prev) => prev.map((s) => ({ ...s, skin: nextSkin })));
    } else {
      updateActiveSheet((s) => ({ ...s, skin: nextSkin }));
    }
  };

  const openSymbolInActiveSheet = useCallback(
    (symbol: string) => {
      updateActiveSheet((s) => (s.symbol === symbol ? s : { ...s, symbol }));
    },
    [updateActiveSheet]
  );

  const handleSelectWatchlistItem = useCallback(
    (symbol: string) => {
      openSymbolInActiveSheet(symbol);
      watchlistListRef.current?.focus({ preventScroll: true });
    },
    [openSymbolInActiveSheet]
  );

  const handleAddDrawing = useCallback(
    (d: DrawingObject) => {
      updateActiveSheet((s) => ({ ...s, drawings: [...s.drawings, d] }));
      setActiveTool('cursor');
    },
    [updateActiveSheet]
  );

  const handleSelectDrawing = useCallback((d: DrawingObject) => {
    setEditingDrawing(d);
  }, []);

  const activeWatchlistIndex = useMemo(
    () => filteredSymbols.findIndex((s) => s.symbol === activeSheet.symbol),
    [filteredSymbols, activeSheet.symbol]
  );

  const scrollSymbolIntoView = (symbol: string) => {
    document.getElementById(`mw-item-${symbol}`)?.scrollIntoView({ block: 'nearest' });
  };

  useEffect(() => {
    if (!showWatchlistPanel) return;
    scrollSymbolIntoView(activeSheet.symbol);
  }, [activeSheet.symbol, showWatchlistPanel, filteredSymbols]);

  const selectWatchlistIndex = (index: number) => {
    if (filteredSymbols.length === 0) return;
    const clamped = Math.max(0, Math.min(filteredSymbols.length - 1, index));
    const nextSymbol = filteredSymbols[clamped].symbol;
    openSymbolInActiveSheet(nextSymbol);
    scrollSymbolIntoView(nextSymbol);
  };

  const stepWatchlist = (delta: number) => {
    if (filteredSymbols.length === 0) return;
    if (activeWatchlistIndex === -1) {
      selectWatchlistIndex(delta >= 0 ? 0 : filteredSymbols.length - 1);
      return;
    }
    selectWatchlistIndex(activeWatchlistIndex + delta);
  };

  const getWatchlistPageStep = () => {
    const listEl = watchlistListRef.current;
    if (!listEl) return 8;
    const firstItem = listEl.querySelector('.ks-list-item') as HTMLElement | null;
    const itemHeight = firstItem?.offsetHeight || 36;
    return Math.max(1, Math.floor(listEl.clientHeight / itemHeight) - 1);
  };

  const findTypeAheadIndex = (prefix: string, startIndex: number) => {
    const n = filteredSymbols.length;
    for (let offset = 0; offset < n; offset++) {
      const idx = (startIndex + offset) % n;
      if (filteredSymbols[idx].symbol.toLowerCase().startsWith(prefix)) {
        return idx;
      }
    }
    return -1;
  };

  const handleWatchlistKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (filteredSymbols.length === 0) {
      if (e.key === 'Escape' && search) {
        e.preventDefault();
        setSearch('');
      }
      return;
    }

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        stepWatchlist(1);
        return;
      case 'ArrowUp':
        e.preventDefault();
        stepWatchlist(-1);
        return;
      case 'Home':
        e.preventDefault();
        selectWatchlistIndex(0);
        return;
      case 'End':
        e.preventDefault();
        selectWatchlistIndex(filteredSymbols.length - 1);
        return;
      case 'PageDown':
        e.preventDefault();
        stepWatchlist(getWatchlistPageStep());
        return;
      case 'PageUp':
        e.preventDefault();
        stepWatchlist(-getWatchlistPageStep());
        return;
      case 'Enter':
      case ' ':
        e.preventDefault();
        selectWatchlistIndex(activeWatchlistIndex >= 0 ? activeWatchlistIndex : 0);
        return;
      case 'Escape':
        e.preventDefault();
        if (search) {
          setSearch('');
        } else {
          e.currentTarget.blur();
        }
        return;
      default:
        break;
    }

    if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return;

    if (e.key === '/') {
      e.preventDefault();
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
      return;
    }

    if (/^[a-z0-9]$/i.test(e.key)) {
      e.preventDefault();
      const ch = e.key.toLowerCase();
      if (typeAheadRef.current.timer !== null) {
        window.clearTimeout(typeAheadRef.current.timer);
      }
      const nextBuffer = typeAheadRef.current.buffer + ch;
      typeAheadRef.current.buffer = nextBuffer;
      typeAheadRef.current.timer = window.setTimeout(() => {
        typeAheadRef.current.buffer = '';
        typeAheadRef.current.timer = null;
      }, 700);

      let matchIdx =
        nextBuffer.length === 1
          ? findTypeAheadIndex(nextBuffer, activeWatchlistIndex >= 0 ? activeWatchlistIndex + 1 : 0)
          : findTypeAheadIndex(nextBuffer, 0);

      if (matchIdx === -1 && nextBuffer.length > 1) {
        typeAheadRef.current.buffer = ch;
        matchIdx = findTypeAheadIndex(ch, activeWatchlistIndex >= 0 ? activeWatchlistIndex + 1 : 0);
      }

      if (matchIdx !== -1) {
        selectWatchlistIndex(matchIdx);
      }
    }
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!showWatchlistPanel) setShowWatchlistPanel(true);
      if (filteredSymbols.length > 0) {
        if (activeWatchlistIndex === -1) selectWatchlistIndex(0);
        else stepWatchlist(1);
        requestAnimationFrame(() => watchlistListRef.current?.focus());
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!showWatchlistPanel) setShowWatchlistPanel(true);
      if (filteredSymbols.length > 0) {
        if (activeWatchlistIndex === -1) selectWatchlistIndex(filteredSymbols.length - 1);
        else stepWatchlist(-1);
        requestAnimationFrame(() => watchlistListRef.current?.focus());
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filteredSymbols.length > 0) {
        if (!showWatchlistPanel) setShowWatchlistPanel(true);
        selectWatchlistIndex(activeWatchlistIndex >= 0 ? activeWatchlistIndex : 0);
        requestAnimationFrame(() => watchlistListRef.current?.focus());
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (search) {
        setSearch('');
      } else {
        e.currentTarget.blur();
      }
    }
  };

  const anyModalOpen =
    showSkinModal ||
    showChartSettings ||
    indicatorModal.open ||
    Boolean(editingDrawing) ||
    scannerModal.open ||
    showRiskCalc ||
    showAnalytics ||
    showDataImport;

  useEffect(() => {
    const onWindowKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && openMenu !== null) {
        e.preventDefault();
        setOpenMenu(null);
        return;
      }
      if (e.defaultPrevented || anyModalOpen || openMenu !== null) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.closest('input, textarea, select, [contenteditable="true"]') ||
          watchlistListRef.current?.contains(target))
      ) {
        return;
      }

      if (e.key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }

      if (!showWatchlistPanel) return;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        stepWatchlist(1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        stepWatchlist(-1);
      } else if (e.key === 'PageDown') {
        e.preventDefault();
        stepWatchlist(getWatchlistPageStep());
      } else if (e.key === 'PageUp') {
        e.preventDefault();
        stepWatchlist(-getWatchlistPageStep());
      }
    };

    window.addEventListener('keydown', onWindowKeyDown);
    return () => window.removeEventListener('keydown', onWindowKeyDown);
  });

  const zoomCandles = (delta: number) => {
    updateActiveSheet((s) => ({
      ...s,
      chartSettings: {
        ...s.chartSettings,
        maxCandles: Math.max(30, Math.min(260, s.chartSettings.maxCandles + delta)),
      },
    }));
  };

  return (
    <div
      className="ks-shell"
      style={{ ...cssVars, background: skin.toolbarColor, color: skin.buttonsForeground }}
      onClick={() => openMenu && setOpenMenu(null)}
    >
      {/* 1. Top Menu Bar (window1.baml dmenu) */}
      <nav className="ks-menubar" style={{ background: skin.toolbarColor }}>
        <span className="ks-brand-mini">GeniusStocks</span>

        <div className="ks-menu-group" onClick={(e) => e.stopPropagation()}>
          <button className={`ks-menu-item ${openMenu === 'datatype' ? 'active' : ''}`} onClick={() => setOpenMenu(openMenu === 'datatype' ? null : 'datatype')}>
            Data Type
          </button>
          {openMenu === 'datatype' && (
            <div className="ks-dropdown" style={{ background: skin.toolbarColor }}>
              <button
                className="ks-dropdown-item"
                onClick={() => {
                  updateActiveSheet((s) => ({
                    ...s,
                    chartSettings: {
                      ...s.chartSettings,
                      dataType: 'Intraday',
                      timeframe: isIntradayTimeframe(s.chartSettings.timeframe)
                        ? s.chartSettings.timeframe
                        : '15m',
                    },
                  }));
                  setOpenMenu(null);
                }}
              >
                Lower TimeFrame {activeSheet.chartSettings.dataType === 'Intraday' ? '✓' : ''}
              </button>
              <button
                className="ks-dropdown-item"
                onClick={() => {
                  updateActiveSheet((s) => ({
                    ...s,
                    chartSettings: {
                      ...s.chartSettings,
                      dataType: 'EOD',
                      timeframe: isIntradayTimeframe(s.chartSettings.timeframe)
                        ? 'D'
                        : s.chartSettings.timeframe,
                    },
                  }));
                  setOpenMenu(null);
                }}
              >
                End of Day {activeSheet.chartSettings.dataType === 'EOD' ? '✓' : ''}
              </button>
            </div>
          )}
        </div>

        <div className="ks-menu-group ks-update-group" onClick={(e) => e.stopPropagation()}>
          <button
            className={`ks-menu-item ${updateStatus.running || quoteRefreshing ? 'active' : ''}`}
            disabled={updateStatus.running}
            title="Fetch latest stock prices (10/min) and background news (10/min) batch by batch for all symbols"
            onClick={() => handleUpdateData('all')}
          >
            {quoteRefreshing
              ? 'Refreshing Quotes...'
              : updateStatus.running
                ? priceStatus?.totalBatches
                  ? `Updating ${updateStatus.done}/${updateStatus.total} (B${priceStatus.currentBatch}/${priceStatus.totalBatches})`
                  : `Updating ${updateStatus.done}/${updateStatus.total}...`
                : 'Update Data'}
          </button>
          <button
            className={`ks-menu-item ks-menu-caret ${openMenu === 'updatedata' ? 'active' : ''}`}
            aria-label="Update Data options"
            onClick={() => setOpenMenu(openMenu === 'updatedata' ? null : 'updatedata')}
          >
            ▾
          </button>
          {openMenu === 'updatedata' && (
            <div className="ks-dropdown" style={{ background: skin.toolbarColor }}>
              <button className="ks-dropdown-item" onClick={handleRefreshAllQuotes} disabled={quoteRefreshing}>
                {quoteRefreshing ? 'Refreshing Quotes...' : 'Refresh All Quotes Now (Fast)'}
              </button>
              <button className="ks-dropdown-item" onClick={() => handleUpdateData('watchlist')} disabled={updateStatus.running}>
                Update Watchlist: {watchlist} (10/min)
              </button>
              <button className="ks-dropdown-item" onClick={() => handleUpdateData('missing')} disabled={updateStatus.running}>
                Update Missing Symbols Only (10/min)
              </button>
              <button className="ks-dropdown-item" onClick={() => handleUpdateData('all')} disabled={updateStatus.running}>
                Update All Stock Prices &amp; News (10/min)
              </button>
              {(updateStatus.running || newsStatus?.running) && (
                <button className="ks-dropdown-item" onClick={handleCancelUpdate}>
                  Cancel Running Update
                </button>
              )}
              <button className="ks-dropdown-item" onClick={() => { setOpenMenu(null); setShowDataImport(true); }}>EOD Data Update / Import CSV</button>
              <button className="ks-dropdown-item" onClick={() => { setOpenMenu(null); setShowAnalytics(true); }}>Gann Pivots &amp; Range Analysis</button>
              <button className="ks-dropdown-item" onClick={() => { setOpenMenu(null); setShowWatchlistPanel(true); }}>Refresh WatchLists</button>
            </div>
          )}
        </div>

        <div className="ks-menu-group" onClick={(e) => e.stopPropagation()}>
          <button className={`ks-menu-item ${openMenu === 'pattern' ? 'active' : ''}`} onClick={() => setOpenMenu(openMenu === 'pattern' ? null : 'pattern')}>
            Scan Chart Pattern
          </button>
          {openMenu === 'pattern' && (
            <div className="ks-dropdown" style={{ background: skin.toolbarColor }}>
              {CHART_PATTERN_SCANS.map((sc) => (
                <button key={sc} className="ks-dropdown-item" onClick={() => { setOpenMenu(null); setScannerModal({ open: true, mode: 'pattern', scan: sc }); }}>
                  {sc}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="ks-menu-group" onClick={(e) => e.stopPropagation()}>
          <button className={`ks-menu-item ${openMenu === 'analysis' ? 'active' : ''}`} onClick={() => setOpenMenu(openMenu === 'analysis' ? null : 'analysis')}>
            Analysis Search
          </button>
          {openMenu === 'analysis' && (
            <div className="ks-dropdown" style={{ background: skin.toolbarColor }}>
              {ANALYSIS_SEARCH_SCANS.map((sc) => (
                <button key={sc} className="ks-dropdown-item" onClick={() => { setOpenMenu(null); setScannerModal({ open: true, mode: 'analysis', scan: sc }); }}>
                  {sc}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="ks-menu-group" onClick={(e) => e.stopPropagation()}>
          <button className={`ks-menu-item ${openMenu === 'ma' ? 'active' : ''}`} onClick={() => setOpenMenu(openMenu === 'ma' ? null : 'ma')}>
            MA Analysis
          </button>
          {openMenu === 'ma' && (
            <div className="ks-dropdown" style={{ background: skin.toolbarColor }}>
              {MA_ANALYSIS_ITEMS.map((m) => (
                <button key={m} className="ks-dropdown-item" onClick={() => { setOpenMenu(null); setScannerModal({ open: true, mode: 'analysis', scan: 'MA Analysis' }); }}>
                  {m}
                </button>
              ))}
            </div>
          )}
        </div>

        <button className="ks-menu-item" onClick={() => setScannerModal({ open: true, mode: 'custom' })}>
          Custom Query
        </button>

        <button
          className={`ks-menu-item ${mainView === 'news' ? 'active' : ''}`}
          title="View stock details, financials, announcements, and news for the selected symbol"
          onClick={() => {
            setOpenMenu(null);
            setMainView((v) => (v === 'news' ? 'main' : 'news'));
          }}
        >
          News
        </button>

        <div className="ks-menu-group" onClick={(e) => e.stopPropagation()}>
          <button className={`ks-menu-item ${openMenu === 'settings' ? 'active' : ''}`} onClick={() => setOpenMenu(openMenu === 'settings' ? null : 'settings')}>
            Settings
          </button>
          {openMenu === 'settings' && (
            <div className="ks-dropdown" style={{ background: skin.toolbarColor }}>
              <button className="ks-dropdown-item" onClick={() => { setOpenMenu(null); setShowChartSettings(true); }}>Set Max Number of Candles</button>
              <button className="ks-dropdown-item" onClick={() => { setOpenMenu(null); setShowSkinModal(true); }}>Change Skin (Theme &amp; Colors)</button>
              <button className="ks-dropdown-item" onClick={() => {
                updateActiveSheet((s) => ({ ...s, chartSettings: { ...s.chartSettings, showCrosshair: !s.chartSettings.showCrosshair } }));
                setOpenMenu(null);
              }}>
                Cross Hair: {activeSheet.chartSettings.showCrosshair ? 'ON' : 'OFF'}
              </button>
              <button className="ks-dropdown-item" onClick={() => {
                handleApplySkin(isLight ? { ...DARK_SKIN, applyToAllSheets: true } : { ...LIGHT_SKIN, applyToAllSheets: true });
                setOpenMenu(null);
              }}>
                Switch Theme ({isLight ? 'Dark' : 'Light'})
              </button>
            </div>
          )}
        </div>

        {(updateStatus.running ||
          updateStatus.lastUpdated ||
          updateStatus.error ||
          newsStatus?.running ||
          newsStatus?.updatedAt) && (
          <span
            className={`ks-update-status ${updateStatus.error ? 'error' : ''}`}
            title={[
              updateStatus.error,
              priceStatus?.running
                ? `Prices batch ${priceStatus.currentBatch}/${priceStatus.totalBatches} (${priceStatus.done}/${priceStatus.total} symbols, 10/min)`
                : updateStatus.lastUpdated
                  ? `Prices updated: ${updateStatus.lastUpdated}`
                  : null,
              newsStatus?.running
                ? `News batch ${newsStatus.currentBatch}/${newsStatus.totalBatches} (${newsStatus.done}/${newsStatus.total} symbols, 10/min)`
                : newsStatus?.updatedAt
                  ? `News updated: ${newsStatus.updatedAt}`
                  : null,
              `Quotes: ${Object.keys(marketQuotes).length}/${allSymbols.length} · EOD Bars: ${Object.keys(marketBars).length}/${allSymbols.length}`,
            ]
              .filter(Boolean)
              .join(' | ')}
          >
            {updateStatus.running
              ? [
                  `Prices: ${updateStatus.done}/${updateStatus.total} (B${priceStatus?.currentBatch ?? 1}/${priceStatus?.totalBatches ?? 1}, 10/min)`,
                  newsStatus?.running ? `News: ${newsStatus.done}/${newsStatus.total}` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')
              : updateStatus.error
                ? `${updateStatus.error}${newsStatus?.running ? ` · News ${newsStatus.done}/${newsStatus.total}` : ''}`
                : [
                    updateStatus.lastUpdated
                      ? `Prices: ${new Date(updateStatus.lastUpdated).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`
                      : null,
                    newsStatus?.running
                      ? `News: ${newsStatus.done}/${newsStatus.total}`
                      : newsStatus?.updatedAt
                        ? `News: ${new Date(newsStatus.updatedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`
                        : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
          </span>
        )}

        <MarketClock />
      </nav>

      {/* 2. Top Toolbar (window1.baml toptray + topbar2) */}
      <header className="ks-topbar" style={{ background: skin.toolbarColor }}>
        <div className="ks-search-inline">
          <SearchIcon />
          <input
            ref={searchInputRef}
            type="text"
            placeholder="Symbol"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={handleSearchKeyDown}
          />
        </div>
        <div className="ks-sep" />
        <div className="ks-tf-group" role="group" aria-label="Timeframe">
          {TIMEFRAMES.map((tf) => (
            <button
              key={tf.value}
              className={`ks-tf-btn ${activeSheet.chartSettings.timeframe === tf.value ? 'active' : ''}`}
              title={tf.title}
              aria-pressed={activeSheet.chartSettings.timeframe === tf.value}
              onClick={() =>
                updateActiveSheet((s) => ({
                  ...s,
                  chartSettings: {
                    ...s.chartSettings,
                    timeframe: tf.value,
                    dataType: isIntradayTimeframe(tf.value) ? 'Intraday' : 'EOD',
                  },
                }))
              }
            >
              {tf.label}
            </button>
          ))}
        </div>
        <div className="ks-sep" />
        <button
          className={`ks-btn ${activeSheet.chartSettings.chartStyle === 'candles' ? 'active' : ''}`}
          onClick={() => updateActiveSheet((s) => ({ ...s, chartSettings: { ...s.chartSettings, chartStyle: 'candles' } }))}
        >
          <CandlesIcon /> Candles
        </button>
        <button
          className={`ks-btn ${activeSheet.chartSettings.chartStyle === 'ohlc' ? 'active' : ''}`}
          onClick={() => updateActiveSheet((s) => ({ ...s, chartSettings: { ...s.chartSettings, chartStyle: 'ohlc' } }))}
        >
          Bar
        </button>
        <button
          className={`ks-btn ${activeSheet.chartSettings.chartStyle === 'line' ? 'active' : ''}`}
          onClick={() => updateActiveSheet((s) => ({ ...s, chartSettings: { ...s.chartSettings, chartStyle: 'line' } }))}
        >
          Line
        </button>
        <button className="ks-btn" onClick={() => setShowSkinModal(true)} title="Change Background and Candle Color">
          <PaletteIcon /> Skin
        </button>
        <div className="ks-sep" />
        <button className="ks-btn" onClick={() => setIndicatorModal({ open: true, editing: null })}>
          <PlusIcon /> Indicators
        </button>
        <button
          className={`ks-btn ${showWatchlistPanel ? 'active' : ''}`}
          onClick={() => setShowWatchlistPanel((v) => !v)}
        >
          Market Watch
        </button>
        <button className="ks-btn" onClick={() => setShowChartSettings(true)}>
          Max Candles ({activeSheet.chartSettings.maxCandles})
        </button>
        <div className="ks-spacer" />
        <button
          className={`ks-btn ${mainView === 'news' ? 'active' : ''}`}
          title="View stock details and news for the selected symbol"
          onClick={() => setMainView((v) => (v === 'news' ? 'main' : 'news'))}
        >
          News ({activeSheet.symbol})
        </button>
        <button className="ks-btn" onClick={() => setShowAnalytics(true)}>
          Gann Pivots
        </button>
      </header>

      {/* 3. Middle Workspace */}
      <div className="ks-workspace">
        {/* Left Watchlist Panel (stock list only) */}
        {showWatchlistPanel && (
          <aside className="ks-left-panel" style={{ background: skin.toolbarColor }}>
            <div className="ks-panel-section watchlist">
              <div className="ks-section-header">
                <span>Market Watch</span>
                <div className="ks-section-header-actions">
                  <span className="ks-sym-sub">{filteredSymbols.length}</span>
                  <button
                    type="button"
                    className={`ks-icon-btn ks-filter-btn ${showPriceFilter ? 'open' : ''} ${hasActivePriceFilter ? 'active' : ''}`}
                    aria-label="Filter stocks by price range and order"
                    aria-expanded={showPriceFilter}
                    title={
                      hasActivePriceFilter
                        ? `Price filter active${priceSortOrder === 'asc' ? ' (Asc)' : priceSortOrder === 'desc' ? ' (Desc)' : ''}`
                        : 'Filter by price range & sort Asc/Desc'
                    }
                    onClick={() => setShowPriceFilter((v) => !v)}
                  >
                    <FilterIcon size={13} />
                    {priceSortOrder === 'asc' && <ArrowUpIcon size={10} />}
                    {priceSortOrder === 'desc' && <ArrowDownIcon size={10} />}
                    {hasPriceRange && priceSortOrder === 'none' && <span className="ks-filter-dot" />}
                  </button>
                </div>
              </div>
              <select
                className="ks-select"
                value={watchlist}
                onChange={(e) => setWatchlist(e.target.value)}
              >
                {WATCHLIST_GROUPS.map((g) => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </select>
              {showPriceFilter && (
                <MarketWatchFilterPanel
                  range={priceRange}
                  sortOrder={priceSortOrder}
                  onRangeChange={setPriceRange}
                  onSortOrderChange={setPriceSortOrder}
                  onReset={resetPriceFilter}
                  onClose={() => setShowPriceFilter(false)}
                />
              )}
              <div
                ref={watchlistListRef}
                className="ks-list"
                tabIndex={0}
                role="listbox"
                aria-label="Market Watch symbols"
                aria-activedescendant={
                  activeWatchlistIndex >= 0
                    ? `mw-item-${filteredSymbols[activeWatchlistIndex].symbol}`
                    : undefined
                }
                title="Use Up/Down, Home/End, PageUp/PageDown, or type symbol to navigate"
                onKeyDown={handleWatchlistKeyDown}
              >
                {filteredSymbols.length === 0 ? (
                  <div className="ks-list-empty">
                    <div>No stocks match current filter.</div>
                    {(hasActivePriceFilter || search.trim() !== '') && (
                      <button
                        type="button"
                        className="ks-btn small"
                        onClick={() => {
                          resetPriceFilter();
                          setSearch('');
                        }}
                      >
                        Clear filters
                      </button>
                    )}
                  </div>
                ) : (
                  filteredSymbols.map((item) => {
                    const quote = symbolQuotes.get(item.symbol);
                    const isSelected = activeSheet.symbol === item.symbol;
                    return (
                      <MarketWatchRow
                        key={item.symbol}
                        symbol={item.symbol}
                        name={item.name}
                        priceText={quote?.priceText ?? '0.00'}
                        chgText={quote?.chgText ?? '0.00%'}
                        chgColor={quote?.isUp ? skin.upCandle : skin.downCandle}
                        isSelected={isSelected}
                        onSelect={handleSelectWatchlistItem}
                      />
                    );
                  })
                )}
              </div>
            </div>
          </aside>
        )}

        {/* Center Chart & News Area (tabControl1: Main | Multiple Charts | News) */}
        <main className="ks-center" style={{ background: skin.chartBackground }}>
          <div className="ks-view-tabs" style={{ background: skin.toolbarColor }}>
            <button className={`ks-view-tab ${mainView === 'main' ? 'active' : ''}`} onClick={() => setMainView('main')}>
              Main
            </button>
            <button className={`ks-view-tab ${mainView === 'multi' ? 'active' : ''}`} onClick={() => setMainView('multi')}>
              Multiple Charts
            </button>
            <button className={`ks-view-tab ${mainView === 'news' ? 'active' : ''}`} onClick={() => setMainView('news')}>
              News
            </button>
          </div>

          {mainView === 'main' ? (
            <ChartCanvas
              symbol={activeSheet.symbol}
              bars={activeBars}
              dataSource={activeChartData.source}
              isLoading={activeChartData.isLoading}
              skin={skin}
              settings={activeSheet.chartSettings}
              indicators={activeSheet.indicators}
              drawings={activeSheet.drawings}
              activeTool={activeTool}
              defaultDrawingProps={DEFAULT_DRAWING_PROPS}
              onAddDrawing={handleAddDrawing}
              onSelectDrawing={handleSelectDrawing}
            />
          ) : mainView === 'multi' ? (
            <div className="ks-quad-grid">
              {quadSymbols.map((qSym, idx) => {
                const qData = resolveChartData(qSym, activeTimeframe);
                return (
                  <div key={idx} className="ks-quad-cell" style={{ background: skin.chartBackground }}>
                    <div className="ks-quad-bar" style={{ background: skin.toolbarColor }}>
                      <select
                        className="ks-select"
                        style={{ margin: 0 }}
                        value={qSym}
                        onChange={(e) => {
                          const next = [...quadSymbols];
                          next[idx] = e.target.value;
                          setQuadSymbols(next);
                        }}
                      >
                        {SYMBOLS.map((s) => (
                          <option key={s.symbol} value={s.symbol}>{s.symbol}</option>
                        ))}
                      </select>
                    </div>
                    <ChartCanvas
                      symbol={qSym}
                      bars={qData.bars}
                      dataSource={qData.source}
                      isLoading={qData.isLoading}
                      skin={skin}
                      settings={activeSheet.chartSettings}
                      indicators={quadOverlayIndicators}
                      drawings={EMPTY_DRAWINGS}
                      activeTool="cursor"
                      defaultDrawingProps={DEFAULT_DRAWING_PROPS}
                      onAddDrawing={NOOP_DRAWING}
                      onSelectDrawing={NOOP_DRAWING}
                    />
                  </div>
                );
              })}
            </div>
          ) : (
            <StockNewsView
              symbol={activeSheet.symbol}
              symbolMeta={activeSymbolMeta}
              skin={skin}
              cacheVersion={newsCacheVersion}
            />
          )}
        </main>

        {/* Right Vertical Rail: Drawing Tools & Zoom (window1.baml righttray) */}
        {mainView !== 'news' && (
          <aside className="ks-draw-rail" style={{ background: skin.toolbarColor }}>
            {RIGHT_DRAW_TOOLS.map((t) => (
              <button
                key={t.id}
                className={`ks-rail-btn ${activeTool === t.id ? 'active' : ''}`}
                title={t.label}
                onClick={() => setActiveTool(t.id)}
              >
                {t.short}
              </button>
            ))}
            <div className="ks-spacer" />
            <button className="ks-rail-btn" title="Zoom In" onClick={() => zoomCandles(-20)}>+</button>
            <button className="ks-rail-btn" title="Zoom Out" onClick={() => zoomCandles(20)}>−</button>
            <button
              className="ks-rail-btn"
              title="Clear Drawings"
              onClick={() => updateActiveSheet((s) => ({ ...s, drawings: [] }))}
            >
              <TrashIcon />
            </button>
          </aside>
        )}
      </div>

      {/* 4. Bottom Sheet Tabs Bar (window1.baml bottray) */}
      <footer className="ks-bottray" style={{ background: skin.toolbarColor }}>
        <div className="ks-sheet-scroll">
          {sheets.map((sh) => (
            <button
              key={sh.id}
              className={`ks-sheet-tab ${sh.id === activeSheet.id ? 'active' : ''}`}
              onClick={() => setActiveSheetId(sh.id)}
            >
              {sh.title} ({sh.symbol})
            </button>
          ))}
        </div>
        <button className="ks-btn small" onClick={() => setShowRiskCalc(true)}>
          Risk Calculator
        </button>
      </footer>

      {/* Modals */}
      {showSkinModal && <ChangeSkinModal skin={skin} onApply={handleApplySkin} onClose={() => setShowSkinModal(false)} />}
      {showChartSettings && (
        <ChartSettingsModal
          settings={activeSheet.chartSettings}
          onApply={(next) => updateActiveSheet((s) => ({ ...s, chartSettings: next }))}
          onClose={() => setShowChartSettings(false)}
        />
      )}
      {indicatorModal.open && (
        <IndicatorModal
          key={indicatorModal.editing?.id ?? 'new'}
          editing={indicatorModal.editing}
          activeIndicators={activeSheet.indicators}
          onEdit={(ind) => setIndicatorModal({ open: true, editing: ind })}
          onDelete={(id) =>
            updateActiveSheet((s) => ({
              ...s,
              indicators: s.indicators.filter((x) => x.id !== id),
            }))
          }
          onSave={(ind) =>
            updateActiveSheet((s) => {
              const exists = s.indicators.some((x) => x.id === ind.id);
              return {
                ...s,
                indicators: exists ? s.indicators.map((x) => (x.id === ind.id ? ind : x)) : [...s.indicators, ind],
              };
            })
          }
          onClose={() => setIndicatorModal({ open: false, editing: null })}
        />
      )}
      {editingDrawing && (
        <DrawingPropsModal
          drawing={editingDrawing}
          onSave={(upd) => updateActiveSheet((s) => ({ ...s, drawings: s.drawings.map((d) => (d.id === upd.id ? upd : d)) }))}
          onDelete={(id) => updateActiveSheet((s) => ({ ...s, drawings: s.drawings.filter((d) => d.id !== id) }))}
          onClose={() => setEditingDrawing(null)}
        />
      )}
      {scannerModal.open && (
        <ScannerModal
          initialMode={scannerModal.mode}
          initialScan={scannerModal.scan}
          barsBySymbol={mergedBarsBySymbol}
          onOpenSymbol={openSymbolInActiveSheet}
          onClose={() => setScannerModal({ ...scannerModal, open: false })}
        />
      )}
      {showRiskCalc && (
        <RiskCalculatorModal defaultEntry={activeBars[activeBars.length - 1]?.close ?? 100} onClose={() => setShowRiskCalc(false)} />
      )}
      {showAnalytics && <AnalyticsModal symbol={activeSheet.symbol} bars={activeBars} onClose={() => setShowAnalytics(false)} />}
      {showDataImport && (
        <DataImportModal
          onImportBars={(sym, bars) => {
            setCustomBars((prev) => ({ ...prev, [sym]: bars }));
            openSymbolInActiveSheet(sym);
          }}
          onClose={() => setShowDataImport(false)}
        />
      )}
    </div>
  );
};

export default App;
