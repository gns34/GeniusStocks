import { CandleBar, SymbolMeta } from '../types';
import { NIFTY_500_SYMBOLS } from './nifty500';

export const WATCHLIST_GROUPS = [
  'NIFTY 100',
  'NIFTY 500',
  'NIFTY 50',
  'NIFTY 30 (Sensex)',
  'NIFTY Midcap 150',
  'NIFTY Smallcap 250',
  'NIFTY IT',
  'NIFTY Bank',
  'Large Cap',
  'Midcap',
  'Small Cap',
  'FINANCE',
  'FMCG',
  'Pharma & Health',
  'Auto',
  'Energy & Power',
  'METAL & Infra',
  'Indices',
  'Top100-Intraday',
  'FUTURES',
  'AllCash',
] as const;

const NIFTY_50_SET = new Set([
  'ADANIENT', 'ADANIPORTS', 'APOLLOHOSP', 'ASIANPAINT', 'AXISBANK', 'BAJAJ-AUTO',
  'BAJAJFINSV', 'BAJFINANCE', 'BEL', 'BHARTIARTL', 'BPCL', 'BRITANNIA', 'CIPLA',
  'COALINDIA', 'DIVISLAB', 'DRREDDY', 'EICHERMOT', 'ETERNAL', 'GRASIM', 'HCLTECH',
  'HDFCBANK', 'HDFCLIFE', 'HEROMOTOCO', 'HINDALCO', 'HINDUNILVR', 'ICICIBANK',
  'INDUSINDBK', 'INFY', 'ITC', 'JIOFIN', 'JSWSTEEL', 'KOTAKBANK', 'LT', 'M&M',
  'MARUTI', 'NESTLEIND', 'NTPC', 'ONGC', 'POWERGRID', 'RELIANCE', 'SBILIFE',
  'SBIN', 'SHRIRAMFIN', 'SUNPHARMA', 'TATACONSUM', 'TATASTEEL', 'TCS', 'TECHM',
  'TITAN', 'TMPV', 'TRENT', 'ULTRACEMCO', 'WIPRO',
]);

const NIFTY_30_SET = new Set([
  'ADANIPORTS', 'ASIANPAINT', 'AXISBANK', 'BAJAJ-AUTO', 'BAJAJFINSV', 'BAJFINANCE',
  'BHARTIARTL', 'ETERNAL', 'HCLTECH', 'HDFCBANK', 'HINDUNILVR', 'ICICIBANK',
  'INDUSINDBK', 'INFY', 'ITC', 'JSWSTEEL', 'KOTAKBANK', 'LT', 'M&M', 'MARUTI',
  'NESTLEIND', 'NTPC', 'POWERGRID', 'RELIANCE', 'SBIN', 'SUNPHARMA', 'TATASTEEL',
  'TCS', 'TECHM', 'TITAN', 'TMPV', 'ULTRACEMCO',
]);

const IT_SET = new Set([
  'TCS', 'INFY', 'HCLTECH', 'TECHM', 'WIPRO', 'LTM', 'LTIM', 'NAUKRI', 'PERSISTENT',
  'COFORGE', 'MPHASIS', 'TATACOMM', 'KPITTECH', 'CYIENT', 'BSOFT', 'SONATSOFTW',
]);

const BANK_SET = new Set([
  'HDFCBANK', 'ICICIBANK', 'SBIN', 'KOTAKBANK', 'AXISBANK', 'INDUSINDBK',
  'BANKBARODA', 'PNB', 'CANBK', 'FEDERALBNK', 'IDFCFIRSTB', 'AUBANK',
  'RBLBANK', 'KARURVYSYA', 'UNIONBANK', 'INDIANB', 'BANKINDIA', 'YESBANK',
  'BANDHANBNK', 'CUB', 'MAHABANK', 'UCOBANK', 'IOB', 'CENTRALBK',
]);

const FINANCE_SET = new Set([
  ...BANK_SET,
  'BAJFINANCE', 'BAJAJFINSV', 'BAJAJHLDNG', 'JIOFIN', 'CHOLAFIN', 'SHRIRAMFIN',
  'PFC', 'RECLTD', 'HDFCLIFE', 'SBILIFE', 'ICICIGI', 'ICICIPRULI', 'LICI',
  'SBICARD', 'CDSL', 'MCX', 'CAMS', 'ANGELONE', 'BSE', 'HDFCAMC', 'MUTHOOTFIN',
  'IRFC', '360ONE', 'TATACAP',
]);

const FMCG_SET = new Set([
  'ITC', 'HINDUNILVR', 'NESTLEIND', 'BRITANNIA', 'DABUR', 'GODREJCP',
  'MARICO', 'COLPAL', 'TATACONSUM', 'VBL', 'UNITDSPR', 'DMART', 'TRENT', 'RADICO',
]);

const PHARMA_SET = new Set([
  'SUNPHARMA', 'CIPLA', 'DRREDDY', 'DIVISLAB', 'APOLLOHOSP', 'TORNTPHARM',
  'MAXHEALTH', 'LUPIN', 'AUROPHARMA', 'LAURUSLABS', 'GRANULES', 'ZYDUSLIFE',
]);

const AUTO_SET = new Set([
  'TATAMOTORS', 'TMPV', 'TMCV', 'MARUTI', 'M&M', 'BAJAJ-AUTO', 'EICHERMOT',
  'HEROMOTOCO', 'TVSMOTOR', 'MOTHERSON', 'BOSCHLTD', 'ASHOKLEY', 'BHARATFORG',
  'ESCORTS', 'CEATLTD', 'EXIDEIND', 'HYUNDAI',
]);

const ENERGY_SET = new Set([
  'RELIANCE', 'ONGC', 'NTPC', 'POWERGRID', 'BPCL', 'IOC', 'GAIL', 'ATGL',
  'TATAPOWER', 'ADANIPOWER', 'ADANIGREEN', 'ADANIENSOL', 'NHPC', 'COALINDIA',
]);

const METAL_INFRA_SET = new Set([
  'TATASTEEL', 'JSWSTEEL', 'HINDALCO', 'HINDZINC', 'JINDALSTEL', 'VEDL', 'LT',
  'ULTRACEMCO', 'GRASIM', 'AMBUJACEM', 'SHREECEM', 'DLF', 'LODHA', 'OBEROIRLTY',
  'NBCC', 'POLYCAB', 'KEI', 'SIEMENS', 'ABB', 'HAL', 'BEL', 'BHEL', 'CGPOWER',
  'MAZDOCK', 'SOLARINDS',
]);

const INTRADAY_SET = new Set([
  'RELIANCE', 'TCS', 'HDFCBANK', 'INFY', 'ICICIBANK', 'SBIN', 'TATAMOTORS',
  'TMPV', 'ITC', 'BAJFINANCE', 'AXISBANK', 'KOTAKBANK', 'LT', 'BHARTIARTL',
  'SUNPHARMA', 'MARUTI', 'TATASTEEL', 'WIPRO', 'HCLTECH', 'ADANIENT', 'TRENT',
  'BEL', 'HAL', 'ETERNAL', 'INDIGO', 'ZOMATO',
]);

const FUTURES_SET = new Set([
  ...NIFTY_50_SET,
  'ABB', 'ADANIENSOL', 'ADANIGREEN', 'ADANIPOWER', 'AMBUJACEM', 'ANGELONE',
  'ASHOKLEY', 'AUBANK', 'AUROPHARMA', 'BAJAJHLDNG', 'BANKBARODA', 'BHARATFORG',
  'BHEL', 'BOSCHLTD', 'BPCL', 'BSE', 'BSOFT', 'CAMS', 'CANBK', 'CDSL',
  'CGPOWER', 'CHOLAFIN', 'COFORGE', 'COLPAL', 'CUMMINSIND', 'CYIENT', 'DABUR',
  'DIXON', 'DLF', 'DMART', 'ESCORTS', 'EXIDEIND', 'FEDERALBNK', 'GAIL',
  'GODREJCP', 'GRANULES', 'HAL', 'HAVELLS', 'HDFCAMC', 'HINDZINC', 'ICICIGI',
  'ICICIPRULI', 'IDFCFIRSTB', 'INDHOTEL', 'INDIGO', 'IOC', 'IRCTC', 'IRFC',
  'JINDALSTEL', 'KEI', 'KPITTECH', 'LAURUSLABS', 'LICI', 'LODHA', 'LTM',
  'LTIM', 'LUPIN', 'MARICO', 'MAXHEALTH', 'MAZDOCK', 'MCX', 'MOTHERSON',
  'MPHASIS', 'MUTHOOTFIN', 'NAUKRI', 'NBCC', 'NHPC', 'OBEROIRLTY', 'PERSISTENT',
  'PFC', 'PIDILITIND', 'PIIND', 'PNB', 'POLYCAB', 'RBLBANK', 'RECLTD', 'SBICARD',
  'SHREECEM', 'SIEMENS', 'TATACOMM', 'TATAMOTORS', 'TATAPOWER', 'TORNTPHARM',
  'TVSMOTOR', 'UNIONBANK', 'UNITDSPR', 'VBL', 'VEDL', 'VOLTAS', 'ZYDUSLIFE',
]);

// Legacy symbols kept for backward compatibility with saved sheets/watchlists
const LEGACY_EXTRA_SYMBOLS: SymbolMeta[] = [
  { symbol: 'TATAMOTORS', name: 'Tata Motors Limited (Legacy)', sector: 'Automobile and Auto Components', watchlists: ['AllCash', 'FUTURES'], basePrice: 710 },
  { symbol: 'LTIM', name: 'LTIMindtree Limited (Legacy)', sector: 'Information Technology', watchlists: ['AllCash', 'FUTURES'], basePrice: 4820 },
  { symbol: 'ICICIPRULI', name: 'ICICI Prudential Life Insurance Company Limited', sector: 'Financial Services', watchlists: ['AllCash', 'FUTURES'], basePrice: 640 },
  { symbol: 'SONATSOFTW', name: 'Sonata Software Limited', sector: 'Information Technology', watchlists: ['Small Cap', 'AllCash'], basePrice: 590 },
];

const INDEX_SYMBOLS: SymbolMeta[] = [
  { symbol: 'NIFTY50', name: 'NIFTY 50 Index', sector: 'Index', watchlists: ['Indices', 'NIFTY 50', 'Top100-Intraday', 'FUTURES'], basePrice: 24350 },
  { symbol: 'NIFTY500', name: 'NIFTY 500 Index', sector: 'Index', watchlists: ['Indices', 'NIFTY 500'], basePrice: 24200 },
  { symbol: 'BANKNIFTY', name: 'NIFTY Bank Index', sector: 'Index', watchlists: ['Indices', 'NIFTY Bank', 'Top100-Intraday', 'FUTURES', 'FINANCE'], basePrice: 51800 },
  { symbol: 'FINNIFTY', name: 'NIFTY Financial Services Index', sector: 'Index', watchlists: ['Indices', 'FINANCE', 'FUTURES'], basePrice: 23900 },
  { symbol: 'MIDCPNIFTY', name: 'NIFTY Midcap Select Index', sector: 'Index', watchlists: ['Indices', 'Midcap', 'FUTURES'], basePrice: 12650 },
  { symbol: 'NIFTYMIDCAP150', name: 'NIFTY Midcap 150 Index', sector: 'Index', watchlists: ['Indices', 'NIFTY Midcap 150', 'Midcap'], basePrice: 22826 },
  { symbol: 'NIFTYSMLCAP250', name: 'NIFTY Smallcap 250 Index', sector: 'Index', watchlists: ['Indices', 'NIFTY Smallcap 250', 'Small Cap'], basePrice: 18038 },
  { symbol: 'NIFTYIT', name: 'NIFTY IT Index', sector: 'Index', watchlists: ['Indices', 'NIFTY IT', 'FUTURES'], basePrice: 43200 },
];

function enrichWatchlists(meta: SymbolMeta): SymbolMeta {
  const wl = new Set(meta.watchlists);
  const sectorLower = meta.sector.toLowerCase();

  if (NIFTY_50_SET.has(meta.symbol)) wl.add('NIFTY 50');
  if (NIFTY_30_SET.has(meta.symbol)) wl.add('NIFTY 30 (Sensex)');
  if (IT_SET.has(meta.symbol) || sectorLower === 'information technology') wl.add('NIFTY IT');
  if (BANK_SET.has(meta.symbol)) wl.add('NIFTY Bank');
  if (FINANCE_SET.has(meta.symbol) || sectorLower === 'financial services') wl.add('FINANCE');
  if (FMCG_SET.has(meta.symbol) || sectorLower === 'fast moving consumer goods') wl.add('FMCG');
  if (PHARMA_SET.has(meta.symbol) || sectorLower === 'healthcare') wl.add('Pharma & Health');
  if (AUTO_SET.has(meta.symbol) || sectorLower === 'automobile and auto components') wl.add('Auto');
  if (
    ENERGY_SET.has(meta.symbol) ||
    sectorLower === 'oil gas & consumable fuels' ||
    sectorLower === 'power'
  ) {
    wl.add('Energy & Power');
  }
  if (
    METAL_INFRA_SET.has(meta.symbol) ||
    sectorLower === 'metals & mining' ||
    sectorLower === 'construction' ||
    sectorLower === 'construction materials' ||
    sectorLower === 'capital goods' ||
    sectorLower === 'realty'
  ) {
    wl.add('METAL & Infra');
  }
  if (INTRADAY_SET.has(meta.symbol)) wl.add('Top100-Intraday');
  if (FUTURES_SET.has(meta.symbol)) wl.add('FUTURES');

  return { ...meta, watchlists: Array.from(wl) };
}

const nifty500Set = new Set(NIFTY_500_SYMBOLS.map((s) => s.symbol));
const mergedNifty500 = NIFTY_500_SYMBOLS.map(enrichWatchlists);
const legacyExtras = LEGACY_EXTRA_SYMBOLS.filter((s) => !nifty500Set.has(s.symbol)).map(
  enrichWatchlists
);

export const SYMBOLS: SymbolMeta[] = [
  ...mergedNifty500,
  ...legacyExtras,
  ...INDEX_SYMBOLS,
].sort((a, b) => a.symbol.localeCompare(b.symbol));

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

const cache = new Map<string, CandleBar[]>();

export function getBarsForSymbol(symbol: string, count = 260): CandleBar[] {
  const key = `${symbol}_${count}`;
  const existing = cache.get(key);
  if (existing) return existing;

  const meta = SYMBOLS.find((s) => s.symbol === symbol) ?? SYMBOLS[0];
  let seed = 0;
  for (let i = 0; i < symbol.length; i++) seed = seed * 31 + symbol.charCodeAt(i);
  const rand = seededRandom(seed + 1337);

  const bars: CandleBar[] = [];
  let price = meta.basePrice * 0.84;
  const start = new Date('2025-02-01T00:00:00Z');

  for (let i = 0; i < count; i++) {
    const dt = new Date(start.getTime() + i * 86400000);
    if (dt.getUTCDay() === 0 || dt.getUTCDay() === 6) {
      dt.setUTCDate(dt.getUTCDate() + 2);
    }
    const drift = (rand() - 0.485) * 0.028;
    const open = price;
    const close = Math.max(10, open * (1 + drift));
    const wickUp = Math.abs(rand()) * 0.015 * open;
    const wickDn = Math.abs(rand()) * 0.015 * open;
    const high = Math.max(open, close) + wickUp;
    const low = Math.max(5, Math.min(open, close) - wickDn);
    const volume = Math.round((1.5 + rand() * 8.5) * 1_000_000);
    const oi = Math.round(volume * (0.25 + rand() * 0.35));

    bars.push({
      date: dt.toISOString().slice(0, 10),
      open: Number(open.toFixed(2)),
      high: Number(high.toFixed(2)),
      low: Number(low.toFixed(2)),
      close: Number(close.toFixed(2)),
      volume,
      oi,
    });
    price = close;
  }

  cache.set(key, bars);
  return bars;
}
