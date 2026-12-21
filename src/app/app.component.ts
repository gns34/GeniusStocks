import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { Title } from '@angular/platform-browser';
import {
  CandleBar,
  ChartSettings,
  DrawingObject,
  DrawingToolType,
  IndicatorConfig,
} from '../types';
import { SYMBOLS, WATCHLIST_GROUPS } from '../data/sampleData';
import { isIntradayTimeframe } from '../utils/timeframes';
import { formatIndicatorTitle, normalizeIndicatorConfig } from '../utils/indicators';
import { ANALYSIS_SEARCH_SCANS, CHART_PATTERN_SCANS } from '../utils/scanners';
import {
  DARK_SKIN,
  DEFAULT_DRAWING_PROPS,
  LIGHT_SKIN,
  MA_ANALYSIS_ITEMS,
  RIGHT_DRAW_TOOLS,
  THEME_PRESETS,
  TIMEFRAMES,
  ThemePreset,
  isLightSkin,
} from './constants/chart-defaults';
import { MarketStoreService } from './services/market-store.service';
import { IconComponent } from './components/icon/icon.component';
import { MarketClockComponent } from './components/market-clock/market-clock.component';
import { MarketWatchFilterComponent } from './components/market-watch-filter/market-watch-filter.component';
import { MiniNotepadComponent } from './components/mini-notepad/mini-notepad.component';
import {
  PriceRangeFilter,
  PriceSortOrder,
  filterAndSortSymbols,
  parsePriceBound,
} from './components/market-watch-filter/market-watch-filter.utils';
import { ChartCanvasComponent } from './components/chart-canvas/chart-canvas.component';
import { StockNewsViewComponent } from './components/stock-news-view/stock-news-view.component';
import { AiPredictionViewComponent } from './components/ai-prediction-view/ai-prediction-view.component';
import { ChangeSkinModalComponent } from './components/modals/change-skin-modal.component';
import { ChartSettingsModalComponent } from './components/modals/chart-settings-modal.component';
import { IndicatorModalComponent } from './components/modals/indicator-modal.component';
import { DrawingPropsModalComponent } from './components/modals/drawing-props-modal.component';
import { ScannerModalComponent } from './components/modals/scanner-modal.component';
import { RiskCalculatorModalComponent } from './components/modals/risk-calculator-modal.component';
import { AnalyticsModalComponent } from './components/modals/analytics-modal.component';
import { DataImportModalComponent } from './components/modals/data-import-modal.component';

type OpenMenuKind =
  | 'datatype'
  | 'updatedata'
  | 'pattern'
  | 'analysis'
  | 'ma'
  | 'custom'
  | 'settings'
  | null;

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    IconComponent,
    MarketClockComponent,
    MarketWatchFilterComponent,
    MiniNotepadComponent,
    ChartCanvasComponent,
    StockNewsViewComponent,
    AiPredictionViewComponent,
    ChangeSkinModalComponent,
    ChartSettingsModalComponent,
    IndicatorModalComponent,
    DrawingPropsModalComponent,
    ScannerModalComponent,
    RiskCalculatorModalComponent,
    AnalyticsModalComponent,
    DataImportModalComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './app.component.html',
})
export class AppComponent {
  readonly store = inject(MarketStoreService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly titleService = inject(Title);

  readonly watchlistGroups = WATCHLIST_GROUPS;
  readonly baseSymbols = SYMBOLS;
  readonly timeframes = TIMEFRAMES;
  readonly rightDrawTools = RIGHT_DRAW_TOOLS;
  readonly chartPatternScans = CHART_PATTERN_SCANS;
  readonly analysisSearchScans = ANALYSIS_SEARCH_SCANS;
  readonly maAnalysisItems = MA_ANALYSIS_ITEMS;
  readonly themePresets = THEME_PRESETS;
  readonly defaultDrawingProps = DEFAULT_DRAWING_PROPS;
  readonly emptyDrawings: DrawingObject[] = [];

  readonly search = signal<string>('');
  readonly showWatchlistPanel = signal<boolean>(true);
  readonly showNotepad = signal<boolean>(false);
  readonly showPriceFilter = signal<boolean>(false);
  readonly priceRange = signal<PriceRangeFilter>({ min: '', max: '' });
  readonly priceSortOrder = signal<PriceSortOrder>('none');
  readonly activeTool = signal<DrawingToolType>('cursor');
  readonly openMenu = signal<OpenMenuKind>(null);

  readonly showSkinModal = signal<boolean>(false);
  readonly showChartSettings = signal<boolean>(false);
  readonly indicatorModal = signal<{ open: boolean; editing: IndicatorConfig | null }>({
    open: false,
    editing: null,
  });
  readonly editingDrawing = signal<DrawingObject | null>(null);
  readonly scannerModal = signal<{
    open: boolean;
    mode: 'pattern' | 'analysis' | 'custom';
    scan?: string;
  }>({ open: false, mode: 'pattern' });
  readonly showRiskCalc = signal<boolean>(false);
  readonly showAnalytics = signal<boolean>(false);
  readonly showDataImport = signal<boolean>(false);

  private readonly watchlistListEl = viewChild<ElementRef<HTMLDivElement>>('watchlistListEl');
  private readonly searchInputEl = viewChild<ElementRef<HTMLInputElement>>('searchInputEl');
  private readonly primaryChart = viewChild<ChartCanvasComponent>('primaryChart');
  private readonly typeAhead = { buffer: '', timer: null as number | null };

  readonly activeSheet = this.store.activeSheet;
  readonly skin = computed(() => this.activeSheet().skin);
  readonly isLight = computed(() => isLightSkin(this.skin()));
  readonly activeTimeframe = computed(() => this.activeSheet().chartSettings.timeframe);
  readonly activeChartData = computed(() =>
    this.store.resolveChartData(this.activeSheet().symbol, this.activeTimeframe())
  );
  readonly activeBars = computed(() => this.activeChartData().bars);
  readonly defaultRiskEntry = computed(() => {
    const bars = this.activeBars();
    return bars[bars.length - 1]?.close ?? 100;
  });

  readonly quadOverlayIndicators = computed(() =>
    this.activeSheet().indicators.filter((i) => i.placement === 'overlay')
  );

  readonly hasPriceRange = computed(() => {
    const r = this.priceRange();
    return parsePriceBound(r.min) !== null || parsePriceBound(r.max) !== null;
  });
  readonly hasActivePriceFilter = computed(
    () => this.hasPriceRange() || this.priceSortOrder() !== 'none'
  );

  readonly filteredSymbols = computed(() => {
    const q = this.search().trim().toLowerCase();
    const wl = this.store.watchlist();
    const quotes = this.store.symbolQuotes();
    const baseFiltered = this.store.allSymbols().filter((s) => {
      const inWatch = q.length > 0 || s.watchlists.includes(wl);
      const matchesQ =
        !q || s.symbol.toLowerCase().includes(q) || s.name.toLowerCase().includes(q);
      return inWatch && matchesQ;
    });
    return filterAndSortSymbols(
      baseFiltered,
      (sym) => quotes.get(sym)?.price,
      this.priceRange(),
      this.priceSortOrder()
    );
  });

  readonly activeWatchlistIndex = computed(() => {
    const sym = this.activeSheet().symbol;
    return this.filteredSymbols().findIndex((s) => s.symbol === sym);
  });

  readonly activeWatchlistDescendant = computed(() => {
    const idx = this.activeWatchlistIndex();
    const list = this.filteredSymbols();
    return idx >= 0 && list[idx] ? `mw-item-${list[idx].symbol}` : null;
  });

  readonly anyModalOpen = computed(
    () =>
      this.showSkinModal() ||
      this.showChartSettings() ||
      this.indicatorModal().open ||
      Boolean(this.editingDrawing()) ||
      this.scannerModal().open ||
      this.showRiskCalc() ||
      this.showAnalytics() ||
      this.showDataImport()
  );

  readonly updateButtonLabel = computed(() => {
    if (this.store.quoteRefreshing()) return 'Refreshing Quotes...';
    const st = this.store.updateStatus();
    if (st.running) {
      const p = this.store.priceStatus();
      return p?.totalBatches
        ? `Updating ${st.done}/${st.total} (B${p.currentBatch}/${p.totalBatches})`
        : `Updating ${st.done}/${st.total}...`;
    }
    return 'Update Data';
  });

  readonly showUpdateStatusBadge = computed(() => {
    const st = this.store.updateStatus();
    const ns = this.store.newsStatus();
    return Boolean(st.running || st.lastUpdated || st.error || ns?.running || ns?.updatedAt);
  });

  readonly updateStatusTooltip = computed(() => {
    const st = this.store.updateStatus();
    const p = this.store.priceStatus();
    const n = this.store.newsStatus();
    const nightly = this.store.nightlyStatus();
    const totalSyms = this.store.allSymbols().length;
    const quotesCount = Object.keys(this.store.marketQuotes()).length;
    const barsCount = Object.keys(this.store.marketBars()).length;
    return [
      st.error,
      p?.running
        ? `Prices batch ${p.currentBatch}/${p.totalBatches} (${p.done}/${p.total} symbols, 10/min)`
        : st.lastUpdated
          ? `Prices updated: ${st.lastUpdated}`
          : null,
      n?.running
        ? `News batch ${n.currentBatch}/${n.totalBatches} (${n.done}/${n.total} symbols, 10/min)`
        : n?.updatedAt
          ? `News updated: ${n.updatedAt}`
          : null,
      nightly?.enabled
        ? `Auto-update: ${nightly.scheduleLabel}${nightly.lastCompletedAt ? ` (Last: ${nightly.lastCompletedAt})` : ''}`
        : null,
      `Quotes: ${quotesCount}/${totalSyms} · EOD Bars: ${barsCount}/${totalSyms}`,
    ]
      .filter(Boolean)
      .join(' | ');
  });

  readonly nightlyScheduleLabel = computed(() => {
    const nightly = this.store.nightlyStatus();
    if (!nightly) return 'Auto-Update: 03:00 AM IST daily';
    if (!nightly.enabled) return 'Auto-Update: Disabled';
    const nextText = nightly.nextRunAt
      ? new Date(nightly.nextRunAt).toLocaleString('en-IN', {
          timeZone: nightly.timezone || 'Asia/Kolkata',
          day: '2-digit',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
        })
      : null;
    const statusSuffix =
      nightly.lastOutcome === 'started'
        ? 'Running'
        : nightly.lastOutcome === 'completed' && nightly.lastCompletedAt
          ? `Last: ${new Date(nightly.lastCompletedAt).toLocaleTimeString('en-IN', {
              timeZone: nightly.timezone || 'Asia/Kolkata',
              hour: '2-digit',
              minute: '2-digit',
            })}`
          : nextText
            ? `Next: ${nextText}`
            : '';
    return `Auto-Update: ${nightly.scheduleLabel}${statusSuffix ? ` (${statusSuffix})` : ''}`;
  });

  readonly updateStatusBadgeText = computed(() => {
    const st = this.store.updateStatus();
    const p = this.store.priceStatus();
    const n = this.store.newsStatus();
    if (st.running) {
      return [
        `Prices: ${st.done}/${st.total} (B${p?.currentBatch ?? 1}/${p?.totalBatches ?? 1}, 10/min)`,
        n?.running ? `News: ${n.done}/${n.total}` : null,
      ]
        .filter(Boolean)
        .join(' · ');
    }
    if (st.error) {
      return `${st.error}${n?.running ? ` · News ${n.done}/${n.total}` : ''}`;
    }
    return [
      st.lastUpdated
        ? `Prices: ${new Date(st.lastUpdated).toLocaleTimeString('en-IN', {
            hour: '2-digit',
            minute: '2-digit',
          })}`
        : null,
      n?.running
        ? `News: ${n.done}/${n.total}`
        : n?.updatedAt
          ? `News: ${new Date(n.updatedAt).toLocaleTimeString('en-IN', {
              hour: '2-digit',
              minute: '2-digit',
            })}`
          : null,
    ]
      .filter(Boolean)
      .join(' · ');
  });

  readonly priceFilterButtonTitle = computed(() => {
    if (!this.hasActivePriceFilter()) return 'Filter by price range & sort Asc/Desc';
    const order = this.priceSortOrder();
    return `Price filter active${order === 'asc' ? ' (Asc)' : order === 'desc' ? ' (Desc)' : ''}`;
  });

  constructor() {
    effect(() => {
      const view = this.store.mainView();
      const sym = this.activeSheet().symbol;
      const quote = this.store.symbolQuotes().get(sym);
      const tf = this.activeTimeframe();
      let nextTitle = 'GeniusStocks — Live Market Charts';

      if (view === 'multi') {
        nextTitle = 'Multi-Chart (4) · GeniusStocks';
      } else if (view === 'news') {
        nextTitle = `${sym} News · GeniusStocks`;
      } else if (view === 'ai') {
        nextTitle = `${sym} AI Forecast · GeniusStocks`;
      } else if (quote) {
        const trend = quote.isUp ? '▲' : '▼';
        nextTitle = `${sym} (${tf}) ${quote.priceText} ${trend} ${quote.chgText} · GeniusStocks`;
      } else {
        nextTitle = `${sym} (${tf}) · GeniusStocks`;
      }

      this.titleService.setTitle(nextTitle);
    });

    effect(() => {
      if (!this.showWatchlistPanel()) return;
      const sym = this.activeSheet().symbol;
      this.filteredSymbols();
      queueMicrotask(() => this.scrollSymbolIntoView(sym));
    });

    const onWindowKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && this.openMenu() !== null) {
        e.preventDefault();
        this.openMenu.set(null);
        return;
      }
      if (e.defaultPrevented || this.anyModalOpen() || this.openMenu() !== null) return;
      if (e.ctrlKey || e.metaKey) return;

      const target = e.target as HTMLElement | null;
      const wlEl = this.watchlistListEl()?.nativeElement;
      if (target && target.closest('input, textarea, select, [contenteditable="true"]')) {
        return;
      }

      if (target && wlEl?.contains(target)) {
        if (
          this.store.mainView() === 'main' &&
          (e.key === 'ArrowLeft' ||
            e.key === 'ArrowRight' ||
            e.key === '+' ||
            e.key === '=' ||
            e.key === '-' ||
            e.key === '_' ||
            (e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')))
        ) {
          this.primaryChart()?.handleChartKey(e);
        }
        return;
      }

      if (e.altKey) {
        if (this.store.mainView() === 'main') {
          this.primaryChart()?.handleChartKey(e);
        }
        return;
      }

      if (e.key === '/') {
        e.preventDefault();
        const inp = this.searchInputEl()?.nativeElement;
        inp?.focus();
        inp?.select();
        return;
      }

      if (
        this.store.mainView() === 'main' &&
        !target?.closest('button') &&
        this.primaryChart()?.handleChartKey(e)
      ) {
        return;
      }

      if (!this.showWatchlistPanel()) return;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        this.stepWatchlist(1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        this.stepWatchlist(-1);
      } else if (e.key === 'PageDown') {
        e.preventDefault();
        this.stepWatchlist(this.getWatchlistPageStep());
      } else if (e.key === 'PageUp') {
        e.preventDefault();
        this.stepWatchlist(-this.getWatchlistPageStep());
      }
    };

    window.addEventListener('keydown', onWindowKeyDown);
    this.destroyRef.onDestroy(() => {
      window.removeEventListener('keydown', onWindowKeyDown);
      if (this.typeAhead.timer !== null) {
        window.clearTimeout(this.typeAhead.timer);
      }
    });
  }

  closeMenuIfOpen(): void {
    if (this.openMenu()) this.openMenu.set(null);
  }

  toggleMenu(kind: Exclude<OpenMenuKind, null>): void {
    this.openMenu.update((cur) => (cur === kind ? null : kind));
  }

  setDataType(dataType: 'Intraday' | 'EOD'): void {
    this.store.updateActiveSheet((s) => ({
      ...s,
      chartSettings: {
        ...s.chartSettings,
        dataType,
        timeframe:
          dataType === 'Intraday'
            ? isIntradayTimeframe(s.chartSettings.timeframe)
              ? s.chartSettings.timeframe
              : '15m'
            : isIntradayTimeframe(s.chartSettings.timeframe)
              ? 'D'
              : s.chartSettings.timeframe,
      },
    }));
    this.openMenu.set(null);
  }

  handleUpdateData(scope: 'all' | 'watchlist' | 'missing' = 'all'): void {
    this.openMenu.set(null);
    void this.store.updateData(scope);
  }

  handleRefreshAllQuotes(): void {
    this.openMenu.set(null);
    void this.store.refreshAllQuotes();
  }

  handleCancelUpdate(): void {
    this.openMenu.set(null);
    void this.store.cancelUpdate();
  }

  openDataImportFromMenu(): void {
    this.openMenu.set(null);
    this.showDataImport.set(true);
  }

  openAnalyticsFromMenu(): void {
    this.openMenu.set(null);
    this.showAnalytics.set(true);
  }

  refreshWatchlistsFromMenu(): void {
    this.openMenu.set(null);
    this.showWatchlistPanel.set(true);
  }

  openScanner(mode: 'pattern' | 'analysis' | 'custom', scan?: string): void {
    this.openMenu.set(null);
    this.scannerModal.set({ open: true, mode, scan });
  }

  toggleNewsView(): void {
    this.openMenu.set(null);
    this.store.mainView.update((v) => (v === 'news' ? 'main' : 'news'));
  }

  toggleAiView(): void {
    this.openMenu.set(null);
    this.store.mainView.update((v) => (v === 'ai' ? 'main' : 'ai'));
  }

  openChartSettingsFromMenu(): void {
    this.openMenu.set(null);
    this.showChartSettings.set(true);
  }

  openSkinModalFromMenu(): void {
    this.openMenu.set(null);
    this.showSkinModal.set(true);
  }

  toggleCrosshairFromMenu(): void {
    this.store.updateActiveSheet((s) => ({
      ...s,
      chartSettings: { ...s.chartSettings, showCrosshair: !s.chartSettings.showCrosshair },
    }));
    this.openMenu.set(null);
  }

  toggleThemeFromMenu(): void {
    this.store.applySkin(
      this.isLight()
        ? { ...DARK_SKIN, applyToAllSheets: true }
        : { ...LIGHT_SKIN, applyToAllSheets: true }
    );
    this.openMenu.set(null);
  }

  applyThemePreset(preset: ThemePreset): void {
    this.store.applySkin({
      ...preset.skin,
      applyToAllSheets: this.skin().applyToAllSheets,
    });
    this.openMenu.set(null);
  }

  onSearchInput(e: Event): void {
    this.search.set((e.target as HTMLInputElement).value);
  }

  setTimeframe(tf: ChartSettings['timeframe']): void {
    this.store.updateActiveSheet((s) => ({
      ...s,
      chartSettings: {
        ...s.chartSettings,
        timeframe: tf,
        dataType: isIntradayTimeframe(tf) ? 'Intraday' : 'EOD',
      },
    }));
  }

  setChartStyle(chartStyle: ChartSettings['chartStyle']): void {
    this.store.updateActiveSheet((s) => ({
      ...s,
      chartSettings: { ...s.chartSettings, chartStyle },
    }));
  }

  toggleWatchlistPanel(): void {
    this.showWatchlistPanel.update((v) => !v);
  }

  toggleNotepad(): void {
    this.showNotepad.update((v) => !v);
  }

  togglePriceFilter(): void {
    this.showPriceFilter.update((v) => !v);
  }

  onWatchlistChange(e: Event): void {
    this.store.watchlist.set((e.target as HTMLSelectElement).value);
  }

  resetPriceFilter(): void {
    this.priceRange.set({ min: '', max: '' });
    this.priceSortOrder.set('none');
  }

  clearAllWatchlistFilters(): void {
    this.resetPriceFilter();
    this.search.set('');
  }

  handleSelectWatchlistItem(symbol: string): void {
    this.store.openSymbolInActiveSheet(symbol);
    this.watchlistListEl()?.nativeElement.focus({ preventScroll: true });
  }

  onQuadSymbolChange(idx: number, e: Event): void {
    const val = (e.target as HTMLSelectElement).value;
    this.store.quadSymbols.update((arr) => {
      const next = [...arr];
      next[idx] = val;
      return next;
    });
  }

  handleAddDrawing(d: DrawingObject): void {
    this.store.updateActiveSheet((s) => ({ ...s, drawings: [...s.drawings, d] }));
    this.activeTool.set('cursor');
  }

  handleSelectDrawing(d: DrawingObject): void {
    this.editingDrawing.set(d);
  }

  zoomCandles(delta: number): void {
    this.store.updateActiveSheet((s) => ({
      ...s,
      chartSettings: {
        ...s.chartSettings,
        maxCandles: Math.max(30, Math.min(1300, s.chartSettings.maxCandles + delta)),
      },
    }));
  }

  clearDrawings(): void {
    this.store.updateActiveSheet((s) => ({ ...s, drawings: [] }));
  }

  updateChartSettings(next: ChartSettings): void {
    this.store.updateActiveSheet((s) => ({ ...s, chartSettings: next }));
  }

  openAddIndicatorModal(): void {
    this.indicatorModal.set({ open: true, editing: null });
  }

  openEditIndicatorModal(ind: IndicatorConfig): void {
    this.indicatorModal.set({ open: true, editing: ind });
  }

  deleteIndicator(id: string): void {
    this.store.updateActiveSheet((s) => ({
      ...s,
      indicators: s.indicators.filter((x) => x.id !== id),
    }));
  }

  toggleIndicator(id: string): void {
    this.store.updateActiveSheet((s) => ({
      ...s,
      indicators: s.indicators.map((x) => (x.id === id ? { ...x, enabled: !x.enabled } : x)),
    }));
  }

  saveIndicator(ind: IndicatorConfig): void {
    const normalized = normalizeIndicatorConfig(ind);
    this.store.updateActiveSheet((s) => {
      const exists = s.indicators.some((x) => x.id === normalized.id);
      return {
        ...s,
        indicators: exists
          ? s.indicators.map((x) => (x.id === normalized.id ? normalized : x))
          : [...s.indicators, normalized],
      };
    });
  }

  applyIndicatorStrategy(payload: { indicators: IndicatorConfig[]; replace: boolean }): void {
    const nextList = payload.indicators.map((ind) => normalizeIndicatorConfig(ind));
    this.store.updateActiveSheet((s) => {
      if (payload.replace) {
        return { ...s, indicators: nextList };
      }
      const existingTitles = new Set(s.indicators.map((x) => formatIndicatorTitle(x)));
      const merged = [...s.indicators];
      for (const ind of nextList) {
        if (!existingTitles.has(formatIndicatorTitle(ind))) {
          merged.push(ind);
        }
      }
      return { ...s, indicators: merged };
    });
  }

  closeIndicatorModal(): void {
    this.indicatorModal.set({ open: false, editing: null });
  }

  saveDrawing(upd: DrawingObject): void {
    this.store.updateActiveSheet((s) => ({
      ...s,
      drawings: s.drawings.map((d) => (d.id === upd.id ? upd : d)),
    }));
  }

  deleteDrawing(id: string): void {
    this.store.updateActiveSheet((s) => ({
      ...s,
      drawings: s.drawings.filter((d) => d.id !== id),
    }));
  }

  closeScannerModal(): void {
    this.scannerModal.update((m) => ({ ...m, open: false }));
  }

  onImportBars(payload: { symbol: string; bars: CandleBar[] }): void {
    this.store.importCustomBars(payload.symbol, payload.bars);
  }

  private scrollSymbolIntoView(symbol: string): void {
    document.getElementById(`mw-item-${symbol}`)?.scrollIntoView({ block: 'nearest' });
  }

  private selectWatchlistIndex(index: number): void {
    const list = this.filteredSymbols();
    if (list.length === 0) return;
    const clamped = Math.max(0, Math.min(list.length - 1, index));
    const nextSymbol = list[clamped].symbol;
    this.store.openSymbolInActiveSheet(nextSymbol);
    this.scrollSymbolIntoView(nextSymbol);
  }

  private stepWatchlist(delta: number): void {
    const list = this.filteredSymbols();
    if (list.length === 0) return;
    const activeIdx = this.activeWatchlistIndex();
    if (activeIdx === -1) {
      this.selectWatchlistIndex(delta >= 0 ? 0 : list.length - 1);
      return;
    }
    this.selectWatchlistIndex(activeIdx + delta);
  }

  private getWatchlistPageStep(): number {
    const listEl = this.watchlistListEl()?.nativeElement;
    if (!listEl) return 8;
    const firstItem = listEl.querySelector('.ks-list-item') as HTMLElement | null;
    const itemHeight = firstItem?.offsetHeight || 36;
    return Math.max(1, Math.floor(listEl.clientHeight / itemHeight) - 1);
  }

  private findTypeAheadIndex(prefix: string, startIndex: number): number {
    const list = this.filteredSymbols();
    const n = list.length;
    for (let offset = 0; offset < n; offset++) {
      const idx = (startIndex + offset) % n;
      if (list[idx].symbol.toLowerCase().startsWith(prefix)) {
        return idx;
      }
    }
    return -1;
  }

  handleWatchlistKeyDown(e: KeyboardEvent): void {
    const list = this.filteredSymbols();
    if (list.length === 0) {
      if (e.key === 'Escape' && this.search()) {
        e.preventDefault();
        this.search.set('');
      }
      return;
    }

    const activeIdx = this.activeWatchlistIndex();

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        this.stepWatchlist(1);
        return;
      case 'ArrowUp':
        e.preventDefault();
        this.stepWatchlist(-1);
        return;
      case 'Home':
        e.preventDefault();
        this.selectWatchlistIndex(0);
        return;
      case 'End':
        e.preventDefault();
        this.selectWatchlistIndex(list.length - 1);
        return;
      case 'PageDown':
        e.preventDefault();
        this.stepWatchlist(this.getWatchlistPageStep());
        return;
      case 'PageUp':
        e.preventDefault();
        this.stepWatchlist(-this.getWatchlistPageStep());
        return;
      case 'Enter':
      case ' ':
        e.preventDefault();
        this.selectWatchlistIndex(activeIdx >= 0 ? activeIdx : 0);
        return;
      case 'Escape':
        e.preventDefault();
        if (this.search()) {
          this.search.set('');
        } else {
          (e.currentTarget as HTMLElement).blur();
        }
        return;
      default:
        break;
    }

    if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return;

    if (e.key === '/') {
      e.preventDefault();
      const inp = this.searchInputEl()?.nativeElement;
      inp?.focus();
      inp?.select();
      return;
    }

    if (/^[a-z0-9]$/i.test(e.key)) {
      e.preventDefault();
      const ch = e.key.toLowerCase();
      if (this.typeAhead.timer !== null) {
        window.clearTimeout(this.typeAhead.timer);
      }
      const nextBuffer = this.typeAhead.buffer + ch;
      this.typeAhead.buffer = nextBuffer;
      this.typeAhead.timer = window.setTimeout(() => {
        this.typeAhead.buffer = '';
        this.typeAhead.timer = null;
      }, 700);

      let matchIdx =
        nextBuffer.length === 1
          ? this.findTypeAheadIndex(nextBuffer, activeIdx >= 0 ? activeIdx + 1 : 0)
          : this.findTypeAheadIndex(nextBuffer, 0);

      if (matchIdx === -1 && nextBuffer.length > 1) {
        this.typeAhead.buffer = ch;
        matchIdx = this.findTypeAheadIndex(ch, activeIdx >= 0 ? activeIdx + 1 : 0);
      }

      if (matchIdx !== -1) {
        this.selectWatchlistIndex(matchIdx);
      }
    }
  }

  handleSearchKeyDown(e: KeyboardEvent): void {
    const list = this.filteredSymbols();
    const activeIdx = this.activeWatchlistIndex();
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!this.showWatchlistPanel()) this.showWatchlistPanel.set(true);
      if (list.length > 0) {
        if (activeIdx === -1) this.selectWatchlistIndex(0);
        else this.stepWatchlist(1);
        requestAnimationFrame(() => this.watchlistListEl()?.nativeElement.focus());
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!this.showWatchlistPanel()) this.showWatchlistPanel.set(true);
      if (list.length > 0) {
        if (activeIdx === -1) this.selectWatchlistIndex(list.length - 1);
        else this.stepWatchlist(-1);
        requestAnimationFrame(() => this.watchlistListEl()?.nativeElement.focus());
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (list.length > 0) {
        if (!this.showWatchlistPanel()) this.showWatchlistPanel.set(true);
        this.selectWatchlistIndex(activeIdx >= 0 ? activeIdx : 0);
        requestAnimationFrame(() => this.watchlistListEl()?.nativeElement.focus());
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (this.search()) {
        this.search.set('');
      } else {
        (e.currentTarget as HTMLElement).blur();
      }
    }
  }
}
