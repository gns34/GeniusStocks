import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import {
  AI_MODEL_OPTIONS,
  AiPredictionData,
  SkinSettings,
  SymbolMeta,
} from '../../../types';
import { MarketApiService } from '../../services/market-api.service';
import { IconComponent } from '../icon/icon.component';

const AI_MODEL_STORAGE_KEY = 'geniusstocks_ai_model_v1';
const CUSTOM_MODEL_SENTINEL = '__custom__';

function loadSavedModelChoice(): string {
  try {
    const saved = localStorage.getItem(AI_MODEL_STORAGE_KEY)?.trim();
    return saved || 'auto';
  } catch {
    return 'auto';
  }
}

@Component({
  selector: 'app-ai-prediction-view',
  standalone: true,
  imports: [IconComponent],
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
      class="ks-ai-view"
      [style.background]="skin().chartBackground"
      [style.color]="skin().buttonsForeground"
    >
      <section class="ks-news-hero" [style.background]="skin().toolbarColor">
        <div class="ks-news-hero-left">
          <div class="ks-news-title-row">
            <h2 class="ks-news-sym">{{ symbol() }}</h2>
            <span class="ks-news-badge ks-ai-tag-pill">
              <app-icon name="sparkles" [size]="12" /> Gemini AI · Next Week
            </span>
            @if (prediction(); as pred) {
              <span
                class="ks-news-badge"
                [title]="pred.attemptedModels?.length ? 'Models tried: ' + pred.attemptedModels.join(' -> ') : pred.model"
              >
                {{ pred.cached ? 'Cached' : 'Fresh' }} · {{ pred.model }}{{ pred.fallbackUsed ? ' (Fallback)' : '' }}
              </span>
            }
          </div>
          <div class="ks-news-company">
            {{ prediction()?.companyName ?? symbolMeta()?.name ?? symbol() }}
          </div>
          <div class="ks-news-tags">
            @if (symbolMeta()?.sector; as sector) {
              <span class="ks-news-tag">{{ sector }}</span>
            }
            @if (prediction()?.targetWeekLabel; as targetWeek) {
              <span class="ks-news-tag">Horizon: {{ targetWeek }}</span>
            }
          </div>
        </div>

        <div class="ks-news-hero-right">
          @if (prediction(); as pred) {
            <div
              class="ks-ai-outlook-box"
              [style.border-color]="outlookColor()"
              [style.background]="outlookTint()"
            >
              <div class="ks-ai-outlook-label" [style.color]="outlookColor()">
                {{ pred.outlook === 'BULLISH' ? '▲ BULLISH' : '▼ BEARISH' }}
              </div>
              <div class="ks-ai-confidence-row">
                <span>{{ pred.confidence }}% Confidence</span>
                <span class="ks-ai-conviction">{{ pred.conviction }}</span>
              </div>
              <div class="ks-ai-meter-track">
                <div
                  class="ks-ai-meter-fill"
                  [style.width.%]="pred.confidence"
                  [style.background]="outlookColor()"
                ></div>
              </div>
            </div>
          }

          <div class="ks-ai-controls">
            <label class="ks-ai-model-wrap" title="Switch Gemini AI model (current & older text models)">
              <span class="ks-ai-model-label">Model</span>
              <select
                class="ks-select ks-ai-model-select"
                [value]="selectValue()"
                [disabled]="loading()"
                (change)="onModelSelectChange($event)"
              >
                <option value="auto">Auto (Default + Fallback)</option>
                <optgroup label="Current Text Models">
                  @for (opt of currentModelOptions; track opt.id) {
                    <option [value]="opt.id" [title]="opt.description">
                      {{ opt.label }}
                    </option>
                  }
                </optgroup>
                <optgroup label="Older / Legacy Models">
                  @for (opt of legacyModelOptions; track opt.id) {
                    <option [value]="opt.id" [title]="opt.description">
                      {{ opt.label }}
                    </option>
                  }
                </optgroup>
                <option [value]="customSentinel">Custom Model ID...</option>
              </select>
            </label>

            @if (isCustomMode()) {
              <div class="ks-ai-custom-model">
                <input
                  type="text"
                  class="ks-input ks-ai-custom-input"
                  placeholder="e.g. gemini-3.8-flash"
                  [value]="customModelDraft()"
                  (input)="onCustomDraftInput($event)"
                  (keydown.enter)="applyCustomModel()"
                />
                <button
                  type="button"
                  class="ks-btn small"
                  [disabled]="loading() || !customModelDraft().trim()"
                  (click)="applyCustomModel()"
                >
                  Use
                </button>
              </div>
            }

            <button
              class="ks-btn primary"
              [disabled]="loading()"
              (click)="triggerRefresh()"
            >
              {{ loading() ? 'Analyzing...' : 'Regenerate' }}
            </button>
          </div>
        </div>
      </section>

      @if (error(); as err) {
        <div class="ks-news-alert error">
          <span>{{ err }}</span>
          <button class="ks-btn small" (click)="triggerRefresh()">Retry</button>
        </div>
      }

      @if (loading() && !prediction()) {
        <div class="ks-news-loading" [style.background]="skin().toolbarColor">
          Analyzing daily/weekly price action, technical indicators, fundamentals, and latest news
          for <b>{{ symbol() }}</b> with Gemini AI...
        </div>
      } @else if (prediction(); as pred) {
        <section class="ks-news-card" [style.background]="skin().toolbarColor">
          <div class="ks-news-card-head">
            <h3>Next-Week Market Thesis ({{ pred.targetWeekLabel }})</h3>
            <span class="ks-sym-sub">
              Generated {{ formatDateTime(pred.generatedAt) }}
            </span>
          </div>
          <p class="ks-ai-summary">{{ pred.summary }}</p>
        </section>

        <section class="ks-ai-two-col">
          <div class="ks-news-card" [style.background]="skin().toolbarColor">
            <h3>Projected Key Levels (INR)</h3>
            <div class="ks-kv-list">
              <div>
                <span>Last Close ({{ pred.technicalSnapshot.lastDate }})</span>
                <b>₹{{ fmtNum(pred.technicalSnapshot.lastClose) }}</b>
              </div>
              <div>
                <span>Expected Weekly Range</span>
                <b>
                  ₹{{ fmtNum(pred.expectedRangeLow) }} – ₹{{ fmtNum(pred.expectedRangeHigh) }}
                </b>
              </div>
              <div>
                <span>Key Resistance</span>
                <b [style.color]="skin().upCandle">₹{{ fmtNum(pred.keyResistance) }}</b>
              </div>
              <div>
                <span>Key Support</span>
                <b [style.color]="skin().downCandle">₹{{ fmtNum(pred.keySupport) }}</b>
              </div>
              <div>
                <span>Bias Invalidation Level</span>
                <b>₹{{ fmtNum(pred.invalidationLevel) }}</b>
              </div>
              <div>
                <span>20D High / Low</span>
                <b>
                  ₹{{ fmtNum(pred.technicalSnapshot.high20d) }} / ₹{{ fmtNum(pred.technicalSnapshot.low20d) }}
                </b>
              </div>
              <div>
                <span>52W High / Low</span>
                <b>
                  ₹{{ fmtNum(pred.technicalSnapshot.high52w) }} / ₹{{ fmtNum(pred.technicalSnapshot.low52w) }}
                </b>
              </div>
            </div>
          </div>

          <div class="ks-news-card" [style.background]="skin().toolbarColor">
            <h3>Technical Snapshot (Grounded Inputs)</h3>
            <div class="ks-kv-list">
              <div>
                <span>1W / 1M / 3M Return</span>
                <b>
                  {{ fmtPct(pred.technicalSnapshot.change1wPct) }} ·
                  {{ fmtPct(pred.technicalSnapshot.change1mPct) }} ·
                  {{ fmtPct(pred.technicalSnapshot.change3mPct) }}
                </b>
              </div>
              <div>
                <span>SMA 20 / 50 / 200</span>
                <b>
                  {{ fmtNum(pred.technicalSnapshot.sma20) }} /
                  {{ fmtNum(pred.technicalSnapshot.sma50) }} /
                  {{ fmtNum(pred.technicalSnapshot.sma200) }}
                </b>
              </div>
              <div>
                <span>RSI (14)</span>
                <b [style.color]="rsiColor(pred.technicalSnapshot.rsi14)">
                  {{ fmtNum(pred.technicalSnapshot.rsi14) }}
                </b>
              </div>
              <div>
                <span>MACD / Signal / Hist</span>
                <b>
                  {{ fmtNum(pred.technicalSnapshot.macdLine) }} /
                  {{ fmtNum(pred.technicalSnapshot.macdSignal) }} /
                  {{ fmtNum(pred.technicalSnapshot.macdHistogram) }}
                </b>
              </div>
              <div>
                <span>ATR (14) / Volatility</span>
                <b>
                  ₹{{ fmtNum(pred.technicalSnapshot.atr14) }}
                  ({{ fmtNum(pred.technicalSnapshot.atrPct) }}%)
                </b>
              </div>
              <div>
                <span>Volume vs 20D Avg</span>
                <b>
                  {{
                    pred.technicalSnapshot.volumeRatio20d !== null
                      ? fmtNum(pred.technicalSnapshot.volumeRatio20d) + 'x'
                      : '—'
                  }}
                </b>
              </div>
            </div>
          </div>
        </section>

        <section class="ks-ai-two-col">
          <div class="ks-news-card" [style.background]="skin().toolbarColor">
            <div class="ks-news-card-head">
              <h3 [style.color]="skin().upCandle">Bullish Catalysts</h3>
              <span class="ks-sym-sub">{{ pred.bullishDrivers.length }} factors</span>
            </div>
            @if (pred.bullishDrivers.length > 0) {
              <div class="ks-ai-driver-list">
                @for (item of pred.bullishDrivers; track $index) {
                  <div class="ks-ai-driver-item">
                    <div class="ks-ai-driver-head">
                      <b>{{ item.title }}</b>
                      <span class="ks-ai-cat-badge">{{ item.category }}</span>
                    </div>
                    <div class="ks-ai-driver-detail">{{ item.detail }}</div>
                  </div>
                }
              </div>
            } @else {
              <p class="muted-note">No major bullish catalysts highlighted.</p>
            }
          </div>

          <div class="ks-news-card" [style.background]="skin().toolbarColor">
            <div class="ks-news-card-head">
              <h3 [style.color]="skin().downCandle">Bearish Risks &amp; Headwinds</h3>
              <span class="ks-sym-sub">{{ pred.bearishRisks.length }} factors</span>
            </div>
            @if (pred.bearishRisks.length > 0) {
              <div class="ks-ai-driver-list">
                @for (item of pred.bearishRisks; track $index) {
                  <div class="ks-ai-driver-item">
                    <div class="ks-ai-driver-head">
                      <b>{{ item.title }}</b>
                      <span class="ks-ai-cat-badge">{{ item.category }}</span>
                    </div>
                    <div class="ks-ai-driver-detail">{{ item.detail }}</div>
                  </div>
                }
              </div>
            } @else {
              <p class="muted-note">No major bearish risks highlighted.</p>
            }
          </div>
        </section>

        <footer class="ks-ai-footer" [style.background]="skin().toolbarColor">
          <div class="ks-ai-sources">
            Inputs analyzed: {{ pred.dataSources.dailyBarsCount }} daily bars ·
            {{ pred.dataSources.weeklyBarsCount }} weekly bars ·
            {{ pred.dataSources.newsCount }} news items ·
            {{ pred.dataSources.announcementsCount }} NSE filings ·
            Fundamentals: {{ pred.dataSources.hasFundamentals ? 'Included' : 'N/A' }}
          </div>
          <div class="ks-ai-disclaimer">{{ pred.disclaimer }}</div>
        </footer>
      }
    </div>
  `,
})
export class AiPredictionViewComponent {
  private readonly api = inject(MarketApiService);

  readonly customSentinel = CUSTOM_MODEL_SENTINEL;
  readonly currentModelOptions = AI_MODEL_OPTIONS.filter((m) => m.tier === 'current');
  readonly legacyModelOptions = AI_MODEL_OPTIONS.filter((m) => m.tier === 'legacy');
  private readonly knownModelIds = new Set(AI_MODEL_OPTIONS.map((m) => m.id));

  readonly symbol = input.required<string>();
  readonly symbolMeta = input<SymbolMeta | undefined>(undefined);
  readonly skin = input.required<SkinSettings>();

  readonly selectedModel = signal<string>(loadSavedModelChoice());
  readonly customModeOpen = signal<boolean>(false);
  readonly customModelDraft = signal<string>(
    (() => {
      const initial = loadSavedModelChoice();
      return initial !== 'auto' && !AI_MODEL_OPTIONS.some((m) => m.id === initial)
        ? initial
        : '';
    })()
  );

  readonly isCustomMode = computed(() => {
    const sel = this.selectedModel();
    return (
      this.customModeOpen() ||
      (sel !== 'auto' && !this.knownModelIds.has(sel))
    );
  });

  readonly selectValue = computed(() =>
    this.isCustomMode() ? CUSTOM_MODEL_SENTINEL : this.selectedModel()
  );

  readonly prediction = signal<AiPredictionData | null>(null);
  readonly loading = signal<boolean>(true);
  readonly error = signal<string | null>(null);
  private readonly refreshTick = signal<number>(0);
  private prevRefreshTick = 0;

  readonly outlookColor = computed(() =>
    this.prediction()?.outlook === 'BEARISH'
      ? this.skin().downCandle
      : this.skin().upCandle
  );

  readonly outlookTint = computed(() =>
    this.prediction()?.outlook === 'BEARISH'
      ? 'rgba(239, 83, 80, 0.12)'
      : 'rgba(38, 166, 154, 0.12)'
  );

  constructor() {
    effect((onCleanup) => {
      const sym = this.symbol();
      const metaName = this.symbolMeta()?.name;
      const model = this.selectedModel();
      const tick = this.refreshTick();
      const isManualRefresh = tick > this.prevRefreshTick;
      this.prevRefreshTick = tick;

      const controller = new AbortController();
      this.loading.set(true);
      this.error.set(null);

      this.api
        .fetchAiPrediction(sym, {
          name: metaName,
          model,
          refresh: isManualRefresh,
          signal: controller.signal,
        })
        .then((res) => {
          if (controller.signal.aborted) return;
          this.prediction.set(res);
          this.loading.set(false);
        })
        .catch((err) => {
          if (controller.signal.aborted) return;
          this.error.set(
            err instanceof Error ? err.message : 'Failed to load AI weekly prediction'
          );
          this.loading.set(false);
        });

      onCleanup(() => controller.abort());
    });
  }

  onModelSelectChange(e: Event): void {
    const val = (e.target as HTMLSelectElement).value;
    if (val === CUSTOM_MODEL_SENTINEL) {
      this.customModeOpen.set(true);
      return;
    }
    this.customModeOpen.set(false);
    this.persistModelChoice(val);
  }

  onCustomDraftInput(e: Event): void {
    this.customModelDraft.set((e.target as HTMLInputElement).value);
  }

  applyCustomModel(): void {
    const cleaned = this.customModelDraft().trim();
    if (!cleaned) return;
    this.customModeOpen.set(false);
    this.persistModelChoice(cleaned);
  }

  private persistModelChoice(model: string): void {
    this.selectedModel.set(model);
    try {
      localStorage.setItem(AI_MODEL_STORAGE_KEY, model);
    } catch {
      // ignore storage errors
    }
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

  fmtPct(val: number | null | undefined): string {
    if (val === null || val === undefined || !Number.isFinite(val)) return '—';
    return `${val >= 0 ? '+' : ''}${val.toFixed(2)}%`;
  }

  rsiColor(rsi: number | null | undefined): string | null {
    if (rsi === null || rsi === undefined || !Number.isFinite(rsi)) return null;
    if (rsi >= 70) return this.skin().downCandle;
    if (rsi <= 30) return this.skin().upCandle;
    return null;
  }

  formatDateTime(iso: string): string {
    const ts = Date.parse(iso);
    if (!Number.isFinite(ts)) return iso;
    return new Date(ts).toLocaleString('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  }
}
