import { describe, expect, it, vi } from 'vitest';
import type { CandleBar } from './marketTypes';
import {
  computePredictionTechnicalSnapshot,
  fetchGeminiWeeklyPrediction,
  getNextWeekRangeIst,
  parseGeminiPredictionResponse,
} from './aiPrediction';

function makeDailyBars(count: number, trendPerBar = 1.5): CandleBar[] {
  const bars: CandleBar[] = [];
  const start = new Date(Date.UTC(2026, 0, 1));
  let price = 1000;
  for (let i = 0; i < count; i++) {
    const dt = new Date(start);
    dt.setUTCDate(start.getUTCDate() + i);
    const open = price;
    const close = price + trendPerBar + ((i % 3) - 1) * 0.5;
    const high = Math.max(open, close) + 8;
    const low = Math.min(open, close) - 6;
    bars.push({
      date: dt.toISOString().slice(0, 10),
      open: Number(open.toFixed(2)),
      high: Number(high.toFixed(2)),
      low: Number(low.toFixed(2)),
      close: Number(close.toFixed(2)),
      volume: 100_000 + i * 1_000,
      oi: 0,
    });
    price = close;
  }
  return bars;
}

describe('aiPrediction', () => {
  it('computes deterministic technical snapshot on 220 daily bars', () => {
    const bars = makeDailyBars(220, 1.2);
    const snap = computePredictionTechnicalSnapshot(bars);

    expect(snap.lastDate).toBe(bars[bars.length - 1].date);
    expect(snap.lastClose).toBe(bars[bars.length - 1].close);
    expect(snap.sma20).not.toBeNull();
    expect(snap.sma50).not.toBeNull();
    expect(snap.sma200).not.toBeNull();
    expect(snap.sma20!).toBeGreaterThan(snap.sma50!);
    expect(snap.sma50!).toBeGreaterThan(snap.sma200!);
    expect(snap.rsi14).not.toBeNull();
    expect(snap.rsi14!).toBeGreaterThan(50);
    expect(snap.rsi14!).toBeLessThanOrEqual(100);
    expect(snap.macdLine).not.toBeNull();
    expect(snap.macdSignal).not.toBeNull();
    expect(snap.atr14).toBeGreaterThan(0);
    expect(snap.volumeRatio20d).toBeGreaterThan(0);
    expect(snap.change1wPct).toBeGreaterThan(0);
  });

  it('handles short bar histories gracefully without throwing', () => {
    const bars = makeDailyBars(10, -1.0);
    const snap = computePredictionTechnicalSnapshot(bars);
    expect(snap.sma20).toBeNull();
    expect(snap.sma50).toBeNull();
    expect(snap.rsi14).toBeNull();
    expect(snap.macdLine).toBeNull();
    expect(snap.high20d).toBeGreaterThan(snap.low20d!);
  });

  it('computes upcoming Monday-Friday IST range for weekday and weekend dates', () => {
    // Monday 2026-12-21 12:30 IST -> next week is 28 Dec 2026 – 01 Jan 2027
    const monday = new Date('2026-12-21T07:00:00Z');
    expect(getNextWeekRangeIst(monday)).toContain('28 Dec 2026');
    expect(getNextWeekRangeIst(monday)).toContain('01 Jan 2027');

    // Saturday 2026-12-26 12:30 IST -> next week is 28 Dec 2026 – 01 Jan 2027
    const saturday = new Date('2026-12-26T07:00:00Z');
    expect(getNextWeekRangeIst(saturday)).toContain('28 Dec 2026');
    expect(getNextWeekRangeIst(saturday)).toContain('01 Jan 2027');
  });

  it('normalizes valid and fenced Gemini JSON responses', () => {
    const raw = [
      '```json',
      JSON.stringify({
        outlook: 'bearish',
        confidence: 120,
        conviction: 'HIGH',
        summary: 'Momentum is weakening below SMA20 with rising volume.',
        expectedRangeLow: 1120,
        expectedRangeHigh: 1050,
        keySupport: 1040,
        keyResistance: 1135,
        invalidationLevel: 1145,
        bullishDrivers: [{ title: 'Valuation', detail: 'Near sector PE', category: 'fundamental' }],
        bearishRisks: [{ title: 'MACD Cross', detail: 'Negative histogram', category: 'technical' }],
      }),
      '```',
    ].join('\n');

    const parsed = parseGeminiPredictionResponse(raw, 1080);
    expect(parsed.outlook).toBe('BEARISH');
    expect(parsed.confidence).toBe(95);
    expect(parsed.expectedRangeLow).toBe(1050);
    expect(parsed.expectedRangeHigh).toBe(1120);
    expect(parsed.bullishDrivers).toHaveLength(1);
    expect(parsed.bearishRisks).toHaveLength(1);
  });

  it('calls Gemini REST endpoint with x-goog-api-key header and returns structured prediction', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      outlook: 'BULLISH',
                      confidence: 76,
                      conviction: 'HIGH',
                      summary: 'Price holds above SMA20 and SMA50 with positive momentum.',
                      expectedRangeLow: 1240,
                      expectedRangeHigh: 1320,
                      keySupport: 1235,
                      keyResistance: 1325,
                      invalidationLevel: 1220,
                      bullishDrivers: [
                        {
                          title: 'Trend Alignment',
                          detail: 'Close remains above SMA20/50/200',
                          category: 'technical',
                        },
                      ],
                      bearishRisks: [
                        {
                          title: 'Overbought RSI',
                          detail: 'RSI approaching upper band',
                          category: 'technical',
                        },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const bars = makeDailyBars(80, 1.5);
    const result = await fetchGeminiWeeklyPrediction({
      apiKey: 'secret-test-key',
      model: 'gemini-3.8-flash',
      context: {
        symbol: 'RELIANCE',
        companyName: 'Reliance Industries Limited',
        isIndex: false,
        dailyBars: bars,
      },
      now: new Date('2026-12-21T07:00:00Z'),
      fetchFn: mockFetch as unknown as typeof fetch,
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = mockFetch.mock.calls[0];
    expect(String(calledUrl)).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent'
    );
    expect(String(calledUrl)).not.toContain('secret-test-key');
    expect((calledInit as RequestInit).headers).toMatchObject({
      'x-goog-api-key': 'secret-test-key',
    });

    expect(result.symbol).toBe('RELIANCE');
    expect(result.outlook).toBe('BULLISH');
    expect(result.confidence).toBe(76);
    expect(result.cached).toBe(false);
    expect(result.dataSources.dailyBarsCount).toBe(80);
  });

  it('surfaces Gemini API HTTP errors cleanly without exposing keys', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { message: 'API key not valid' } }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    await expect(
      fetchGeminiWeeklyPrediction({
        apiKey: 'bad-key',
        context: {
          symbol: 'TCS',
          companyName: 'Tata Consultancy Services',
          isIndex: false,
          dailyBars: makeDailyBars(40),
        },
        fetchFn: mockFetch as unknown as typeof fetch,
      })
    ).rejects.toThrow('Gemini API error (400): API key not valid');
  });
});
