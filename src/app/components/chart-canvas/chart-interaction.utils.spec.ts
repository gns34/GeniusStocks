import { describe, expect, it } from 'vitest';
import { DEFAULT_DRAWING_PROPS } from '../../constants/chart-defaults';
import { DrawingObject } from '../../../types';
import {
  computeAnchoredZoom,
  computeWheelPan,
  getChartZone,
  hitTestDrawing,
  normalizeWheelDelta,
} from './chart-interaction.utils';

function makeDrawing(type: DrawingObject['type']): DrawingObject {
  return {
    id: `d_${type}`,
    type,
    p1: { index: 10, price: 100 },
    p2: { index: 20, price: 120 },
    label: 'Pivot',
    props: { ...DEFAULT_DRAWING_PROPS, extendLeft: false, extendRight: false },
  };
}

describe('Chart Interaction Utilities', () => {
  it('normalizes wheel delta across pixel, line, and page modes', () => {
    expect(normalizeWheelDelta(10, 0)).toBe(10);
    expect(normalizeWheelDelta(3, 1)).toBe(48);
    expect(normalizeWheelDelta(1, 2)).toBe(120);
  });

  it('pans in both directions and accumulates small trackpad deltas', () => {
    // Scroll left (negative deltaPx -> increases rightOffset toward older bars)
    const left1 = computeWheelPan(-20, 0, 100, 10, 200);
    expect(left1.nextOffset).toBe(11);

    // Tiny trackpad swipe accumulates across events before stepping
    const micro1 = computeWheelPan(8, 0, 100, 10, 200);
    expect(micro1.nextOffset).toBe(10);
    const micro2 = computeWheelPan(12, micro1.nextRemainder, 100, 10, 200);
    expect(micro2.nextOffset).toBe(9);
  });

  it('accumulates fractional zoom and anchors around cursor ratio', () => {
    // Tiny trackpad zoom tick should stay smooth and preserve fractional exactCount
    const tick1 = computeAnchoredZoom({
      currentCount: 120,
      exactCount: null,
      scaleFactor: Math.exp((-4 / 120) * 0.14),
      minVisible: 15,
      totalBars: 500,
      currentOffset: 20,
      anchorRatio: 0.5,
    });
    expect(tick1.nextCount).toBe(119);
    expect(tick1.nextExactCount).toBeLessThan(120);

    // Stronger zoom anchored at right edge keeps rightOffset unchanged
    const rightAnchor = computeAnchoredZoom({
      currentCount: 100,
      exactCount: null,
      scaleFactor: 0.8,
      minVisible: 15,
      totalBars: 500,
      currentOffset: 20,
      anchorRatio: 1,
    });
    expect(rightAnchor.nextCount).toBe(80);
    expect(rightAnchor.nextOffset).toBe(20);
  });

  it('classifies chart pointer zones correctly', () => {
    expect(getChartZone(100, 100, 14, 36, 700, 400)).toBe('plot');
    expect(getChartZone(740, 100, 14, 36, 700, 400)).toBe('price-axis');
    expect(getChartZone(200, 450, 14, 36, 700, 400)).toBe('time-axis');
    expect(getChartZone(5, 10, 14, 36, 700, 400)).toBe('outside');
  });

  it('hit-tests drawings along segments and shapes, not only p1', () => {
    const coords = {
      x1: 100,
      y1: 200,
      x2: 300,
      y2: 100,
      padLeft: 14,
      padTop: 36,
      plotW: 700,
      mainPaneH: 360,
    };

    expect(hitTestDrawing(makeDrawing('tline'), 200, 150, coords)).toBe(true);
    expect(hitTestDrawing(makeDrawing('tline'), 200, 260, coords)).toBe(false);

    expect(hitTestDrawing(makeDrawing('rect'), 300, 150, coords)).toBe(true);
    expect(hitTestDrawing(makeDrawing('hline'), 250, 200, coords)).toBe(true);
    expect(hitTestDrawing(makeDrawing('vline'), 100, 300, coords)).toBe(true);
    expect(hitTestDrawing(makeDrawing('fib'), 220, 138, coords)).toBe(true);
  });
});
