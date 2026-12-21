import {
  AI_PREDICTION_HORIZON,
  AiDriverCategory,
  AiPredictionConviction,
  AiPredictionData,
  AiPredictionDriver,
  AiPredictionOutlook,
  AiPredictionTechnicalSnapshot,
  CandleBar,
  DEFAULT_GEMINI_FALLBACK_MODELS,
  DEFAULT_GEMINI_MODEL,
  NewsArticle,
} from './marketTypes';
import { aggregateDailyToWeekly } from './marketFetchers';

export const AI_PREDICTION_DISCLAIMER =
  'AI-generated weekly market outlook for research and educational purposes only. Not SEBI-registered investment advice.';

const GEMINI_PRIMARY_TIMEOUT_MS = 12_000;
const GEMINI_FINAL_TIMEOUT_MS = 18_000;

export interface AiPredictionStockContext {
  symbol: string;
  companyName: string;
  isIndex: boolean;
  sector?: string | null;
  industry?: string | null;
  dailyBars: CandleBar[];
  weeklyBars?: CandleBar[];
  quote?: {
    lastPrice: number | null;
    previousClose: number | null;
    changePct: number | null;
    deliveryPct?: number | null;
    symbolPe?: number | null;
    sectorPe?: number | null;
    totalMarketCap?: number | null;
    yearHigh?: number | null;
    yearLow?: number | null;
  } | null;
  ratios?: {
    debtToEquity: number | null;
    interestCoverage: number | null;
  } | null;
  quarters?: Array<{
    quarterEnded: string;
    incomeCr: number | null;
    netProfitCr: number | null;
    eps: number | null;
  }>;
  news?: NewsArticle[];
  announcements?: Array<{
    date: string;
    subject: string;
    summary: string | null;
  }>;
}

interface GeminiParsedBody {
  outlook: AiPredictionOutlook;
  confidence: number;
  conviction: AiPredictionConviction;
  summary: string;
  expectedRangeLow: number | null;
  expectedRangeHigh: number | null;
  keySupport: number | null;
  keyResistance: number | null;
  invalidationLevel: number | null;
  bullishDrivers: AiPredictionDriver[];
  bearishRisks: AiPredictionDriver[];
}

function round2(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Number(value.toFixed(2));
}

function calcSmaLast(values: number[], length: number): number | null {
  if (values.length < length || length <= 0) return null;
  let sum = 0;
  for (let i = values.length - length; i < values.length; i++) {
    sum += values[i];
  }
  return sum / length;
}

function calcEmaSeries(values: number[], length: number): Array<number | null> {
  const out: Array<number | null> = new Array(values.length).fill(null);
  if (values.length < length || length <= 0) return out;
  let sum = 0;
  for (let i = 0; i < length; i++) sum += values[i];
  let ema = sum / length;
  out[length - 1] = ema;
  const k = 2 / (length + 1);
  for (let i = length; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

function calcRsi14Last(closes: number[]): number | null {
  const period = 14;
  if (closes.length <= period) return null;
  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gainSum += diff;
    else lossSum += -diff;
  }
  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
  }
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

function calcMacdLast(closes: number[]): {
  macdLine: number | null;
  macdSignal: number | null;
  macdHistogram: number | null;
} {
  if (closes.length < 35) {
    return { macdLine: null, macdSignal: null, macdHistogram: null };
  }
  const ema12 = calcEmaSeries(closes, 12);
  const ema26 = calcEmaSeries(closes, 26);
  const macdValues: number[] = [];
  for (let i = 0; i < closes.length; i++) {
    if (ema12[i] !== null && ema26[i] !== null) {
      macdValues.push(ema12[i]! - ema26[i]!);
    }
  }
  if (macdValues.length < 9) {
    return { macdLine: null, macdSignal: null, macdHistogram: null };
  }
  const signalSeries = calcEmaSeries(macdValues, 9);
  const macdLine = macdValues[macdValues.length - 1];
  const macdSignal = signalSeries[signalSeries.length - 1];
  if (macdSignal === null) {
    return { macdLine: round2(macdLine), macdSignal: null, macdHistogram: null };
  }
  return {
    macdLine: round2(macdLine),
    macdSignal: round2(macdSignal),
    macdHistogram: round2(macdLine - macdSignal),
  };
}

function calcAtr14Last(bars: CandleBar[]): number | null {
  const period = 14;
  if (bars.length <= period) return null;
  const trs: number[] = [];
  for (let i = 1; i < bars.length; i++) {
    const cur = bars[i];
    const prevClose = bars[i - 1].close;
    const tr = Math.max(
      cur.high - cur.low,
      Math.abs(cur.high - prevClose),
      Math.abs(cur.low - prevClose)
    );
    trs.push(tr);
  }
  if (trs.length < period) return null;
  let sum = 0;
  for (let i = 0; i < period; i++) sum += trs[i];
  let atr = sum / period;
  for (let i = period; i < trs.length; i++) {
    atr = (atr * (period - 1) + trs[i]) / period;
  }
  return atr;
}

function pctChangeLookback(closes: number[], barsAgo: number): number | null {
  if (closes.length <= barsAgo) return null;
  const cur = closes[closes.length - 1];
  const prev = closes[closes.length - 1 - barsAgo];
  if (!prev) return null;
  return round2(((cur - prev) / prev) * 100);
}

/**
 * Computes deterministic technical features from daily OHLCV bars to ground Gemini analysis.
 */
export function computePredictionTechnicalSnapshot(
  dailyBars: CandleBar[]
): AiPredictionTechnicalSnapshot {
  if (dailyBars.length === 0) {
    throw new Error('At least one price bar is required to build a technical snapshot');
  }

  const closes = dailyBars.map((b) => b.close);
  const last = dailyBars[dailyBars.length - 1];
  const atr = calcAtr14Last(dailyBars);
  const macd = calcMacdLast(closes);

  const recent20 = dailyBars.slice(-20);
  let high20d = -Infinity;
  let low20d = Infinity;
  let volSum20 = 0;
  let volDays20 = 0;
  for (const b of recent20) {
    if (b.high > high20d) high20d = b.high;
    if (b.low < low20d) low20d = b.low;
    if (b.volume > 0) {
      volSum20 += b.volume;
      volDays20++;
    }
  }

  const recent52w = dailyBars.slice(-252);
  let high52w = -Infinity;
  let low52w = Infinity;
  for (const b of recent52w) {
    if (b.high > high52w) high52w = b.high;
    if (b.low < low52w) low52w = b.low;
  }

  const avgVol20 = volDays20 > 0 ? volSum20 / volDays20 : 0;
  const volumeRatio20d =
    avgVol20 > 0 && last.volume > 0 ? round2(last.volume / avgVol20) : null;

  return {
    lastDate: last.date,
    lastClose: round2(last.close) ?? last.close,
    change1wPct: pctChangeLookback(closes, 5),
    change1mPct: pctChangeLookback(closes, 21),
    change3mPct: pctChangeLookback(closes, 63),
    sma20: round2(calcSmaLast(closes, 20)),
    sma50: round2(calcSmaLast(closes, 50)),
    sma200: round2(calcSmaLast(closes, 200)),
    rsi14: round2(calcRsi14Last(closes)),
    macdLine: macd.macdLine,
    macdSignal: macd.macdSignal,
    macdHistogram: macd.macdHistogram,
    atr14: round2(atr),
    atrPct: atr !== null && last.close > 0 ? round2((atr / last.close) * 100) : null,
    volumeRatio20d,
    high20d: Number.isFinite(high20d) ? round2(high20d) : null,
    low20d: Number.isFinite(low20d) ? round2(low20d) : null,
    high52w: Number.isFinite(high52w) ? round2(high52w) : null,
    low52w: Number.isFinite(low52w) ? round2(low52w) : null,
  };
}

/**
 * Returns the upcoming Monday–Friday NSE trading week label in Asia/Kolkata time.
 */
export function getNextWeekRangeIst(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const y = Number(parts.find((p) => p.type === 'year')?.value ?? '1970');
  const m = Number(parts.find((p) => p.type === 'month')?.value ?? '1');
  const d = Number(parts.find((p) => p.type === 'day')?.value ?? '1');

  const istUtc = new Date(Date.UTC(y, m - 1, d));
  const dayOfWeek = istUtc.getUTCDay(); // 0=Sun .. 6=Sat
  const daysUntilNextMonday = dayOfWeek === 0 ? 1 : 8 - dayOfWeek;

  const nextMon = new Date(istUtc);
  nextMon.setUTCDate(istUtc.getUTCDate() + daysUntilNextMonday);
  const nextFri = new Date(nextMon);
  nextFri.setUTCDate(nextMon.getUTCDate() + 4);

  const fmt = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'UTC',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  return `${fmt.format(nextMon)} – ${fmt.format(nextFri)} (IST)`;
}

export function buildGeminiPredictionPrompt(params: {
  context: AiPredictionStockContext;
  snapshot: AiPredictionTechnicalSnapshot;
  weeklyBars: CandleBar[];
  targetWeekLabel: string;
}): string {
  const { context, snapshot, weeklyBars, targetWeekLabel } = params;

  const recentDaily = context.dailyBars.slice(-15).map((b) => ({
    d: b.date,
    o: round2(b.open),
    h: round2(b.high),
    l: round2(b.low),
    c: round2(b.close),
    v: Math.round(b.volume),
  }));

  const recentWeekly = weeklyBars.slice(-8).map((b) => ({
    w: b.date,
    o: round2(b.open),
    h: round2(b.high),
    l: round2(b.low),
    c: round2(b.close),
    v: Math.round(b.volume),
  }));

  const payload = {
    symbol: context.symbol,
    companyName: context.companyName,
    assetType: context.isIndex ? 'NSE Index' : 'NSE Equity',
    sector: context.sector ?? null,
    industry: context.industry ?? null,
    forecastHorizon: 'Next Trading Week',
    targetWeek: targetWeekLabel,
    quote: context.quote ?? null,
    technicalSnapshot: snapshot,
    recentDailyBars: recentDaily,
    recentWeeklyBars: recentWeekly,
    ratios: context.ratios ?? null,
    recentQuarters: (context.quarters ?? []).slice(0, 4),
    recentNews: (context.news ?? []).slice(0, 8).map((n) => ({
      title: n.title,
      source: n.source,
      pubDate: n.pubDate,
    })),
    corporateAnnouncements: (context.announcements ?? []).slice(0, 5),
  };

  return [
    'You are an institutional Indian equity (NSE) quantitative & fundamental analyst.',
    `Analyze the provided market data for ${context.symbol} (${context.companyName}) and predict whether its directional bias for NEXT WEEK (${targetWeekLabel}) will be BULLISH or BEARISH.`,
    '',
    'Rules:',
    '1. Base every claim strictly on the supplied technical snapshot, OHLCV bars, valuation/quarterly financials, and news/announcements.',
    '2. Choose strictly "BULLISH" or "BEARISH" for outlook. Reflect uncertainty through confidence (50 to 95) and conviction (HIGH >= 75, MEDIUM 60-74, LOW < 60).',
    '3. Provide realistic INR price levels anchored to technicalSnapshot.lastClose and ATR(14) / 20D support & resistance (expectedRangeLow <= lastClose <= expectedRangeHigh typically, keySupport < keyResistance).',
    '4. Return 2 to 4 concise bullishDrivers and 2 to 4 concise bearishRisks, each tagged with category: "technical", "news", "fundamental", or "macro".',
    '5. Keep summary to 2-3 clear sentences explaining the primary next-week thesis.',
    '',
    'Market Context JSON:',
    JSON.stringify(payload),
  ].join('\n');
}

const VALID_CATEGORIES = new Set<AiDriverCategory>([
  'technical',
  'news',
  'fundamental',
  'macro',
]);

function normalizeDrivers(raw: unknown): AiPredictionDriver[] {
  if (!Array.isArray(raw)) return [];
  const out: AiPredictionDriver[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const title = typeof rec['title'] === 'string' ? rec['title'].trim() : '';
    const detail = typeof rec['detail'] === 'string' ? rec['detail'].trim() : '';
    const catRaw = typeof rec['category'] === 'string' ? rec['category'].trim().toLowerCase() : '';
    const category: AiDriverCategory = VALID_CATEGORIES.has(catRaw as AiDriverCategory)
      ? (catRaw as AiDriverCategory)
      : 'technical';
    if (title && detail) {
      out.push({ title, detail, category });
    }
    if (out.length >= 4) break;
  }
  return out;
}

function finiteOrNull(val: unknown): number | null {
  if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) return null;
  return round2(val);
}

/**
 * Parses and normalizes Gemini JSON output, stripping optional markdown fences.
 */
export function parseGeminiPredictionResponse(
  rawText: string,
  fallbackClose: number
): GeminiParsedBody {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  if (!cleaned) {
    throw new Error('Gemini returned an empty prediction response');
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(cleaned) as Record<string, unknown>;
  } catch {
    throw new Error('Gemini returned invalid JSON for prediction');
  }

  const rawOutlook = String(parsed['outlook'] ?? '').trim().toUpperCase();
  const outlook: AiPredictionOutlook = rawOutlook === 'BEARISH' ? 'BEARISH' : 'BULLISH';

  const rawConf = Number(parsed['confidence']);
  const confidence = Number.isFinite(rawConf)
    ? Math.max(50, Math.min(95, Math.round(rawConf)))
    : 60;

  const rawConv = String(parsed['conviction'] ?? '').trim().toUpperCase();
  const conviction: AiPredictionConviction =
    rawConv === 'HIGH' || rawConv === 'MEDIUM' || rawConv === 'LOW'
      ? (rawConv as AiPredictionConviction)
      : confidence >= 75
        ? 'HIGH'
        : confidence >= 60
          ? 'MEDIUM'
          : 'LOW';

  const summary =
    typeof parsed['summary'] === 'string' && parsed['summary'].trim()
      ? parsed['summary'].trim()
      : `${outlook} bias projected for next week based on recent price action near ${fallbackClose.toFixed(2)}.`;

  let expectedRangeLow = finiteOrNull(parsed['expectedRangeLow']);
  let expectedRangeHigh = finiteOrNull(parsed['expectedRangeHigh']);
  if (
    expectedRangeLow !== null &&
    expectedRangeHigh !== null &&
    expectedRangeLow > expectedRangeHigh
  ) {
    [expectedRangeLow, expectedRangeHigh] = [expectedRangeHigh, expectedRangeLow];
  }

  let keySupport = finiteOrNull(parsed['keySupport']);
  let keyResistance = finiteOrNull(parsed['keyResistance']);
  if (keySupport !== null && keyResistance !== null && keySupport > keyResistance) {
    [keySupport, keyResistance] = [keyResistance, keySupport];
  }

  const invalidationLevel = finiteOrNull(parsed['invalidationLevel']);
  const bullishDrivers = normalizeDrivers(parsed['bullishDrivers']);
  const bearishRisks = normalizeDrivers(parsed['bearishRisks']);

  return {
    outlook,
    confidence,
    conviction,
    summary,
    expectedRangeLow,
    expectedRangeHigh,
    keySupport,
    keyResistance,
    invalidationLevel,
    bullishDrivers,
    bearishRisks,
  };
}

const GEMINI_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    outlook: {
      type: 'STRING',
      enum: ['BULLISH', 'BEARISH'],
      description: 'Directional prediction for next trading week.',
    },
    confidence: {
      type: 'INTEGER',
      description: 'Confidence score from 50 to 95.',
    },
    conviction: {
      type: 'STRING',
      enum: ['HIGH', 'MEDIUM', 'LOW'],
    },
    summary: {
      type: 'STRING',
      description: 'Concise 2-3 sentence thesis for next week.',
    },
    expectedRangeLow: {
      type: 'NUMBER',
      description: 'Expected lower trading bound for next week in INR.',
    },
    expectedRangeHigh: {
      type: 'NUMBER',
      description: 'Expected upper trading bound for next week in INR.',
    },
    keySupport: {
      type: 'NUMBER',
      description: 'Primary technical support level in INR.',
    },
    keyResistance: {
      type: 'NUMBER',
      description: 'Primary technical resistance level in INR.',
    },
    invalidationLevel: {
      type: 'NUMBER',
      description: 'Price level that invalidates the directional call.',
    },
    bullishDrivers: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          title: { type: 'STRING' },
          detail: { type: 'STRING' },
          category: {
            type: 'STRING',
            enum: ['technical', 'news', 'fundamental', 'macro'],
          },
        },
        required: ['title', 'detail', 'category'],
      },
    },
    bearishRisks: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          title: { type: 'STRING' },
          detail: { type: 'STRING' },
          category: {
            type: 'STRING',
            enum: ['technical', 'news', 'fundamental', 'macro'],
          },
        },
        required: ['title', 'detail', 'category'],
      },
    },
  },
  required: [
    'outlook',
    'confidence',
    'conviction',
    'summary',
    'expectedRangeLow',
    'expectedRangeHigh',
    'keySupport',
    'keyResistance',
    'invalidationLevel',
    'bullishDrivers',
    'bearishRisks',
  ],
};

export function sanitizeRequestedModel(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === 'auto') return undefined;
  if (!/^[a-zA-Z0-9._-]{2,80}$/.test(trimmed)) {
    throw new Error('Invalid AI model identifier');
  }
  return trimmed;
}

export function resolveGeminiModelCandidates(
  primaryModel?: string,
  fallbackConfig?: string | string[]
): string[] {
  const primary = primaryModel?.trim() || DEFAULT_GEMINI_MODEL;
  const customFallbacks = Array.isArray(fallbackConfig)
    ? fallbackConfig
    : typeof fallbackConfig === 'string' && fallbackConfig.trim()
      ? fallbackConfig.split(',')
      : [];

  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of [primary, ...customFallbacks, ...DEFAULT_GEMINI_FALLBACK_MODELS]) {
    const clean = raw.trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

function isRetryableGeminiError(status: number, message?: string): boolean {
  if (status === 408 || status === 429 || status === 404 || status >= 500) {
    return true;
  }
  if (status === 400 && message) {
    const lower = message.toLowerCase();
    return lower.includes('model') && (lower.includes('not found') || lower.includes('unsupported'));
  }
  return false;
}

async function callSingleGeminiModel(params: {
  apiKey: string;
  model: string;
  prompt: string;
  timeoutMs: number;
  fetchFn?: typeof fetch;
}): Promise<{ rawText: string }> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(params.model)}:generateContent`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs);
  const doFetch = params.fetchFn;
  const init: RequestInit = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': params.apiKey,
    },
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [{ text: params.prompt }],
        },
      ],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: 'application/json',
        responseSchema: GEMINI_RESPONSE_SCHEMA,
      },
    }),
    signal: controller.signal,
  };

  let res: Response;
  try {
    res = await (doFetch ? doFetch(url, init) : fetch(url, init));
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      const timeoutErr = new Error(`Gemini API request timed out (${params.model})`);
      (timeoutErr as Error & { retryable?: boolean }).retryable = true;
      throw timeoutErr;
    }
    const netErr = err instanceof Error ? err : new Error('Gemini network request failed');
    (netErr as Error & { retryable?: boolean }).retryable = true;
    throw netErr;
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    const errPayload: any = await res.json().catch(() => null);
    const apiMsg = errPayload?.error?.message;
    const msg = apiMsg
      ? `Gemini API error (${res.status}): ${apiMsg}`
      : `Gemini API request failed (HTTP ${res.status})`;
    const httpErr = new Error(msg);
    (httpErr as Error & { retryable?: boolean }).retryable = isRetryableGeminiError(
      res.status,
      apiMsg
    );
    throw httpErr;
  }

  const body: any = await res.json();
  const parts: any[] = body?.candidates?.[0]?.content?.parts ?? [];
  const rawText = parts
    .map((p) => (typeof p?.text === 'string' ? p.text : ''))
    .join('')
    .trim();

  if (!rawText) {
    const blockReason = body?.promptFeedback?.blockReason;
    const emptyErr = new Error(
      blockReason
        ? `Gemini blocked prediction response (${blockReason})`
        : 'Gemini API returned no prediction text'
    );
    (emptyErr as Error & { retryable?: boolean }).retryable = !blockReason;
    throw emptyErr;
  }

  return { rawText };
}

export async function fetchGeminiWeeklyPrediction(params: {
  apiKey: string;
  model?: string;
  fallbackModels?: string | string[];
  primaryTimeoutMs?: number;
  finalTimeoutMs?: number;
  context: AiPredictionStockContext;
  now?: Date;
  fetchFn?: typeof fetch;
}): Promise<AiPredictionData> {
  const apiKey = params.apiKey.trim();
  if (!apiKey) {
    throw new Error('Gemini_API key is required');
  }

  const models = resolveGeminiModelCandidates(params.model, params.fallbackModels);
  const now = params.now ?? new Date();
  const weeklyBars =
    params.context.weeklyBars && params.context.weeklyBars.length > 0
      ? params.context.weeklyBars
      : aggregateDailyToWeekly(params.context.dailyBars);
  const snapshot = computePredictionTechnicalSnapshot(params.context.dailyBars);
  const targetWeekLabel = getNextWeekRangeIst(now);
  const prompt = buildGeminiPredictionPrompt({
    context: params.context,
    snapshot,
    weeklyBars,
    targetWeekLabel,
  });

  const primaryTimeoutMs = params.primaryTimeoutMs ?? GEMINI_PRIMARY_TIMEOUT_MS;
  const finalTimeoutMs = params.finalTimeoutMs ?? GEMINI_FINAL_TIMEOUT_MS;

  const attemptedModels: string[] = [];
  let selectedModel = models[0];
  let rawText = '';
  let lastError: unknown = null;

  for (let i = 0; i < models.length; i++) {
    const candidateModel = models[i];
    const isLast = i === models.length - 1;
    attemptedModels.push(candidateModel);

    try {
      const res = await callSingleGeminiModel({
        apiKey,
        model: candidateModel,
        prompt,
        timeoutMs: isLast ? finalTimeoutMs : primaryTimeoutMs,
        fetchFn: params.fetchFn,
      });
      selectedModel = candidateModel;
      rawText = res.rawText;
      break;
    } catch (err) {
      lastError = err;
      const retryable = Boolean((err as { retryable?: boolean })?.retryable);
      if (!retryable || isLast) {
        throw err;
      }
    }
  }

  if (!rawText) {
    throw lastError instanceof Error
      ? lastError
      : new Error('Gemini API returned no prediction text');
  }

  const parsed = parseGeminiPredictionResponse(rawText, snapshot.lastClose);

  return {
    symbol: params.context.symbol,
    companyName: params.context.companyName,
    horizon: AI_PREDICTION_HORIZON,
    targetWeekLabel,
    ...parsed,
    technicalSnapshot: snapshot,
    dataSources: {
      dailyBarsCount: params.context.dailyBars.length,
      weeklyBarsCount: weeklyBars.length,
      newsCount: params.context.news?.length ?? 0,
      announcementsCount: params.context.announcements?.length ?? 0,
      hasFundamentals: Boolean(
        params.context.quote?.symbolPe !== null ||
          params.context.ratios ||
          (params.context.quarters?.length ?? 0) > 0
      ),
    },
    model: selectedModel,
    fallbackUsed: attemptedModels.length > 1,
    attemptedModels,
    generatedAt: now.toISOString(),
    cached: false,
    disclaimer: AI_PREDICTION_DISCLAIMER,
  };
}

export function buildAiPredictionStockContext(params: {
  symbol: string;
  companyName: string;
  isIndex: boolean;
  dailyBars: CandleBar[];
  detailsPayload?: any;
  fallbackQuote?: { price: number; prevClose: number; changePct: number } | null;
  newsItems: NewsArticle[];
}): AiPredictionStockContext {
  const { symbol, companyName, isIndex, dailyBars, detailsPayload, fallbackQuote, newsItems } =
    params;
  const weeklyBars = aggregateDailyToWeekly(dailyBars);
  const lastBar = dailyBars[dailyBars.length - 1];
  const prevBar = dailyBars[dailyBars.length - 2] ?? lastBar;
  const dq = detailsPayload?.quote;

  return {
    symbol,
    companyName,
    isIndex,
    sector: dq?.sector ?? null,
    industry: dq?.industry ?? null,
    dailyBars,
    weeklyBars,
    quote: dq
      ? {
          lastPrice: dq.lastPrice ?? fallbackQuote?.price ?? lastBar.close,
          previousClose: dq.previousClose ?? fallbackQuote?.prevClose ?? prevBar.close,
          changePct: dq.changePct ?? fallbackQuote?.changePct ?? null,
          deliveryPct: dq.deliveryPct ?? null,
          symbolPe: dq.symbolPe ?? null,
          sectorPe: dq.sectorPe ?? null,
          totalMarketCap: dq.totalMarketCap ?? null,
          yearHigh: dq.yearHigh ?? null,
          yearLow: dq.yearLow ?? null,
        }
      : {
          lastPrice: fallbackQuote?.price ?? lastBar.close,
          previousClose: fallbackQuote?.prevClose ?? prevBar.close,
          changePct: fallbackQuote?.changePct ?? null,
        },
    ratios: detailsPayload?.ratios ?? null,
    quarters: Array.isArray(detailsPayload?.quarters) ? detailsPayload.quarters : [],
    news: newsItems,
    announcements: Array.isArray(detailsPayload?.announcements)
      ? detailsPayload.announcements
      : [],
  };
}
