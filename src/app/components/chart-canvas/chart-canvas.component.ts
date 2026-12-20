import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import {
  CandleBar,
  ChartDataSource,
  ChartSettings,
  DrawingObject,
  DrawingProps,
  DrawingToolType,
  IndicatorConfig,
  SkinSettings,
} from '../../../types';
import {
  calcATR,
  calcBollinger,
  calcCCI,
  calcCMF,
  calcDMI,
  calcDonchian,
  calcIchimoku,
  calcKeyZones,
  calcKeltner,
  calcMA,
  calcMACD,
  calcMFI,
  calcOBV,
  calcParabolicSAR,
  calcPivotPoints,
  calcROC,
  calcRSI,
  calcStochastic,
  calcSupertrend,
  calcVWAP,
  calcWilliamsR,
  calcZigZag,
  formatIndicatorTitle,
  normalizeIndicatorConfig,
} from '../../../utils/indicators';
import { IconComponent } from '../icon/icon.component';
import { isLightSkin } from '../../constants/chart-defaults';
import {
  ChartZone,
  clampNumber,
  computeAnchoredZoom,
  computeWheelPan,
  getChartZone,
  hitTestDrawing,
  normalizeWheelDelta,
  renderDrawingGeometry,
} from './chart-interaction.utils';

function formatVolume(vol: number): string {
  if (!Number.isFinite(vol)) return '0';
  const sign = vol < 0 ? '-' : '';
  const abs = Math.abs(vol);
  if (abs === 0) return '0';
  if (abs >= 1e7) return `${sign}${(abs / 1e7).toFixed(2)}Cr`;
  if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(1)}K`;
  return `${sign}${Math.round(abs)}`;
}

function hexToRgba(hex: string, alpha: number): string {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec((hex || '').trim());
  if (!m) return `rgba(41, 98, 255, ${alpha})`;
  let raw = m[1];
  if (raw.length === 3) {
    raw = raw
      .split('')
      .map((c) => c + c)
      .join('');
  }
  const r = parseInt(raw.slice(0, 2), 16);
  const g = parseInt(raw.slice(2, 4), 16);
  const b = parseInt(raw.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

@Component({
  selector: 'app-chart-canvas',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: flex;
      flex: 1;
      min-width: 0;
      min-height: 0;
    }
  `,
  template: `
    <div
      #containerEl
      class="chart-canvas-wrap"
      tabindex="0"
      role="application"
      aria-label="Interactive stock chart"
      style="position: relative; flex: 1; overflow: hidden"
      (keydown)="handleKeyDown($event)"
      (keyup)="handleKeyUp($event)"
      (blur)="handleBlur()"
    >
      <div class="chart-hud-stack" [style.color]="skin().tickColor">
        <div class="chart-ohlc-hud">
          <strong>{{ symbol() }}</strong>
          <span>{{ settings().timeframe }} • {{ settings().dataType }}</span>
          @if (isLoading()) {
            <span style="opacity: 0.8">Loading…</span>
          } @else if (dataSource() === 'yahoo') {
            <span style="opacity: 0.75" title="Delayed market data from Yahoo Finance">Delayed</span>
          } @else if (dataSource() === 'derived') {
            <span style="opacity: 0.75" title="Estimated bars from cached or sample daily data">Est.</span>
          }
          @if (activeBar(); as bar) {
            <span>{{ bar.date }}</span>
            <span>O: <b>{{ bar.open.toFixed(2) }}</b></span>
            <span>H: <b>{{ bar.high.toFixed(2) }}</b></span>
            <span>L: <b>{{ bar.low.toFixed(2) }}</b></span>
            <span>
              C:
              <b [style.color]="bar.close >= bar.open ? skin().upCandle : skin().downCandle">
                {{ bar.close.toFixed(2) }}
              </b>
            </span>
            <span>V: <b>{{ formatVol(bar.volume) }}</b></span>
          }
          @if (draftP1()) {
            <span class="draft-hint">Click second point to finish {{ activeTool() }} (Esc to cancel)…</span>
          }
        </div>

        @if (interactiveLegend() && overlayLegendItems().length > 0) {
          <div class="chart-ind-legend" (pointerdown)="$event.stopPropagation()">
            @for (item of overlayLegendItems(); track item.ind.id) {
              <div class="chart-ind-pill" [class.hidden]="!item.ind.enabled">
                <span class="chart-ind-dot" [style.background]="item.ind.color"></span>
                <span class="chart-ind-title">{{ item.title }}</span>
                @for (val of item.values; track $index) {
                  <span class="chart-ind-val" [style.color]="val.color || item.ind.color">
                    {{ val.text }}
                  </span>
                }
                <span class="chart-ind-btns">
                  <button
                    type="button"
                    class="chart-ind-btn"
                    [title]="item.ind.enabled ? 'Hide' : 'Show'"
                    (click)="toggleIndicator.emit(item.ind.id)"
                  >
                    <app-icon [name]="item.ind.enabled ? 'eye' : 'eye-off'" [size]="12" />
                  </button>
                  <button
                    type="button"
                    class="chart-ind-btn"
                    title="Settings"
                    (click)="editIndicator.emit(item.ind)"
                  >
                    <app-icon name="gear" [size]="12" />
                  </button>
                  <button
                    type="button"
                    class="chart-ind-btn"
                    title="Remove"
                    (click)="deleteIndicator.emit(item.ind.id)"
                  >
                    <app-icon name="close" [size]="12" />
                  </button>
                </span>
              </div>
            }
          </div>
        }
      </div>

      @if (interactiveLegend()) {
        @for (pane of belowPaneLayouts(); track pane.item.ind.id) {
          <div
            class="chart-subpane-header"
            [style.top.px]="pane.top + 2"
            [style.left.px]="padLeft + 6"
            [style.color]="skin().tickColor"
            (pointerdown)="$event.stopPropagation()"
          >
            <span class="chart-ind-dot" [style.background]="pane.item.ind.color"></span>
            <span class="chart-ind-title">{{ pane.title }}</span>
            @for (val of pane.valueParts; track $index) {
              <span class="chart-ind-val" [style.color]="val.color || pane.item.ind.color">
                {{ val.text }}
              </span>
            }
            <span class="chart-ind-btns">
              <button
                type="button"
                class="chart-ind-btn"
                title="Hide"
                (click)="toggleIndicator.emit(pane.item.ind.id)"
              >
                <app-icon name="eye" [size]="12" />
              </button>
              <button
                type="button"
                class="chart-ind-btn"
                title="Settings"
                (click)="editIndicator.emit(pane.item.ind)"
              >
                <app-icon name="gear" [size]="12" />
              </button>
              <button
                type="button"
                class="chart-ind-btn"
                title="Remove"
                (click)="deleteIndicator.emit(pane.item.ind.id)"
              >
                <app-icon name="close" [size]="12" />
              </button>
            </span>
          </div>
        }
      }

      <div class="chart-nav-bar" (pointerdown)="$event.stopPropagation()">
        <button title="Scroll Left (← / Shift+←)" (click)="scrollLeft()">◀</button>
        <button title="Zoom Out (−)" (click)="zoomOut()">−</button>
        <button title="Reset View (0 / R / Double-click)" (click)="resetView()">Reset</button>
        <button title="Zoom In (+)" (click)="zoomIn()">+</button>
        <button title="Scroll Right (→ / Shift+→)" (click)="scrollRight()">▶</button>
      </div>

      <canvas
        #baseCanvas
        [style.width.px]="size().width"
        [style.height.px]="size().height"
        [style.display]="'block'"
        [style.touch-action]="'none'"
        [style.cursor]="canvasCursor()"
        (pointerdown)="handlePointerDown($event)"
        (pointermove)="handlePointerMove($event)"
        (pointerup)="handlePointerUp($event)"
        (pointercancel)="handlePointerCancel($event)"
        (pointerleave)="handlePointerLeave()"
        (contextmenu)="handleContextMenu($event)"
        (dblclick)="handleDoubleClick($event)"
      ></canvas>
      <canvas
        #overlayCanvas
        [style.position]="'absolute'"
        [style.inset]="'0'"
        [style.width.px]="size().width"
        [style.height.px]="size().height"
        [style.pointer-events]="'none'"
      ></canvas>
    </div>
  `,
})
export class ChartCanvasComponent {
  private readonly destroyRef = inject(DestroyRef);

  readonly symbol = input.required<string>();
  readonly bars = input.required<CandleBar[]>();
  readonly dataSource = input<ChartDataSource | undefined>(undefined);
  readonly isLoading = input<boolean>(false);
  readonly skin = input.required<SkinSettings>();
  readonly settings = input.required<ChartSettings>();
  readonly indicators = input.required<IndicatorConfig[]>();
  readonly drawings = input.required<DrawingObject[]>();
  readonly activeTool = input.required<DrawingToolType>();
  readonly defaultDrawingProps = input.required<DrawingProps>();
  readonly interactiveLegend = input<boolean>(true);

  readonly addDrawing = output<DrawingObject>();
  readonly selectDrawing = output<DrawingObject>();
  readonly cancelTool = output<void>();
  readonly toggleCrosshair = output<void>();
  readonly toggleIndicator = output<string>();
  readonly editIndicator = output<IndicatorConfig>();
  readonly deleteIndicator = output<string>();

  private readonly containerEl = viewChild.required<ElementRef<HTMLDivElement>>('containerEl');
  private readonly baseCanvas = viewChild.required<ElementRef<HTMLCanvasElement>>('baseCanvas');
  private readonly overlayCanvas = viewChild.required<ElementRef<HTMLCanvasElement>>('overlayCanvas');

  readonly size = signal<{ width: number; height: number }>({ width: 900, height: 520 });
  readonly hoverIdx = signal<number | null>(null);
  readonly hoverY = signal<number | null>(null);
  readonly hoverZone = signal<ChartZone>('outside');
  readonly hoveredDrawingId = signal<string | null>(null);
  readonly draftP1 = signal<{ index: number; price: number } | null>(null);
  readonly visibleCount = signal<number>(120);
  readonly rightOffset = signal<number>(0);
  readonly yScaleFactor = signal<number>(1);
  readonly isDragging = signal<boolean>(false);
  readonly dragMode = signal<'pan' | 'yscale' | 'xscale' | null>(null);
  readonly spacePanning = signal<boolean>(false);

  private moveRafId: number | null = null;
  private pendingPointer: {
    clientX: number;
    clientY: number;
    localX: number;
    localY: number;
    pointerId: number;
    pointerType: string;
  } | null = null;

  private exactVisibleCount: number | null = null;
  private wheelPanRemainder = 0;

  private dragState: {
    mode: 'pan' | 'yscale' | 'xscale';
    pointerId: number;
    startX: number;
    startY: number;
    rectLeft: number;
    rectTop: number;
    startOffset: number;
    startCount: number;
    startYScale: number;
    moved: boolean;
  } | null = null;

  private drawingSession: {
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startedFromEmpty: boolean;
  } | null = null;

  private readonly activeTouchPointers = new Map<number, { x: number; y: number }>();
  private pinchState: {
    startDist: number;
    startMidX: number;
    startCount: number;
    startOffset: number;
  } | null = null;

  private readonly padLeft = 14;
  private readonly padRight = 72;
  private readonly padTop = 36;
  private readonly padBottom = 26;
  private readonly subPaneGap = 8;

  readonly minVisible = computed(() => Math.min(15, Math.max(1, this.bars().length)));
  readonly clampedCount = computed(() =>
    clampNumber(this.visibleCount(), this.minVisible(), Math.max(1, this.bars().length))
  );
  readonly maxOffset = computed(() => Math.max(0, this.bars().length - this.clampedCount()));
  readonly clampedOffset = computed(() => clampNumber(this.rightOffset(), 0, this.maxOffset()));
  readonly startIndex = computed(() =>
    Math.max(0, this.bars().length - this.clampedCount() - this.clampedOffset())
  );
  readonly endIndex = computed(() =>
    Math.min(this.bars().length, this.startIndex() + this.clampedCount())
  );
  readonly visibleBars = computed(() => this.bars().slice(this.startIndex(), this.endIndex()));

  readonly normalizedIndicators = computed(() =>
    this.indicators().map((i) => normalizeIndicatorConfig(i))
  );
  readonly belowIndicators = computed(() =>
    this.normalizedIndicators().filter((i) => i.enabled && i.placement === 'below')
  );
  readonly overlayIndicators = computed(() =>
    this.normalizedIndicators().filter((i) => i.enabled && i.placement === 'overlay')
  );

  readonly activeGlobalIdx = computed(() => {
    const total = this.bars().length;
    if (total === 0) return -1;
    const hIdx = this.hoverIdx();
    if (hIdx !== null) return clampNumber(this.startIndex() + hIdx, 0, total - 1);
    return Math.max(0, this.endIndex() - 1);
  });

  readonly computedOverlays = computed(() => {
    const allBars = this.bars();
    return this.normalizedIndicators()
      .filter((i) => i.placement === 'overlay')
      .map((ind) => {
        if (ind.kind === 'MA') {
          return {
            ind,
            series: calcMA(allBars, ind.length, ind.maType ?? 'SMA', ind.source ?? 'close'),
          };
        }
        if (ind.kind === 'BB') {
          return { ind, bb: calcBollinger(allBars, ind.length, ind.param2, ind.source ?? 'close') };
        }
        if (ind.kind === 'VWAP') {
          return { ind, vwap: calcVWAP(allBars, ind.param2) };
        }
        if (ind.kind === 'SUPERTREND') {
          return { ind, supertrend: calcSupertrend(allBars, ind.length, ind.param2) };
        }
        if (ind.kind === 'ICHIMOKU') {
          return { ind, ichimoku: calcIchimoku(allBars, ind.length, ind.param2, ind.param3) };
        }
        if (ind.kind === 'PSAR') {
          return { ind, psar: calcParabolicSAR(allBars, ind.param2, ind.param2, ind.param3) };
        }
        if (ind.kind === 'DONCHIAN') {
          return { ind, bb: calcDonchian(allBars, ind.length) };
        }
        if (ind.kind === 'KELTNER') {
          return {
            ind,
            bb: calcKeltner(allBars, ind.length, ind.param2, ind.param3, ind.source ?? 'close'),
          };
        }
        if (ind.kind === 'ZIGZAG') {
          return { ind, series: calcZigZag(allBars, ind.param2, ind.length) };
        }
        if (ind.kind === 'PIVOT') {
          return {
            ind,
            pivot: calcPivotPoints(allBars, ind.length, ind.pivotType ?? 'classic', ind.param2),
          };
        }
        if (ind.kind === 'KEYZONE') {
          return { ind, zones: calcKeyZones(allBars, ind.length, ind.param2, ind.param3) };
        }
        return { ind };
      });
  });

  readonly overlayLegendItems = computed(() => {
    const idx = this.activeGlobalIdx();
    return this.computedOverlays().map((item) => {
      const { ind } = item;
      const values: Array<{ text: string; color?: string }> = [];
      if (idx >= 0) {
        if (item.series) {
          const v = item.series[idx];
          if (v !== null && v !== undefined) values.push({ text: v.toFixed(2) });
        } else if (item.bb) {
          const u = item.bb.upper[idx];
          const m = item.bb.mid[idx];
          const l = item.bb.lower[idx];
          if (m !== null && m !== undefined) {
            values.push({ text: `${u?.toFixed(2) ?? '-'} / ${m.toFixed(2)} / ${l?.toFixed(2) ?? '-'}` });
          }
        } else if (item.vwap) {
          const v = item.vwap.vwap[idx];
          if (v !== null && v !== undefined) values.push({ text: v.toFixed(2) });
        } else if (item.supertrend) {
          const v = item.supertrend.line[idx];
          const d = item.supertrend.direction[idx];
          if (v !== null && v !== undefined) {
            values.push({
              text: v.toFixed(2),
              color: d === 1 ? ind.color : (ind.secondaryColor ?? '#EF5350'),
            });
          }
        } else if (item.ichimoku) {
          const t = item.ichimoku.tenkan[idx];
          const k = item.ichimoku.kijun[idx];
          if (t !== null && k !== null) {
            values.push({ text: `T ${t.toFixed(2)}`, color: ind.color });
            values.push({ text: `K ${k.toFixed(2)}`, color: ind.secondaryColor ?? '#B71C1C' });
          }
        } else if (item.psar) {
          const v = item.psar.sar[idx];
          const d = item.psar.direction[idx];
          if (v !== null && v !== undefined) {
            values.push({ text: v.toFixed(2), color: d === 1 ? '#26A69A' : '#EF5350' });
          }
        } else if (item.pivot && item.pivot.levels.length > 0) {
          const p = item.pivot.levels[0];
          values.push({ text: `P ${p.price.toFixed(2)}` });
        } else if (item.zones) {
          values.push({ text: `${item.zones.length} zones` });
        }
      }
      return { ind, title: formatIndicatorTitle(ind), values };
    });
  });

  readonly computedBelow = computed(() => {
    const allBars = this.bars();
    return this.belowIndicators().map((ind) => {
      if (ind.kind === 'RSI') return { ind, series: calcRSI(allBars, ind.length, ind.source ?? 'close') };
      if (ind.kind === 'MACD') {
        return {
          ind,
          macd: calcMACD(
            allBars,
            ind.fastLength ?? ind.length,
            ind.slowLength ?? ind.param2,
            ind.signalLength ?? ind.param3,
            ind.source ?? 'close'
          ),
        };
      }
      if (ind.kind === 'ADX') {
        return { ind, dmi: calcDMI(allBars, ind.length, ind.adxSmoothing ?? ind.length) };
      }
      if (ind.kind === 'SCO') {
        return { ind, sco: calcStochastic(allBars, ind.length, ind.smoothD ?? 3, ind.smoothK ?? 1) };
      }
      if (ind.kind === 'CCI') return { ind, series: calcCCI(allBars, ind.length) };
      if (ind.kind === 'WILLR') return { ind, series: calcWilliamsR(allBars, ind.length) };
      if (ind.kind === 'MFI') return { ind, series: calcMFI(allBars, ind.length) };
      if (ind.kind === 'ROC') return { ind, series: calcROC(allBars, ind.length, ind.source ?? 'close') };
      if (ind.kind === 'ATR') return { ind, series: calcATR(allBars, ind.length) };
      if (ind.kind === 'OBV') return { ind, series: calcOBV(allBars) as (number | null)[] };
      if (ind.kind === 'CMF') return { ind, series: calcCMF(allBars, ind.length) };
      return { ind };
    });
  });

  readonly layout = computed(() => {
    const s = this.size();
    const volumePaneCount = this.settings().showVolume ? 1 : 0;
    const subPaneCount = volumePaneCount + this.belowIndicators().length;
    const totalChartH = Math.max(180, s.height - this.padTop - this.padBottom);
    const minMainH = Math.max(110, Math.floor(totalChartH * 0.4));
    const maxSubTotal = Math.max(0, totalChartH - minMainH);
    const rawSubH = subPaneCount > 0 ? Math.min(115, Math.floor(totalChartH * 0.22)) : 0;
    const subPaneH =
      subPaneCount > 0
        ? Math.max(
            26,
            Math.min(rawSubH, Math.floor((maxSubTotal - subPaneCount * this.subPaneGap) / subPaneCount))
          )
        : 0;
    const mainPaneH = Math.max(80, totalChartH - subPaneCount * (subPaneH + this.subPaneGap));
    const plotW = Math.max(100, s.width - this.padLeft - this.padRight);
    return {
      volumePaneCount,
      subPaneCount,
      totalChartH,
      subPaneH,
      mainPaneH,
      plotW,
    };
  });

  readonly belowPaneLayouts = computed(() => {
    const belows = this.computedBelow();
    const { mainPaneH, subPaneH, volumePaneCount } = this.layout();
    const startIdx = this.startIndex();
    const endIdx = this.endIndex();
    const gIdx = this.activeGlobalIdx();
    const labelPad = 18;
    const plotH = Math.max(8, subPaneH - labelPad - 4);

    return belows.map((item, idx) => {
      const pIdx = volumePaneCount + idx;
      const top = this.padTop + mainPaneH + this.subPaneGap + pIdx * (subPaneH + this.subPaneGap);
      const plotTop = top + labelPad;
      const { ind } = item;

      let minVal = 0;
      let maxVal = 100;
      const valueParts: Array<{ text: string; color?: string }> = [];

      const scanRange = (arrays: (number | null)[][]) => {
        let lo = Infinity;
        let hi = -Infinity;
        for (const arr of arrays) {
          for (let i = startIdx; i < endIdx; i++) {
            const v = arr[i];
            if (v !== null && v !== undefined && Number.isFinite(v)) {
              if (v < lo) lo = v;
              if (v > hi) hi = v;
            }
          }
        }
        return { lo, hi };
      };

      if (ind.kind === 'RSI' || ind.kind === 'MFI') {
        minVal = 0;
        maxVal = 100;
        const v = gIdx >= 0 ? item.series?.[gIdx] : null;
        if (v !== null && v !== undefined) valueParts.push({ text: v.toFixed(2) });
      } else if (ind.kind === 'SCO' && item.sco) {
        minVal = 0;
        maxVal = 100;
        const kv = gIdx >= 0 ? item.sco.kLine[gIdx] : null;
        const dv = gIdx >= 0 ? item.sco.dLine[gIdx] : null;
        if (kv !== null && kv !== undefined) valueParts.push({ text: `%K ${kv.toFixed(1)}`, color: ind.color });
        if (dv !== null && dv !== undefined) {
          valueParts.push({ text: `%D ${dv.toFixed(1)}`, color: ind.secondaryColor ?? '#FF6D00' });
        }
      } else if (ind.kind === 'WILLR') {
        minVal = -100;
        maxVal = 0;
        const v = gIdx >= 0 ? item.series?.[gIdx] : null;
        if (v !== null && v !== undefined) valueParts.push({ text: v.toFixed(2) });
      } else if (ind.kind === 'ADX' && item.dmi) {
        const { hi } = scanRange([item.dmi.adx, item.dmi.plusDI, item.dmi.minusDI]);
        minVal = 0;
        maxVal = Number.isFinite(hi) ? Math.max(50, Math.ceil(hi / 10) * 10) : 60;
        const av = gIdx >= 0 ? item.dmi.adx[gIdx] : null;
        const pv = gIdx >= 0 ? item.dmi.plusDI[gIdx] : null;
        const mv = gIdx >= 0 ? item.dmi.minusDI[gIdx] : null;
        if (av !== null && av !== undefined) valueParts.push({ text: av.toFixed(1), color: ind.color });
        if (pv !== null && pv !== undefined) {
          valueParts.push({ text: `+DI ${pv.toFixed(1)}`, color: ind.secondaryColor ?? '#26A69A' });
        }
        if (mv !== null && mv !== undefined) {
          valueParts.push({ text: `-DI ${mv.toFixed(1)}`, color: ind.tertiaryColor ?? '#EF5350' });
        }
      } else if (ind.kind === 'MACD' && item.macd) {
        const { lo, hi } = scanRange([item.macd.macdLine, item.macd.signalLine, item.macd.histogram]);
        const maxAbs = Number.isFinite(lo) && Number.isFinite(hi) ? Math.max(0.01, Math.abs(lo), Math.abs(hi)) * 1.15 : 1;
        minVal = -maxAbs;
        maxVal = maxAbs;
        const mv = gIdx >= 0 ? item.macd.macdLine[gIdx] : null;
        const sv = gIdx >= 0 ? item.macd.signalLine[gIdx] : null;
        const hv = gIdx >= 0 ? item.macd.histogram[gIdx] : null;
        if (mv !== null && mv !== undefined) valueParts.push({ text: mv.toFixed(2), color: ind.color });
        if (sv !== null && sv !== undefined) {
          valueParts.push({ text: sv.toFixed(2), color: ind.secondaryColor ?? '#FF6D00' });
        }
        if (hv !== null && hv !== undefined) {
          valueParts.push({ text: hv.toFixed(2), color: hv >= 0 ? '#26A69A' : '#EF5350' });
        }
      } else if (ind.kind === 'CCI' && item.series) {
        const { lo, hi } = scanRange([item.series]);
        minVal = Number.isFinite(lo) ? Math.min(-150, lo * 1.1) : -150;
        maxVal = Number.isFinite(hi) ? Math.max(150, hi * 1.1) : 150;
        const v = gIdx >= 0 ? item.series[gIdx] : null;
        if (v !== null && v !== undefined) valueParts.push({ text: v.toFixed(1) });
      } else if ((ind.kind === 'ROC' || ind.kind === 'CMF') && item.series) {
        const { lo, hi } = scanRange([item.series]);
        const floorAbs = ind.kind === 'CMF' ? 0.25 : 1;
        const maxAbs = Number.isFinite(lo) && Number.isFinite(hi) ? Math.max(floorAbs, Math.abs(lo), Math.abs(hi)) * 1.15 : floorAbs;
        minVal = -maxAbs;
        maxVal = maxAbs;
        const v = gIdx >= 0 ? item.series[gIdx] : null;
        if (v !== null && v !== undefined) {
          valueParts.push({ text: ind.kind === 'ROC' ? `${v.toFixed(2)}%` : v.toFixed(3) });
        }
      } else if (ind.kind === 'ATR' && item.series) {
        const { lo, hi } = scanRange([item.series]);
        minVal = Number.isFinite(lo) ? Math.max(0, lo * 0.9) : 0;
        maxVal = Number.isFinite(hi) ? Math.max(minVal + 0.01, hi * 1.1) : 10;
        const v = gIdx >= 0 ? item.series[gIdx] : null;
        if (v !== null && v !== undefined) valueParts.push({ text: v.toFixed(2) });
      } else if (ind.kind === 'OBV' && item.series) {
        const { lo, hi } = scanRange([item.series]);
        if (Number.isFinite(lo) && Number.isFinite(hi)) {
          const pad = Math.max(1, (hi - lo) * 0.1);
          minVal = lo - pad;
          maxVal = hi + pad;
        } else {
          minVal = -1000;
          maxVal = 1000;
        }
        const v = gIdx >= 0 ? item.series[gIdx] : null;
        if (v !== null && v !== undefined) valueParts.push({ text: formatVolume(v) });
      }

      return {
        item,
        title: formatIndicatorTitle(ind),
        top,
        height: subPaneH,
        labelPad,
        plotTop,
        plotH,
        minVal,
        maxVal,
        valueParts,
      };
    });
  });

  readonly priceBounds = computed(() => {
    const vBars = this.visibleBars();
    const startIdx = this.startIndex();
    const endIdx = this.endIndex();
    const yScale = this.yScaleFactor();
    let rMin = Infinity;
    let rMax = -Infinity;
    let mVol = 1;
    for (let i = 0; i < vBars.length; i++) {
      const b = vBars[i];
      if (b.low < rMin) rMin = b.low;
      if (b.high > rMax) rMax = b.high;
      if (b.volume > mVol) mVol = b.volume;
    }

    // Auto-fit enabled continuous overlays into price scale (like TradingView)
    const includeVal = (v: number | null | undefined) => {
      if (v !== null && v !== undefined && Number.isFinite(v)) {
        if (v < rMin) rMin = v;
        if (v > rMax) rMax = v;
      }
    };
    for (const ov of this.computedOverlays()) {
      if (!ov.ind.enabled) continue;
      if (ov.series && ov.ind.kind !== 'ZIGZAG') {
        for (let i = startIdx; i < endIdx; i++) includeVal(ov.series[i]);
      } else if (ov.bb) {
        for (let i = startIdx; i < endIdx; i++) {
          includeVal(ov.bb.upper[i]);
          includeVal(ov.bb.lower[i]);
        }
      } else if (ov.vwap) {
        for (let i = startIdx; i < endIdx; i++) {
          includeVal(ov.vwap.vwap[i]);
          includeVal(ov.vwap.upper[i]);
          includeVal(ov.vwap.lower[i]);
        }
      } else if (ov.supertrend) {
        for (let i = startIdx; i < endIdx; i++) includeVal(ov.supertrend.line[i]);
      } else if (ov.ichimoku) {
        for (let i = startIdx; i < endIdx; i++) {
          includeVal(ov.ichimoku.tenkan[i]);
          includeVal(ov.ichimoku.kijun[i]);
          includeVal(ov.ichimoku.senkouA[i]);
          includeVal(ov.ichimoku.senkouB[i]);
        }
      } else if (ov.psar) {
        for (let i = startIdx; i < endIdx; i++) includeVal(ov.psar.sar[i]);
      }
    }

    if (!Number.isFinite(rMin) || !Number.isFinite(rMax)) {
      rMin = 0;
      rMax = 100;
    }
    const mid = (rMin + rMax) / 2;
    const half = Math.max(0.01, ((rMax - rMin) / 2) * 1.06 * yScale);
    const minPrice = mid - half;
    const maxPrice = mid + half;
    return {
      minPrice,
      maxPrice,
      priceRange: Math.max(0.01, maxPrice - minPrice),
      maxVol: mVol,
    };
  });

  readonly activeBar = computed(() => {
    const vBars = this.visibleBars();
    const hIdx = this.hoverIdx();
    return hIdx !== null ? vBars[hIdx] : vBars[vBars.length - 1];
  });

  readonly canvasCursor = computed(() => {
    const mode = this.dragMode();
    if (mode === 'pan') return 'grabbing';
    if (mode === 'yscale') return 'ns-resize';
    if (mode === 'xscale') return 'ew-resize';
    if (this.spacePanning()) return 'grab';
    const zone = this.hoverZone();
    if (zone === 'price-axis') return 'ns-resize';
    if (zone === 'time-axis') return 'ew-resize';
    if (this.activeTool() !== 'cursor') return 'crosshair';
    if (this.hoveredDrawingId()) return 'pointer';
    return 'grab';
  });

  constructor() {
    // Reset view when maxCandles, timeframe, or symbol changes
    effect(() => {
      const maxCandles = this.settings().maxCandles;
      this.settings().timeframe;
      this.symbol();
      this.exactVisibleCount = null;
      this.wheelPanRemainder = 0;
      this.visibleCount.set(maxCandles);
      this.rightOffset.set(0);
      this.yScaleFactor.set(1);
      this.draftP1.set(null);
      this.hoveredDrawingId.set(null);
    });

    // Clear draft point when returning to cursor tool
    effect(() => {
      if (this.activeTool() === 'cursor') {
        this.draftP1.set(null);
        this.drawingSession = null;
      } else {
        this.hoveredDrawingId.set(null);
      }
    });

    // Resize backing canvases when dimensions change
    effect(() => {
      const s = this.size();
      const dpr = window.devicePixelRatio || 1;
      const base = this.baseCanvas().nativeElement;
      const overlay = this.overlayCanvas().nativeElement;
      base.width = s.width * dpr;
      base.height = s.height * dpr;
      overlay.width = s.width * dpr;
      overlay.height = s.height * dpr;
    });

    // Base chart layer rendering
    effect(() => {
      this.renderBaseCanvas();
    });

    // Overlay crosshair, tooltip & live drawing preview rendering
    effect(() => {
      this.renderOverlayCanvas();
    });

    // ResizeObserver & non-passive wheel listener after view init
    afterNextRender(() => {
      const el = this.containerEl().nativeElement;
      let resizeRafId: number | null = null;
      const ro = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const { width, height } = entry.contentRect;
          if (width > 50 && height > 50) {
            const nextW = Math.floor(width);
            const nextH = Math.floor(height);
            if (resizeRafId !== null) cancelAnimationFrame(resizeRafId);
            resizeRafId = requestAnimationFrame(() => {
              this.size.update((prev) =>
                prev.width === nextW && prev.height === nextH
                  ? prev
                  : { width: nextW, height: nextH }
              );
            });
          }
        }
      });
      ro.observe(el);

      const canvas = this.baseCanvas().nativeElement;
      const onWheel = (e: WheelEvent) => {
        e.preventDefault();
        const cCount = this.clampedCount();
        const mOffset = this.maxOffset();
        const totalBars = Math.max(1, this.bars().length);
        const { plotW } = this.layout();
        const minVis = this.minVisible();

        const dx = normalizeWheelDelta(e.deltaX, e.deltaMode);
        const dy = normalizeWheelDelta(e.deltaY, e.deltaMode);

        let localX = e.offsetX;
        if (e.target !== canvas) {
          const rect = canvas.getBoundingClientRect();
          localX = e.clientX - rect.left;
        }

        // Horizontal wheel or Shift+Wheel pans left/right cleanly in both directions
        if (!e.ctrlKey && (Math.abs(dx) > Math.abs(dy) || e.shiftKey)) {
          const panDelta = Math.abs(dx) > Math.abs(dy) ? dx : dy;
          const res = computeWheelPan(
            panDelta,
            this.wheelPanRemainder,
            cCount,
            this.clampedOffset(),
            mOffset
          );
          this.wheelPanRemainder = res.nextRemainder;
          if (res.nextOffset !== this.clampedOffset()) {
            this.rightOffset.set(res.nextOffset);
          }
          return;
        }

        // Wheel over price axis adjusts Y-axis scale
        if (!e.ctrlKey && localX > this.padLeft + plotW) {
          const factor = Math.exp((dy / 120) * 0.14);
          this.yScaleFactor.update((s) => clampNumber(s * factor, 0.25, 5));
          return;
        }

        // Vertical wheel or Ctrl+Wheel (trackpad pinch) zooms anchored at cursor X
        const zoomScale = Math.exp((dy / 120) * (e.ctrlKey ? 0.22 : 0.14));
        const anchorRatio = clampNumber((localX - this.padLeft) / Math.max(1, plotW), 0, 1);
        const res = computeAnchoredZoom({
          currentCount: cCount,
          exactCount: this.exactVisibleCount,
          scaleFactor: zoomScale,
          minVisible: minVis,
          totalBars,
          currentOffset: this.clampedOffset(),
          anchorRatio,
        });
        this.exactVisibleCount = res.nextExactCount;
        if (res.nextCount !== cCount) {
          this.visibleCount.set(res.nextCount);
        }
        if (res.nextOffset !== this.clampedOffset()) {
          this.rightOffset.set(res.nextOffset);
        }
      };

      canvas.addEventListener('wheel', onWheel, { passive: false });

      this.destroyRef.onDestroy(() => {
        if (resizeRafId !== null) cancelAnimationFrame(resizeRafId);
        if (this.moveRafId !== null) cancelAnimationFrame(this.moveRafId);
        ro.disconnect();
        canvas.removeEventListener('wheel', onWheel);
      });
    });
  }

  formatVol(vol: number): string {
    return formatVolume(vol);
  }

  focusChart(): void {
    this.containerEl().nativeElement.focus({ preventScroll: true });
  }

  private idxToX(localIdx: number): number {
    const vLen = Math.max(1, this.visibleBars().length);
    return this.padLeft + ((localIdx + 0.5) / vLen) * this.layout().plotW;
  }

  private xToLocalIdx(x: number): number {
    const vLen = this.visibleBars().length;
    if (vLen <= 0) return 0;
    const raw = Math.floor(((x - this.padLeft) / this.layout().plotW) * vLen);
    return clampNumber(raw, 0, vLen - 1);
  }

  private priceToY(price: number): number {
    const { maxPrice, priceRange } = this.priceBounds();
    return this.padTop + ((maxPrice - price) / priceRange) * this.layout().mainPaneH;
  }

  private yToPrice(y: number): number {
    const { maxPrice, priceRange } = this.priceBounds();
    return maxPrice - ((y - this.padTop) / this.layout().mainPaneH) * priceRange;
  }

  private getDrawingCoords(
    p1: { index: number; price: number },
    p2: { index: number; price: number }
  ) {
    const startIdx = this.startIndex();
    const { plotW, mainPaneH } = this.layout();
    return {
      x1: this.idxToX(p1.index - startIdx),
      y1: this.priceToY(p1.price),
      x2: this.idxToX(p2.index - startIdx),
      y2: this.priceToY(p2.price),
      padLeft: this.padLeft,
      padTop: this.padTop,
      plotW,
      mainPaneH,
    };
  }

  private findDrawingAt(x: number, y: number): DrawingObject | undefined {
    const list = this.drawings();
    for (let i = list.length - 1; i >= 0; i--) {
      const d = list[i];
      if (hitTestDrawing(d, x, y, this.getDrawingCoords(d.p1, d.p2))) {
        return d;
      }
    }
    return undefined;
  }

  private renderBaseCanvas(): void {
    const canvas = this.baseCanvas().nativeElement;
    const dpr = window.devicePixelRatio || 1;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const s = this.size();
    const skin = this.skin();
    const settings = this.settings();
    const vBars = this.visibleBars();
    const startIdx = this.startIndex();
    const endIdx = this.endIndex();
    const { mainPaneH, plotW, subPaneH } = this.layout();
    const { maxPrice, priceRange, maxVol } = this.priceBounds();
    const overlays = this.computedOverlays().filter((o) => o.ind.enabled);
    const paneLayouts = this.belowPaneLayouts();
    const allDrawings = this.drawings();
    const hoveredId = this.hoveredDrawingId();
    const isLight = isLightSkin(skin);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = skin.chartBackground;
    ctx.fillRect(0, 0, s.width, s.height);

    // Gridlines + Price Axis
    if (settings.showGrid) {
      ctx.strokeStyle = isLight ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.06)';
      ctx.lineWidth = 1;
      for (let g = 0; g <= 5; g++) {
        const y = this.padTop + (mainPaneH * g) / 5;
        ctx.beginPath();
        ctx.moveTo(this.padLeft, y);
        ctx.lineTo(this.padLeft + plotW, y);
        ctx.stroke();

        const pVal = maxPrice - (priceRange * g) / 5;
        ctx.fillStyle = skin.tickColor;
        ctx.font = '11px Inter, Segoe UI, sans-serif';
        ctx.fillText(pVal.toFixed(2), this.padLeft + plotW + 6, y + 4);
      }

      const sampleDate = vBars[0]?.date ?? '';
      const isIntraday = sampleDate.includes(' ');
      const spansMultiYear =
        !isIntraday &&
        vBars.length > 1 &&
        vBars[0].date.slice(0, 4) !== vBars[vBars.length - 1].date.slice(0, 4);
      const labelWidth = isIntraday ? 74 : spansMultiYear ? 56 : 40;
      const maxLabels = Math.max(2, Math.floor(plotW / (labelWidth + 16)));
      const step = Math.max(1, Math.ceil(vBars.length / maxLabels));
      for (let i = 0; i < vBars.length; i += step) {
        const x = this.idxToX(i);
        ctx.beginPath();
        ctx.moveTo(x, this.padTop);
        ctx.lineTo(x, this.padTop + mainPaneH);
        ctx.stroke();
        ctx.fillStyle = skin.tickColor;
        const rawDate = vBars[i].date;
        const label = isIntraday
          ? rawDate.slice(5, 16)
          : spansMultiYear
            ? rawDate.slice(2, 10)
            : rawDate.slice(5, 10);
        const labelX = clampNumber(
          x - labelWidth / 2,
          this.padLeft,
          this.padLeft + plotW - labelWidth
        );
        ctx.fillText(label, labelX, s.height - 8);
      }
    }

    // Clip main plot area so zoomed candles / overlays / drawings never spill into sub-panes
    ctx.save();
    ctx.beginPath();
    ctx.rect(this.padLeft, this.padTop, plotW, mainPaneH);
    ctx.clip();

    // Price series
    const candleW = Math.max(1.5, Math.min(18, (plotW / Math.max(1, vBars.length)) * 0.66));
    if (settings.chartStyle === 'line') {
      ctx.strokeStyle = '#2962FF';
      ctx.lineWidth = 2;
      ctx.beginPath();
      vBars.forEach((b, i) => {
        const x = this.idxToX(i);
        const y = this.priceToY(b.close);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    } else {
      for (let i = 0; i < vBars.length; i++) {
        const b = vBars[i];
        const x = this.idxToX(i);
        const isUp = b.close >= b.open;
        const col = isUp ? skin.upCandle : skin.downCandle;
        const yH = this.priceToY(b.high);
        const yL = this.priceToY(b.low);
        const yO = this.priceToY(b.open);
        const yC = this.priceToY(b.close);

        ctx.strokeStyle = col;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(x, yH);
        ctx.lineTo(x, yL);
        ctx.stroke();

        if (settings.chartStyle === 'ohlc') {
          ctx.beginPath();
          ctx.moveTo(x - candleW / 2, yO);
          ctx.lineTo(x, yO);
          ctx.moveTo(x, yC);
          ctx.lineTo(x + candleW / 2, yC);
          ctx.stroke();
        } else {
          const top = Math.min(yO, yC);
          const bodyH = Math.max(1.5, Math.abs(yC - yO));
          ctx.fillStyle = col;
          ctx.fillRect(x - candleW / 2, top, candleW, bodyH);
        }
      }
    }

    // Overlay Indicators
    const drawLineSeries = (vals: (number | null)[], color: string, width = 1.5, dashed = false) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      if (dashed) ctx.setLineDash([4, 4]);
      ctx.beginPath();
      let started = false;
      for (let i = startIdx; i < endIdx; i++) {
        const v = vals[i];
        if (v === null || v === undefined) {
          started = false;
          continue;
        }
        const x = this.idxToX(i - startIdx);
        const y = this.priceToY(v);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
      ctx.restore();
    };

    const drawBandFill = (
      upper: (number | null)[],
      lower: (number | null)[],
      fillColor: string
    ) => {
      const ptsTop: Array<{ x: number; y: number }> = [];
      const ptsBot: Array<{ x: number; y: number }> = [];
      for (let i = startIdx; i < endIdx; i++) {
        const u = upper[i];
        const l = lower[i];
        if (u === null || l === null || u === undefined || l === undefined) continue;
        const x = this.idxToX(i - startIdx);
        ptsTop.push({ x, y: this.priceToY(u) });
        ptsBot.push({ x, y: this.priceToY(l) });
      }
      if (ptsTop.length < 2) return;
      ctx.save();
      ctx.fillStyle = fillColor;
      ctx.beginPath();
      ctx.moveTo(ptsTop[0].x, ptsTop[0].y);
      for (let i = 1; i < ptsTop.length; i++) ctx.lineTo(ptsTop[i].x, ptsTop[i].y);
      for (let i = ptsBot.length - 1; i >= 0; i--) ctx.lineTo(ptsBot[i].x, ptsBot[i].y);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    for (const item of overlays) {
      const { ind } = item;
      const lw = ind.lineWidth ?? 1.6;

      if (ind.kind === 'ZIGZAG' && item.series) {
        // Connect consecutive pivot points across the full series so offscreen segments stay intact
        const pivots: Array<{ idx: number; price: number }> = [];
        for (let i = 0; i < item.series.length; i++) {
          const v = item.series[i];
          if (v !== null && v !== undefined) pivots.push({ idx: i, price: v });
        }
        if (pivots.length >= 2) {
          ctx.save();
          ctx.strokeStyle = ind.color;
          ctx.lineWidth = lw;
          ctx.beginPath();
          let started = false;
          for (let k = 0; k < pivots.length; k++) {
            const p = pivots[k];
            const next = pivots[k + 1];
            const prev = pivots[k - 1];
            const relevant =
              (p.idx >= startIdx - 1 && p.idx <= endIdx) ||
              (next && p.idx < startIdx && next.idx >= startIdx) ||
              (prev && prev.idx < endIdx && p.idx >= endIdx);
            if (!relevant) {
              started = false;
              continue;
            }
            const x = this.idxToX(p.idx - startIdx);
            const y = this.priceToY(p.price);
            if (!started) {
              ctx.moveTo(x, y);
              started = true;
            } else {
              ctx.lineTo(x, y);
            }
          }
          ctx.stroke();
          ctx.restore();
        }
      } else if (item.series) {
        drawLineSeries(item.series, ind.color, lw);
      } else if (item.bb) {
        drawBandFill(item.bb.upper, item.bb.lower, hexToRgba(ind.color, 0.08));
        drawLineSeries(item.bb.upper, ind.color, lw);
        drawLineSeries(item.bb.mid, ind.color, Math.max(1, lw - 0.3), true);
        drawLineSeries(item.bb.lower, ind.color, lw);
      } else if (item.vwap) {
        if (ind.param2 > 0) {
          drawBandFill(item.vwap.upper, item.vwap.lower, hexToRgba(ind.secondaryColor ?? '#2962FF', 0.07));
          drawLineSeries(item.vwap.upper, ind.secondaryColor ?? '#2962FF', 1.1, true);
          drawLineSeries(item.vwap.lower, ind.secondaryColor ?? '#2962FF', 1.1, true);
        }
        drawLineSeries(item.vwap.vwap, ind.color, lw);
      } else if (item.supertrend) {
        const { line, direction } = item.supertrend;
        const bullCol = ind.color || '#26A69A';
        const bearCol = ind.secondaryColor || '#EF5350';
        ctx.save();
        ctx.lineWidth = lw;
        for (let i = startIdx + 1; i < endIdx; i++) {
          const prev = line[i - 1];
          const cur = line[i];
          const dir = direction[i];
          if (prev === null || cur === null || dir === 0) continue;
          const x1 = this.idxToX(i - 1 - startIdx);
          const x2 = this.idxToX(i - startIdx);
          const y1 = this.priceToY(prev);
          const y2 = this.priceToY(cur);
          const col = dir === 1 ? bullCol : bearCol;

          if (direction[i - 1] === dir) {
            ctx.fillStyle = hexToRgba(col, 0.09);
            const c1 = this.priceToY(this.bars()[i - 1].close);
            const c2 = this.priceToY(this.bars()[i].close);
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.lineTo(x2, c2);
            ctx.lineTo(x1, c1);
            ctx.closePath();
            ctx.fill();

            ctx.strokeStyle = col;
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();
          }
        }
        ctx.restore();
      } else if (item.ichimoku) {
        const { tenkan, kijun, senkouA, senkouB, chikou } = item.ichimoku;
        // Shaded Kumo cloud segments (green when Span A >= Span B, red otherwise)
        for (let i = startIdx + 1; i < endIdx; i++) {
          const a1 = senkouA[i - 1];
          const a2 = senkouA[i];
          const b1 = senkouB[i - 1];
          const b2 = senkouB[i];
          if (a1 === null || a2 === null || b1 === null || b2 === null) continue;
          const x1 = this.idxToX(i - 1 - startIdx);
          const x2 = this.idxToX(i - startIdx);
          ctx.fillStyle = a2 >= b2 ? 'rgba(38, 166, 154, 0.14)' : 'rgba(239, 83, 80, 0.14)';
          ctx.beginPath();
          ctx.moveTo(x1, this.priceToY(a1));
          ctx.lineTo(x2, this.priceToY(a2));
          ctx.lineTo(x2, this.priceToY(b2));
          ctx.lineTo(x1, this.priceToY(b1));
          ctx.closePath();
          ctx.fill();
        }
        drawLineSeries(senkouA, 'rgba(38, 166, 154, 0.75)', 1);
        drawLineSeries(senkouB, 'rgba(239, 83, 80, 0.75)', 1);
        drawLineSeries(chikou, '#43A047', 1.1, true);
        drawLineSeries(tenkan, ind.color, lw);
        drawLineSeries(kijun, ind.secondaryColor ?? '#B71C1C', lw);
      } else if (item.psar) {
        const { sar, direction } = item.psar;
        const dotR = Math.max(1.6, Math.min(3.2, candleW * 0.3));
        ctx.save();
        for (let i = startIdx; i < endIdx; i++) {
          const v = sar[i];
          if (v === null) continue;
          const x = this.idxToX(i - startIdx);
          const y = this.priceToY(v);
          ctx.fillStyle = direction[i] === 1 ? '#26A69A' : '#EF5350';
          ctx.beginPath();
          ctx.arc(x, y, dotR, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      } else if (item.pivot) {
        const xStart = Math.max(this.padLeft, this.idxToX(item.pivot.startIdx - startIdx));
        const xEnd = this.padLeft + plotW;
        ctx.save();
        ctx.font = '600 10px Inter, Segoe UI, sans-serif';
        for (const lvl of item.pivot.levels) {
          const y = this.priceToY(lvl.price);
          const col =
            lvl.kind === 'p' ? ind.color : lvl.kind === 'r' ? '#EF5350' : '#26A69A';
          ctx.strokeStyle = col;
          ctx.lineWidth = lvl.kind === 'p' ? 1.4 : 1.1;
          ctx.setLineDash(lvl.kind === 'p' ? [6, 3] : [3, 3]);
          ctx.beginPath();
          ctx.moveTo(xStart, y);
          ctx.lineTo(xEnd, y);
          ctx.stroke();

          ctx.setLineDash([]);
          const tag = `${lvl.label} ${lvl.price.toFixed(1)}`;
          const tw = ctx.measureText(tag).width + 8;
          ctx.fillStyle = hexToRgba(col, 0.85);
          ctx.fillRect(xEnd - tw - 4, y - 8, tw, 15);
          ctx.fillStyle = '#FFFFFF';
          ctx.fillText(tag, xEnd - tw, y + 3);
        }
        ctx.restore();
      } else if (item.zones) {
        ctx.save();
        ctx.font = '600 10px Inter, Segoe UI, sans-serif';
        for (const z of item.zones) {
          const xStart = Math.max(this.padLeft, this.idxToX(z.startIdx - startIdx));
          const xEnd = this.padLeft + plotW;
          if (xEnd <= xStart) continue;
          const yTop = this.priceToY(z.top);
          const yBot = this.priceToY(z.bottom);
          const h = Math.max(3, yBot - yTop);
          const col =
            z.kind === 'supply' ? ind.color || '#EF5350' : ind.secondaryColor || '#26A69A';
          ctx.fillStyle = hexToRgba(col, 0.14);
          ctx.fillRect(xStart, yTop, xEnd - xStart, h);
          ctx.strokeStyle = hexToRgba(col, 0.55);
          ctx.lineWidth = 1;
          ctx.strokeRect(xStart, yTop, xEnd - xStart, h);

          ctx.fillStyle = col;
          const label = `${z.kind === 'supply' ? 'Supply' : 'Demand'} (${z.touches}x)`;
          ctx.fillText(label, xStart + 4, yTop + 11);
        }
        ctx.restore();
      }
    }

    // Drawings (clipped inside main pane)
    for (const d of allDrawings) {
      renderDrawingGeometry(ctx, d, this.getDrawingCoords(d.p1, d.p2), {
        isHovered: d.id === hoveredId,
      });
    }

    ctx.restore(); // End main plot clipping

    // Volume sub-pane
    if (settings.showVolume && subPaneH > 0) {
      const top = this.padTop + mainPaneH + this.subPaneGap;
      const labelPad = 18;
      const barAreaH = Math.max(8, subPaneH - labelPad - 2);

      ctx.fillStyle = skin.indicatorBackground;
      ctx.fillRect(this.padLeft, top, plotW, subPaneH);
      ctx.strokeStyle = isLight ? '#DCE0EA' : '#2A2E39';
      ctx.strokeRect(this.padLeft, top, plotW, subPaneH);

      if (settings.showGrid) {
        const midY = top + labelPad + barAreaH * 0.5;
        ctx.save();
        ctx.strokeStyle = isLight ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.06)';
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(this.padLeft, midY);
        ctx.lineTo(this.padLeft + plotW, midY);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = skin.tickColor;
        ctx.font = '10.5px Inter, Segoe UI, sans-serif';
        ctx.fillText(formatVolume(maxVol), this.padLeft + plotW + 6, top + labelPad + 4);
        ctx.fillText(formatVolume(maxVol * 0.5), this.padLeft + plotW + 6, midY + 3);
      }

      const upVolColor = '#00B8D4';
      const downVolColor = '#E09F00';

      ctx.save();
      ctx.beginPath();
      ctx.rect(this.padLeft, top, plotW, subPaneH);
      ctx.clip();
      ctx.globalAlpha = 0.88;
      for (let i = 0; i < vBars.length; i++) {
        const b = vBars[i];
        const x = this.idxToX(i);
        const h = (b.volume / maxVol) * barAreaH;
        ctx.fillStyle = b.close >= b.open ? upVolColor : downVolColor;
        ctx.fillRect(x - candleW / 2, top + subPaneH - 1 - h, candleW, h);
      }
      ctx.restore();

      ctx.fillStyle = skin.tickColor;
      ctx.font = '11px Inter, sans-serif';
      ctx.fillText('Volume', this.padLeft + 8, top + 14);
    }

    // Indicator Sub-panes
    for (const pane of paneLayouts) {
      const { item, top, height, plotTop, plotH, minVal, maxVal } = pane;
      const { ind } = item;
      const valRange = Math.max(1e-6, maxVal - minVal);
      const valToY = (v: number) => plotTop + ((maxVal - v) / valRange) * plotH;

      ctx.fillStyle = skin.indicatorBackground;
      ctx.fillRect(this.padLeft, top, plotW, height);
      ctx.strokeStyle = isLight ? '#DCE0EA' : '#2A2E39';
      ctx.strokeRect(this.padLeft, top, plotW, height);

      // Right-axis scale ticks for every sub-pane
      ctx.fillStyle = skin.tickColor;
      ctx.font = '10px Inter, Segoe UI, sans-serif';
      const formatAxisVal = (v: number) =>
        ind.kind === 'OBV' ? formatVolume(v) : Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(1);

      if (ind.kind === 'RSI' || ind.kind === 'SCO' || ind.kind === 'MFI') {
        const ob = ind.param2;
        const os = ind.param3;
        ctx.fillText(String(ob), this.padLeft + plotW + 6, valToY(ob) + 3);
        ctx.fillText(String(os), this.padLeft + plotW + 6, valToY(os) + 3);
      } else if (ind.kind === 'WILLR') {
        ctx.fillText(String(ind.param2), this.padLeft + plotW + 6, valToY(ind.param2) + 3);
        ctx.fillText(String(ind.param3), this.padLeft + plotW + 6, valToY(ind.param3) + 3);
      } else {
        ctx.fillText(formatAxisVal(maxVal), this.padLeft + plotW + 6, plotTop + 6);
        ctx.fillText(formatAxisVal(minVal), this.padLeft + plotW + 6, plotTop + plotH);
      }

      if (!this.interactiveLegend()) {
        ctx.fillStyle = skin.tickColor;
        ctx.font = '11px Inter, sans-serif';
        ctx.fillText(pane.title, this.padLeft + 8, top + 14);
      }

      ctx.save();
      ctx.beginPath();
      ctx.rect(this.padLeft, top + 1, plotW, height - 2);
      ctx.clip();

      const drawHLine = (lvl: number, color: string, dash: number[] = [3, 3]) => {
        const ly = valToY(lvl);
        ctx.save();
        ctx.strokeStyle = color;
        ctx.setLineDash(dash);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(this.padLeft, ly);
        ctx.lineTo(this.padLeft + plotW, ly);
        ctx.stroke();
        ctx.restore();
      };

      const drawSubSeries = (vals: (number | null)[], color: string, width = 1.5) => {
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        let st = false;
        for (let i = startIdx; i < endIdx; i++) {
          const v = vals[i];
          if (v === null || v === undefined) {
            st = false;
            continue;
          }
          const x = this.idxToX(i - startIdx);
          const y = valToY(v);
          if (!st) {
            ctx.moveTo(x, y);
            st = true;
          } else {
            ctx.lineTo(x, y);
          }
        }
        ctx.stroke();
        ctx.restore();
      };

      const lw = ind.lineWidth ?? 1.5;

      if ((ind.kind === 'RSI' || ind.kind === 'MFI') && item.series) {
        const ob = ind.param2;
        const os = ind.param3;
        const yOb = valToY(ob);
        const yOs = valToY(os);
        ctx.fillStyle = hexToRgba(ind.color, 0.08);
        ctx.fillRect(this.padLeft, yOb, plotW, yOs - yOb);
        drawHLine(ob, 'rgba(150,150,165,0.45)');
        drawHLine(50, 'rgba(150,150,165,0.22)', [2, 4]);
        drawHLine(os, 'rgba(150,150,165,0.45)');
        drawSubSeries(item.series, ind.color, lw);
      } else if (ind.kind === 'SCO' && item.sco) {
        const ob = ind.param2;
        const os = ind.param3;
        const yOb = valToY(ob);
        const yOs = valToY(os);
        ctx.fillStyle = hexToRgba(ind.color, 0.07);
        ctx.fillRect(this.padLeft, yOb, plotW, yOs - yOb);
        drawHLine(ob, 'rgba(150,150,165,0.45)');
        drawHLine(os, 'rgba(150,150,165,0.45)');
        drawSubSeries(item.sco.kLine, ind.color, lw);
        drawSubSeries(item.sco.dLine, ind.secondaryColor ?? '#FF6D00', Math.max(1.2, lw - 0.2));
      } else if (ind.kind === 'WILLR' && item.series) {
        const ob = ind.param2;
        const os = ind.param3;
        const yOb = valToY(ob);
        const yOs = valToY(os);
        ctx.fillStyle = hexToRgba(ind.color, 0.08);
        ctx.fillRect(this.padLeft, yOb, plotW, yOs - yOb);
        drawHLine(ob, 'rgba(150,150,165,0.45)');
        drawHLine(-50, 'rgba(150,150,165,0.22)', [2, 4]);
        drawHLine(os, 'rgba(150,150,165,0.45)');
        drawSubSeries(item.series, ind.color, lw);
      } else if (ind.kind === 'CCI' && item.series) {
        const yOb = valToY(ind.param2);
        const yOs = valToY(ind.param3);
        ctx.fillStyle = hexToRgba(ind.color, 0.07);
        ctx.fillRect(this.padLeft, yOb, plotW, yOs - yOb);
        drawHLine(ind.param2, 'rgba(150,150,165,0.45)');
        drawHLine(0, 'rgba(150,150,165,0.25)', [2, 4]);
        drawHLine(ind.param3, 'rgba(150,150,165,0.45)');
        drawSubSeries(item.series, ind.color, lw);
      } else if (ind.kind === 'ADX' && item.dmi) {
        drawHLine(ind.param2, 'rgba(150,150,165,0.4)');
        drawSubSeries(item.dmi.plusDI, ind.secondaryColor ?? '#26A69A', 1.2);
        drawSubSeries(item.dmi.minusDI, ind.tertiaryColor ?? '#EF5350', 1.2);
        drawSubSeries(item.dmi.adx, ind.color, lw);
      } else if (ind.kind === 'MACD' && item.macd) {
        const yZero = valToY(0);
        drawHLine(0, 'rgba(150,150,165,0.38)', [2, 3]);
        // 4-color TradingView MACD histogram
        const barW = Math.max(1.5, candleW);
        for (let i = startIdx; i < endIdx; i++) {
          const h = item.macd.histogram[i];
          if (h === null || h === undefined) continue;
          const prev = i > 0 ? (item.macd.histogram[i - 1] ?? 0) : 0;
          const x = this.idxToX(i - startIdx);
          const yVal = valToY(h);
          if (h >= 0) {
            ctx.fillStyle = h >= prev ? '#26A69A' : '#B2DFDB';
          } else {
            ctx.fillStyle = h <= prev ? '#FF5252' : '#FFCDD2';
          }
          const topY = Math.min(yZero, yVal);
          const rectH = Math.max(1, Math.abs(yVal - yZero));
          ctx.fillRect(x - barW / 2, topY, barW, rectH);
        }
        drawSubSeries(item.macd.macdLine, ind.color, lw);
        drawSubSeries(item.macd.signalLine, ind.secondaryColor ?? '#FF6D00', Math.max(1.2, lw - 0.2));
      } else if ((ind.kind === 'ROC' || ind.kind === 'CMF') && item.series) {
        drawHLine(0, 'rgba(150,150,165,0.45)', [3, 3]);
        drawSubSeries(item.series, ind.color, lw);
      } else if (item.series) {
        drawSubSeries(item.series, ind.color, lw);
      }

      ctx.restore();
    }
  }

  private renderOverlayCanvas(): void {
    const overlay = this.overlayCanvas().nativeElement;
    const dpr = window.devicePixelRatio || 1;
    const ctx = overlay.getContext('2d');
    if (!ctx) return;

    const s = this.size();
    const skin = this.skin();
    const settings = this.settings();
    const hIdx = this.hoverIdx();
    const hY = this.hoverY();
    const vBars = this.visibleBars();
    const startIdx = this.startIndex();
    const allBars = this.bars();
    const { mainPaneH, plotW, subPaneH, totalChartH } = this.layout();
    const { maxVol } = this.priceBounds();
    const paneLayouts = this.belowPaneLayouts();
    const dragging = this.isDragging();
    const p1 = this.draftP1();
    const tool = this.activeTool();

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, s.width, s.height);

    // Live rubber-band preview while placing a 2-point drawing
    if (p1 && tool !== 'cursor' && hIdx !== null && hY !== null && !dragging) {
      const p2 = {
        index: startIdx + hIdx,
        price: Number(this.yToPrice(hY).toFixed(2)),
      };
      renderDrawingGeometry(
        ctx,
        { type: tool, props: this.defaultDrawingProps() },
        this.getDrawingCoords(p1, p2),
        { isDraft: true }
      );
    }

    if (hIdx === null || hY === null) return;
    const hoveredBar = vBars[hIdx];
    if (!hoveredBar) return;

    const cx = this.idxToX(hIdx);
    const isLight = isLightSkin(skin);
    const isUp = hoveredBar.close >= hoveredBar.open;
    const barColor = isUp ? skin.upCandle : skin.downCandle;

    if (settings.showCrosshair) {
      const volTop = this.padTop + mainPaneH + this.subPaneGap;
      const inMainPane = hY >= this.padTop && hY <= this.padTop + mainPaneH;
      const inVolPane =
        settings.showVolume && subPaneH > 0 && hY >= volTop && hY <= volTop + subPaneH;
      const hoveredSubPane = paneLayouts.find((p) => hY >= p.top && hY <= p.top + p.height);

      ctx.save();
      ctx.strokeStyle = skin.tickColor;
      ctx.globalAlpha = 0.55;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(cx, this.padTop);
      ctx.lineTo(cx, this.padTop + totalChartH);
      if (inMainPane || inVolPane || hoveredSubPane) {
        ctx.moveTo(this.padLeft, hY);
        ctx.lineTo(this.padLeft + plotW, hY);
      }
      ctx.stroke();
      ctx.restore();

      if (inMainPane || inVolPane || hoveredSubPane) {
        let yLabel = '';
        if (inMainPane) {
          yLabel = this.yToPrice(hY).toFixed(2);
        } else if (inVolPane) {
          const barAreaH = Math.max(8, subPaneH - 18 - 2);
          const ratio = clampNumber((volTop + subPaneH - 1 - hY) / barAreaH, 0, 1);
          yLabel = formatVolume(ratio * maxVol);
        } else if (hoveredSubPane) {
          const ratio = clampNumber(
            (hoveredSubPane.plotTop + hoveredSubPane.plotH - hY) /
              Math.max(1, hoveredSubPane.plotH),
            0,
            1
          );
          const val =
            hoveredSubPane.minVal + ratio * (hoveredSubPane.maxVal - hoveredSubPane.minVal);
          yLabel =
            hoveredSubPane.item.ind.kind === 'OBV'
              ? formatVolume(val)
              : hoveredSubPane.item.ind.kind === 'CMF'
                ? val.toFixed(3)
                : val.toFixed(2);
        }
        ctx.font = '11px Inter, Segoe UI, sans-serif';
        const pillW = Math.max(60, Math.ceil(ctx.measureText(yLabel).width) + 10);
        ctx.fillStyle = '#007ACC';
        ctx.fillRect(this.padLeft + plotW + 2, hY - 9, pillW, 18);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(yLabel, this.padLeft + plotW + 6, hY + 4);
      }

      const dateText = hoveredBar.date;
      ctx.font = '11px Inter, Segoe UI, sans-serif';
      const datePillW = Math.ceil(ctx.measureText(dateText).width) + 12;
      const datePillX = clampNumber(
        cx - datePillW / 2,
        this.padLeft,
        this.padLeft + plotW - datePillW
      );
      const datePillY = s.height - 20;
      ctx.fillStyle = '#007ACC';
      ctx.fillRect(datePillX, datePillY, datePillW, 17);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(dateText, datePillX + 6, datePillY + 12);
    }

    const closeY = this.priceToY(hoveredBar.close);
    if (closeY >= this.padTop && closeY <= this.padTop + mainPaneH) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, closeY, 4, 0, Math.PI * 2);
      ctx.fillStyle = barColor;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = isLight ? '#FFFFFF' : '#131722';
      ctx.stroke();
      ctx.restore();
    }

    if (!dragging && !p1) {
      const globalIdx = startIdx + hIdx;
      const prevBar = globalIdx > 0 ? allBars[globalIdx - 1] : undefined;
      const baseClose = prevBar?.close || hoveredBar.open;
      const chgPct = baseClose ? ((hoveredBar.close - baseClose) / baseClose) * 100 : 0;
      const chgText = `${chgPct >= 0 ? '+' : ''}${chgPct.toFixed(2)}%`;

      const compact = s.width < 520 || s.height < 300;
      const boxW = compact ? 136 : 154;
      const rowH = compact ? 15 : 17;
      const boxH = (compact ? 12 : 16) + rowH * 6;

      let boxX = cx + 14;
      if (boxX + boxW > this.padLeft + plotW - 4) {
        boxX = cx - boxW - 14;
      }
      boxX = clampNumber(boxX, this.padLeft + 4, this.padLeft + plotW - boxW - 4);

      const maxBoxY = Math.max(this.padTop + 4, this.padTop + totalChartH - boxH - 4);
      const boxY = clampNumber(hY - boxH / 2, this.padTop + 4, maxBoxY);

      ctx.save();
      ctx.shadowColor = isLight ? 'rgba(15, 23, 42, 0.14)' : 'rgba(0, 0, 0, 0.45)';
      ctx.shadowBlur = 8;
      ctx.shadowOffsetY = 2;
      ctx.fillStyle = isLight ? 'rgba(255, 255, 255, 0.95)' : 'rgba(24, 28, 40, 0.93)';
      ctx.strokeStyle = isLight ? '#CFD6E4' : '#3A4154';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(boxX, boxY, boxW, boxH, 5);
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.stroke();

      const padInner = 8;
      let yCursor = boxY + (compact ? 15 : 17);
      ctx.font = `600 ${compact ? 10.5 : 11}px Inter, Segoe UI, sans-serif`;
      ctx.fillStyle = isLight ? '#1E2430' : '#E6E9F2';
      ctx.fillText(hoveredBar.date, boxX + padInner, yCursor);

      const rows: Array<{ label: string; value: string; color?: string }> = [
        { label: 'O', value: hoveredBar.open.toFixed(2) },
        { label: 'H', value: hoveredBar.high.toFixed(2) },
        { label: 'L', value: hoveredBar.low.toFixed(2) },
        { label: 'C', value: hoveredBar.close.toFixed(2), color: barColor },
        { label: 'Chg', value: chgText, color: chgPct >= 0 ? skin.upCandle : skin.downCandle },
        { label: 'Vol', value: formatVolume(hoveredBar.volume) },
      ];

      ctx.font = `${compact ? 10.5 : 11}px Inter, Segoe UI, sans-serif`;
      for (const r of rows) {
        yCursor += rowH;
        ctx.fillStyle = isLight ? '#647084' : '#9AA3B5';
        ctx.textAlign = 'left';
        ctx.fillText(r.label, boxX + padInner, yCursor);

        ctx.fillStyle = r.color ?? (isLight ? '#1E2430' : '#E6E9F2');
        ctx.font = r.color
          ? `600 ${compact ? 10.5 : 11}px Inter, Segoe UI, sans-serif`
          : `500 ${compact ? 10.5 : 11}px Inter, Segoe UI, sans-serif`;
        ctx.textAlign = 'right';
        ctx.fillText(r.value, boxX + boxW - padInner, yCursor);
        ctx.font = `${compact ? 10.5 : 11}px Inter, Segoe UI, sans-serif`;
      }
      ctx.textAlign = 'left';
      ctx.restore();
    }
  }

  private updateHoverState(x: number, y: number): void {
    const { plotW, totalChartH } = this.layout();
    const zone = getChartZone(x, y, this.padLeft, this.padTop, plotW, totalChartH);
    this.hoverZone.update((prev) => (prev === zone ? prev : zone));

    const insidePlot = zone === 'plot';
    const nextIdx = insidePlot && this.visibleBars().length > 0 ? this.xToLocalIdx(x) : null;
    const nextY = insidePlot ? y : null;

    this.hoverIdx.update((prev) => (prev === nextIdx ? prev : nextIdx));
    this.hoverY.update((prev) => (prev === nextY ? prev : nextY));

    if (insidePlot && this.activeTool() === 'cursor') {
      const hitId = this.findDrawingAt(x, y)?.id ?? null;
      this.hoveredDrawingId.update((prev) => (prev === hitId ? prev : hitId));
    } else if (this.hoveredDrawingId() !== null) {
      this.hoveredDrawingId.set(null);
    }
  }

  handlePointerDown(e: PointerEvent): void {
    this.focusChart();
    const canvas = this.baseCanvas().nativeElement;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (e.pointerType === 'touch') {
      this.activeTouchPointers.set(e.pointerId, { x, y });
      if (this.activeTouchPointers.size === 2) {
        const pts = Array.from(this.activeTouchPointers.values());
        this.dragState = null;
        this.isDragging.set(false);
        this.dragMode.set(null);
        this.pinchState = {
          startDist: Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y)),
          startMidX: (pts[0].x + pts[1].x) / 2,
          startCount: this.clampedCount(),
          startOffset: this.clampedOffset(),
        };
        return;
      }
    }

    if (e.button === 2) return;
    if (e.button === 1) {
      e.preventDefault();
    }

    const { plotW, totalChartH } = this.layout();
    const zone = getChartZone(x, y, this.padLeft, this.padTop, plotW, totalChartH);
    const tool = this.activeTool();

    const startDrag = (mode: 'pan' | 'yscale' | 'xscale') => {
      this.dragState = {
        mode,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        rectLeft: rect.left,
        rectTop: rect.top,
        startOffset: this.clampedOffset(),
        startCount: this.clampedCount(),
        startYScale: this.yScaleFactor(),
        moved: false,
      };
      this.isDragging.set(true);
      this.dragMode.set(mode);
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // ignore synthetic events
      }
    };

    if (e.button === 1 || this.spacePanning()) {
      startDrag('pan');
      return;
    }

    if (zone === 'price-axis') {
      startDrag('yscale');
      return;
    }
    if (zone === 'time-axis') {
      startDrag('xscale');
      return;
    }

    if (tool === 'cursor') {
      startDrag('pan');
      return;
    }

    if (zone !== 'plot') return;

    // 2-point drawing tool: support both click-click and click-drag-release
    if (tool !== 'hline' && tool !== 'vline' && tool !== 'text') {
      const globalIdx = this.startIndex() + this.xToLocalIdx(x);
      const price = Number(this.yToPrice(y).toFixed(2));
      const existingP1 = this.draftP1();
      if (!existingP1) {
        this.draftP1.set({ index: globalIdx, price });
        this.drawingSession = {
          pointerId: e.pointerId,
          startClientX: e.clientX,
          startClientY: e.clientY,
          startedFromEmpty: true,
        };
      } else {
        this.drawingSession = {
          pointerId: e.pointerId,
          startClientX: e.clientX,
          startClientY: e.clientY,
          startedFromEmpty: false,
        };
      }
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // ignore synthetic events
      }
    }
  }

  handlePointerMove(e: PointerEvent): void {
    const canvas = this.baseCanvas().nativeElement;
    const localX =
      this.dragState !== null
        ? e.clientX - this.dragState.rectLeft
        : e.target === canvas
          ? e.offsetX
          : e.clientX - canvas.getBoundingClientRect().left;
    const localY =
      this.dragState !== null
        ? e.clientY - this.dragState.rectTop
        : e.target === canvas
          ? e.offsetY
          : e.clientY - canvas.getBoundingClientRect().top;

    this.pendingPointer = {
      clientX: e.clientX,
      clientY: e.clientY,
      localX,
      localY,
      pointerId: e.pointerId,
      pointerType: e.pointerType,
    };

    if (this.moveRafId !== null) return;

    this.moveRafId = requestAnimationFrame(() => {
      this.moveRafId = null;
      const pt = this.pendingPointer;
      if (!pt) return;

      if (pt.pointerType === 'touch' && this.activeTouchPointers.has(pt.pointerId)) {
        this.activeTouchPointers.set(pt.pointerId, { x: pt.localX, y: pt.localY });
        if (this.activeTouchPointers.size === 2 && this.pinchState) {
          const pts = Array.from(this.activeTouchPointers.values());
          const dist = Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
          const ratio = this.pinchState.startDist / dist;
          const totalBars = Math.max(1, this.bars().length);
          const nextCount = clampNumber(
            Math.round(this.pinchState.startCount * ratio),
            this.minVisible(),
            totalBars
          );
          const { plotW } = this.layout();
          const anchorRatio = clampNumber(
            (this.pinchState.startMidX - this.padLeft) / Math.max(1, plotW),
            0,
            1
          );
          const deltaCount = nextCount - this.pinchState.startCount;
          const offsetShift = Math.round(deltaCount * (1 - anchorRatio));
          const nextMaxOffset = Math.max(0, totalBars - nextCount);
          this.exactVisibleCount = nextCount;
          this.visibleCount.set(nextCount);
          this.rightOffset.set(
            clampNumber(this.pinchState.startOffset - offsetShift, 0, nextMaxOffset)
          );
          return;
        }
      }

      const drag = this.dragState;
      if (drag && drag.pointerId === pt.pointerId) {
        const dx = pt.clientX - drag.startX;
        const dy = pt.clientY - drag.startY;
        if (Math.hypot(dx, dy) > 3) drag.moved = true;

        if (drag.mode === 'pan') {
          const pxPerBar = this.layout().plotW / Math.max(1, this.clampedCount());
          const barDelta = Math.round(dx / Math.max(0.2, pxPerBar));
          this.rightOffset.set(clampNumber(drag.startOffset + barDelta, 0, this.maxOffset()));
        } else if (drag.mode === 'yscale') {
          const nextScale = clampNumber(drag.startYScale * Math.exp(dy / 180), 0.25, 5);
          this.yScaleFactor.set(nextScale);
        } else if (drag.mode === 'xscale') {
          const totalBars = Math.max(1, this.bars().length);
          const nextCount = clampNumber(
            Math.round(drag.startCount * Math.exp(-dx / 180)),
            this.minVisible(),
            totalBars
          );
          this.exactVisibleCount = nextCount;
          this.visibleCount.set(nextCount);
        }
        return;
      }

      this.updateHoverState(pt.localX, pt.localY);
    });
  }

  handlePointerUp(e: PointerEvent): void {
    const canvas = this.baseCanvas().nativeElement;
    if (e.pointerType === 'touch') {
      this.activeTouchPointers.delete(e.pointerId);
      if (this.activeTouchPointers.size < 2) {
        this.pinchState = null;
      }
    }

    try {
      if (canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore synthetic events
    }

    const drag = this.dragState;
    if (drag && drag.pointerId === e.pointerId) {
      const wasMoved = drag.moved;
      const rectLeft = drag.rectLeft;
      const rectTop = drag.rectTop;
      this.dragState = null;
      this.isDragging.set(false);
      this.dragMode.set(null);

      const x = e.clientX - rectLeft;
      const y = e.clientY - rectTop;
      this.updateHoverState(x, y);

      if (wasMoved || e.button !== 0 || this.activeTool() !== 'cursor') return;

      const hit = this.findDrawingAt(x, y);
      if (hit) this.selectDrawing.emit(hit);
      return;
    }

    if (e.button !== 0) return;

    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const { plotW, totalChartH } = this.layout();
    if (getChartZone(x, y, this.padLeft, this.padTop, plotW, totalChartH) !== 'plot') {
      this.drawingSession = null;
      return;
    }

    const startIdx = this.startIndex();
    const globalIdx = startIdx + this.xToLocalIdx(x);
    const price = Number(this.yToPrice(y).toFixed(2));
    const tool = this.activeTool();

    if (tool === 'cursor') {
      const hit = this.findDrawingAt(x, y);
      if (hit) this.selectDrawing.emit(hit);
      return;
    }

    if (tool === 'hline' || tool === 'vline' || tool === 'text') {
      const label =
        tool === 'text' ? window.prompt('Annotation text:', 'Key Level') || 'Key Level' : undefined;
      this.addDrawing.emit({
        id: `drw_${Date.now()}`,
        type: tool,
        p1: { index: globalIdx, price },
        p2: { index: globalIdx, price },
        label,
        props: { ...this.defaultDrawingProps() },
      });
      this.draftP1.set(null);
      this.drawingSession = null;
      return;
    }

    const session = this.drawingSession;
    this.drawingSession = null;
    const p1 = this.draftP1();
    if (!p1) {
      this.draftP1.set({ index: globalIdx, price });
      return;
    }

    if (session?.startedFromEmpty) {
      const dragDist = Math.hypot(
        e.clientX - session.startClientX,
        e.clientY - session.startClientY
      );
      // Simple click: keep p1 and wait for second click
      if (dragDist <= 8) return;
    }

    this.addDrawing.emit({
      id: `drw_${Date.now()}`,
      type: tool,
      p1,
      p2: { index: globalIdx, price },
      props: { ...this.defaultDrawingProps() },
    });
    this.draftP1.set(null);
  }

  handlePointerCancel(e: PointerEvent): void {
    if (e.pointerType === 'touch') {
      this.activeTouchPointers.delete(e.pointerId);
      if (this.activeTouchPointers.size < 2) {
        this.pinchState = null;
      }
    }
    this.dragState = null;
    this.drawingSession = null;
    this.isDragging.set(false);
    this.dragMode.set(null);
  }

  handlePointerLeave(): void {
    if (this.dragState) return;
    if (this.moveRafId !== null) {
      cancelAnimationFrame(this.moveRafId);
      this.moveRafId = null;
    }
    this.pendingPointer = null;
    this.hoverIdx.set(null);
    this.hoverY.set(null);
    this.hoverZone.set('outside');
    this.hoveredDrawingId.set(null);
  }

  handleContextMenu(e: MouseEvent): void {
    if (this.draftP1()) {
      e.preventDefault();
      this.draftP1.set(null);
      this.drawingSession = null;
      return;
    }
    if (this.activeTool() !== 'cursor') {
      e.preventDefault();
      this.cancelTool.emit();
    }
  }

  handleDoubleClick(e: MouseEvent): void {
    const rect = (e.currentTarget as HTMLCanvasElement).getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const { plotW, totalChartH } = this.layout();
    const zone = getChartZone(x, y, this.padLeft, this.padTop, plotW, totalChartH);

    if (zone === 'price-axis') {
      this.yScaleFactor.set(1);
    } else if (zone === 'time-axis') {
      this.exactVisibleCount = null;
      this.wheelPanRemainder = 0;
      this.visibleCount.set(this.settings().maxCandles);
      this.rightOffset.set(0);
    } else {
      this.resetView();
    }
  }

  handleKeyDown(e: KeyboardEvent): void {
    if ((e.target as HTMLElement | null)?.closest('button, input, select, textarea')) return;
    this.handleChartKey(e);
  }

  handleKeyUp(e: KeyboardEvent): void {
    if (e.code === 'Space' || e.key === ' ') {
      this.spacePanning.set(false);
    }
  }

  handleBlur(): void {
    this.spacePanning.set(false);
  }

  handleChartKey(e: KeyboardEvent): boolean {
    if (e.ctrlKey || e.metaKey) return false;

    if (e.code === 'Space' || e.key === ' ') {
      if (this.activeTool() !== 'cursor') {
        e.preventDefault();
        this.spacePanning.set(true);
        return true;
      }
      return false;
    }

    switch (e.key) {
      case 'Escape':
        if (this.draftP1()) {
          e.preventDefault();
          this.draftP1.set(null);
          this.drawingSession = null;
          return true;
        }
        if (this.activeTool() !== 'cursor') {
          e.preventDefault();
          this.cancelTool.emit();
          return true;
        }
        if (this.hoverIdx() !== null) {
          e.preventDefault();
          this.hoverIdx.set(null);
          this.hoverY.set(null);
          return true;
        }
        return false;

      case 'ArrowLeft':
        e.preventDefault();
        if (e.altKey) {
          this.stepCrosshair(-1);
        } else {
          this.panByBars(
            e.shiftKey
              ? Math.max(5, Math.round(this.clampedCount() * 0.35))
              : Math.max(1, Math.round(this.clampedCount() * 0.06))
          );
        }
        return true;

      case 'ArrowRight':
        e.preventDefault();
        if (e.altKey) {
          this.stepCrosshair(1);
        } else {
          this.panByBars(
            e.shiftKey
              ? -Math.max(5, Math.round(this.clampedCount() * 0.35))
              : -Math.max(1, Math.round(this.clampedCount() * 0.06))
          );
        }
        return true;

      case 'ArrowUp':
        if (e.shiftKey) {
          e.preventDefault();
          this.yScaleFactor.update((s) => clampNumber(s * 0.9, 0.25, 5));
          return true;
        }
        return false;

      case 'ArrowDown':
        if (e.shiftKey) {
          e.preventDefault();
          this.yScaleFactor.update((s) => clampNumber(s * 1.11, 0.25, 5));
          return true;
        }
        return false;

      case 'Home':
        e.preventDefault();
        this.rightOffset.set(this.maxOffset());
        return true;

      case 'End':
        e.preventDefault();
        this.rightOffset.set(0);
        return true;

      case '+':
      case '=':
        e.preventDefault();
        this.zoomIn();
        return true;

      case '-':
      case '_':
        e.preventDefault();
        this.zoomOut();
        return true;

      case '0':
      case 'r':
      case 'R':
        e.preventDefault();
        this.resetView();
        return true;

      case 'c':
      case 'C':
        e.preventDefault();
        this.toggleCrosshair.emit();
        return true;

      default:
        return false;
    }
  }

  private panByBars(deltaOffset: number): void {
    this.rightOffset.update((o) => clampNumber(o + deltaOffset, 0, this.maxOffset()));
  }

  private stepCrosshair(step: -1 | 1): void {
    const vBars = this.visibleBars();
    if (vBars.length === 0) return;

    const current = this.hoverIdx();
    let nextIdx: number;
    if (current === null) {
      nextIdx = step < 0 ? vBars.length - 1 : 0;
    } else {
      nextIdx = current + step;
      if (nextIdx < 0) {
        if (this.clampedOffset() < this.maxOffset()) {
          this.rightOffset.update((o) => Math.min(this.maxOffset(), o + 1));
        }
        nextIdx = 0;
      } else if (nextIdx >= vBars.length) {
        if (this.clampedOffset() > 0) {
          this.rightOffset.update((o) => Math.max(0, o - 1));
        }
        nextIdx = vBars.length - 1;
      }
    }

    const updatedBars = this.visibleBars();
    const clampedIdx = clampNumber(nextIdx, 0, Math.max(0, updatedBars.length - 1));
    const bar = updatedBars[clampedIdx];
    this.hoverIdx.set(clampedIdx);
    if (bar) {
      const { mainPaneH } = this.layout();
      const closeY = clampNumber(this.priceToY(bar.close), this.padTop, this.padTop + mainPaneH);
      this.hoverY.set(closeY);
    }
  }

  private zoomAnchored(scaleFactor: number): void {
    const cCount = this.clampedCount();
    const totalBars = Math.max(1, this.bars().length);
    const hIdx = this.hoverIdx();
    const anchorRatio = hIdx !== null ? clampNumber((hIdx + 0.5) / Math.max(1, cCount), 0, 1) : 1;
    const res = computeAnchoredZoom({
      currentCount: cCount,
      exactCount: null,
      scaleFactor,
      minVisible: this.minVisible(),
      totalBars,
      currentOffset: this.clampedOffset(),
      anchorRatio,
    });
    this.exactVisibleCount = null;
    this.visibleCount.set(res.nextCount);
    this.rightOffset.set(res.nextOffset);
  }

  scrollLeft(): void {
    const step = Math.max(5, Math.round(this.clampedCount() * 0.2));
    this.panByBars(step);
  }

  scrollRight(): void {
    const step = Math.max(5, Math.round(this.clampedCount() * 0.2));
    this.panByBars(-step);
  }

  zoomOut(): void {
    this.zoomAnchored(1.22);
  }

  zoomIn(): void {
    this.zoomAnchored(0.82);
  }

  resetView(): void {
    this.exactVisibleCount = null;
    this.wheelPanRemainder = 0;
    this.visibleCount.set(this.settings().maxCandles);
    this.rightOffset.set(0);
    this.yScaleFactor.set(1);
  }
}
