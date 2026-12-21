#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';

const targetBase = (process.argv[2] || process.env.CLOUDFLARE_URL || 'http://127.0.0.1:8787').replace(/\/+$/, '');
const seedToken = process.env.SEED_TOKEN || '';
const CHUNK_SIZE = 25;
const PRICE_CHUNK_SIZE = 5;

async function postSeedChunk(payload) {
  const headers = { 'Content-Type': 'application/json' };
  if (seedToken) {
    headers['Authorization'] = `Bearer ${seedToken}`;
  }
  const res = await fetch(`${targetBase}/api/market/admin/seed`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Seed request failed (HTTP ${res.status}): ${text}`);
  }
  return res.json();
}

async function seedStocks() {
  let stocks = [];
  try {
    const mod = await import('../src/data/sampleData.ts');
    if (Array.isArray(mod.SYMBOLS)) {
      stocks = mod.SYMBOLS;
    }
  } catch {
    console.log('[seed] Skipping stocks (run via tsx / npm run cf:seed to include src/data/sampleData.ts)');
    return;
  }
  if (stocks.length === 0) return;
  console.log(`[seed] Uploading ${stocks.length} stock definitions to ${targetBase}...`);
  const updatedAt = new Date().toISOString();
  for (let i = 0; i < stocks.length; i += CHUNK_SIZE) {
    const chunk = stocks.slice(i, i + CHUNK_SIZE);
    await postSeedChunk({
      type: 'stocks',
      updatedAt,
      stocks: chunk,
    });
    console.log(`[seed] Stocks: ${Math.min(i + CHUNK_SIZE, stocks.length)}/${stocks.length}`);
  }
}

async function seedPrices() {
  const filePath = path.resolve(process.cwd(), 'data', 'prices-cache.json');
  let raw;
  try {
    raw = await fs.readFile(filePath, 'utf8');
  } catch {
    console.log('[seed] Skipping prices-cache.json (not found)');
    return;
  }
  const parsed = JSON.parse(raw);
  const barsBySymbol = parsed.barsBySymbol || {};
  const quotesBySymbol = parsed.quotesBySymbol || {};
  const updatedAt = parsed.updatedAt || null;

  const allSymbols = Array.from(
    new Set([...Object.keys(barsBySymbol), ...Object.keys(quotesBySymbol)])
  );
  console.log(`[seed] Uploading ${allSymbols.length} price symbols to ${targetBase}...`);

  for (let i = 0; i < allSymbols.length; i += PRICE_CHUNK_SIZE) {
    const chunk = allSymbols.slice(i, i + PRICE_CHUNK_SIZE);
    const barsChunk = {};
    const quotesChunk = {};
    for (const sym of chunk) {
      if (barsBySymbol[sym]) barsChunk[sym] = barsBySymbol[sym];
      if (quotesBySymbol[sym]) quotesChunk[sym] = quotesBySymbol[sym];
    }
    await postSeedChunk({
      type: 'prices',
      updatedAt,
      barsBySymbol: barsChunk,
      quotesBySymbol: quotesChunk,
    });
    console.log(`[seed] Prices: ${Math.min(i + PRICE_CHUNK_SIZE, allSymbols.length)}/${allSymbols.length}`);
  }
}

async function seedNews() {
  const filePath = path.resolve(process.cwd(), 'data', 'news-cache.json');
  let raw;
  try {
    raw = await fs.readFile(filePath, 'utf8');
  } catch {
    console.log('[seed] Skipping news-cache.json (not found)');
    return;
  }
  const parsed = JSON.parse(raw);
  const newsBySymbol = parsed.newsBySymbol || {};
  const updatedAt = parsed.updatedAt || null;
  const allSymbols = Object.keys(newsBySymbol);
  console.log(`[seed] Uploading ${allSymbols.length} news symbols to ${targetBase}...`);

  for (let i = 0; i < allSymbols.length; i += CHUNK_SIZE) {
    const chunk = allSymbols.slice(i, i + CHUNK_SIZE);
    const newsChunk = {};
    for (const sym of chunk) {
      newsChunk[sym] = newsBySymbol[sym];
    }
    await postSeedChunk({
      type: 'news',
      updatedAt,
      newsBySymbol: newsChunk,
    });
    console.log(`[seed] News: ${Math.min(i + CHUNK_SIZE, allSymbols.length)}/${allSymbols.length}`);
  }
}

async function main() {
  await seedStocks();
  await seedPrices();
  await seedNews();
  console.log('[seed] Done.');
}

main().catch((err) => {
  console.error('[seed] Error:', err);
  process.exit(1);
});
