#!/usr/bin/env node
/**
 * Backfill 5 years of daily OHLCV historical data for all catalog symbols
 * into data/prices-cache.json with polite concurrency and checkpointing.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { SYMBOLS } from '../src/data/sampleData';
import { fetchYahooChartForSymbol, num } from '../server/core/marketFetchers';
import { DEFAULT_DAILY_RANGE } from '../server/core/marketTypes';

const CACHE_FILE = path.resolve(process.cwd(), 'data', 'prices-cache.json');
const CONCURRENCY = 4;
const ITEM_DELAY_MS = 120;
const CHECKPOINT_EVERY = 25;

const args = process.argv.slice(2);
const onlyMissing5y = args.includes('--only-incomplete');
const limitArg = args.find((a) => a.startsWith('--limit='));
const limitCount = limitArg ? Number(limitArg.slice('--limit='.length)) : Infinity;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function readCache() {
  try {
    const raw = await fs.readFile(CACHE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      updatedAt: parsed.updatedAt ?? null,
      barsBySymbol: parsed.barsBySymbol ?? {},
      quotesBySymbol: parsed.quotesBySymbol ?? {},
    };
  } catch {
    return { updatedAt: null, barsBySymbol: {}, quotesBySymbol: {} };
  }
}

async function writeCacheAtomic(cache) {
  await fs.mkdir(path.dirname(CACHE_FILE), { recursive: true });
  const tmpFile = `${CACHE_FILE}.tmp`;
  await fs.writeFile(tmpFile, JSON.stringify(cache), 'utf8');
  await fs.rename(tmpFile, CACHE_FILE);
}

async function main() {
  const cache = await readCache();
  let allSymbols = Array.from(new Set(SYMBOLS.map((s) => s.symbol.trim().toUpperCase())));

  if (onlyMissing5y) {
    allSymbols = allSymbols.filter((sym) => (cache.barsBySymbol[sym]?.length ?? 0) < 300);
  }
  if (Number.isFinite(limitCount) && limitCount > 0) {
    allSymbols = allSymbols.slice(0, limitCount);
  }

  console.log(
    `[backfill:5y] Starting 5-year historical backfill for ${allSymbols.length} symbol(s) (range=${DEFAULT_DAILY_RANGE})...`
  );

  let cursor = 0;
  let completed = 0;
  let succeeded = 0;
  let sinceCheckpoint = 0;
  const failed = [];

  async function worker() {
    while (cursor < allSymbols.length) {
      const sym = allSymbols[cursor++];
      let fetched = null;
      try {
        fetched = await fetchYahooChartForSymbol(sym, DEFAULT_DAILY_RANGE);
      } catch {
        try {
          fetched = await fetchYahooChartForSymbol(sym, '1y');
        } catch {
          fetched = null;
        }
      }

      if (fetched && fetched.bars.length > 0) {
        const { bars, meta } = fetched;
        cache.barsBySymbol[sym] = bars;
        const last = bars[bars.length - 1];
        const prev = bars[bars.length - 2] ?? last;
        const livePrice = num(meta?.regularMarketPrice) ?? last.close;
        const prevClose = prev.close || livePrice;
        const changePct = prevClose ? ((livePrice - prevClose) / prevClose) * 100 : 0;
        cache.quotesBySymbol[sym] = {
          price: Number(livePrice.toFixed(2)),
          prevClose: Number(prevClose.toFixed(2)),
          changePct: Number(changePct.toFixed(2)),
        };
        succeeded++;
      } else {
        failed.push(sym);
      }

      completed++;
      sinceCheckpoint++;
      if (sinceCheckpoint >= CHECKPOINT_EVERY || completed === allSymbols.length) {
        sinceCheckpoint = 0;
        cache.updatedAt = new Date().toISOString();
        await writeCacheAtomic(cache);
        console.log(
          `[backfill:5y] Progress: ${completed}/${allSymbols.length} (ok=${succeeded}, failed=${failed.length})`
        );
      }

      await sleep(ITEM_DELAY_MS);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, Math.max(1, allSymbols.length)) }, () => worker())
  );

  cache.updatedAt = new Date().toISOString();
  await writeCacheAtomic(cache);

  const syms = Object.keys(cache.barsBySymbol);
  const lens = syms.map((s) => cache.barsBySymbol[s].length);
  const minBars = lens.length ? Math.min(...lens) : 0;
  const maxBars = lens.length ? Math.max(...lens) : 0;
  const full5yCount = lens.filter((n) => n >= 1000).length;

  console.log('[backfill:5y] Completed:', {
    totalSymbols: syms.length,
    succeededThisRun: succeeded,
    failedCount: failed.length,
    failedSymbols: failed,
    minBars,
    maxBars,
    full5ySymbols: full5yCount,
    sampleStart: cache.barsBySymbol[syms[0]]?.[0]?.date ?? null,
    sampleEnd: cache.barsBySymbol[syms[0]]?.at(-1)?.date ?? null,
  });
}

main().catch((err) => {
  console.error('[backfill:5y] Fatal error:', err);
  process.exit(1);
});
