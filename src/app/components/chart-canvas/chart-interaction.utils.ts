import { DrawingObject } from '../../../types';

export type ChartZone = 'plot' | 'price-axis' | 'time-axis' | 'outside';

export interface DrawingCanvasCoords {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  padLeft: number;
  padTop: number;
  plotW: number;
  mainPaneH: number;
}

export function clampNumber(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function normalizeWheelDelta(delta: number, deltaMode: number): number {
  if (deltaMode === 1) return delta * 16;
  if (deltaMode === 2) return delta * 120;
  return delta;
}

export function getChartZone(
  x: number,
  y: number,
  padLeft: number,
  padTop: number,
  plotW: number,
  totalChartH: number
): ChartZone {
  if (x > padLeft + plotW && y >= padTop && y <= padTop + totalChartH) {
    return 'price-axis';
  }
  if (y > padTop + totalChartH && x >= padLeft && x <= padLeft + plotW) {
    return 'time-axis';
  }
  if (x >= padLeft && x <= padLeft + plotW && y >= padTop && y <= padTop + totalChartH) {
    return 'plot';
  }
  return 'outside';
}

export function computeWheelPan(
  deltaPx: number,
  remainder: number,
  visibleCount: number,
  currentOffset: number,
  maxOffset: number
): { nextOffset: number; nextRemainder: number } {
  const barsPer100Px = Math.max(2, visibleCount * 0.06);
  const nextAccum = remainder + (deltaPx / 100) * barsPer100Px;
  const barStep = Math.trunc(nextAccum);
  if (barStep === 0) {
    return { nextOffset: currentOffset, nextRemainder: nextAccum };
  }
  return {
    nextOffset: clampNumber(currentOffset - barStep, 0, maxOffset),
    nextRemainder: nextAccum - barStep,
  };
}

export function computeAnchoredZoom(params: {
  currentCount: number;
  exactCount: number | null;
  scaleFactor: number;
  minVisible: number;
  totalBars: number;
  currentOffset: number;
  anchorRatio: number;
}): { nextCount: number; nextExactCount: number; nextOffset: number } {
  const {
    currentCount,
    exactCount,
    scaleFactor,
    minVisible,
    totalBars,
    currentOffset,
    anchorRatio,
  } = params;
  const baseCount = exactCount ?? currentCount;
  const nextExactCount = clampNumber(baseCount * scaleFactor, minVisible, totalBars);
  const nextCount = clampNumber(Math.round(nextExactCount), minVisible, totalBars);
  const deltaCount = nextCount - currentCount;
  const ratio = clampNumber(anchorRatio, 0, 1);
  const offsetShift = Math.round(deltaCount * (1 - ratio));
  const nextMaxOffset = Math.max(0, totalBars - nextCount);
  const nextOffset = clampNumber(currentOffset - offsetShift, 0, nextMaxOffset);
  return { nextCount, nextExactCount, nextOffset };
}

export function distanceToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = clampNumber(((px - x1) * dx + (py - y1) * dy) / lenSq, 0, 1);
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function getFibLevels(props: DrawingObject['props']): number[] {
  const levels = [0, 1];
  if (props.fib236) levels.push(0.236);
  if (props.fib382) levels.push(0.382);
  if (props.fib618) levels.push(0.618);
  if (props.fib786) levels.push(0.786);
  return levels;
}

export function hitTestDrawing(
  d: DrawingObject,
  x: number,
  y: number,
  c: DrawingCanvasCoords,
  tolerance = 9
): boolean {
  const { x1, y1, x2, y2, padLeft, padTop, plotW, mainPaneH } = c;
  if (Math.hypot(x - x1, y - y1) <= tolerance + 4) return true;
  if (d.type !== 'hline' && d.type !== 'vline' && d.type !== 'text') {
    if (Math.hypot(x - x2, y - y2) <= tolerance + 4) return true;
  }

  switch (d.type) {
    case 'hline': {
      const startX = d.props.extendLeft ? padLeft : Math.min(x1, x2);
      const endX = d.props.extendRight ? padLeft + plotW : Math.max(x1, x2);
      return Math.abs(y - y1) <= tolerance && x >= startX - tolerance && x <= endX + tolerance;
    }
    case 'vline':
      return Math.abs(x - x1) <= tolerance && y >= padTop && y <= padTop + mainPaneH;
    case 'tline':
      return distanceToSegment(x, y, x1, y1, x2, y2) <= tolerance;
    case 'rect': {
      const left = Math.min(x1, x2);
      const right = Math.max(x1, x2);
      const top = Math.min(y1, y2);
      const bottom = Math.max(y1, y2);
      return (
        distanceToSegment(x, y, left, top, right, top) <= tolerance ||
        distanceToSegment(x, y, right, top, right, bottom) <= tolerance ||
        distanceToSegment(x, y, right, bottom, left, bottom) <= tolerance ||
        distanceToSegment(x, y, left, bottom, left, top) <= tolerance
      );
    }
    case 'ellipse': {
      const cx = (x1 + x2) / 2;
      const cy = (y1 + y2) / 2;
      const rx = Math.max(6, Math.abs(x2 - x1) / 2);
      const ry = Math.max(6, Math.abs(y2 - y1) / 2);
      const norm = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
      return Math.abs(Math.sqrt(norm) - 1) * Math.min(rx, ry) <= tolerance + 2;
    }
    case 'triangle': {
      const topX = (x1 + x2) / 2;
      const topY = Math.min(y1, y2);
      const baseY = Math.max(y1, y2);
      return (
        distanceToSegment(x, y, topX, topY, x1, baseY) <= tolerance ||
        distanceToSegment(x, y, x1, baseY, x2, baseY) <= tolerance ||
        distanceToSegment(x, y, x2, baseY, topX, topY) <= tolerance
      );
    }
    case 'fib': {
      const startX = Math.min(x1, x2);
      const endX = Math.max(x1, x2);
      if (x < startX - tolerance || x > endX + 44) return false;
      return getFibLevels(d.props).some((lvl) => Math.abs(y - (y1 + (y2 - y1) * lvl)) <= tolerance);
    }
    case 'text':
      return x >= x1 - 6 && x <= x1 + 96 && y >= y1 - 16 && y <= y1 + 8;
  }
}

export function renderDrawingGeometry(
  ctx: CanvasRenderingContext2D,
  d: Pick<DrawingObject, 'type' | 'props' | 'label'>,
  c: DrawingCanvasCoords,
  options?: { isDraft?: boolean; isHovered?: boolean }
): void {
  const { x1, y1, x2, y2, padLeft, padTop, plotW, mainPaneH } = c;
  const isDraft = options?.isDraft ?? false;
  const isHovered = options?.isHovered ?? false;

  ctx.save();
  ctx.globalAlpha = isDraft ? Math.min(0.85, d.props.opacity) : d.props.opacity;
  ctx.strokeStyle = d.props.color;
  ctx.fillStyle = d.props.color;
  ctx.lineWidth = isHovered ? d.props.thickness + 1.2 : d.props.thickness;
  if (d.props.dashed || isDraft) ctx.setLineDash([6, 4]);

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
    ctx.ellipse(
      (x1 + x2) / 2,
      (y1 + y2) / 2,
      Math.max(1, Math.abs(x2 - x1) / 2),
      Math.max(1, Math.abs(y2 - y1) / 2),
      0,
      0,
      Math.PI * 2
    );
    ctx.stroke();
  } else if (d.type === 'triangle') {
    ctx.beginPath();
    ctx.moveTo((x1 + x2) / 2, Math.min(y1, y2));
    ctx.lineTo(x1, Math.max(y1, y2));
    ctx.lineTo(x2, Math.max(y1, y2));
    ctx.closePath();
    ctx.stroke();
  } else if (d.type === 'fib') {
    const startX = Math.min(x1, x2);
    const endX = Math.max(x1, x2);
    getFibLevels(d.props).forEach((lvl) => {
      const fy = y1 + (y2 - y1) * lvl;
      ctx.beginPath();
      ctx.moveTo(startX, fy);
      ctx.lineTo(endX, fy);
      ctx.stroke();
      ctx.font = '10px Inter, sans-serif';
      ctx.fillText(`${(lvl * 100).toFixed(1)}%`, endX + 4, fy + 3);
    });
  } else if (d.type === 'text') {
    ctx.font = '12px Inter, sans-serif';
    ctx.fillText(d.label || 'Note', x1, y1);
  }

  if (isHovered || isDraft) {
    ctx.setLineDash([]);
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = d.props.color;
    ctx.lineWidth = 1.5;
    const handles =
      d.type === 'hline' || d.type === 'vline' || d.type === 'text'
        ? [{ x: x1, y: y1 }]
        : [
            { x: x1, y: y1 },
            { x: x2, y: y2 },
          ];
    for (const h of handles) {
      ctx.beginPath();
      ctx.arc(h.x, h.y, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  ctx.restore();
}
