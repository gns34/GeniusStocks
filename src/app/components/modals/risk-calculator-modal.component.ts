import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { CandleBar } from '../../../types';
import {
  RiskLimitMode,
  RiskStrategyMode,
  analyze44MaSetup,
  calculatePositionRisk,
} from './risk-calculator.utils';

@Component({
  selector: 'app-risk-calculator-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `:host { display: contents; }`,
  template: `
    <div class="modal-backdrop" (click)="closeModal.emit()">
      <div class="ks-modal risk-modal" (click)="$event.stopPropagation()">
        <div class="ks-modal-header">
          <span>
            Risk Calculator
            @if (symbol()) {
              <span class="risk-symbol-badge">{{ symbol() }}</span>
            }
          </span>
          <button class="ks-close" (click)="closeModal.emit()">×</button>
        </div>

        <div class="ks-modal-body">
          <div class="tab-strip">
            <button
              class="ks-btn"
              [class.primary]="strategyMode() === '44ma'"
              (click)="setStrategyMode('44ma')"
            >
              44 MA Strategy (Siddharth Bhanushali)
            </button>
            <button
              class="ks-btn"
              [class.primary]="strategyMode() === 'custom'"
              (click)="setStrategyMode('custom')"
            >
              Custom
            </button>
          </div>

          @if (strategyMode() === '44ma') {
            <div
              class="risk-ma44-card"
              [class.rising]="ma44Analysis().isMaRising && ma44Analysis().isBullishNear44Ma"
              [class.caution]="ma44Analysis().hasEnoughData && !ma44Analysis().isMaRising"
            >
              <div class="risk-ma44-top">
                <div class="risk-ma44-metrics">
                  <span>
                    44 SMA:
                    <b>
                      @if (ma44Analysis().ma44 !== null) {
                        ₹{{ ma44Analysis().ma44!.toFixed(2) }}
                      } @else {
                        N/A
                      }
                    </b>
                  </span>
                  @if (ma44Analysis().hasEnoughData) {
                    <span
                      class="risk-pill-tag"
                      [class.ok]="ma44Analysis().isMaRising"
                      [class.warn]="!ma44Analysis().isMaRising"
                    >
                      {{ ma44Analysis().isMaRising ? 'Rising ↑' : 'Flat / Falling ↓' }}
                    </span>
                  }
                  @if (ma44Analysis().isBullishNear44Ma) {
                    <span class="risk-pill-tag ok">Green Bounce</span>
                  }
                </div>
                <button class="ks-btn small" type="button" (click)="applyMa44Levels()">
                  Reset to Candle
                </button>
              </div>
              <p class="risk-ma44-msg">{{ ma44Analysis().statusMessage }}</p>
              @if (ma44Analysis().triggerCandle; as bar) {
                <div class="risk-ma44-candle">
                  Ref Candle ({{ bar.date }}):
                  <span>O {{ bar.open.toFixed(2) }}</span>
                  <span>H {{ bar.high.toFixed(2) }}</span>
                  <span>L {{ bar.low.toFixed(2) }}</span>
                  <span>C {{ bar.close.toFixed(2) }}</span>
                </div>
              }
            </div>
          }

          <div class="risk-limit-bar">
            <span class="risk-limit-label">Risk Limit:</span>
            <div class="risk-quick-pills">
              <button
                class="ks-btn small"
                [class.primary]="riskLimitMode() === 'percent'"
                (click)="riskLimitMode.set('percent')"
              >
                % of Capital
              </button>
              <button
                class="ks-btn small"
                [class.primary]="riskLimitMode() === 'fixed'"
                (click)="riskLimitMode.set('fixed')"
              >
                Fixed Risk (₹)
              </button>
            </div>
          </div>

          <div class="custom-query-grid">
            <label class="ks-field">
              <span>Trading Capital (₹)</span>
              <input
                type="number"
                min="0"
                step="500"
                [value]="capital()"
                (input)="onNonNegNum(capital, $event)"
              />
            </label>

            @if (riskLimitMode() === 'percent') {
              <div class="ks-field">
                <div class="risk-field-head">
                  <span>Risk per Trade (%)</span>
                  <div class="risk-quick-pills">
                    @for (pct of [1, 1.5, 2]; track pct) {
                      <button
                        type="button"
                        class="ks-btn small"
                        [class.primary]="riskPct() === pct"
                        (click)="riskPct.set(pct)"
                      >
                        {{ pct }}%
                      </button>
                    }
                  </div>
                </div>
                <input
                  type="number"
                  min="0"
                  step="0.25"
                  [value]="riskPct()"
                  (input)="onNonNegNum(riskPct, $event)"
                />
              </div>
            } @else {
              <div class="ks-field">
                <div class="risk-field-head">
                  <span>Fixed Risk (₹)</span>
                  <div class="risk-quick-pills">
                    @for (amt of [50, 100, 250]; track amt) {
                      <button
                        type="button"
                        class="ks-btn small"
                        [class.primary]="fixedRiskAmount() === amt"
                        (click)="fixedRiskAmount.set(amt)"
                      >
                        ₹{{ amt }}
                      </button>
                    }
                  </div>
                </div>
                <input
                  type="number"
                  min="0"
                  step="25"
                  [value]="fixedRiskAmount()"
                  (input)="onNonNegNum(fixedRiskAmount, $event)"
                />
              </div>
            }

            <label class="ks-field">
              <span>
                Entry Price (₹)
                @if (strategyMode() === '44ma') {
                  <small class="risk-hint">Candle High + Buffer</small>
                }
              </span>
              <input
                type="number"
                min="0"
                step="0.5"
                [value]="entry()"
                (input)="onEntryInput($event)"
              />
            </label>

            <label class="ks-field">
              <span>
                Stop Loss (₹)
                @if (strategyMode() === '44ma') {
                  <small class="risk-hint">Candle Low - Buffer</small>
                }
              </span>
              <input
                type="number"
                min="0"
                step="0.5"
                [value]="stopLoss()"
                (input)="onStopLossInput($event)"
              />
            </label>

            <div class="ks-field">
              <div class="risk-field-head">
                <span>Target Price (₹)</span>
                @if (strategyMode() === '44ma') {
                  <div class="risk-quick-pills">
                    @for (mult of [2, 3]; track mult) {
                      <button
                        type="button"
                        class="ks-btn small"
                        [class.primary]="rrMultiplier() === mult"
                        (click)="applyRrPreset(mult)"
                      >
                        1:{{ mult }}
                      </button>
                    }
                  </div>
                }
              </div>
              <input
                type="number"
                min="0"
                step="0.5"
                [value]="target()"
                (input)="onTargetInput($event)"
              />
            </div>

            @if (strategyMode() === '44ma') {
              <label class="ks-field">
                <span>Candle Buffer (₹)</span>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  [value]="buffer()"
                  (input)="onBufferInput($event)"
                />
              </label>
            }
          </div>

          @if (!calcResult().isValidStopLoss) {
            <div class="risk-warning">
              @if (strategyMode() === '44ma') {
                Stop Loss must be strictly below Entry Price for a 44 MA long trade.
              } @else {
                Entry Price and Stop Loss must be different to compute position size.
              }
            </div>
          }

          @if (calcResult().capitalExceeded) {
            <div class="risk-warning">
              Position value exceeds Trading Capital. Max affordable:
              <b>{{ calcResult().maxAffordableQty }} shares</b>.
            </div>
          }

          <div class="risk-summary">
            <div>
              <span>Max Risk Amount:</span>
              <b>
                ₹{{ formatInr(calcResult().maxRiskAmount) }}
                <small class="risk-hint">({{ calcResult().effectiveRiskPct.toFixed(2) }}%)</small>
              </b>
            </div>
            <div>
              <span>Risk per Share (Entry - SL):</span>
              <b>₹{{ calcResult().perShareRisk.toFixed(2) }}</b>
            </div>
            <div>
              <span>Recommended Qty:</span>
              <b>{{ calcResult().quantity }} shares</b>
            </div>
            <div>
              <span>Capital Required (Position Value):</span>
              <b>₹{{ formatInr(calcResult().positionValue) }}</b>
            </div>
            <div>
              <span>Potential Profit:</span>
              <b style="color: #26A69A">₹{{ formatInr(calcResult().potentialProfit) }}</b>
            </div>
            <div>
              <span>Reward : Risk Ratio:</span>
              <b>{{ calcResult().rrRatio.toFixed(2) }} : 1</b>
            </div>
          </div>

          @if (strategyMode() === '44ma') {
            <p class="muted-note">
              44 MA Rule: Enter above green candle high on a rising 44 SMA, SL below candle/swing
              low, risk 1–2% (or fixed ₹50–₹100), target ≥ 1:2 R:R.
            </p>
          }
        </div>

        <div class="ks-modal-footer">
          <button class="ks-btn primary" (click)="closeModal.emit()">Close</button>
        </div>
      </div>
    </div>
  `,
})
export class RiskCalculatorModalComponent {
  readonly defaultEntry = input.required<number>();
  readonly symbol = input<string>('');
  readonly bars = input<CandleBar[]>([]);
  readonly closeModal = output<void>();

  readonly strategyMode = signal<RiskStrategyMode>('44ma');
  readonly riskLimitMode = signal<RiskLimitMode>('percent');
  readonly capital = signal<number>(5000);
  readonly riskPct = signal<number>(1);
  readonly fixedRiskAmount = signal<number>(50);
  readonly buffer = signal<number>(0);
  readonly rrMultiplier = signal<number | null>(2);

  readonly entry = signal<number>(100);
  readonly stopLoss = signal<number>(96);
  readonly target = signal<number>(108);

  readonly ma44Analysis = computed(() =>
    analyze44MaSetup(this.bars(), this.buffer(), this.rrMultiplier() ?? 2)
  );

  readonly calcResult = computed(() =>
    calculatePositionRisk({
      strategyMode: this.strategyMode(),
      riskLimitMode: this.riskLimitMode(),
      capital: this.capital(),
      riskPct: this.riskPct(),
      fixedRiskAmount: this.fixedRiskAmount(),
      entry: this.entry(),
      stopLoss: this.stopLoss(),
      target: this.target(),
    })
  );

  constructor() {
    effect(() => {
      const bars = this.bars();
      const def = this.defaultEntry();
      const mode = untracked(() => this.strategyMode());
      const buf = untracked(() => this.buffer());
      const rr = untracked(() => this.rrMultiplier() ?? 2);

      if (mode === '44ma' && bars.length > 0) {
        const setup = analyze44MaSetup(bars, buf, rr);
        this.entry.set(setup.suggestedEntry);
        this.stopLoss.set(setup.suggestedStopLoss);
        this.target.set(setup.suggestedTarget);
      } else {
        this.entry.set(def);
        this.stopLoss.set(Number((def * 0.96).toFixed(2)));
        this.target.set(Number((def * 1.08).toFixed(2)));
      }
    });
  }

  setStrategyMode(mode: RiskStrategyMode): void {
    this.strategyMode.set(mode);
    if (mode === '44ma') {
      if (this.rrMultiplier() === null) {
        this.rrMultiplier.set(2);
      }
      this.applyMa44Levels();
    } else {
      const def = this.defaultEntry();
      if (this.bars().length === 0) {
        this.entry.set(def);
        this.stopLoss.set(Number((def * 0.96).toFixed(2)));
        this.target.set(Number((def * 1.08).toFixed(2)));
      }
    }
  }

  applyMa44Levels(): void {
    if (this.bars().length === 0) {
      const def = this.defaultEntry();
      this.entry.set(def);
      this.stopLoss.set(Number((def * 0.96).toFixed(2)));
      this.target.set(Number((def * 1.08).toFixed(2)));
      return;
    }
    const setup = analyze44MaSetup(this.bars(), this.buffer(), this.rrMultiplier() ?? 2);
    this.entry.set(setup.suggestedEntry);
    this.stopLoss.set(setup.suggestedStopLoss);
    this.target.set(setup.suggestedTarget);
  }

  applyRrPreset(mult: number): void {
    this.rrMultiplier.set(mult);
    this.syncTargetToRr(mult);
  }

  onBufferInput(e: Event): void {
    const val = this.parseNonNeg(e);
    this.buffer.set(val);
    if (this.strategyMode() === '44ma' && this.bars().length > 0) {
      const setup = analyze44MaSetup(this.bars(), val, this.rrMultiplier() ?? 2);
      this.entry.set(setup.suggestedEntry);
      this.stopLoss.set(setup.suggestedStopLoss);
      this.target.set(setup.suggestedTarget);
    }
  }

  onEntryInput(e: Event): void {
    this.entry.set(this.parseNonNeg(e));
    const rr = this.rrMultiplier();
    if (this.strategyMode() === '44ma' && rr !== null) {
      this.syncTargetToRr(rr);
    }
  }

  onStopLossInput(e: Event): void {
    this.stopLoss.set(this.parseNonNeg(e));
    const rr = this.rrMultiplier();
    if (this.strategyMode() === '44ma' && rr !== null) {
      this.syncTargetToRr(rr);
    }
  }

  onTargetInput(e: Event): void {
    this.rrMultiplier.set(null);
    this.target.set(this.parseNonNeg(e));
  }

  onNonNegNum(sig: ReturnType<typeof signal<number>>, e: Event): void {
    sig.set(this.parseNonNeg(e));
  }

  private syncTargetToRr(mult: number): void {
    const risk = this.entry() - this.stopLoss();
    if (risk > 0) {
      this.target.set(Number((this.entry() + risk * mult).toFixed(2)));
    }
  }

  formatInr(val: number): string {
    return Number.isInteger(val) ? val.toFixed(0) : val.toFixed(2);
  }

  private parseNonNeg(e: Event): number {
    const n = Number((e.target as HTMLInputElement).value);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  }
}
