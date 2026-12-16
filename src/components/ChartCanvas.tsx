import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CandleBar,
  ChartDataSource,
  ChartSettings,
  DrawingObject,
  DrawingProps,
  DrawingToolType,
  IndicatorConfig,
  SkinSettings,
} from '../types';
import {
  calcADX,
  calcBollinger,
  calcEMA,
  calcRSI,
  calcSMA,
  calcStochastic,
  calcZigZag,
} from '../utils/indicators';

interface ChartCanvasProps {
  symbol: string;
  bars: CandleBar[];
  dataSource?: ChartDataSource;
  isLoading?: boolean;
  skin: SkinSettings;
  settings: ChartSettings;
  indicators: IndicatorConfig[];
  drawings: DrawingObject[];
  activeTool: DrawingToolType;
  defaultDrawingProps: DrawingProps;
  onAddDrawing: (d: DrawingObject) => void;
  onSelectDrawing: (d: DrawingObject) => void;
}

function formatVolume(vol: number): string {
  if (!Number.isFinite(vol) || vol <= 0) return '0';
  if (vol >= 1e7) return `${(vol / 1e7).toFixed(2)}Cr`;
  if (vol >= 1e6) return `${(vol / 1e6).toFixed(2)}M`;
  if (vol >= 1e3) return `${(vol / 1e3).toFixed(1)}K`;
  return String(Math.round(vol));
}

export const ChartCanvas: React.FC<ChartCanvasProps> = React.memo(({
  symbol,
  bars,
  dataSource,
  isLoading,
  skin,
  settings,
  indicators,
  drawings,
  activeTool,
  defaultDrawingProps,
  onAddDrawing,
  onSelectDrawing,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 900, height: 520 });
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [hoverY, setHoverY] = useState<number | null>(null);
  const [draftP1, setDraftP1] = useState<{ index: number; price: number } | null>(null);
  const hoverRafRef = useRef<number | null>(null);
  const pendingHoverRef = useRef<{ idx: number | null; y: number | null }>({ idx: null, y: null });

  // Interactive zoom & pan state (TradingView + KeyStocks style)
  const [visibleCount, setVisibleCount] = useState<number>(settings.maxCandles);
  const [rightOffset, setRightOffset] = useState<number>(0); // bars from end
  const [yScaleFactor, setYScaleFactor] = useState<number>(1);
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef<{
    mode: 'pan' | 'yscale';
    startX: number;
    startY: number;
    startOffset: number;
    startYScale: number;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    setVisibleCount(settings.maxCandles);
    setRightOffset(0);
    setYScaleFactor(1);
    setDraftP1(null);
  }, [settings.maxCandles, settings.timeframe, symbol]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && draftP1) {
        setDraftP1(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [draftP1]);

  useEffect(() => {
    return () => {
      if (hoverRafRef.current !== null) cancelAnimationFrame(hoverRafRef.current);
    };
  }, []);

  const minVisible = Math.min(15, Math.max(1, bars.length));
  const clampedCount = Math.max(minVisible, Math.min(bars.length, visibleCount));
  const maxOffset = Math.max(0, bars.length - clampedCount);
  const clampedOffset = Math.max(0, Math.min(maxOffset, rightOffset));
  const startIndex = Math.max(0, bars.length - clampedCount - clampedOffset);
  const endIndex = Math.min(bars.length, startIndex + clampedCount);
  const visibleBars = useMemo(() => bars.slice(startIndex, endIndex), [bars, startIndex, endIndex]);

  const belowIndicators = useMemo(
    () => indicators.filter((i) => i.enabled && i.placement === 'below'),
    [indicators]
  );
  const overlayIndicators = useMemo(
    () => indicators.filter((i) => i.enabled && i.placement === 'overlay'),
    [indicators]
  );

  // Precompute indicator series once per bars/indicators change (never on hover/pan/zoom)
  const computedOverlays = useMemo(() => {
    return overlayIndicators.map((ind) => {
      if (ind.kind === 'MA') {
        return {
          ind,
          series: ind.maType === 'EMA' ? calcEMA(bars, ind.length) : calcSMA(bars, ind.length),
        };
      }
      if (ind.kind === 'BB') {
        return { ind, bb: calcBollinger(bars, ind.length, ind.param2 || 2) };
      }
      if (ind.kind === 'ZIGZAG') {
        return { ind, series: calcZigZag(bars, ind.param2 || 4) };
      }
      return { ind };
    });
  }, [bars, overlayIndicators]);

  const computedBelow = useMemo(() => {
    return belowIndicators.map((ind) => {
      if (ind.kind === 'RSI') return { ind, series: calcRSI(bars, ind.length) };
      if (ind.kind === 'ADX') return { ind, series: calcADX(bars, ind.length) };
      if (ind.kind === 'SCO') {
        return { ind, sco: calcStochastic(bars, ind.length, ind.param3 || 3) };
      }
      return { ind };
    });
  }, [bars, belowIndicators]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let rafId: number | null = null;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 50 && height > 50) {
          const nextW = Math.floor(width);
          const nextH = Math.floor(height);
          if (rafId !== null) cancelAnimationFrame(rafId);
          rafId = requestAnimationFrame(() => {
            setSize((prev) => (prev.width === nextW && prev.height === nextH ? prev : { width: nextW, height: nextH }));
          });
        }
      }
    });
    ro.observe(el);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  const padLeft = 14;
  const padRight = 72;
  const padTop = 36;
  const padBottom = 26;
  const subPaneGap = 8;
  const volumePaneCount = settings.showVolume ? 1 : 0;
  const subPaneCount = volumePaneCount + belowIndicators.length;
  const totalChartH = Math.max(180, size.height - padTop - padBottom);
  const maxSubTotal = Math.floor(totalChartH * 0.55);
  const rawSubH = subPaneCount > 0 ? Math.min(115, Math.floor(totalChartH * 0.22)) : 0;
  const subPaneH =
    subPaneCount > 0
      ? Math.min(rawSubH, Math.max(32, Math.floor((maxSubTotal - subPaneCount * subPaneGap) / subPaneCount)))
      : 0;
  const mainPaneH = totalChartH - subPaneCount * (subPaneH + subPaneGap);
  const plotW = Math.max(100, size.width - padLeft - padRight);

  const { minPrice, maxPrice, priceRange, maxVol } = useMemo(() => {
    let rMin = Infinity;
    let rMax = -Infinity;
    let mVol = 1;
    for (let i = 0; i < visibleBars.length; i++) {
      const b = visibleBars[i];
      if (b.low < rMin) rMin = b.low;
      if (b.high > rMax) rMax = b.high;
      if (b.volume > mVol) mVol = b.volume;
    }
    if (!Number.isFinite(rMin) || !Number.isFinite(rMax)) {
      rMin = 0;
      rMax = 100;
    }
    const mid = (rMin + rMax) / 2;
    const half = Math.max(0.01, ((rMax - rMin) / 2) * 1.06 * yScaleFactor);
    const minP = mid - half;
    const maxP = mid + half;
    return {
      minPrice: minP,
      maxPrice: maxP,
      priceRange: Math.max(0.01, maxP - minP),
      maxVol: mVol,
    };
  }, [visibleBars, yScaleFactor]);

  // Local index within visibleBars
  const idxToX = (localIdx: number) =>
    padLeft + ((localIdx + 0.5) / Math.max(1, visibleBars.length)) * plotW;

  const xToLocalIdx = (x: number) => {
    const raw = Math.floor(((x - padLeft) / plotW) * visibleBars.length);
    return Math.max(0, Math.min(visibleBars.length - 1, raw));
  };

  const priceToY = (price: number) =>
    padTop + ((maxPrice - price) / priceRange) * mainPaneH;

  const yToPrice = (y: number) =>
    maxPrice - ((y - padTop) / mainPaneH) * priceRange;

  // Resize backing canvases only when dimensions change
  useEffect(() => {
    const dpr = window.devicePixelRatio || 1;
    [canvasRef.current, overlayCanvasRef.current].forEach((canvas) => {
      if (!canvas) return;
      canvas.width = size.width * dpr;
      canvas.height = size.height * dpr;
    });
  }, [size]);

  // Base Chart Layer (candles, volume, indicators, drawings, sub-panes)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.fillStyle = skin.chartBackground;
    ctx.fillRect(0, 0, size.width, size.height);

    // Gridlines + Price Axis
    if (settings.showGrid) {
      ctx.strokeStyle = skin.preset === 'light' ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.06)';
      ctx.lineWidth = 1;
      for (let g = 0; g <= 5; g++) {
        const y = padTop + (mainPaneH * g) / 5;
        ctx.beginPath();
        ctx.moveTo(padLeft, y);
        ctx.lineTo(padLeft + plotW, y);
        ctx.stroke();

        const pVal = maxPrice - (priceRange * g) / 5;
        ctx.fillStyle = skin.tickColor;
        ctx.font = '11px Inter, Segoe UI, sans-serif';
        ctx.fillText(pVal.toFixed(2), padLeft + plotW + 6, y + 4);
      }
      const sampleDate = visibleBars[0]?.date ?? '';
      const isIntraday = sampleDate.includes(' ');
      const spansMultiYear =
        !isIntraday &&
        visibleBars.length > 1 &&
        visibleBars[0].date.slice(0, 4) !== visibleBars[visibleBars.length - 1].date.slice(0, 4);
      const labelWidth = isIntraday ? 74 : spansMultiYear ? 56 : 40;
      const maxLabels = Math.max(2, Math.floor(plotW / (labelWidth + 16)));
      const step = Math.max(1, Math.ceil(visibleBars.length / maxLabels));
      for (let i = 0; i < visibleBars.length; i += step) {
        const x = idxToX(i);
        ctx.beginPath();
        ctx.moveTo(x, padTop);
        ctx.lineTo(x, padTop + mainPaneH);
        ctx.stroke();
        ctx.fillStyle = skin.tickColor;
        const rawDate = visibleBars[i].date;
        const label = isIntraday
          ? rawDate.slice(5, 16)
          : spansMultiYear
            ? rawDate.slice(2, 10)
            : rawDate.slice(5, 10);
        const labelX = Math.max(
          padLeft,
          Math.min(padLeft + plotW - labelWidth, x - labelWidth / 2)
        );
        ctx.fillText(label, labelX, size.height - 8);
      }
    }

    // Price series
    const candleW = Math.max(1.5, Math.min(18, (plotW / visibleBars.length) * 0.66));
    if (settings.chartStyle === 'line') {
      ctx.strokeStyle = '#2962FF';
      ctx.lineWidth = 2;
      ctx.beginPath();
      visibleBars.forEach((b, i) => {
        const x = idxToX(i);
        const y = priceToY(b.close);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    } else {
      for (let i = 0; i < visibleBars.length; i++) {
        const b = visibleBars[i];
        const x = idxToX(i);
        const isUp = b.close >= b.open;
        const col = isUp ? skin.upCandle : skin.downCandle;
        const yH = priceToY(b.high);
        const yL = priceToY(b.low);
        const yO = priceToY(b.open);
        const yC = priceToY(b.close);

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

    // Overlay Indicators (computed over full bars, sliced to visible window)
    const drawLineSeries = (vals: (number | null)[], color: string, width = 1.5, dashed = false) => {
      const sliced = vals.slice(startIndex, endIndex);
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      if (dashed) ctx.setLineDash([4, 4]);
      ctx.beginPath();
      let started = false;
      sliced.forEach((v, i) => {
        if (v === null) return;
        const x = idxToX(i);
        const y = priceToY(v);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      });
      ctx.stroke();
      ctx.restore();
    };

    for (const item of computedOverlays) {
      const { ind } = item;
      if (item.series) {
        drawLineSeries(item.series, ind.color, ind.kind === 'ZIGZAG' ? 1.8 : 1.7);
      } else if (item.bb) {
        drawLineSeries(item.bb.upper, ind.color, 1.3);
        drawLineSeries(item.bb.mid, ind.color, 1, true);
        drawLineSeries(item.bb.lower, ind.color, 1.3);
      } else if (ind.kind === 'PIVOT' || ind.kind === 'KEYZONE') {
        const slice = visibleBars.slice(-ind.length);
        if (slice.length === 0) continue;
        let hh = -Infinity;
        let ll = Infinity;
        for (let i = 0; i < slice.length; i++) {
          if (slice[i].high > hh) hh = slice[i].high;
          if (slice[i].low < ll) ll = slice[i].low;
        }
        const pp = (hh + ll + slice[slice.length - 1].close) / 3;
        [hh, pp, ll].forEach((lvl, idx) => {
          const y = priceToY(lvl);
          ctx.save();
          ctx.strokeStyle = ind.color;
          ctx.setLineDash(idx === 1 ? [6, 4] : [2, 3]);
          ctx.beginPath();
          ctx.moveTo(padLeft, y);
          ctx.lineTo(padLeft + plotW, y);
          ctx.stroke();
          ctx.restore();
        });
      }
    }

    // Drawings (stored in global bar index)
    const renderDrawing = (d: DrawingObject) => {
      ctx.save();
      ctx.globalAlpha = d.props.opacity;
      ctx.strokeStyle = d.props.color;
      ctx.fillStyle = d.props.color;
      ctx.lineWidth = d.props.thickness;
      if (d.props.dashed) ctx.setLineDash([6, 4]);

      const x1 = idxToX(d.p1.index - startIndex);
      const y1 = priceToY(d.p1.price);
      const x2 = idxToX(d.p2.index - startIndex);
      const y2 = priceToY(d.p2.price);

      if (d.type === 'hline') {
        ctx.beginPath();
        ctx.moveTo(d.props.extendLeft ? padLeft : Math.min(x1, x2), y1);
        ctx.lineTo(d.props.extendRight ? padLeft + plotW : Math.max(x1, x2), y1);
        ctx.stroke();
      } else if (d.type === 'vline') {
        ctx.beginPath();
        ctx.moveTo(x1, padTop);
        ctx.lineTo(x1, padTop + mainPaneH);
        ctx.stroke();
      } else if (d.type === 'tline') {
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      } else if (d.type === 'rect') {
        ctx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
      } else if (d.type === 'ellipse') {
        ctx.beginPath();
        ctx.ellipse((x1 + x2) / 2, (y1 + y2) / 2, Math.abs(x2 - x1) / 2, Math.abs(y2 - y1) / 2, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (d.type === 'triangle') {
        ctx.beginPath();
        ctx.moveTo((x1 + x2) / 2, Math.min(y1, y2));
        ctx.lineTo(x1, Math.max(y1, y2));
        ctx.lineTo(x2, Math.max(y1, y2));
        ctx.closePath();
        ctx.stroke();
      } else if (d.type === 'fib') {
        const levels = [0, 1];
        if (d.props.fib236) levels.push(0.236);
        if (d.props.fib382) levels.push(0.382);
        if (d.props.fib618) levels.push(0.618);
        if (d.props.fib786) levels.push(0.786);
        levels.forEach((lvl) => {
          const fy = y1 + (y2 - y1) * lvl;
          ctx.beginPath();
          ctx.moveTo(Math.min(x1, x2), fy);
          ctx.lineTo(Math.max(x1, x2), fy);
          ctx.stroke();
          ctx.font = '10px Inter, sans-serif';
          ctx.fillText(`${(lvl * 100).toFixed(1)}%`, Math.max(x1, x2) + 4, fy + 3);
        });
      } else if (d.type === 'text') {
        ctx.font = '12px Inter, sans-serif';
        ctx.fillText(d.label || 'Note', x1, y1);
      }
      ctx.restore();
    };
    drawings.forEach(renderDrawing);

    // Volume sub-pane below the main chart
    if (settings.showVolume && subPaneH > 0) {
      const top = padTop + mainPaneH + subPaneGap;
      const labelPad = 18;
      const barAreaH = Math.max(8, subPaneH - labelPad - 2);

      ctx.fillStyle = skin.indicatorBackground;
      ctx.fillRect(padLeft, top, plotW, subPaneH);
      ctx.strokeStyle = skin.preset === 'light' ? '#DCE0EA' : '#2A2E39';
      ctx.strokeRect(padLeft, top, plotW, subPaneH);

      if (settings.showGrid) {
        const midY = top + labelPad + barAreaH * 0.5;
        ctx.save();
        ctx.strokeStyle = skin.preset === 'light' ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.06)';
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(padLeft, midY);
        ctx.lineTo(padLeft + plotW, midY);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = skin.tickColor;
        ctx.font = '10.5px Inter, Segoe UI, sans-serif';
        ctx.fillText(formatVolume(maxVol), padLeft + plotW + 6, top + labelPad + 4);
        ctx.fillText(formatVolume(maxVol * 0.5), padLeft + plotW + 6, midY + 3);
      }

      const upVolColor = '#00B8D4';
      const downVolColor = '#E09F00';

      ctx.save();
      ctx.globalAlpha = 0.88;
      for (let i = 0; i < visibleBars.length; i++) {
        const b = visibleBars[i];
        const x = idxToX(i);
        const h = (b.volume / maxVol) * barAreaH;
        ctx.fillStyle = b.close >= b.open ? upVolColor : downVolColor;
        ctx.fillRect(x - candleW / 2, top + subPaneH - 1 - h, candleW, h);
      }
      ctx.restore();

      ctx.fillStyle = skin.tickColor;
      ctx.font = '11px Inter, sans-serif';
      ctx.fillText('Volume', padLeft + 8, top + 14);
    }

    // Sub-panes (RSI, ADX, SCO) using precomputed indicator series
    computedBelow.forEach((item, idx) => {
      const pIdx = volumePaneCount + idx;
      const { ind } = item;
      const top = padTop + mainPaneH + subPaneGap + pIdx * (subPaneH + subPaneGap);
      ctx.fillStyle = skin.indicatorBackground;
      ctx.fillRect(padLeft, top, plotW, subPaneH);
      ctx.strokeStyle = skin.preset === 'light' ? '#DCE0EA' : '#2A2E39';
      ctx.strokeRect(padLeft, top, plotW, subPaneH);

      ctx.fillStyle = skin.tickColor;
      ctx.font = '11px Inter, sans-serif';
      ctx.fillText(`${ind.name} (${ind.length})`, padLeft + 8, top + 14);

      if (ind.kind === 'RSI' && item.series) {
        const vals = item.series.slice(startIndex, endIndex);
        [ind.param2 || 70, ind.param3 || 30].forEach((lvl) => {
          const ly = top + ((100 - lvl) / 100) * subPaneH;
          ctx.save();
          ctx.strokeStyle = 'rgba(180,180,180,0.3)';
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(padLeft, ly);
          ctx.lineTo(padLeft + plotW, ly);
          ctx.stroke();
          ctx.restore();
        });
        ctx.strokeStyle = ind.color;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        let st = false;
        vals.forEach((v, i) => {
          if (v === null) return;
          const x = idxToX(i);
          const y = top + ((100 - v) / 100) * subPaneH;
          if (!st) { ctx.moveTo(x, y); st = true; } else ctx.lineTo(x, y);
        });
        ctx.stroke();
      } else if (ind.kind === 'ADX' && item.series) {
        const vals = item.series.slice(startIndex, endIndex);
        ctx.strokeStyle = ind.color;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        let st = false;
        vals.forEach((v, i) => {
          if (v === null) return;
          const x = idxToX(i);
          const y = top + ((100 - Math.min(100, v)) / 100) * subPaneH;
          if (!st) { ctx.moveTo(x, y); st = true; } else ctx.lineTo(x, y);
        });
        ctx.stroke();
      } else if (ind.kind === 'SCO' && item.sco) {
        const { kLine, dLine } = item.sco;
        [kLine.slice(startIndex, endIndex), dLine.slice(startIndex, endIndex)].forEach((arr, idx) => {
          ctx.strokeStyle = idx === 0 ? ind.color : '#FF9800';
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          let st = false;
          arr.forEach((v, i) => {
            if (v === null) return;
            const x = idxToX(i);
            const y = top + ((100 - v) / 100) * subPaneH;
            if (!st) { ctx.moveTo(x, y); st = true; } else ctx.lineTo(x, y);
          });
          ctx.stroke();
        });
      }
    });
  }, [size, visibleBars, startIndex, endIndex, skin, settings, computedOverlays, computedBelow, drawings, minPrice, maxPrice, priceRange, maxVol, mainPaneH, plotW, subPaneH, subPaneGap]);

  // Lightweight Crosshair & Candle Tooltip Overlay Layer (redraws in <1ms without touching candles or indicators)
  useEffect(() => {
    const overlay = overlayCanvasRef.current;
    if (!overlay) return;
    const dpr = window.devicePixelRatio || 1;
    const ctx = overlay.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.width, size.height);

    if (hoverIdx === null || hoverY === null) return;
    const hoveredBar = visibleBars[hoverIdx];
    if (!hoveredBar) return;

    const cx = idxToX(hoverIdx);
    const isLight = skin.preset === 'light' || skin.chartBackground.toLowerCase().startsWith('#f');
    const isUp = hoveredBar.close >= hoveredBar.open;
    const barColor = isUp ? skin.upCandle : skin.downCandle;

    if (settings.showCrosshair) {
      const volTop = padTop + mainPaneH + subPaneGap;
      const inMainPane = hoverY >= padTop && hoverY <= padTop + mainPaneH;
      const inVolPane =
        settings.showVolume && subPaneH > 0 && hoverY >= volTop && hoverY <= volTop + subPaneH;

      ctx.save();
      ctx.strokeStyle = skin.tickColor;
      ctx.globalAlpha = 0.55;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(cx, padTop);
      ctx.lineTo(cx, padTop + totalChartH);
      if (inMainPane || inVolPane) {
        ctx.moveTo(padLeft, hoverY);
        ctx.lineTo(padLeft + plotW, hoverY);
      }
      ctx.stroke();
      ctx.restore();

      // Y-axis cursor price / volume pill
      if (inMainPane || inVolPane) {
        let yLabel = '';
        if (inMainPane) {
          yLabel = yToPrice(hoverY).toFixed(2);
        } else {
          const barAreaH = Math.max(8, subPaneH - 18 - 2);
          const ratio = Math.max(0, Math.min(1, (volTop + subPaneH - 1 - hoverY) / barAreaH));
          yLabel = formatVolume(ratio * maxVol);
        }
        ctx.font = '11px Inter, Segoe UI, sans-serif';
        const pillW = Math.max(60, Math.ceil(ctx.measureText(yLabel).width) + 10);
        ctx.fillStyle = '#007ACC';
        ctx.fillRect(padLeft + plotW + 2, hoverY - 9, pillW, 18);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(yLabel, padLeft + plotW + 6, hoverY + 4);
      }

      // X-axis hovered candle date/time pill
      const dateText = hoveredBar.date;
      ctx.font = '11px Inter, Segoe UI, sans-serif';
      const datePillW = Math.ceil(ctx.measureText(dateText).width) + 12;
      const datePillX = Math.max(
        padLeft,
        Math.min(padLeft + plotW - datePillW, cx - datePillW / 2)
      );
      const datePillY = size.height - 20;
      ctx.fillStyle = '#007ACC';
      ctx.fillRect(datePillX, datePillY, datePillW, 17);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(dateText, datePillX + 6, datePillY + 12);
    }

    // Highlight marker on the hovered candle's close price
    const closeY = priceToY(hoveredBar.close);
    if (closeY >= padTop && closeY <= padTop + mainPaneH) {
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

    // Floating tooltip showing the hovered candle's exact date and OHLCV prices
    if (!isDragging) {
      const globalIdx = startIndex + hoverIdx;
      const prevBar = globalIdx > 0 ? bars[globalIdx - 1] : undefined;
      const baseClose = prevBar?.close || hoveredBar.open;
      const chgPct = baseClose ? ((hoveredBar.close - baseClose) / baseClose) * 100 : 0;
      const chgText = `${chgPct >= 0 ? '+' : ''}${chgPct.toFixed(2)}%`;

      const compact = size.width < 520 || size.height < 300;
      const boxW = compact ? 136 : 154;
      const rowH = compact ? 15 : 17;
      const boxH = (compact ? 12 : 16) + rowH * 6;

      let boxX = cx + 14;
      if (boxX + boxW > padLeft + plotW - 4) {
        boxX = cx - boxW - 14;
      }
      boxX = Math.max(padLeft + 4, Math.min(padLeft + plotW - boxW - 4, boxX));

      const maxBoxY = Math.max(padTop + 4, padTop + totalChartH - boxH - 4);
      const boxY = Math.max(padTop + 4, Math.min(maxBoxY, hoverY - boxH / 2));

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
  }, [size, settings.showCrosshair, settings.showVolume, hoverIdx, hoverY, isDragging, skin, bars, visibleBars, startIndex, plotW, totalChartH, mainPaneH, subPaneH, subPaneGap, maxVol, minPrice, maxPrice, priceRange]);

  const activeBar =
    hoverIdx !== null ? visibleBars[hoverIdx] : visibleBars[visibleBars.length - 1];

  // Native non-passive wheel listener for smooth TradingView-style zoom & horizontal scroll
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      // Horizontal trackpad swipe or Shift+Wheel -> scroll left/right
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) {
        const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        const barStep = Math.max(1, Math.round((delta / 40) * Math.max(2, clampedCount * 0.08)));
        setRightOffset((o) => Math.max(0, Math.min(maxOffset, o - barStep)));
        return;
      }

      // Vertical wheel -> cursor-anchored zoom
      const rect = canvas.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const ratio = Math.max(0, Math.min(1, (mouseX - padLeft) / Math.max(1, plotW)));
      const zoomStep = Math.max(2, Math.round(clampedCount * 0.12));
      const nextCount = e.deltaY < 0
        ? Math.max(minVisible, clampedCount - zoomStep)
        : Math.min(bars.length, clampedCount + zoomStep);

      const deltaCount = nextCount - clampedCount;
      const offsetShift = Math.round(deltaCount * (1 - ratio));
      const nextMaxOffset = Math.max(0, bars.length - nextCount);

      setVisibleCount(nextCount);
      setRightOffset((o) => Math.max(0, Math.min(nextMaxOffset, o - offsetShift)));
    };

    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [clampedCount, maxOffset, bars.length, plotW, minVisible]);

  // Window-level drag tracking so panning continues smoothly even near canvas edges
  useEffect(() => {
    if (!isDragging) return;
    const onWinMove = (e: MouseEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      if (Math.hypot(dx, dy) > 3) drag.moved = true;

      if (drag.mode === 'pan') {
        const pxPerBar = plotW / Math.max(1, clampedCount);
        const barDelta = Math.round(dx / Math.max(2, pxPerBar));
        setRightOffset(Math.max(0, Math.min(maxOffset, drag.startOffset + barDelta)));
      } else if (drag.mode === 'yscale') {
        const nextScale = Math.max(0.3, Math.min(4, drag.startYScale * (1 + dy / 200)));
        setYScaleFactor(nextScale);
      }
    };
    const onWinUp = () => {
      dragRef.current = null;
      setIsDragging(false);
    };
    window.addEventListener('mousemove', onWinMove);
    window.addEventListener('mouseup', onWinUp);
    return () => {
      window.removeEventListener('mousemove', onWinMove);
      window.removeEventListener('mouseup', onWinUp);
    };
  }, [isDragging, plotW, clampedCount, maxOffset]);

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (activeTool !== 'cursor') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const isPriceAxis = x > padLeft + plotW;
    dragRef.current = {
      mode: isPriceAxis ? 'yscale' : 'pan',
      startX: e.clientX,
      startY: e.clientY,
      startOffset: clampedOffset,
      startYScale: yScaleFactor,
      moved: false,
    };
    setIsDragging(true);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const insidePlot =
      x >= padLeft &&
      x <= padLeft + plotW &&
      y >= padTop &&
      y <= padTop + totalChartH;
    pendingHoverRef.current = {
      idx: insidePlot && visibleBars.length > 0 ? xToLocalIdx(x) : null,
      y: insidePlot ? y : null,
    };
    if (hoverRafRef.current === null) {
      hoverRafRef.current = requestAnimationFrame(() => {
        hoverRafRef.current = null;
        const next = pendingHoverRef.current;
        setHoverIdx((prev) => (prev === next.idx ? prev : next.idx));
        setHoverY((prev) => (prev === next.y ? prev : next.y));
      });
    }
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (activeTool !== 'cursor' || e.touches.length !== 1) return;
    const t = e.touches[0];
    dragRef.current = {
      mode: 'pan',
      startX: t.clientX,
      startY: t.clientY,
      startOffset: clampedOffset,
      startYScale: yScaleFactor,
      moved: false,
    };
    setIsDragging(true);
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - drag.startX;
    const pxPerBar = plotW / Math.max(1, clampedCount);
    const barDelta = Math.round(dx / Math.max(2, pxPerBar));
    setRightOffset(Math.max(0, Math.min(maxOffset, drag.startOffset + barDelta)));
  };

  const handleTouchEnd = () => {
    dragRef.current = null;
    setIsDragging(false);
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (drag?.moved) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const globalIdx = startIndex + xToLocalIdx(x);
    const price = Number(yToPrice(y).toFixed(2));

    if (activeTool === 'cursor') {
      const hit = drawings.find((d) => {
        const x1 = idxToX(d.p1.index - startIndex);
        const y1 = priceToY(d.p1.price);
        return Math.abs(x - x1) < 16 && Math.abs(y - y1) < 16;
      });
      if (hit) onSelectDrawing(hit);
      return;
    }

    if (activeTool === 'hline' || activeTool === 'vline' || activeTool === 'text') {
      const label = activeTool === 'text' ? window.prompt('Annotation text:', 'Key Level') || 'Key Level' : undefined;
      onAddDrawing({
        id: `drw_${Date.now()}`,
        type: activeTool,
        p1: { index: globalIdx, price },
        p2: { index: globalIdx, price },
        label,
        props: { ...defaultDrawingProps },
      });
      setDraftP1(null);
      return;
    }

    if (!draftP1) {
      setDraftP1({ index: globalIdx, price });
    } else {
      onAddDrawing({
        id: `drw_${Date.now()}`,
        type: activeTool,
        p1: draftP1,
        p2: { index: globalIdx, price },
        props: { ...defaultDrawingProps },
      });
      setDraftP1(null);
    }
  };

  const resetView = () => {
    setVisibleCount(settings.maxCandles);
    setRightOffset(0);
    setYScaleFactor(1);
  };

  return (
    <div ref={containerRef} className="chart-canvas-wrap" style={{ position: 'relative', flex: 1, overflow: 'hidden' }}>
      <div className="chart-ohlc-hud" style={{ color: skin.tickColor }}>
        <strong>{symbol}</strong>
        <span>{settings.timeframe} • {settings.dataType}</span>
        {isLoading ? (
          <span style={{ opacity: 0.8 }}>Loading…</span>
        ) : dataSource === 'yahoo' ? (
          <span style={{ opacity: 0.75 }} title="Delayed market data from Yahoo Finance">Delayed</span>
        ) : dataSource === 'derived' ? (
          <span style={{ opacity: 0.75 }} title="Estimated bars from cached or sample daily data">Est.</span>
        ) : null}
        {activeBar && (
          <>
            <span>{activeBar.date}</span>
            <span>O: <b>{activeBar.open.toFixed(2)}</b></span>
            <span>H: <b>{activeBar.high.toFixed(2)}</b></span>
            <span>L: <b>{activeBar.low.toFixed(2)}</b></span>
            <span>C: <b style={{ color: activeBar.close >= activeBar.open ? skin.upCandle : skin.downCandle }}>{activeBar.close.toFixed(2)}</b></span>
            <span>V: <b>{formatVolume(activeBar.volume)}</b></span>
          </>
        )}
        {draftP1 && <span className="draft-hint">Click second point to finish {activeTool}…</span>}
      </div>

      {/* KeyStocks-style floating bottom navigation bar (buttonstack) */}
      <div className="chart-nav-bar">
        <button title="Scroll Left" onClick={() => setRightOffset((o) => Math.min(maxOffset, o + Math.max(5, Math.round(clampedCount * 0.2))))}>◀</button>
        <button title="Zoom Out" onClick={() => setVisibleCount((c) => Math.min(bars.length, c + Math.max(8, Math.round(c * 0.2))))}>−</button>
        <button title="Reset View" onClick={resetView}>Reset</button>
        <button title="Zoom In" onClick={() => setVisibleCount((c) => Math.max(minVisible, c - Math.max(8, Math.round(c * 0.2))))}>+</button>
        <button title="Scroll Right" onClick={() => setRightOffset((o) => Math.max(0, o - Math.max(5, Math.round(clampedCount * 0.2))))}>▶</button>
      </div>

      <canvas
        ref={canvasRef}
        style={{
          width: size.width,
          height: size.height,
          display: 'block',
          touchAction: 'none',
          cursor: activeTool === 'cursor' ? (isDragging ? 'grabbing' : 'grab') : 'cell',
        }}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onDoubleClick={resetView}
        onMouseLeave={() => {
          if (hoverRafRef.current !== null) {
            cancelAnimationFrame(hoverRafRef.current);
            hoverRafRef.current = null;
          }
          pendingHoverRef.current = { idx: null, y: null };
          setHoverIdx(null);
          setHoverY(null);
        }}
      />
      <canvas
        ref={overlayCanvasRef}
        style={{
          position: 'absolute',
          inset: 0,
          width: size.width,
          height: size.height,
          pointerEvents: 'none',
        }}
      />
    </div>
  );
});
