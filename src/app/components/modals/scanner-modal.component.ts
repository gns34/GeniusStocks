import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  input,
  output,
  signal,
} from '@angular/core';
import { CandleBar } from '../../../types';
import { WATCHLIST_GROUPS } from '../../../data/sampleData';
import {
  ANALYSIS_SEARCH_SCANS,
  CHART_PATTERN_SCANS,
  CustomQueryFilter,
  runCustomQuery,
  runScan,
} from '../../../utils/scanners';

@Component({
  selector: 'app-scanner-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `:host { display: contents; }`,
  template: `
    <div class="modal-backdrop" (click)="closeModal.emit()">
      <div class="ks-modal wide" (click)="$event.stopPropagation()">
        <div class="ks-modal-header">
          <span>GeniusStocks Scanner &amp; Custom Query</span>
          <button class="ks-close" (click)="closeModal.emit()">×</button>
        </div>
        <div class="ks-modal-body">
          <div class="tab-strip">
            <button
              class="ks-btn"
              [class.primary]="mode() === 'pattern'"
              (click)="switchMode('pattern')"
            >
              Scan Chart Pattern
            </button>
            <button
              class="ks-btn"
              [class.primary]="mode() === 'analysis'"
              (click)="switchMode('analysis')"
            >
              Analysis Search
            </button>
            <button
              class="ks-btn"
              [class.primary]="mode() === 'custom'"
              (click)="switchMode('custom')"
            >
              Custom Query
            </button>
          </div>

          @if (mode() !== 'custom') {
            <div class="scan-controls">
              <select [value]="scanName()" (change)="onScanChange($event)">
                @for (s of scanOptions(); track s) {
                  <option [value]="s">{{ s }}</option>
                }
              </select>
              <select [value]="watchlist()" (change)="onWatchlistChange($event)">
                <option value="All">All Symbols</option>
                @for (g of watchlistGroups; track g) {
                  <option [value]="g">{{ g }}</option>
                }
              </select>
            </div>
          } @else {
            <div class="custom-query-grid">
              <label class="ks-field">
                <span>Watchlist Universe</span>
                <select [value]="watchlist()" (change)="onWatchlistChange($event)">
                  <option value="All">All Symbols</option>
                  @for (g of watchlistGroups; track g) {
                    <option [value]="g">{{ g }}</option>
                  }
                </select>
              </label>
              <label class="ks-field">
                <span>Price vs MA(20)</span>
                <select [value]="queryFilter().priceVsMa20" (change)="onPriceVsMaChange($event)">
                  <option value="any">Any</option>
                  <option value="above">Close &gt; MA(20)</option>
                  <option value="below">Close &lt; MA(20)</option>
                </select>
              </label>
              <label class="ks-field">
                <span>RSI Min</span>
                <input
                  type="number"
                  [value]="queryFilter().rsiMin"
                  (input)="onFilterNum('rsiMin', $event)"
                />
              </label>
              <label class="ks-field">
                <span>RSI Max</span>
                <input
                  type="number"
                  [value]="queryFilter().rsiMax"
                  (input)="onFilterNum('rsiMax', $event)"
                />
              </label>
              <label class="ks-field">
                <span>Min Vol Mult</span>
                <input
                  type="number"
                  step="0.1"
                  [value]="queryFilter().minVolumeMult"
                  (input)="onFilterNum('minVolumeMult', $event)"
                />
              </label>
              <label class="ks-field">
                <span>Min Chg %</span>
                <input
                  type="number"
                  step="0.5"
                  [value]="queryFilter().minChangePct"
                  (input)="onFilterNum('minChangePct', $event)"
                />
              </label>
            </div>
          }

          <div class="scan-summary-bar">
            <span>
              Showing {{ visibleResults().length }} of {{ results().length }} matches ({{
                watchlist() === 'All' ? 'All Symbols' : watchlist()
              }})
            </span>
            <input
              type="text"
              class="scan-filter-input"
              placeholder="Filter results by symbol or sector..."
              [value]="resultFilter()"
              (input)="onResultFilterInput($event)"
            />
          </div>

          <div class="scan-table-wrap">
            <table class="ks-table">
              <thead>
                <tr>
                  <th>Symbol</th>
                  <th>Sector</th>
                  <th>Close</th>
                  <th>Chg %</th>
                  <th>Signal</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                @if (visibleResults().length === 0) {
                  <tr>
                    <td colspan="6" style="text-align: center; opacity: 0.7; padding: 16px">
                      No symbols matched the current scan filters.
                    </td>
                  </tr>
                } @else {
                  @for (r of visibleResults(); track r.symbol) {
                    <tr>
                      <td><b>{{ r.symbol }}</b></td>
                      <td>{{ r.sector }}</td>
                      <td>{{ r.lastClose.toFixed(2) }}</td>
                      <td [style.color]="r.changePct >= 0 ? '#26A69A' : '#EF5350'">
                        {{ r.changePct >= 0 ? '+' : '' }}{{ r.changePct.toFixed(2) }}%
                      </td>
                      <td>{{ r.signal }}</td>
                      <td>
                        <button class="ks-btn small" (click)="openChart(r.symbol)">
                          Open Chart
                        </button>
                      </td>
                    </tr>
                  }
                }
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  `,
})
export class ScannerModalComponent {
  readonly initialScan = input<string | undefined>(undefined);
  readonly initialMode = input<'pattern' | 'analysis' | 'custom'>('pattern');
  readonly barsBySymbol = input<Record<string, CandleBar[]> | undefined>(undefined);

  readonly openSymbol = output<string>();
  readonly closeModal = output<void>();

  readonly watchlistGroups = WATCHLIST_GROUPS;
  readonly mode = signal<'pattern' | 'analysis' | 'custom'>('pattern');
  readonly scanName = signal<string>(CHART_PATTERN_SCANS[0]);
  readonly watchlist = signal<string>('All');
  readonly resultFilter = signal<string>('');
  readonly queryFilter = signal<CustomQueryFilter>({
    priceVsMa20: 'above',
    rsiMin: 30,
    rsiMax: 75,
    minVolumeMult: 0.5,
    minChangePct: -5,
  });

  readonly scanOptions = computed(() =>
    this.mode() === 'pattern' ? CHART_PATTERN_SCANS : ANALYSIS_SEARCH_SCANS
  );

  readonly results = computed(() => {
    const m = this.mode();
    const bars = this.barsBySymbol();
    const wl = this.watchlist();
    if (m === 'custom') {
      return runCustomQuery(this.queryFilter(), bars, wl);
    }
    return runScan(this.scanName(), wl, bars);
  });

  readonly visibleResults = computed(() => {
    const q = this.resultFilter().trim().toLowerCase();
    const res = this.results();
    if (!q) return res;
    return res.filter(
      (r) =>
        r.symbol.toLowerCase().includes(q) ||
        r.name.toLowerCase().includes(q) ||
        r.sector.toLowerCase().includes(q)
    );
  });

  constructor() {
    effect(() => {
      const m = this.initialMode();
      const s = this.initialScan();
      this.mode.set(m);
      this.scanName.set(
        s ?? (m === 'analysis' ? ANALYSIS_SEARCH_SCANS[0] : CHART_PATTERN_SCANS[0])
      );
    });
  }

  switchMode(next: 'pattern' | 'analysis' | 'custom'): void {
    this.mode.set(next);
    if (next === 'pattern') this.scanName.set(CHART_PATTERN_SCANS[0]);
    else if (next === 'analysis') this.scanName.set(ANALYSIS_SEARCH_SCANS[0]);
  }

  onScanChange(e: Event): void {
    this.scanName.set((e.target as HTMLSelectElement).value);
  }

  onWatchlistChange(e: Event): void {
    this.watchlist.set((e.target as HTMLSelectElement).value);
  }

  onPriceVsMaChange(e: Event): void {
    const val = (e.target as HTMLSelectElement).value as CustomQueryFilter['priceVsMa20'];
    this.queryFilter.update((q) => ({ ...q, priceVsMa20: val }));
  }

  onFilterNum(
    key: 'rsiMin' | 'rsiMax' | 'minVolumeMult' | 'minChangePct',
    e: Event
  ): void {
    const val = Number((e.target as HTMLInputElement).value);
    this.queryFilter.update((q) => ({ ...q, [key]: val }));
  }

  onResultFilterInput(e: Event): void {
    this.resultFilter.set((e.target as HTMLInputElement).value);
  }

  openChart(symbol: string): void {
    this.openSymbol.emit(symbol);
    this.closeModal.emit();
  }
}
