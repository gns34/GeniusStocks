import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  input,
  output,
  signal,
} from '@angular/core';
import {
  IndicatorConfig,
  IndicatorKind,
  IndicatorSource,
  MaMethod,
  PivotType,
} from '../../../types';
import {
  defaultIndicator,
  formatIndicatorTitle,
  normalizeIndicatorConfig,
} from '../../../utils/indicators';
import {
  StrategyStyle,
  YOUTUBER_STRATEGIES,
  YoutuberStrategy,
  buildStrategyIndicators,
  formatStrategyIndicatorLabel,
} from '../../constants/youtuber-strategies';
import { IconComponent } from '../icon/icon.component';

type IndicatorCategory =
  | 'All'
  | 'Popular'
  | 'Trend'
  | 'Oscillators'
  | 'Volatility'
  | 'Volume'
  | 'Levels';

type PrimaryGroupCategory = 'Trend' | 'Oscillators' | 'Volatility' | 'Volume' | 'Levels';
type ModalTabId = IndicatorCategory | 'YouTuber Strategies' | 'SSRN Research';

const PRIMARY_GROUPS: PrimaryGroupCategory[] = [
  'Trend',
  'Oscillators',
  'Volatility',
  'Volume',
  'Levels',
];

const STRATEGY_GROUP_ORDER: StrategyStyle[] = [
  'Swing',
  'Intraday',
  'Scalping',
  'Trend',
  'Reversal',
  'SSRN',
];

interface CatalogEntry {
  id: string;
  kind: IndicatorKind;
  label: string;
  shortLabel: string;
  desc: string;
  placement: 'overlay' | 'below';
  categories: IndicatorCategory[];
  presetOverrides?: Partial<IndicatorConfig>;
}

const INDICATOR_CATALOG: CatalogEntry[] = [
  {
    id: 'ma-44-sma',
    kind: 'MA',
    label: 'Moving Average (44 SMA)',
    shortLabel: '44 SMA',
    desc: 'Default 44-period Simple Moving Average trend overlay',
    placement: 'overlay',
    categories: ['Popular', 'Trend'],
    presetOverrides: { length: 44, maType: 'SMA', color: '#2962FF' },
  },
  {
    id: 'ma-20-ema',
    kind: 'MA',
    label: 'Exponential Moving Average (20 EMA)',
    shortLabel: '20 EMA',
    desc: 'Fast-reacting Exponential Moving Average',
    placement: 'overlay',
    categories: ['Popular', 'Trend'],
    presetOverrides: { length: 20, maType: 'EMA', color: '#FF6D00' },
  },
  {
    id: 'ma-200-sma',
    kind: 'MA',
    label: 'Moving Average (200 SMA)',
    shortLabel: '200 SMA',
    desc: 'Long-term institutional trend baseline',
    placement: 'overlay',
    categories: ['Popular', 'Trend'],
    presetOverrides: { length: 200, maType: 'SMA', color: '#AB47BC' },
  },
  {
    id: 'bb',
    kind: 'BB',
    label: 'Bollinger Bands (BB)',
    shortLabel: 'BB',
    desc: '20-period SMA with ±2σ volatility bands',
    placement: 'overlay',
    categories: ['Popular', 'Volatility'],
  },
  {
    id: 'rsi',
    kind: 'RSI',
    label: 'Relative Strength Index (RSI)',
    shortLabel: 'RSI',
    desc: 'Wilder momentum oscillator (70/30 levels)',
    placement: 'below',
    categories: ['Popular', 'Oscillators'],
  },
  {
    id: 'macd',
    kind: 'MACD',
    label: 'MACD (12, 26, 9)',
    shortLabel: 'MACD',
    desc: 'EMA convergence/divergence with 4-color histogram',
    placement: 'below',
    categories: ['Popular', 'Oscillators', 'Trend'],
  },
  {
    id: 'supertrend',
    kind: 'SUPERTREND',
    label: 'Supertrend',
    shortLabel: 'Supertrend',
    desc: 'ATR-based bullish/bearish trend-following overlay',
    placement: 'overlay',
    categories: ['Popular', 'Trend'],
  },
  {
    id: 'vwap',
    kind: 'VWAP',
    label: 'VWAP (Volume Weighted Avg Price)',
    shortLabel: 'VWAP',
    desc: 'Session/period volume-weighted benchmark price',
    placement: 'overlay',
    categories: ['Popular', 'Volume', 'Trend'],
  },
  {
    id: 'sco',
    kind: 'SCO',
    label: 'Stochastic Oscillator',
    shortLabel: 'Stoch',
    desc: '%K / %D momentum oscillator (80/20 levels)',
    placement: 'below',
    categories: ['Popular', 'Oscillators'],
  },
  {
    id: 'adx',
    kind: 'ADX',
    label: 'Average Directional Index (ADX / DMI)',
    shortLabel: 'ADX',
    desc: 'Wilder ADX trend strength with +DI and -DI',
    placement: 'below',
    categories: ['Popular', 'Trend', 'Oscillators'],
  },
  {
    id: 'ichimoku',
    kind: 'ICHIMOKU',
    label: 'Ichimoku Cloud',
    shortLabel: 'Ichimoku',
    desc: 'Tenkan, Kijun, Chikou & shaded Kumo cloud',
    placement: 'overlay',
    categories: ['Popular', 'Trend'],
  },
  {
    id: 'psar',
    kind: 'PSAR',
    label: 'Parabolic SAR',
    shortLabel: 'PSAR',
    desc: 'Trailing stop-and-reverse trend dots',
    placement: 'overlay',
    categories: ['Trend'],
  },
  {
    id: 'donchian',
    kind: 'DONCHIAN',
    label: 'Donchian Channels',
    shortLabel: 'Donchian',
    desc: 'N-bar highest high / lowest low breakout channel',
    placement: 'overlay',
    categories: ['Volatility', 'Trend'],
  },
  {
    id: 'keltner',
    kind: 'KELTNER',
    label: 'Keltner Channels',
    shortLabel: 'Keltner',
    desc: 'EMA midline with ATR volatility envelope',
    placement: 'overlay',
    categories: ['Volatility'],
  },
  {
    id: 'atr',
    kind: 'ATR',
    label: 'Average True Range (ATR)',
    shortLabel: 'ATR',
    desc: 'Wilder volatility measurement below chart',
    placement: 'below',
    categories: ['Popular', 'Volatility'],
  },
  {
    id: 'cci',
    kind: 'CCI',
    label: 'Commodity Channel Index (CCI)',
    shortLabel: 'CCI',
    desc: 'Cyclical momentum oscillator (±100 bands)',
    placement: 'below',
    categories: ['Oscillators'],
  },
  {
    id: 'willr',
    kind: 'WILLR',
    label: 'Williams %R',
    shortLabel: 'Williams %R',
    desc: 'Overbought/oversold range oscillator (-20/-80)',
    placement: 'below',
    categories: ['Oscillators'],
  },
  {
    id: 'mfi',
    kind: 'MFI',
    label: 'Money Flow Index (MFI)',
    shortLabel: 'MFI',
    desc: 'Volume-weighted RSI oscillator (80/20 levels)',
    placement: 'below',
    categories: ['Oscillators', 'Volume'],
  },
  {
    id: 'roc',
    kind: 'ROC',
    label: 'Rate of Change (ROC)',
    shortLabel: 'ROC',
    desc: 'Percentage price momentum oscillator around 0%',
    placement: 'below',
    categories: ['Oscillators'],
  },
  {
    id: 'obv',
    kind: 'OBV',
    label: 'On-Balance Volume (OBV)',
    shortLabel: 'OBV',
    desc: 'Cumulative buying/selling volume pressure',
    placement: 'below',
    categories: ['Volume'],
  },
  {
    id: 'cmf',
    kind: 'CMF',
    label: 'Chaikin Money Flow (CMF)',
    shortLabel: 'CMF',
    desc: 'Accumulation/distribution volume oscillator',
    placement: 'below',
    categories: ['Volume'],
  },
  {
    id: 'pivot',
    kind: 'PIVOT',
    label: 'Pivot Points Standard',
    shortLabel: 'Pivots',
    desc: 'Classic / Fibonacci / Camarilla P, R1-R3, S1-S3',
    placement: 'overlay',
    categories: ['Popular', 'Levels'],
  },
  {
    id: 'zigzag',
    kind: 'ZIGZAG',
    label: 'ZigZag',
    shortLabel: 'ZigZag',
    desc: 'Swing pivot filter by deviation % and depth',
    placement: 'overlay',
    categories: ['Levels', 'Trend'],
  },
  {
    id: 'keyzone',
    kind: 'KEYZONE',
    label: 'KeyZone S/R',
    shortLabel: 'KeyZone',
    desc: 'Clustered supply & demand swing zones',
    placement: 'overlay',
    categories: ['Levels'],
  },
];

const CATEGORIES: IndicatorCategory[] = [
  'All',
  'Popular',
  'Trend',
  'Oscillators',
  'Volatility',
  'Volume',
  'Levels',
];

const STRATEGY_STYLES: ('All' | StrategyStyle)[] = [
  'All',
  'Swing',
  'Intraday',
  'Scalping',
  'Trend',
  'Reversal',
  'SSRN',
];

const QUICK_COLORS = [
  '#2962FF',
  '#FF6D00',
  '#26A69A',
  '#EF5350',
  '#AB47BC',
  '#26C6DA',
  '#FDD835',
  '#EC407A',
];

const SOURCES: { value: IndicatorSource; label: string }[] = [
  { value: 'close', label: 'Close' },
  { value: 'open', label: 'Open' },
  { value: 'high', label: 'High' },
  { value: 'low', label: 'Low' },
  { value: 'hl2', label: 'HL2 (H+L)/2' },
  { value: 'hlc3', label: 'HLC3 (H+L+C)/3' },
  { value: 'ohlc4', label: 'OHLC4 (O+H+L+C)/4' },
];

@Component({
  selector: 'app-indicator-modal',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `:host { display: contents; }`,
  template: `
    <div class="modal-backdrop" (click)="closeModal.emit()">
      <div
        class="ks-modal"
        [class.wide]="!isEditOnly()"
        [class.ind-modal]="!isEditOnly()"
        (click)="$event.stopPropagation()"
      >
        <div class="ks-modal-header">
          <span>
            @if (isEditOnly()) {
              Indicator Settings — {{ formattedDraftTitle() }}
            } @else {
              Indicators &amp; Overlays
            }
          </span>
          <button class="ks-close" aria-label="Close" (click)="closeModal.emit()">×</button>
        </div>

        @if (isEditOnly()) {
          <!-- Direct Edit Settings Mode (TradingView-style Inputs & Style) -->
          <div class="ks-modal-body">
            @if (internalEditingId()) {
              <div class="ind-edit-banner">
                <button type="button" class="ks-btn small" (click)="exitInternalEdit()">
                  ← Back to Indicators
                </button>
                <span class="ind-placement-pill" [class.below]="draft().placement === 'below'">
                  {{ draft().placement === 'overlay' ? 'Overlay' : 'Sub-Pane' }}
                </span>
              </div>
            }

            <div class="ind-config-grid">
              @if (draft().kind === 'MA') {
                <label class="ks-field">
                  <span>MA Type</span>
                  <select [value]="draft().maType ?? 'SMA'" (change)="setMaType($event)">
                    <option value="SMA">Simple (SMA)</option>
                    <option value="EMA">Exponential (EMA)</option>
                    <option value="WMA">Weighted (WMA)</option>
                    <option value="RMA">Smoothed (RMA)</option>
                  </select>
                </label>
                <label class="ks-field">
                  <span>Length</span>
                  <input
                    type="number"
                    min="1"
                    max="500"
                    [value]="draft().length"
                    (input)="setNumber('length', $event)"
                  />
                </label>
                <div class="ind-preset-chips">
                  <span class="ind-chip-label">Quick:</span>
                  @for (len of [9, 20, 44, 50, 100, 200]; track len) {
                    <button
                      type="button"
                      class="ks-mw-chip"
                      [class.active]="draft().length === len"
                      (click)="setDraftField('length', len)"
                    >
                      {{ len }}
                    </button>
                  }
                </div>
              } @else if (draft().kind === 'MACD') {
                <label class="ks-field">
                  <span>Fast Length</span>
                  <input
                    type="number"
                    min="1"
                    max="200"
                    [value]="draft().fastLength ?? draft().length"
                    (input)="setMacdPart('fastLength', $event)"
                  />
                </label>
                <label class="ks-field">
                  <span>Slow Length</span>
                  <input
                    type="number"
                    min="2"
                    max="300"
                    [value]="draft().slowLength ?? draft().param2"
                    (input)="setMacdPart('slowLength', $event)"
                  />
                </label>
                <label class="ks-field">
                  <span>Signal Smoothing</span>
                  <input
                    type="number"
                    min="1"
                    max="100"
                    [value]="draft().signalLength ?? draft().param3"
                    (input)="setMacdPart('signalLength', $event)"
                  />
                </label>
              } @else if (draft().kind === 'SCO') {
                <label class="ks-field">
                  <span>%K Length</span>
                  <input
                    type="number"
                    min="1"
                    max="200"
                    [value]="draft().length"
                    (input)="setNumber('length', $event)"
                  />
                </label>
                <label class="ks-field">
                  <span>%K Smoothing</span>
                  <input
                    type="number"
                    min="1"
                    max="50"
                    [value]="draft().smoothK ?? 1"
                    (input)="setNumber('smoothK', $event)"
                  />
                </label>
                <label class="ks-field">
                  <span>%D Smoothing</span>
                  <input
                    type="number"
                    min="1"
                    max="50"
                    [value]="draft().smoothD ?? 3"
                    (input)="setNumber('smoothD', $event)"
                  />
                </label>
                <label class="ks-field">
                  <span>Overbought Level</span>
                  <input
                    type="number"
                    min="50"
                    max="99"
                    [value]="draft().param2"
                    (input)="setNumber('param2', $event)"
                  />
                </label>
                <label class="ks-field">
                  <span>Oversold Level</span>
                  <input
                    type="number"
                    min="1"
                    max="49"
                    [value]="draft().param3"
                    (input)="setNumber('param3', $event)"
                  />
                </label>
              } @else if (draft().kind === 'ADX') {
                <label class="ks-field">
                  <span>DI Length</span>
                  <input
                    type="number"
                    min="1"
                    max="200"
                    [value]="draft().length"
                    (input)="setNumber('length', $event)"
                  />
                </label>
                <label class="ks-field">
                  <span>ADX Smoothing</span>
                  <input
                    type="number"
                    min="1"
                    max="200"
                    [value]="draft().adxSmoothing ?? draft().length"
                    (input)="setNumber('adxSmoothing', $event)"
                  />
                </label>
                <label class="ks-field">
                  <span>Trend Threshold</span>
                  <input
                    type="number"
                    min="5"
                    max="80"
                    [value]="draft().param2"
                    (input)="setNumber('param2', $event)"
                  />
                </label>
              } @else if (draft().kind === 'PIVOT') {
                <label class="ks-field">
                  <span>Pivot Type</span>
                  <select [value]="draft().pivotType ?? 'classic'" (change)="setPivotType($event)">
                    <option value="classic">Traditional (Classic)</option>
                    <option value="fibonacci">Fibonacci</option>
                    <option value="camarilla">Camarilla</option>
                  </select>
                </label>
                <label class="ks-field">
                  <span>Anchor Period (Bars)</span>
                  <input
                    type="number"
                    min="2"
                    max="250"
                    [value]="draft().length"
                    (input)="setNumber('length', $event)"
                  />
                </label>
                <label class="ks-field">
                  <span>Pivot Levels (R/S Pairs)</span>
                  <select [value]="draft().param2" (change)="setNumber('param2', $event)">
                    <option [value]="1">P + R1 / S1</option>
                    <option [value]="2">P + R1..R2 / S1..S2</option>
                    <option [value]="3">P + R1..R3 / S1..S3</option>
                  </select>
                </label>
              } @else if (draft().kind === 'VWAP') {
                <label class="ks-field">
                  <span>StdDev Bands</span>
                  <select [value]="draft().param2" (change)="setNumber('param2', $event)">
                    <option [value]="0">None (VWAP Line Only)</option>
                    <option [value]="1">±1.0 StdDev Band</option>
                    <option [value]="2">±2.0 StdDev Band</option>
                  </select>
                </label>
              } @else if (draft().kind === 'ICHIMOKU') {
                <label class="ks-field">
                  <span>Conversion Line (Tenkan)</span>
                  <input
                    type="number"
                    min="2"
                    max="100"
                    [value]="draft().length"
                    (input)="setNumber('length', $event)"
                  />
                </label>
                <label class="ks-field">
                  <span>Base Line (Kijun)</span>
                  <input
                    type="number"
                    min="2"
                    max="200"
                    [value]="draft().param2"
                    (input)="setNumber('param2', $event)"
                  />
                </label>
                <label class="ks-field">
                  <span>Leading Span B</span>
                  <input
                    type="number"
                    min="2"
                    max="300"
                    [value]="draft().param3"
                    (input)="setNumber('param3', $event)"
                  />
                </label>
              } @else if (draft().kind === 'PSAR') {
                <label class="ks-field">
                  <span>Start / Increment AF</span>
                  <input
                    type="number"
                    min="0.005"
                    max="0.2"
                    step="0.005"
                    [value]="draft().param2"
                    (input)="setNumber('param2', $event)"
                  />
                </label>
                <label class="ks-field">
                  <span>Max AF</span>
                  <input
                    type="number"
                    min="0.05"
                    max="0.5"
                    step="0.01"
                    [value]="draft().param3"
                    (input)="setNumber('param3', $event)"
                  />
                </label>
              } @else if (draft().kind === 'OBV') {
                <div class="ind-info-note">
                  On-Balance Volume (OBV) cumulates volume on up closes and subtracts on down closes.
                </div>
              } @else {
                <label class="ks-field">
                  <span>
                    {{
                      draft().kind === 'ZIGZAG'
                        ? 'Depth (Min Pivot Bars)'
                        : draft().kind === 'KEYZONE'
                          ? 'Lookback Bars'
                          : draft().kind === 'SUPERTREND'
                            ? 'ATR Length'
                            : 'Length / Period'
                    }}
                  </span>
                  <input
                    type="number"
                    min="1"
                    max="500"
                    [value]="draft().length"
                    (input)="setNumber('length', $event)"
                  />
                </label>
              }

              @if (supportsSource(draft().kind)) {
                <label class="ks-field">
                  <span>Source</span>
                  <select [value]="draft().source ?? 'close'" (change)="setSource($event)">
                    @for (src of sources; track src.value) {
                      <option [value]="src.value">{{ src.label }}</option>
                    }
                  </select>
                </label>
              }

              @if (
                draft().kind === 'BB' ||
                draft().kind === 'KELTNER' ||
                draft().kind === 'SUPERTREND' ||
                draft().kind === 'ZIGZAG' ||
                draft().kind === 'KEYZONE' ||
                draft().kind === 'RSI' ||
                draft().kind === 'CCI' ||
                draft().kind === 'WILLR' ||
                draft().kind === 'MFI'
              ) {
                <label class="ks-field">
                  <span>
                    {{
                      draft().kind === 'BB' || draft().kind === 'KELTNER'
                        ? 'StdDev / ATR Multiplier'
                        : draft().kind === 'SUPERTREND'
                          ? 'Factor (Multiplier)'
                          : draft().kind === 'ZIGZAG'
                            ? 'Deviation %'
                            : draft().kind === 'KEYZONE'
                              ? 'Zone Width %'
                              : 'Overbought Level'
                    }}
                  </span>
                  <input
                    type="number"
                    step="0.1"
                    [value]="draft().param2"
                    (input)="setNumber('param2', $event)"
                  />
                </label>
              }

              @if (
                draft().kind === 'RSI' ||
                draft().kind === 'CCI' ||
                draft().kind === 'WILLR' ||
                draft().kind === 'MFI' ||
                draft().kind === 'KEYZONE' ||
                draft().kind === 'KELTNER'
              ) {
                <label class="ks-field">
                  <span>
                    {{
                      draft().kind === 'KEYZONE'
                        ? 'Max Zones per Side'
                        : draft().kind === 'KELTNER'
                          ? 'ATR Length'
                          : 'Oversold Level'
                    }}
                  </span>
                  <input
                    type="number"
                    [value]="draft().param3"
                    (input)="setNumber('param3', $event)"
                  />
                </label>
              }
            </div>

            <div class="ind-style-box">
              <div class="ind-style-row">
                <span>Primary Color</span>
                <div class="ind-color-controls">
                  <div class="ind-swatches">
                    @for (sw of quickColors; track sw) {
                      <button
                        type="button"
                        class="ind-swatch-btn"
                        [style.background]="sw"
                        [class.active]="draft().color.toUpperCase() === sw"
                        [title]="sw"
                        (click)="setDraftField('color', sw)"
                      ></button>
                    }
                  </div>
                  <div class="color-input-wrap">
                    <input type="color" [value]="draft().color" (input)="setColor('color', $event)" />
                    <code>{{ draft().color }}</code>
                  </div>
                </div>
              </div>

              @if (hasSecondaryColor(draft().kind)) {
                <div class="ind-style-row">
                  <span>{{ secondaryColorLabel(draft().kind) }}</span>
                  <div class="color-input-wrap">
                    <input
                      type="color"
                      [value]="draft().secondaryColor || '#FF6D00'"
                      (input)="setColor('secondaryColor', $event)"
                    />
                    <code>{{ draft().secondaryColor || '#FF6D00' }}</code>
                  </div>
                </div>
              }

              <div class="ind-style-row">
                <span>Line Thickness ({{ (draft().lineWidth ?? 1.6).toFixed(1) }}px)</span>
                <input
                  type="range"
                  min="1"
                  max="3.5"
                  step="0.1"
                  [value]="draft().lineWidth ?? 1.6"
                  (input)="setNumber('lineWidth', $event)"
                />
              </div>

              <label class="ks-checkbox">
                <input
                  type="checkbox"
                  [checked]="draft().enabled"
                  (change)="setEnabled($event)"
                />
                <span>Visible on Chart</span>
              </label>
            </div>
          </div>

          <div class="ks-modal-footer ind-footer-split">
            <div style="display: flex; gap: 6px">
              <button type="button" class="ks-btn" (click)="resetDraftDefaults()">Defaults</button>
              @if (editing() || internalEditingId()) {
                <button type="button" class="ks-btn danger" (click)="deleteEdited()">Remove</button>
              }
            </div>
            <div style="display: flex; gap: 8px">
              <button type="button" class="ks-btn primary" (click)="submitEdit()">Okay</button>
              <button type="button" class="ks-btn" (click)="closeModal.emit()">Cancel</button>
            </div>
          </div>
        } @else {
          <!-- Category Tabs (All, Popular, Trend, Oscillators, Volatility, Volume, Levels, YouTuber Strategies) -->
          <div class="ind-modal-tabs" role="tablist">
            @for (tab of topTabs(); track tab.id) {
              <button
                type="button"
                role="tab"
                class="ind-modal-tab"
                [class.active]="activeTab() === tab.id"
                [attr.aria-selected]="activeTab() === tab.id"
                (click)="selectTopTab(tab.id)"
              >
                <span>{{ tab.label }}</span>
                <span class="ind-tab-count">{{ tab.count }}</span>
              </button>
            }
          </div>

          <div class="ks-modal-body ind-browser-body">
            @if (activeTab() !== 'YouTuber Strategies' && activeTab() !== 'SSRN Research') {
              <div class="ind-search-row">
                <div class="ind-search-box">
                  <app-icon name="search" [size]="14" />
                  <input
                    type="text"
                    placeholder="Search indicators in {{ activeTab() }} (e.g. 44 SMA, RSI, MACD, Supertrend, VWAP...)"
                    [value]="searchQuery()"
                    (input)="onSearchInput($event)"
                  />
                  @if (searchQuery()) {
                    <button
                      type="button"
                      class="ks-icon-btn"
                      title="Clear search"
                      (click)="searchQuery.set('')"
                    >
                      <app-icon name="close" [size]="12" />
                    </button>
                  }
                </div>
              </div>

              <div class="ind-split-layout">
                <!-- Left: Categorized Indicator Catalog -->
                <div class="ind-catalog-pane">
                  <div class="ind-pane-title">
                    <span>{{ activeTab() }} Indicators ({{ filteredCatalog().length }})</span>
                    <span style="opacity: 0.65; font-weight: 400">Click + to add</span>
                  </div>
                  <div class="ind-catalog-list">
                    @for (grp of groupedCatalog(); track grp.category) {
                      @if (grp.showHeader) {
                        <div class="ind-group-header">
                          <span>{{ grp.category }}</span>
                          <span>{{ grp.items.length }}</span>
                        </div>
                      }
                      @for (item of grp.items; track item.id) {
                        <div
                          class="ind-catalog-row"
                          [class.selected]="selectedEntryId() === item.id"
                          (click)="selectCatalogEntry(item)"
                        >
                          <div class="ind-catalog-info">
                            <div class="ind-catalog-name">
                              <span>{{ item.label }}</span>
                              <span class="ind-placement-pill" [class.below]="item.placement === 'below'">
                                {{ item.placement === 'overlay' ? 'Overlay' : 'Pane' }}
                              </span>
                            </div>
                            <div class="ind-catalog-desc">{{ item.desc }}</div>
                          </div>
                          <button
                            type="button"
                            class="ks-btn small primary"
                            title="Add {{ item.shortLabel }} to chart"
                            (click)="quickAdd(item, $event)"
                          >
                            + Add
                          </button>
                        </div>
                      }
                    }
                    @if (filteredCatalog().length === 0) {
                      <div class="ks-list-empty">No matching indicators in {{ activeTab() }}.</div>
                    }
                  </div>
                </div>

                <!-- Right: Selected Config + Active Indicators -->
                <div class="ind-side-pane">
                  <div class="ind-config-card">
                    <div class="ind-pane-title">
                      <span>Configure: {{ formattedDraftTitle() }}</span>
                      <span class="ind-placement-pill" [class.below]="draft().placement === 'below'">
                        {{ draft().placement === 'overlay' ? 'Overlay' : 'Pane' }}
                      </span>
                    </div>

                    <div class="ind-config-compact">
                      @if (draft().kind === 'MA') {
                        <label class="ks-field">
                          <span>MA Type</span>
                          <select [value]="draft().maType ?? 'SMA'" (change)="setMaType($event)">
                            <option value="SMA">Simple (SMA)</option>
                            <option value="EMA">Exponential (EMA)</option>
                            <option value="WMA">Weighted (WMA)</option>
                            <option value="RMA">Smoothed (RMA)</option>
                          </select>
                        </label>
                        <label class="ks-field">
                          <span>Length</span>
                          <input
                            type="number"
                            min="1"
                            max="500"
                            [value]="draft().length"
                            (input)="setNumber('length', $event)"
                          />
                        </label>
                      } @else if (draft().kind === 'MACD') {
                        <label class="ks-field">
                          <span>Fast</span>
                          <input
                            type="number"
                            min="1"
                            max="200"
                            [value]="draft().fastLength ?? 12"
                            (input)="setMacdPart('fastLength', $event)"
                          />
                        </label>
                        <label class="ks-field">
                          <span>Slow</span>
                          <input
                            type="number"
                            min="2"
                            max="300"
                            [value]="draft().slowLength ?? 26"
                            (input)="setMacdPart('slowLength', $event)"
                          />
                        </label>
                        <label class="ks-field">
                          <span>Signal</span>
                          <input
                            type="number"
                            min="1"
                            max="100"
                            [value]="draft().signalLength ?? 9"
                            (input)="setMacdPart('signalLength', $event)"
                          />
                        </label>
                      } @else if (draft().kind === 'SCO') {
                        <label class="ks-field">
                          <span>%K Len</span>
                          <input
                            type="number"
                            min="1"
                            max="200"
                            [value]="draft().length"
                            (input)="setNumber('length', $event)"
                          />
                        </label>
                        <label class="ks-field">
                          <span>%K Smooth</span>
                          <input
                            type="number"
                            min="1"
                            max="50"
                            [value]="draft().smoothK ?? 1"
                            (input)="setNumber('smoothK', $event)"
                          />
                        </label>
                        <label class="ks-field">
                          <span>%D Smooth</span>
                          <input
                            type="number"
                            min="1"
                            max="50"
                            [value]="draft().smoothD ?? 3"
                            (input)="setNumber('smoothD', $event)"
                          />
                        </label>
                      } @else if (draft().kind === 'PIVOT') {
                        <label class="ks-field">
                          <span>Pivot Type</span>
                          <select
                            [value]="draft().pivotType ?? 'classic'"
                            (change)="setPivotType($event)"
                          >
                            <option value="classic">Classic</option>
                            <option value="fibonacci">Fibonacci</option>
                            <option value="camarilla">Camarilla</option>
                          </select>
                        </label>
                        <label class="ks-field">
                          <span>Period</span>
                          <input
                            type="number"
                            min="2"
                            max="250"
                            [value]="draft().length"
                            (input)="setNumber('length', $event)"
                          />
                        </label>
                      } @else if (draft().kind === 'VWAP') {
                        <label class="ks-field">
                          <span>StdDev Bands</span>
                          <select [value]="draft().param2" (change)="setNumber('param2', $event)">
                            <option [value]="0">None</option>
                            <option [value]="1">±1.0σ</option>
                            <option [value]="2">±2.0σ</option>
                          </select>
                        </label>
                      } @else if (draft().kind === 'OBV') {
                        <div class="ind-info-note">Cumulative Up/Down Volume Flow</div>
                      } @else {
                        <label class="ks-field">
                          <span>
                            {{
                              draft().kind === 'ZIGZAG'
                                ? 'Depth'
                                : draft().kind === 'PSAR'
                                  ? 'Step AF'
                                  : 'Length'
                            }}
                          </span>
                          <input
                            type="number"
                            [step]="draft().kind === 'PSAR' ? 0.005 : 1"
                            [value]="draft().kind === 'PSAR' ? draft().param2 : draft().length"
                            (input)="
                              setNumber(draft().kind === 'PSAR' ? 'param2' : 'length', $event)
                            "
                          />
                        </label>
                        @if (
                          draft().kind === 'BB' ||
                          draft().kind === 'KELTNER' ||
                          draft().kind === 'SUPERTREND' ||
                          draft().kind === 'ZIGZAG' ||
                          draft().kind === 'RSI' ||
                          draft().kind === 'ADX'
                        ) {
                          <label class="ks-field">
                            <span>
                              {{
                                draft().kind === 'BB' || draft().kind === 'KELTNER'
                                  ? 'Multiplier'
                                  : draft().kind === 'SUPERTREND'
                                    ? 'Factor'
                                    : draft().kind === 'ZIGZAG'
                                      ? 'Deviation %'
                                      : draft().kind === 'ADX'
                                        ? 'Threshold'
                                        : 'Overbought'
                              }}
                            </span>
                            <input
                              type="number"
                              step="0.1"
                              [value]="draft().param2"
                              (input)="setNumber('param2', $event)"
                            />
                          </label>
                        }
                      }
                    </div>

                    <div class="ind-config-actions">
                      <div class="color-input-wrap">
                        <input type="color" [value]="draft().color" (input)="setColor('color', $event)" />
                        <code>{{ draft().color }}</code>
                      </div>
                      <button type="button" class="ks-btn primary" (click)="addConfigured()">
                        Add to Chart
                      </button>
                    </div>
                  </div>

                  <!-- Active Indicators on Chart -->
                  <div class="ind-active-card">
                    <div class="ind-pane-title">
                      <span>Active on Chart ({{ activeIndicators().length }})</span>
                      @if (justAddedMsg()) {
                        <span class="ind-added-toast">{{ justAddedMsg() }}</span>
                      }
                    </div>
                    <div class="ind-active-list">
                      @for (ind of activeIndicators(); track ind.id) {
                        <div class="ks-list-item" [class.ind-hidden]="!ind.enabled">
                          <div style="display: flex; align-items: center; gap: 6px; min-width: 0">
                            <span
                              style="width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0"
                              [style.background]="ind.color"
                            ></span>
                            <span class="ind-active-name">{{ formatTitle(ind) }}</span>
                          </div>
                          <div class="ks-ind-actions">
                            <button
                              type="button"
                              class="ks-icon-btn"
                              [title]="ind.enabled ? 'Hide Indicator' : 'Show Indicator'"
                              (click)="toggleIndicator.emit(ind.id)"
                            >
                              <app-icon [name]="ind.enabled ? 'eye' : 'eye-off'" [size]="14" />
                            </button>
                            <button
                              type="button"
                              class="ks-icon-btn"
                              title="Indicator Settings"
                              (click)="startInternalEdit(ind)"
                            >
                              <app-icon name="gear" [size]="14" />
                            </button>
                            <button
                              type="button"
                              class="ks-icon-btn"
                              title="Remove Indicator"
                              (click)="deleteIndicator.emit(ind.id)"
                            >
                              <app-icon name="trash" [size]="14" />
                            </button>
                          </div>
                        </div>
                      }
                      @if (activeIndicators().length === 0) {
                        <div class="ks-list-empty">No indicators on this chart yet.</div>
                      }
                    </div>
                  </div>
                </div>
              </div>
            } @else {
              <!-- YouTuber Strategies / SSRN Research Tab -->
              <div class="ind-search-row">
                <div class="ind-search-box">
                  <app-icon name="search" [size]="14" />
                  <input
                    type="text"
                    [placeholder]="
                      activeTab() === 'SSRN Research'
                        ? 'Search SSRN papers, authors, or indicators (e.g. Faber, Zarattini, VWAP, RSI-2...)'
                        : 'Search YouTuber or strategy (e.g. Siddharth, Power of Stocks, Minervini, 5 EMA...)'
                    "
                    [value]="strategySearch()"
                    (input)="onStrategySearch($event)"
                  />
                  @if (strategySearch()) {
                    <button
                      type="button"
                      class="ks-icon-btn"
                      title="Clear search"
                      (click)="strategySearch.set('')"
                    >
                      <app-icon name="close" [size]="12" />
                    </button>
                  }
                </div>
                @if (activeTab() === 'YouTuber Strategies') {
                  <div class="ind-cat-strip" role="tablist">
                    @for (stTab of strategyStyleTabs(); track stTab.id) {
                      <button
                        type="button"
                        role="tab"
                        class="ind-cat-pill"
                        [class.active]="selectedStrategyStyle() === stTab.id"
                        [attr.aria-selected]="selectedStrategyStyle() === stTab.id"
                        (click)="selectedStrategyStyle.set(stTab.id)"
                      >
                        {{ stTab.id }} ({{ stTab.count }})
                      </button>
                    }
                  </div>
                }
              </div>

              <div class="ind-split-layout">
                <!-- Left: Strategies List -->
                <div class="ind-catalog-pane">
                  <div class="ind-pane-title">
                    <span>
                      {{ activeTab() === 'SSRN Research' ? 'SSRN Paper Strategies' : 'YouTuber Setups' }}
                      ({{ filteredStrategies().length }})
                    </span>
                    <span style="opacity: 0.65; font-weight: 400">1-click apply</span>
                  </div>
                  <div class="ind-catalog-list">
                    @for (grp of groupedStrategies(); track grp.style) {
                      @if (grp.showHeader) {
                        <div class="ind-group-header">
                          <span>{{ grp.style }} Strategies</span>
                          <span>{{ grp.items.length }}</span>
                        </div>
                      }
                      @for (st of grp.items; track st.id) {
                        <div
                          class="ind-catalog-row ind-strategy-row"
                          [class.selected]="selectedStrategyId() === st.id"
                          (click)="selectedStrategyId.set(st.id)"
                        >
                          <div class="ind-catalog-info">
                            <div class="ind-catalog-name">
                              <span>{{ st.title }}</span>
                              <span class="ind-style-tag">{{ st.style }}</span>
                            </div>
                            <div class="ind-strategy-creator">
                              {{ st.creator }} · {{ st.timeframes }}
                            </div>
                            <div class="ind-strategy-chips">
                              @for (spec of st.indicators; track $index) {
                                <span class="ind-mini-chip">
                                  <span
                                    class="ind-mini-dot"
                                    [style.background]="spec.overrides?.color || '#2962FF'"
                                  ></span>
                                  {{ formatStratInd(spec) }}
                                </span>
                              }
                            </div>
                          </div>
                          <button
                            type="button"
                            class="ks-btn small primary"
                            title="Replace chart indicators with {{ st.title }}"
                            (click)="quickApplyStrategy(st, $event)"
                          >
                            Apply
                          </button>
                        </div>
                      }
                    }
                    @if (filteredStrategies().length === 0) {
                      <div class="ks-list-empty">No matching strategies found.</div>
                    }
                  </div>
                </div>

                <!-- Right: Strategy Playbook + Active Indicators -->
                <div class="ind-side-pane">
                  @if (selectedStrategy(); as strat) {
                    <div class="ind-config-card ind-strategy-detail">
                      <div class="ind-pane-title">
                        <span>{{ strat.creator }}</span>
                        <span class="ind-style-tag">{{ strat.style }}</span>
                      </div>
                      <div class="ind-strategy-heading">{{ strat.title }}</div>
                      <div class="ind-strategy-summary">{{ strat.summary }}</div>
                      <ul class="ind-strategy-rules">
                        @for (rule of strat.rules; track $index) {
                          <li>{{ rule }}</li>
                        }
                      </ul>
                      <div class="ind-strategy-actions">
                        <button
                          type="button"
                          class="ks-btn"
                          title="Add strategy indicators alongside current chart indicators"
                          (click)="applySelectedStrategy(strat, false)"
                        >
                          + Add to Chart
                        </button>
                        <button
                          type="button"
                          class="ks-btn primary"
                          title="Replace current indicators with this strategy setup"
                          (click)="applySelectedStrategy(strat, true)"
                        >
                          Replace &amp; Apply
                        </button>
                      </div>
                    </div>
                  }

                  <div class="ind-active-card">
                    <div class="ind-pane-title">
                      <span>Active on Chart ({{ activeIndicators().length }})</span>
                      @if (justAddedMsg()) {
                        <span class="ind-added-toast">{{ justAddedMsg() }}</span>
                      }
                    </div>
                    <div class="ind-active-list">
                      @for (ind of activeIndicators(); track ind.id) {
                        <div class="ks-list-item" [class.ind-hidden]="!ind.enabled">
                          <div style="display: flex; align-items: center; gap: 6px; min-width: 0">
                            <span
                              style="width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0"
                              [style.background]="ind.color"
                            ></span>
                            <span class="ind-active-name">{{ formatTitle(ind) }}</span>
                          </div>
                          <div class="ks-ind-actions">
                            <button
                              type="button"
                              class="ks-icon-btn"
                              [title]="ind.enabled ? 'Hide Indicator' : 'Show Indicator'"
                              (click)="toggleIndicator.emit(ind.id)"
                            >
                              <app-icon [name]="ind.enabled ? 'eye' : 'eye-off'" [size]="14" />
                            </button>
                            <button
                              type="button"
                              class="ks-icon-btn"
                              title="Indicator Settings"
                              (click)="startInternalEdit(ind)"
                            >
                              <app-icon name="gear" [size]="14" />
                            </button>
                            <button
                              type="button"
                              class="ks-icon-btn"
                              title="Remove Indicator"
                              (click)="deleteIndicator.emit(ind.id)"
                            >
                              <app-icon name="trash" [size]="14" />
                            </button>
                          </div>
                        </div>
                      }
                      @if (activeIndicators().length === 0) {
                        <div class="ks-list-empty">No indicators on this chart yet.</div>
                      }
                    </div>
                  </div>
                </div>
              </div>
            }
          </div>

          <div class="ks-modal-footer">
            <button type="button" class="ks-btn primary" (click)="closeModal.emit()">Done</button>
          </div>
        }
      </div>
    </div>
  `,
})
export class IndicatorModalComponent {
  readonly editing = input<IndicatorConfig | null>(null);
  readonly activeIndicators = input<IndicatorConfig[]>([]);

  readonly editIndicator = output<IndicatorConfig>();
  readonly toggleIndicator = output<string>();
  readonly deleteIndicator = output<string>();
  readonly saveIndicator = output<IndicatorConfig>();
  readonly applyStrategy = output<{ indicators: IndicatorConfig[]; replace: boolean }>();
  readonly closeModal = output<void>();

  readonly categories = CATEGORIES;
  readonly strategyStyles = STRATEGY_STYLES;
  readonly allStrategies = YOUTUBER_STRATEGIES;
  readonly quickColors = QUICK_COLORS;
  readonly sources = SOURCES;

  readonly activeTab = signal<ModalTabId>('All');
  readonly searchQuery = signal<string>('');
  readonly selectedEntryId = signal<string>('ma-44-sma');
  readonly strategySearch = signal<string>('');
  readonly selectedStrategyStyle = signal<'All' | StrategyStyle>('All');
  readonly selectedStrategyId = signal<string>(YOUTUBER_STRATEGIES[0].id);
  readonly internalEditingId = signal<string | null>(null);
  readonly justAddedMsg = signal<string>('');

  readonly draft = signal<IndicatorConfig>(defaultIndicator('MA'));

  readonly isEditOnly = computed(
    () => this.editing() !== null || this.internalEditingId() !== null
  );

  readonly formattedDraftTitle = computed(() => formatIndicatorTitle(this.draft()));

  readonly topTabs = computed<{ id: ModalTabId; label: string; count: number }[]>(() => {
    const counts = new Map<IndicatorCategory, number>();
    for (const cat of CATEGORIES) {
      counts.set(
        cat,
        cat === 'All'
          ? INDICATOR_CATALOG.length
          : INDICATOR_CATALOG.filter((e) => e.categories.includes(cat)).length
      );
    }
    const ytCount = YOUTUBER_STRATEGIES.filter((s) => s.style !== 'SSRN').length;
    const ssrnCount = YOUTUBER_STRATEGIES.filter((s) => s.style === 'SSRN').length;
    return [
      ...CATEGORIES.map((cat) => ({ id: cat as ModalTabId, label: cat, count: counts.get(cat) ?? 0 })),
      {
        id: 'YouTuber Strategies' as ModalTabId,
        label: 'YouTuber Strategies',
        count: ytCount,
      },
      {
        id: 'SSRN Research' as ModalTabId,
        label: 'SSRN Research',
        count: ssrnCount,
      },
    ];
  });

  readonly strategyStyleTabs = computed(() => {
    const ytList = YOUTUBER_STRATEGIES.filter((s) => s.style !== 'SSRN');
    return STRATEGY_STYLES.filter((s) => s !== 'SSRN').map((st) => ({
      id: st,
      count: st === 'All' ? ytList.length : ytList.filter((s) => s.style === st).length,
    }));
  });

  readonly filteredCatalog = computed(() => {
    const q = this.searchQuery().trim().toLowerCase();
    const tab = this.activeTab();
    const cat: IndicatorCategory =
      tab === 'YouTuber Strategies' || tab === 'SSRN Research' ? 'All' : tab;
    return INDICATOR_CATALOG.filter((entry) => {
      const catOk = cat === 'All' || entry.categories.includes(cat);
      const qOk =
        !q ||
        entry.label.toLowerCase().includes(q) ||
        entry.shortLabel.toLowerCase().includes(q) ||
        entry.desc.toLowerCase().includes(q) ||
        entry.kind.toLowerCase().includes(q);
      return catOk && qOk;
    });
  });

  readonly groupedCatalog = computed(() => {
    const list = this.filteredCatalog();
    const tab = this.activeTab();
    if (tab !== 'All') {
      return list.length > 0 ? [{ category: tab, showHeader: false, items: list }] : [];
    }
    return PRIMARY_GROUPS.map((grp) => ({
      category: grp,
      showHeader: true,
      items: list.filter((e) => {
        const primary = e.categories.find((c) => c !== 'Popular') ?? 'Trend';
        return primary === grp;
      }),
    })).filter((g) => g.items.length > 0);
  });

  readonly filteredStrategies = computed(() => {
    const q = this.strategySearch().trim().toLowerCase();
    const tab = this.activeTab();
    const st = this.selectedStrategyStyle();
    return YOUTUBER_STRATEGIES.filter((item) => {
      const tabOk =
        tab === 'SSRN Research' ? item.style === 'SSRN' : item.style !== 'SSRN';
      const styleOk = tab === 'SSRN Research' || st === 'All' || item.style === st;
      const qOk =
        !q ||
        item.title.toLowerCase().includes(q) ||
        item.creator.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        item.indicators.some((spec) =>
          formatStrategyIndicatorLabel(spec).toLowerCase().includes(q)
        );
      return tabOk && styleOk && qOk;
    });
  });

  readonly groupedStrategies = computed(() => {
    const list = this.filteredStrategies();
    const tab = this.activeTab();
    const st = this.selectedStrategyStyle();
    if (tab === 'SSRN Research') {
      return list.length > 0 ? [{ style: 'SSRN' as StrategyStyle, showHeader: false, items: list }] : [];
    }
    if (st !== 'All') {
      return list.length > 0 ? [{ style: st, showHeader: false, items: list }] : [];
    }
    return STRATEGY_GROUP_ORDER.filter((g) => g !== 'SSRN')
      .map((grp) => ({
        style: grp,
        showHeader: true,
        items: list.filter((item) => item.style === grp),
      }))
      .filter((g) => g.items.length > 0);
  });

  readonly selectedStrategy = computed(() => {
    const id = this.selectedStrategyId();
    const list = this.filteredStrategies();
    return list.find((s) => s.id === id) ?? list[0] ?? null;
  });

  private toastTimer: number | null = null;

  constructor() {
    effect(() => {
      const ed = this.editing();
      if (ed) {
        this.internalEditingId.set(null);
        this.draft.set(normalizeIndicatorConfig({ ...ed }));
      } else if (!this.internalEditingId()) {
        const entry =
          INDICATOR_CATALOG.find((e) => e.id === this.selectedEntryId()) ?? INDICATOR_CATALOG[0];
        this.draft.set(this.buildFromCatalogEntry(entry));
      }
    });
  }

  private buildFromCatalogEntry(entry: CatalogEntry): IndicatorConfig {
    const base = defaultIndicator(entry.kind);
    return normalizeIndicatorConfig({
      ...base,
      ...(entry.presetOverrides ?? {}),
      id: `${entry.kind}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    });
  }

  private flashAdded(label: string): void {
    this.justAddedMsg.set(`Added ${label}`);
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.justAddedMsg.set('');
      this.toastTimer = null;
    }, 1600);
  }

  formatTitle(ind: IndicatorConfig): string {
    return formatIndicatorTitle(ind);
  }

  selectTopTab(tab: ModalTabId): void {
    this.activeTab.set(tab);
    if (tab === 'YouTuber Strategies' || tab === 'SSRN Research') {
      const list = this.filteredStrategies();
      if (list.length > 0 && !list.some((s) => s.id === this.selectedStrategyId())) {
        this.selectedStrategyId.set(list[0].id);
      }
    } else {
      const list = this.filteredCatalog();
      if (list.length > 0 && !list.some((e) => e.id === this.selectedEntryId())) {
        this.selectCatalogEntry(list[0]);
      }
    }
  }

  onSearchInput(e: Event): void {
    this.searchQuery.set((e.target as HTMLInputElement).value);
  }

  onStrategySearch(e: Event): void {
    this.strategySearch.set((e.target as HTMLInputElement).value);
  }

  formatStratInd = formatStrategyIndicatorLabel;

  quickApplyStrategy(st: YoutuberStrategy, e: Event): void {
    e.stopPropagation();
    this.selectedStrategyId.set(st.id);
    this.applySelectedStrategy(st, true);
  }

  applySelectedStrategy(st: YoutuberStrategy, replace: boolean): void {
    const indicators = buildStrategyIndicators(st);
    this.applyStrategy.emit({ indicators, replace });
    this.flashAdded(`${replace ? 'Applied' : 'Added'} ${st.title}`);
  }

  selectCatalogEntry(entry: CatalogEntry): void {
    this.selectedEntryId.set(entry.id);
    this.draft.set(this.buildFromCatalogEntry(entry));
  }

  quickAdd(entry: CatalogEntry, e: Event): void {
    e.stopPropagation();
    const next = this.buildFromCatalogEntry(entry);
    this.saveIndicator.emit(next);
    this.flashAdded(formatIndicatorTitle(next));
  }

  addConfigured(): void {
    const normalized = normalizeIndicatorConfig({
      ...this.draft(),
      id: `${this.draft().kind}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    });
    this.saveIndicator.emit(normalized);
    this.flashAdded(formatIndicatorTitle(normalized));
  }

  startInternalEdit(ind: IndicatorConfig): void {
    this.internalEditingId.set(ind.id);
    this.draft.set(normalizeIndicatorConfig({ ...ind }));
  }

  exitInternalEdit(): void {
    this.internalEditingId.set(null);
    const entry =
      INDICATOR_CATALOG.find((e) => e.id === this.selectedEntryId()) ?? INDICATOR_CATALOG[0];
    this.draft.set(this.buildFromCatalogEntry(entry));
  }

  resetDraftDefaults(): void {
    const cur = this.draft();
    const fresh = defaultIndicator(cur.kind);
    this.draft.set({ ...fresh, id: cur.id, enabled: cur.enabled });
  }

  deleteEdited(): void {
    const id = this.editing()?.id ?? this.internalEditingId();
    if (!id) return;
    this.deleteIndicator.emit(id);
    if (this.internalEditingId()) {
      this.exitInternalEdit();
    } else {
      this.closeModal.emit();
    }
  }

  submitEdit(): void {
    const normalized = normalizeIndicatorConfig(this.draft());
    this.saveIndicator.emit(normalized);
    if (this.internalEditingId() && !this.editing()) {
      this.exitInternalEdit();
    } else {
      this.closeModal.emit();
    }
  }

  setDraftField<K extends keyof IndicatorConfig>(key: K, value: IndicatorConfig[K]): void {
    this.draft.update((d) => ({ ...d, [key]: value }));
  }

  setNumber(
    key: 'length' | 'param2' | 'param3' | 'smoothK' | 'smoothD' | 'adxSmoothing' | 'lineWidth',
    e: Event
  ): void {
    const raw = (e.target as HTMLInputElement).value.trim();
    if (raw === '') return;
    const val = Number(raw);
    if (!Number.isFinite(val)) return;
    this.draft.update((d) => ({ ...d, [key]: val }));
  }

  setMacdPart(key: 'fastLength' | 'slowLength' | 'signalLength', e: Event): void {
    const raw = (e.target as HTMLInputElement).value.trim();
    if (raw === '') return;
    const val = Number(raw);
    if (!Number.isFinite(val)) return;
    this.draft.update((d) => ({
      ...d,
      [key]: val,
      length: key === 'fastLength' ? val : (d.fastLength ?? d.length),
      param2: key === 'slowLength' ? val : (d.slowLength ?? d.param2),
      param3: key === 'signalLength' ? val : (d.signalLength ?? d.param3),
    }));
  }

  setMaType(e: Event): void {
    const val = (e.target as HTMLSelectElement).value as MaMethod;
    this.draft.update((d) => ({ ...d, maType: val }));
  }

  setPivotType(e: Event): void {
    const val = (e.target as HTMLSelectElement).value as PivotType;
    this.draft.update((d) => ({ ...d, pivotType: val }));
  }

  setSource(e: Event): void {
    const val = (e.target as HTMLSelectElement).value as IndicatorSource;
    this.draft.update((d) => ({ ...d, source: val }));
  }

  setColor(key: 'color' | 'secondaryColor', e: Event): void {
    const val = (e.target as HTMLInputElement).value;
    this.draft.update((d) => ({ ...d, [key]: val }));
  }

  setEnabled(e: Event): void {
    const checked = (e.target as HTMLInputElement).checked;
    this.draft.update((d) => ({ ...d, enabled: checked }));
  }

  supportsSource(kind: IndicatorKind): boolean {
    return (
      kind === 'MA' ||
      kind === 'BB' ||
      kind === 'KELTNER' ||
      kind === 'RSI' ||
      kind === 'MACD' ||
      kind === 'ROC'
    );
  }

  hasSecondaryColor(kind: IndicatorKind): boolean {
    return (
      kind === 'MACD' ||
      kind === 'SCO' ||
      kind === 'SUPERTREND' ||
      kind === 'ADX' ||
      kind === 'KEYZONE' ||
      kind === 'ICHIMOKU' ||
      kind === 'VWAP'
    );
  }

  secondaryColorLabel(kind: IndicatorKind): string {
    switch (kind) {
      case 'MACD':
        return 'Signal Line Color';
      case 'SCO':
        return '%D Line Color';
      case 'SUPERTREND':
        return 'Bearish Color';
      case 'ADX':
        return '+DI Color';
      case 'KEYZONE':
        return 'Demand Zone Color';
      case 'ICHIMOKU':
        return 'Base / Span B Color';
      case 'VWAP':
        return 'Band Color';
      default:
        return 'Secondary Color';
    }
  }
}
