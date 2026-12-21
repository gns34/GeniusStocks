import {
  CachedQuote,
  CandleBar,
  DEFAULT_DAILY_RANGE,
  INDEX_YAHOO_MAP,
  NSE_ALIAS_MAP,
  NSE_COOKIE_TTL_MS,
  NewsArticle,
} from './marketTypes';

export const UPSTREAM_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'application/json, text/xml, application/xml, */*',
};

export interface NseCookieStore {
  get(): Promise<string | null>;
  set(cookie: string, ttlMs: number): Promise<void>;
  clear(): Promise<void>;
}

export function createMemoryNseCookieStore(): NseCookieStore {
  let entry: { cookie: string; expiresAt: number } | null = null;
  return {
    async get() {
      if (entry && Date.now() < entry.expiresAt) {
        return entry.cookie;
      }
      entry = null;
      return null;
    },
    async set(cookie: string, ttlMs: number) {
      entry = { cookie, expiresAt: Date.now() + ttlMs };
    },
    async clear() {
      entry = null;
    },
  };
}

const MONTH_MAP: Record<string, string> = {
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  oct: '10',
  nov: '11',
  dec: '12',
};

export function parseNseDateToIso(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const match = raw.trim().match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})/);
  if (!match) return null;
  const day = match[1].padStart(2, '0');
  const mon = MONTH_MAP[match[2].toLowerCase()];
  if (!mon) return null;
  return `${match[3]}-${mon}-${day}`;
}

export function isIndexSymbol(sym: string): boolean {
  return sym in INDEX_YAHOO_MAP;
}

export function toNseSymbol(sym: string): string {
  return NSE_ALIAS_MAP[sym] ?? sym;
}

export function toYahooSymbol(sym: string): string {
  if (sym in INDEX_YAHOO_MAP) return INDEX_YAHOO_MAP[sym];
  return `${toNseSymbol(sym)}.NS`;
}

export function toIstDate(unixSeconds: number): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(unixSeconds * 1000));
  const y = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

export function toIstDateTime(unixSeconds: number): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(unixSeconds * 1000));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}`;
}

export function weekStartKey(dateStr: string): string {
  const [y, m, d] = dateStr.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay();
  const diffToMon = day === 0 ? -6 : 1 - day;
  dt.setUTCDate(dt.getUTCDate() + diffToMon);
  return dt.toISOString().slice(0, 10);
}

export function aggregateDailyToWeekly(dailyBars: CandleBar[]): CandleBar[] {
  const groups = new Map<string, CandleBar>();
  for (const bar of dailyBars) {
    const key = weekStartKey(bar.date);
    const existing = groups.get(key);
    if (!existing) {
      groups.set(key, { ...bar });
    } else {
      existing.high = Math.max(existing.high, bar.high);
      existing.low = Math.min(existing.low, bar.low);
      existing.close = bar.close;
      existing.volume += bar.volume;
      existing.oi = bar.oi;
    }
  }
  return Array.from(groups.values()).sort((a, b) => a.date.localeCompare(b.date));
}

export function num(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(String(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

export function sliceJsonArrayTail(jsonArrayStr: string, maxItems: number): string {
  const trimmed = jsonArrayStr.trim();
  if (maxItems <= 0) return '[]';
  if (!trimmed.startsWith('[') || !trimmed.endsWith(']')) return jsonArrayStr;

  let depth = 0;
  let count = 0;
  let inString = false;

  for (let i = trimmed.length - 2; i >= 1; i--) {
    const ch = trimmed[i];
    if (ch === '"') {
      let backslashes = 0;
      for (let j = i - 1; j >= 0 && trimmed[j] === '\\'; j--) {
        backslashes++;
      }
      if (backslashes % 2 === 0) {
        inString = !inString;
      }
      continue;
    }
    if (inString) continue;

    if (ch === '}' || ch === ']') {
      depth++;
    } else if (ch === '{' || ch === '[') {
      depth--;
      if (depth === 0) {
        count++;
        if (count === maxItems) {
          return `[${trimmed.slice(i)}`;
        }
      }
    }
  }
  return trimmed;
}

export async function fetchWithTimeout(
  url: string,
  timeoutMs = 15000,
  extraHeaders?: Record<string, string>
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      headers: extraHeaders ? { ...UPSTREAM_HEADERS, ...extraHeaders } : UPSTREAM_HEADERS,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

function rewriteNseUrl(url: string, nseProxyUrl?: string): string {
  if (!nseProxyUrl) return url;
  const trimmed = nseProxyUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return url;
  const parsed = new URL(url);
  return `${trimmed}${parsed.pathname}${parsed.search}`;
}

export async function getNseCookie(
  cookieStore: NseCookieStore,
  nseProxyUrl?: string
): Promise<string | null> {
  const existing = await cookieStore.get();
  if (existing) {
    return existing;
  }
  try {
    const res = await fetchWithTimeout(rewriteNseUrl('https://www.nseindia.com/', nseProxyUrl), 8000);
    const getSetCookie = (res.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie;
    const rawCookies = typeof getSetCookie === 'function' ? getSetCookie.call(res.headers) : [];
    const fallbackHeader = res.headers.get('set-cookie');
    const cookieParts =
      rawCookies.length > 0
        ? rawCookies
        : fallbackHeader
          ? fallbackHeader.split(/,(?=[^;]+?=)/)
          : [];
    const cookie = cookieParts
      .map((c) => c.split(';')[0]?.trim())
      .filter(Boolean)
      .join('; ');
    if (cookie) {
      await cookieStore.set(cookie, NSE_COOKIE_TTL_MS);
      return cookie;
    }
  } catch {
    // Ignore cookie warm failure
  }
  return null;
}

export async function fetchNseJson(
  url: string,
  timeoutMs = 8000,
  cookieStore: NseCookieStore = createMemoryNseCookieStore(),
  nseProxyUrl?: string
): Promise<any> {
  const targetUrl = rewriteNseUrl(url, nseProxyUrl);
  const cookie = await cookieStore.get();
  const res = await fetchWithTimeout(targetUrl, timeoutMs, cookie ? { Cookie: cookie } : undefined);
  if (res.ok) {
    return res.json();
  }
  if (res.status === 401 || res.status === 403) {
    await cookieStore.clear();
    const freshCookie = await getNseCookie(cookieStore, nseProxyUrl);
    if (freshCookie) {
      const retry = await fetchWithTimeout(targetUrl, timeoutMs, {
        Cookie: freshCookie,
        Referer: 'https://www.nseindia.com/',
      });
      if (retry.ok) {
        return retry.json();
      }
    }
  }
  throw new Error(`HTTP ${res.status} for ${url}`);
}

export async function fetchJson(url: string, timeoutMs = 15000): Promise<any> {
  const res = await fetchWithTimeout(url, timeoutMs);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} for ${url}`);
  }
  return res.json();
}

export async function fetchText(url: string, timeoutMs = 15000): Promise<string> {
  const res = await fetchWithTimeout(url, timeoutMs);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} for ${url}`);
  }
  return res.text();
}

export async function fetchYahooChart(
  yahooSym: string,
  range = DEFAULT_DAILY_RANGE,
  interval = '1d',
  intraday = false
): Promise<{ bars: CandleBar[]; meta: any }> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSym)}?interval=${encodeURIComponent(interval)}&range=${encodeURIComponent(range)}&includePrePost=false`;
  let res = await fetchWithTimeout(url, 18000);
  if (res.status === 429) {
    await new Promise((r) => setTimeout(r, 4000));
    res = await fetchWithTimeout(url, 18000);
  }
  if (!res.ok) {
    throw new Error(`Yahoo chart ${yahooSym} (${interval}) failed: HTTP ${res.status}`);
  }
  const json: any = await res.json();
  const result = json?.chart?.result?.[0];
  if (!result) throw new Error(`No chart result for ${yahooSym} (${interval})`);

  const meta = result.meta ?? {};
  const timestamps: number[] = result.timestamp ?? [];
  const quote = result.indicators?.quote?.[0] ?? {};
  const opens: Array<number | null> = quote.open ?? [];
  const highs: Array<number | null> = quote.high ?? [];
  const lows: Array<number | null> = quote.low ?? [];
  const closes: Array<number | null> = quote.close ?? [];
  const volumes: Array<number | null> = quote.volume ?? [];

  const byDate = new Map<string, CandleBar>();
  for (let i = 0; i < timestamps.length; i++) {
    const o = opens[i];
    const h = highs[i];
    const l = lows[i];
    const c = closes[i];
    if (o == null || h == null || l == null || c == null) continue;
    if (!Number.isFinite(o) || !Number.isFinite(h) || !Number.isFinite(l) || !Number.isFinite(c) || c <= 0) {
      continue;
    }
    const date = intraday ? toIstDateTime(timestamps[i]) : toIstDate(timestamps[i]);
    byDate.set(date, {
      date,
      open: Number(o.toFixed(2)),
      high: Number(h.toFixed(2)),
      low: Number(l.toFixed(2)),
      close: Number(c.toFixed(2)),
      volume: Math.round(volumes[i] ?? 0),
      oi: 0,
    });
  }

  const bars = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
  return { bars, meta };
}

export async function fetchYahooChartForSymbol(
  symbol: string,
  range = DEFAULT_DAILY_RANGE,
  interval = '1d',
  intraday = false
): Promise<{ bars: CandleBar[]; meta: any; yahooSym: string }> {
  const primarySym = toYahooSymbol(symbol);
  try {
    const res = await fetchYahooChart(primarySym, range, interval, intraday);
    if (res.bars.length > 0 || isIndexSymbol(symbol)) {
      return { ...res, yahooSym: primarySym };
    }
  } catch (err) {
    if (isIndexSymbol(symbol)) throw err;
  }
  const bseSym = `${toNseSymbol(symbol)}.BO`;
  const bseRes = await fetchYahooChart(bseSym, range, interval, intraday);
  return { ...bseRes, yahooSym: bseSym };
}

export async function fetchNseNifty500Index(
  cookieStore?: NseCookieStore,
  nseProxyUrl?: string
): Promise<{
  indexQuote: CachedQuote | null;
  constituents: Array<{
    symbol: string;
    companyName: string | null;
    industry: string | null;
    price: number;
    prevClose: number;
    changePct: number;
    open: number | null;
    dayHigh: number | null;
    dayLow: number | null;
    volume: number | null;
    yearHigh: number | null;
    yearLow: number | null;
  }>;
  quotesBySymbol: Record<string, CachedQuote>;
}> {
  const json = await fetchNseJson(
    'https://www.nseindia.com/api/equity-stockIndices?index=NIFTY%20500',
    12000,
    cookieStore,
    nseProxyUrl
  );
  const rows: any[] = Array.isArray(json?.data) ? json.data : [];
  let indexQuote: CachedQuote | null = null;
  const constituents: Array<{
    symbol: string;
    companyName: string | null;
    industry: string | null;
    price: number;
    prevClose: number;
    changePct: number;
    open: number | null;
    dayHigh: number | null;
    dayLow: number | null;
    volume: number | null;
    yearHigh: number | null;
    yearLow: number | null;
  }> = [];
  const quotesBySymbol: Record<string, CachedQuote> = {};

  for (const row of rows) {
    const rawSym = typeof row?.symbol === 'string' ? row.symbol.trim().toUpperCase() : '';
    if (!rawSym) continue;
    const price = num(row?.lastPrice);
    if (price === null || price <= 0) continue;
    const prevClose = num(row?.previousClose) ?? price;
    const changePct =
      num(row?.pChange) ?? (prevClose ? ((price - prevClose) / prevClose) * 100 : 0);
    const quote: CachedQuote = {
      price: Number(price.toFixed(2)),
      prevClose: Number(prevClose.toFixed(2)),
      changePct: Number(changePct.toFixed(2)),
    };

    if (rawSym === 'NIFTY 500') {
      indexQuote = quote;
      quotesBySymbol.NIFTY500 = quote;
      continue;
    }

    quotesBySymbol[rawSym] = quote;
    const meta = row?.meta ?? {};
    constituents.push({
      symbol: rawSym,
      companyName: typeof meta?.companyName === 'string' ? meta.companyName.trim() : null,
      industry: typeof meta?.industry === 'string' ? meta.industry.trim() : null,
      price: quote.price,
      prevClose: quote.prevClose,
      changePct: quote.changePct,
      open: num(row?.open),
      dayHigh: num(row?.dayHigh),
      dayLow: num(row?.dayLow),
      volume: num(row?.totalTradedVolume),
      yearHigh: num(row?.yearHigh),
      yearLow: num(row?.yearLow),
    });
  }

  return { indexQuote, constituents, quotesBySymbol };
}

export async function fetchYahooSparkQuotes(symbols: string[]): Promise<Record<string, CachedQuote>> {
  const quotes: Record<string, CachedQuote> = {};
  const yahooToApp = new Map<string, string[]>();
  for (const sym of symbols) {
    const y = toYahooSymbol(sym);
    const list = yahooToApp.get(y) ?? [];
    list.push(sym);
    yahooToApp.set(y, list);
  }
  const uniqueYahoo = Array.from(yahooToApp.keys());

  for (let i = 0; i < uniqueYahoo.length; i += 20) {
    const batch = uniqueYahoo.slice(i, i + 20);
    const url = `https://query2.finance.yahoo.com/v7/finance/spark?symbols=${batch.map(encodeURIComponent).join(',')}&range=5d&interval=1d`;
    try {
      const json = await fetchJson(url, 15000);
      const results = json?.spark?.result ?? [];
      for (const item of results) {
        const meta = item?.response?.[0]?.meta;
        const price = num(meta?.regularMarketPrice);
        if (price == null) continue;
        const closes: Array<number | null> = item?.response?.[0]?.indicators?.quote?.[0]?.close ?? [];
        const validCloses = closes.filter((x): x is number => x != null && Number.isFinite(x));
        const prevFromSeries = validCloses.length >= 2 ? validCloses[validCloses.length - 2] : null;
        const prevClose = prevFromSeries ?? num(meta?.chartPreviousClose) ?? price;
        const changePct =
          num(meta?.regularMarketChangePercent) ??
          (prevClose ? ((price - prevClose) / prevClose) * 100 : 0);
        for (const appSym of yahooToApp.get(item.symbol) ?? []) {
          quotes[appSym] = {
            price: Number(price.toFixed(2)),
            prevClose: Number(prevClose.toFixed(2)),
            changePct: Number(changePct.toFixed(2)),
          };
        }
      }
    } catch {
      // Individual chart phase will still fill bars and quotes
    }
  }
  return quotes;
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTag(block: string, tag: string): string {
  const match = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i'));
  return match ? decodeXmlEntities(match[1]) : '';
}

export function buildNewsQuery(symbol: string, companyName?: string): { cleanSearchName: string; newsQuery: string } {
  const isIndex = isIndexSymbol(symbol);
  const nseSym = toNseSymbol(symbol);
  const cleanSearchName = (companyName || symbol)
    .replace(/\b(Limited|Ltd\.?|Index)\b/gi, '')
    .trim();
  const newsQuery = isIndex
    ? `${cleanSearchName} NSE market`
    : `${cleanSearchName} ${nseSym} stock`;
  return { cleanSearchName, newsQuery };
}

export function parseGoogleNewsRss(xml: string): NewsArticle[] {
  const items: Array<NewsArticle & { ts: number }> = [];
  const itemMatches = xml.matchAll(/<item>([\s\S]*?)<\/item>/gi);
  for (const m of itemMatches) {
    const block = m[1];
    const rawTitle = extractTag(block, 'title');
    const link = extractTag(block, 'link');
    const pubDate = extractTag(block, 'pubDate');
    let source = extractTag(block, 'source');
    let title = rawTitle;
    if (!source && rawTitle.includes(' - ')) {
      const idx = rawTitle.lastIndexOf(' - ');
      title = rawTitle.slice(0, idx).trim();
      source = rawTitle.slice(idx + 3).trim();
    } else if (source && rawTitle.endsWith(` - ${source}`)) {
      title = rawTitle.slice(0, rawTitle.length - source.length - 3).trim();
    }
    if (!title || !link) continue;
    const ts = Date.parse(pubDate) || 0;
    items.push({ title, link, pubDate, source: source || 'Google News', ts });
  }
  return items
    .sort((a, b) => b.ts - a.ts)
    .slice(0, 20)
    .map(({ ts: _ts, ...rest }) => rest);
}

export async function fetchGoogleNews(query: string): Promise<NewsArticle[]> {
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(`${query} when:14d`)}&hl=en-IN&gl=IN&ceid=IN:en`;
  const xml = await fetchText(url, 15000);
  return parseGoogleNewsRss(xml);
}

export async function fetchWikipediaSummary(searchQuery: string): Promise<{
  title: string;
  extract: string;
  url: string;
} | null> {
  const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=3&srsearch=${encodeURIComponent(searchQuery)}`;
  const searchJson = await fetchJson(searchUrl, 12000);
  const hits: Array<{ title: string }> = searchJson?.query?.search ?? [];
  for (const hit of hits) {
    const title = hit.title;
    if (!title) continue;
    try {
      const summaryUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`;
      const p = await fetchJson(summaryUrl, 12000);
      if (p?.type === 'disambiguation') continue;
      if (p?.extract) {
        return {
          title: p.title ?? title,
          extract: String(p.extract),
          url: p?.content_urls?.desktop?.page ?? `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`,
        };
      }
    } catch {
      // try next search hit
    }
  }
  return null;
}

export async function fetchNseQuarters(
  nseSym: string,
  cookieStore?: NseCookieStore,
  nseProxyUrl?: string
) {
  const url = `https://www.nseindia.com/api/NextApi/apiClient/GetQuoteApi?functionName=getIntegratedFilingData&symbol=${encodeURIComponent(nseSym)}`;
  const rows = await fetchNseJson(url, 15000, cookieStore, nseProxyUrl);
  if (!Array.isArray(rows)) return [];
  const byQuarter = new Map<string, {
    quarterEnded: string;
    consolidated: string;
    incomeCr: number | null;
    pbtCr: number | null;
    netProfitCr: number | null;
    eps: number | null;
    ts: number;
  }>();

  for (const r of rows) {
    const q = r?.gfrQuaterEnded;
    if (!q) continue;
    const ts = Date.parse(q);
    if (!Number.isFinite(ts)) continue;
    const kind = String(r?.gfrConsolidated ?? '');
    const netProfit = num(r?.gfrNetProLoss);
    const prev = byQuarter.get(q);
    if (!prev || (kind === 'Consolidated' && prev.consolidated !== 'Consolidated' && netProfit !== null)) {
      const inc = num(r?.gfrTotalIncome);
      const pbt = num(r?.gfrProBefTax);
      byQuarter.set(q, {
        quarterEnded: q,
        consolidated: kind || 'Standalone',
        incomeCr: inc !== null ? Number((inc / 100).toFixed(2)) : null,
        pbtCr: pbt !== null ? Number((pbt / 100).toFixed(2)) : null,
        netProfitCr: netProfit !== null ? Number((netProfit / 100).toFixed(2)) : null,
        eps: num(r?.gfrErnPerShare),
        ts,
      });
    }
  }

  return Array.from(byQuarter.values())
    .sort((a, b) => a.ts - b.ts)
    .slice(-8)
    .reverse()
    .map(({ ts: _ts, ...rest }) => rest);
}

export async function fetchNseRatios(
  nseSym: string,
  cookieStore?: NseCookieStore,
  nseProxyUrl?: string
) {
  const url = `https://www.nseindia.com/api/results-comparision?symbol=${encodeURIComponent(nseSym)}`;
  const d = await fetchNseJson(url, 15000, cookieStore, nseProxyUrl);
  const row = d?.resCmpData?.[0];
  if (!row) return null;
  return {
    debtToEquity: num(row.re_debt_eqt_rat),
    interestCoverage: num(row.re_int_ser_cov),
    asOf: row.re_to_dt ?? null,
  };
}

export async function fetchNseAnnouncements(
  nseSym: string,
  cookieStore?: NseCookieStore,
  nseProxyUrl?: string
) {
  const url = `https://www.nseindia.com/api/corporate-announcements?index=equities&symbol=${encodeURIComponent(nseSym)}`;
  const rows = await fetchNseJson(url, 15000, cookieStore, nseProxyUrl);
  if (!Array.isArray(rows)) return [];
  return rows.slice(0, 20).map((r: any) => ({
    date: String(r?.an_dt ?? r?.exchdisstime ?? ''),
    subject: String(r?.desc ?? 'Corporate Announcement'),
    details: String(r?.attchmntText ?? ''),
    summary: r?.voiceSummary ? String(r.voiceSummary) : null,
    attachmentUrl: r?.attchmntFile ? String(r.attchmntFile) : null,
    fileSize: r?.attFileSize ? String(r.attFileSize) : null,
  }));
}

export function buildStockDetailsPayload(params: {
  symbol: string;
  nseSym: string;
  yahooSym: string;
  isIndex: boolean;
  resolvedCompanyName: string;
  eq: any;
  yahooMeta: any;
  ratios: Awaited<ReturnType<typeof fetchNseRatios>> | null;
  quarters: Awaited<ReturnType<typeof fetchNseQuarters>>;
  announcements: Awaited<ReturnType<typeof fetchNseAnnouncements>>;
  news: NewsArticle[];
  newsUpdatedAt: string | null;
  wiki: Awaited<ReturnType<typeof fetchWikipediaSummary>> | null;
}) {
  const {
    symbol,
    nseSym,
    yahooSym,
    isIndex,
    resolvedCompanyName,
    eq,
    yahooMeta,
    ratios,
    quarters,
    announcements,
    news,
    newsUpdatedAt,
    wiki,
  } = params;
  const metaData = eq?.metaData ?? null;
  const tradeInfo = eq?.tradeInfo ?? null;
  const priceInfo = eq?.priceInfo ?? null;
  const secInfo = eq?.secInfo ?? null;

  const yahooPrice = num(yahooMeta?.regularMarketPrice);
  const yahooPrev = num(yahooMeta?.chartPreviousClose);
  const lastPrice = num(tradeInfo?.lastPrice) ?? num(metaData?.closePrice) ?? yahooPrice;
  const previousClose = num(metaData?.previousClose) ?? yahooPrev;
  const change =
    num(metaData?.change) ??
    (lastPrice !== null && previousClose !== null ? Number((lastPrice - previousClose).toFixed(2)) : null);
  const changePct =
    num(metaData?.pChange) ??
    (lastPrice !== null && previousClose ? Number((((lastPrice - previousClose) / previousClose) * 100).toFixed(2)) : null);

  return {
    symbol,
    resolvedSymbol: nseSym,
    yahooSymbol: yahooSym,
    isIndex,
    fetchedAt: new Date().toISOString(),
    quote: {
      companyName: resolvedCompanyName,
      isin: metaData?.isinCode ?? null,
      series: metaData?.series ?? null,
      status: secInfo?.secStatus ?? metaData?.symbolStatus ?? null,
      listingDate: secInfo?.listingDate ?? null,
      lastUpdateTime: eq?.lastUpdateTime ?? null,
      lastPrice,
      previousClose,
      open: num(metaData?.open),
      dayHigh: num(metaData?.dayHigh) ?? num(yahooMeta?.regularMarketDayHigh),
      dayLow: num(metaData?.dayLow) ?? num(yahooMeta?.regularMarketDayLow),
      vwap: num(metaData?.averagePrice),
      change,
      changePct,
      yearHigh: num(priceInfo?.yearHigh) ?? num(yahooMeta?.fiftyTwoWeekHigh),
      yearHighDate: priceInfo?.yearHightDt ?? null,
      yearLow: num(priceInfo?.yearLow) ?? num(yahooMeta?.fiftyTwoWeekLow),
      yearLowDate: priceInfo?.yearLowDt ?? null,
      priceBand: priceInfo?.priceBand ?? null,
      tickSize: num(priceInfo?.tickSize),
      volume: num(tradeInfo?.totalTradedVolume) ?? num(yahooMeta?.regularMarketVolume),
      tradedValue: num(tradeInfo?.totalTradedValue),
      deliveryQuantity: num(tradeInfo?.deliveryquantity),
      deliveryPct: num(tradeInfo?.deliveryToTradedQuantity),
      totalMarketCap: num(tradeInfo?.totalMarketCap),
      freeFloatMarketCap: num(tradeInfo?.ffmc),
      faceValue: num(tradeInfo?.faceValue),
      applicableMargin: num(tradeInfo?.applicableMargin),
      dailyVolatility: num(priceInfo?.cmDailyVolatility),
      annualVolatility: num(priceInfo?.cmAnnualVolatility),
      symbolPe: num(secInfo?.pdSymbolPe),
      sectorPe: num(secInfo?.pdSectorPe),
      macro: secInfo?.macro ?? null,
      sector: secInfo?.sector ?? null,
      industry: secInfo?.industryInfo ?? null,
      basicIndustry: secInfo?.basicIndustry ?? null,
      indexList: Array.isArray(secInfo?.indexList) ? secInfo.indexList : [],
    },
    ratios,
    quarters,
    announcements,
    news,
    newsUpdatedAt,
    wiki,
  };
}
