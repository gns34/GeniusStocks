import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { SkinSettings, StockDetailsData, SymbolMeta } from '../../../types';
import { MarketApiService } from '../../services/market-api.service';

@Component({
  selector: 'app-stock-news-view',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: flex;
      flex: 1;
      min-height: 0;
    }
  `,
  template: `
    <div
      class="ks-news-view"
      [style.background]="skin().chartBackground"
      [style.color]="skin().buttonsForeground"
    >
      <section class="ks-news-hero" [style.background]="skin().toolbarColor">
        <div class="ks-news-hero-left">
          <div class="ks-news-title-row">
            <h2 class="ks-news-sym">{{ symbol() }}</h2>
            @if (data(); as d) {
              @if (d.resolvedSymbol !== symbol()) {
                <span class="ks-news-badge">NSE: {{ d.resolvedSymbol }}</span>
              }
            }
            @if (quote()?.series) {
              <span class="ks-news-badge">{{ quote()?.series }}</span>
            }
            @if (quote()?.isin) {
              <span class="ks-news-badge">ISIN: {{ quote()?.isin }}</span>
            }
            @if (quote()?.status) {
              <span class="ks-news-badge">{{ quote()?.status }}</span>
            }
          </div>
          <div class="ks-news-company">
            {{ quote()?.companyName ?? symbolMeta()?.name ?? symbol() }}
          </div>
          <div class="ks-news-tags">
            @for (tag of tags(); track $index) {
              <span class="ks-news-tag">{{ tag }}</span>
            }
            @if (quote()?.listingDate; as listingDate) {
              <span class="ks-news-tag">Listed: {{ listingDate.split(' ')[0] }}</span>
            }
          </div>
        </div>

        <div class="ks-news-hero-right">
          <div class="ks-news-price-block">
            <div class="ks-news-ltp">
              @if (quote()?.lastPrice !== null && quote()?.lastPrice !== undefined) {
                ₹{{ fmtNum(quote()?.lastPrice) }}
              } @else {
                —
              }
            </div>
            <div class="ks-news-chg" [style.color]="changeColor()">
              @if (quote()?.change !== null && quote()?.change !== undefined) {
                {{ (quote()!.change! >= 0 ? '+' : '') + fmtNum(quote()!.change) }}
                ({{
                  quote()?.changePct !== null && quote()?.changePct !== undefined
                    ? (quote()!.changePct! >= 0 ? '+' : '') + fmtNum(quote()!.changePct) + '%'
                    : '—'
                }})
              } @else {
                —
              }
            </div>
            <div class="ks-news-submeta">
              @if (quote()?.lastUpdateTime; as lut) {
                NSE: {{ lut }}
              } @else if (data()?.fetchedAt; as fetchedAt) {
                Fetched: {{ formatTime(fetchedAt) }}
              }
            </div>
          </div>
          <button
            class="ks-btn primary"
            [disabled]="loading()"
            (click)="triggerRefresh()"
          >
            {{ loading() ? 'Loading...' : 'Refresh' }}
          </button>
        </div>
      </section>

      @if (error(); as err) {
        <div class="ks-news-alert error">
          <span>{{ err }}</span>
          <button class="ks-btn small" (click)="triggerRefresh()">
            Retry
          </button>
        </div>
      }

      @if (loading() && !data()) {
        <div class="ks-news-loading" [style.background]="skin().toolbarColor">
          Fetching NSE quote, fundamentals, corporate announcements, and latest news for
          <b>{{ symbol() }}</b>...
        </div>
      } @else {
        <section class="ks-news-metrics-grid">
          <div class="ks-news-card" [style.background]="skin().toolbarColor">
            <h3>Price &amp; Range</h3>
            <div class="ks-kv-list">
              <div><span>Open</span><b>{{ fmtNum(quote()?.open) }}</b></div>
              <div><span>Previous Close</span><b>{{ fmtNum(quote()?.previousClose) }}</b></div>
              <div><span>Day High / Low</span><b>{{ fmtNum(quote()?.dayHigh) }} / {{ fmtNum(quote()?.dayLow) }}</b></div>
              <div><span>VWAP</span><b>{{ fmtNum(quote()?.vwap) }}</b></div>
              <div>
                <span>52W High</span>
                <b>{{ fmtNum(quote()?.yearHigh) }} {{ quote()?.yearHighDate ? '(' + quote()!.yearHighDate!.split(' ')[0] + ')' : '' }}</b>
              </div>
              <div>
                <span>52W Low</span>
                <b>{{ fmtNum(quote()?.yearLow) }} {{ quote()?.yearLowDate ? '(' + quote()!.yearLowDate!.split(' ')[0] + ')' : '' }}</b>
              </div>
              <div><span>Price Band</span><b>{{ quote()?.priceBand ?? '—' }}</b></div>
              <div><span>Tick Size</span><b>{{ fmtNum(quote()?.tickSize) }}</b></div>
            </div>
          </div>

          <div class="ks-news-card" [style.background]="skin().toolbarColor">
            <h3>Volume &amp; Volatility</h3>
            <div class="ks-kv-list">
              <div><span>Traded Volume</span><b>{{ fmtInt(quote()?.volume) }}</b></div>
              <div><span>Traded Value</span><b>{{ fmtTradedValue(quote()?.tradedValue) }}</b></div>
              <div><span>Delivery Quantity</span><b>{{ fmtInt(quote()?.deliveryQuantity) }}</b></div>
              <div>
                <span>Delivery %</span>
                <b>{{ quote()?.deliveryPct !== null && quote()?.deliveryPct !== undefined ? fmtNum(quote()?.deliveryPct) + '%' : '—' }}</b>
              </div>
              <div>
                <span>Daily Volatility</span>
                <b>{{ quote()?.dailyVolatility !== null && quote()?.dailyVolatility !== undefined ? fmtNum(quote()?.dailyVolatility) + '%' : '—' }}</b>
              </div>
              <div>
                <span>Annual Volatility</span>
                <b>{{ quote()?.annualVolatility !== null && quote()?.annualVolatility !== undefined ? fmtNum(quote()?.annualVolatility) + '%' : '—' }}</b>
              </div>
              <div>
                <span>Applicable Margin</span>
                <b>{{ quote()?.applicableMargin !== null && quote()?.applicableMargin !== undefined ? fmtNum(quote()?.applicableMargin) + '%' : '—' }}</b>
              </div>
            </div>
          </div>

          <div class="ks-news-card" [style.background]="skin().toolbarColor">
            <h3>Valuation &amp; Ratios</h3>
            <div class="ks-kv-list">
              <div><span>Total Market Cap</span><b>{{ fmtMarketCap(quote()?.totalMarketCap) }}</b></div>
              <div><span>Free Float Cap</span><b>{{ fmtMarketCap(quote()?.freeFloatMarketCap) }}</b></div>
              <div><span>Symbol P/E</span><b>{{ fmtNum(quote()?.symbolPe) }}</b></div>
              <div><span>Sector P/E</span><b>{{ fmtNum(quote()?.sectorPe) }}</b></div>
              <div><span>Face Value</span><b>{{ fmtNum(quote()?.faceValue) }}</b></div>
              <div><span>Debt / Equity</span><b>{{ fmtNum(data()?.ratios?.debtToEquity) }}</b></div>
              <div><span>Interest Cover</span><b>{{ fmtNum(data()?.ratios?.interestCoverage) }}</b></div>
            </div>
          </div>
        </section>

        @if (quote() && quote()!.indexList.length > 0) {
          <section class="ks-news-card" [style.background]="skin().toolbarColor">
            <h3>Index Memberships ({{ quote()!.indexList.length }})</h3>
            <div class="ks-news-chips">
              @for (idxName of quote()!.indexList; track idxName) {
                <span class="ks-news-chip">{{ idxName }}</span>
              }
            </div>
          </section>
        }

        @if (data()?.wiki; as wiki) {
          <section class="ks-news-card" [style.background]="skin().toolbarColor">
            <div class="ks-news-card-head">
              <h3>About {{ wiki.title }}</h3>
              <a
                [href]="wiki.url"
                target="_blank"
                rel="noopener noreferrer"
                class="ks-news-link"
              >
                Wikipedia ↗
              </a>
            </div>
            <p class="ks-news-about">{{ wiki.extract }}</p>
          </section>
        }

        @if (data() && data()!.quarters.length > 0) {
          <section class="ks-news-card" [style.background]="skin().toolbarColor">
            <h3>Quarterly Financial Results (NSE Filings — ₹ Crore)</h3>
            <div class="scan-table-wrap" style="max-height: 260px">
              <table class="ks-table">
                <thead>
                  <tr>
                    <th>Quarter Ended</th>
                    <th>Basis</th>
                    <th>Total Income (Cr)</th>
                    <th>PBT (Cr)</th>
                    <th>Net Profit (Cr)</th>
                    <th>EPS (₹)</th>
                  </tr>
                </thead>
                <tbody>
                  @for (qr of data()!.quarters; track qr.quarterEnded) {
                    <tr>
                      <td><b>{{ qr.quarterEnded }}</b></td>
                      <td>{{ qr.consolidated }}</td>
                      <td>{{ fmtNum(qr.incomeCr) }}</td>
                      <td>{{ fmtNum(qr.pbtCr) }}</td>
                      <td
                        [style.color]="
                          qr.netProfitCr !== null
                            ? qr.netProfitCr >= 0
                              ? skin().upCandle
                              : skin().downCandle
                            : null
                        "
                      >
                        {{ fmtNum(qr.netProfitCr) }}
                      </td>
                      <td>{{ fmtNum(qr.eps) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </section>
        }

        <section class="ks-news-feeds-grid">
          <div class="ks-news-card" [style.background]="skin().toolbarColor">
            <div class="ks-news-card-head">
              <h3>Latest News ({{ data()?.news?.length ?? 0 }})</h3>
              <span class="ks-sym-sub">
                {{
                  data()?.newsUpdatedAt
                    ? 'Google News RSS · Cached ' + formatShortTime(data()!.newsUpdatedAt!)
                    : 'Google News RSS'
                }}
              </span>
            </div>
            @if (data() && data()!.news.length > 0) {
              <div class="ks-news-feed-list">
                @for (item of data()!.news; track item.link + '-' + $index) {
                  <a
                    [href]="item.link"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="ks-news-feed-item"
                  >
                    <div class="ks-news-feed-title">{{ item.title }}</div>
                    <div class="ks-news-feed-meta">
                      <span class="ks-news-source">{{ item.source }}</span>
                      <span>{{ fmtNewsDate(item.pubDate) }}</span>
                    </div>
                  </a>
                }
              </div>
            } @else {
              <p class="muted-note">No recent Google News headlines found for {{ symbol() }}.</p>
            }
          </div>

          <div class="ks-news-card" [style.background]="skin().toolbarColor">
            <div class="ks-news-card-head">
              <h3>NSE Corporate Announcements ({{ data()?.announcements?.length ?? 0 }})</h3>
              <span class="ks-sym-sub">NSE Exchange Filings</span>
            </div>
            @if (data() && data()!.announcements.length > 0) {
              <div class="ks-news-feed-list">
                @for (ann of data()!.announcements; track ann.date + '-' + $index) {
                  <div class="ks-news-ann-item">
                    <div class="ks-news-feed-meta">
                      <span class="ks-news-source">{{ ann.subject }}</span>
                      <span>{{ ann.date }}</span>
                    </div>
                    <div class="ks-news-ann-body">
                      {{ ann.summary || ann.details || 'No description provided.' }}
                    </div>
                    @if (ann.attachmentUrl) {
                      <a
                        [href]="ann.attachmentUrl"
                        target="_blank"
                        rel="noopener noreferrer"
                        class="ks-news-link"
                      >
                        Open NSE Filing PDF{{ ann.fileSize ? ' (' + ann.fileSize + ')' : '' }} ↗
                      </a>
                    }
                  </div>
                }
              </div>
            } @else {
              <p class="muted-note">
                {{
                  data()?.isIndex
                    ? 'Corporate announcements apply to individual equities rather than index symbols.'
                    : 'No recent NSE corporate announcements returned for ' + symbol() + '.'
                }}
              </p>
            }
          </div>
        </section>
      }
    </div>
  `,
})
export class StockNewsViewComponent {
  private readonly api = inject(MarketApiService);

  readonly symbol = input.required<string>();
  readonly symbolMeta = input<SymbolMeta | undefined>(undefined);
  readonly skin = input.required<SkinSettings>();
  readonly cacheVersion = input<number>(0);

  readonly data = signal<StockDetailsData | null>(null);
  readonly loading = signal<boolean>(true);
  readonly error = signal<string | null>(null);
  private readonly refreshTick = signal<number>(0);
  private prevRefreshTick = 0;

  readonly quote = computed(() => this.data()?.quote);
  readonly changeColor = computed(() => {
    const chg = this.quote()?.change ?? 0;
    return chg >= 0 ? this.skin().upCandle : this.skin().downCandle;
  });

  readonly tags = computed(() => {
    const q = this.quote();
    const meta = this.symbolMeta();
    return [q?.macro, q?.sector ?? meta?.sector, q?.industry, q?.basicIndustry].filter(
      (t): t is string => Boolean(t)
    );
  });

  constructor() {
    effect((onCleanup) => {
      const sym = this.symbol();
      const metaName = this.symbolMeta()?.name;
      this.cacheVersion();
      const tick = this.refreshTick();
      const isManualRefresh = tick > this.prevRefreshTick;
      this.prevRefreshTick = tick;

      const controller = new AbortController();
      this.loading.set(true);
      this.error.set(null);

      this.api
        .fetchStockDetails(sym, {
          name: metaName,
          refresh: isManualRefresh,
          signal: controller.signal,
        })
        .then((res) => {
          if (controller.signal.aborted) return;
          this.data.set(res);
          this.loading.set(false);
        })
        .catch((err) => {
          if (controller.signal.aborted) return;
          this.error.set(
            err instanceof Error ? err.message : 'Failed to load stock news & details'
          );
          this.loading.set(false);
        });

      onCleanup(() => controller.abort());
    });
  }

  triggerRefresh(): void {
    this.refreshTick.update((t) => t + 1);
  }

  fmtNum(val: number | null | undefined, digits = 2): string {
    if (val === null || val === undefined || !Number.isFinite(val)) return '—';
    return val.toLocaleString('en-IN', {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
  }

  fmtInt(val: number | null | undefined): string {
    if (val === null || val === undefined || !Number.isFinite(val)) return '—';
    return Math.round(val).toLocaleString('en-IN');
  }

  fmtMarketCap(val: number | null | undefined): string {
    if (val === null || val === undefined || !Number.isFinite(val)) return '—';
    const crores = val / 1e7;
    if (crores >= 100000) {
      return `₹${(crores / 100000).toFixed(2)} L Cr`;
    }
    if (crores >= 1) {
      return `₹${crores.toLocaleString('en-IN', { maximumFractionDigits: 0 })} Cr`;
    }
    return `₹${val.toLocaleString('en-IN')}`;
  }

  fmtTradedValue(val: number | null | undefined): string {
    if (val === null || val === undefined || !Number.isFinite(val)) return '—';
    const crores = val / 1e7;
    if (crores >= 1) {
      return `₹${crores.toLocaleString('en-IN', { maximumFractionDigits: 2 })} Cr`;
    }
    return `₹${val.toLocaleString('en-IN')}`;
  }

  fmtNewsDate(raw: string): string {
    const ts = Date.parse(raw);
    if (!Number.isFinite(ts)) return raw;
    return new Date(ts).toLocaleString('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  }

  formatTime(iso: string): string {
    return new Date(iso).toLocaleTimeString('en-IN');
  }

  formatShortTime(iso: string): string {
    return new Date(iso).toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
    });
  }
}
