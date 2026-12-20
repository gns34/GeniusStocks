#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const args = process.argv.slice(2);
const runRemote = args.includes('--remote');
const runLocal = args.includes('--local');
const generateOnly = args.includes('--generate-only') || (!runRemote && !runLocal);

const outArg = args.find((a) => a.startsWith('--out='));
const outFile = path.resolve(
  process.cwd(),
  outArg ? outArg.slice('--out='.length) : '.wrangler/seed-d1.sql'
);

const MAX_STMT_BYTES = 95_000;

function sqlStr(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function assertStmtSize(stmt, label) {
  const bytes = Buffer.byteLength(stmt, 'utf8');
  if (bytes > MAX_STMT_BYTES) {
    throw new Error(`Statement for ${label} is ${bytes} bytes (exceeds ${MAX_STMT_BYTES})`);
  }
}

async function buildSqlStatements() {
  const statements = [];
  const nowIso = new Date().toISOString();

  // 1. Stocks catalog
  try {
    const mod = await import('../src/data/sampleData.ts');
    const stocks = Array.isArray(mod.SYMBOLS) ? mod.SYMBOLS : [];
    for (const s of stocks) {
      const sym = String(s.symbol).trim().toUpperCase();
      const stmt = `INSERT OR REPLACE INTO stocks (symbol, name, sector, watchlists_json, base_price, is_custom, updated_at) VALUES (${sqlStr(sym)}, ${sqlStr(s.name ?? sym)}, ${sqlStr(s.sector ?? 'Custom')}, ${sqlStr(JSON.stringify(s.watchlists ?? []))}, ${Number(s.basePrice) || 0}, 0, ${sqlStr(nowIso)});`;
      assertStmtSize(stmt, `stocks:${sym}`);
      statements.push(stmt);
    }
    if (stocks.length > 0) {
      statements.push(
        `INSERT OR REPLACE INTO meta_kv (key, value_json, updated_at) VALUES ('stocks_updated_at', ${sqlStr(JSON.stringify(nowIso))}, ${sqlStr(nowIso)});`
      );
    }
    console.log(`[seed-sql] Prepared ${stocks.length} stock rows`);
  } catch {
    console.log('[seed-sql] Skipping stocks catalog (run with tsx to include src/data/sampleData.ts)');
  }

  // 2. Price bars & quotes
  const pricesPath = path.resolve(process.cwd(), 'data', 'prices-cache.json');
  try {
    const parsed = JSON.parse(await fs.readFile(pricesPath, 'utf8'));
    const updatedAt = parsed.updatedAt || nowIso;
    const barsBySymbol = parsed.barsBySymbol || {};
    const quotesBySymbol = parsed.quotesBySymbol || {};

    let barCount = 0;
    for (const [rawSym, bars] of Object.entries(barsBySymbol)) {
      if (!Array.isArray(bars)) continue;
      const sym = rawSym.trim().toUpperCase();
      const lastDate = bars.length > 0 ? bars[bars.length - 1].date ?? null : null;
      const stmt = `INSERT OR REPLACE INTO price_bars (symbol, bars_json, bar_count, last_bar_date, updated_at) VALUES (${sqlStr(sym)}, ${sqlStr(JSON.stringify(bars))}, ${bars.length}, ${lastDate ? sqlStr(lastDate) : 'NULL'}, ${sqlStr(updatedAt)});`;
      assertStmtSize(stmt, `price_bars:${sym}`);
      statements.push(stmt);
      barCount++;
    }

    let quoteCount = 0;
    for (const [rawSym, q] of Object.entries(quotesBySymbol)) {
      if (!q || typeof q !== 'object') continue;
      const sym = rawSym.trim().toUpperCase();
      const stmt = `INSERT OR REPLACE INTO price_quotes (symbol, price, prev_close, change_pct, updated_at) VALUES (${sqlStr(sym)}, ${Number(q.price) || 0}, ${Number(q.prevClose) || 0}, ${Number(q.changePct) || 0}, ${sqlStr(updatedAt)});`;
      assertStmtSize(stmt, `price_quotes:${sym}`);
      statements.push(stmt);
      quoteCount++;
    }

    if (barCount > 0 || quoteCount > 0) {
      statements.push(
        `INSERT OR REPLACE INTO meta_kv (key, value_json, updated_at) VALUES ('prices_updated_at', ${sqlStr(JSON.stringify(updatedAt))}, ${sqlStr(updatedAt)});`
      );
    }
    console.log(`[seed-sql] Prepared ${barCount} price_bars rows and ${quoteCount} price_quotes rows`);
  } catch (err) {
    if (err?.code === 'ENOENT') {
      console.log('[seed-sql] Skipping data/prices-cache.json (not found)');
    } else {
      throw err;
    }
  }

  // 3. News items
  const newsPath = path.resolve(process.cwd(), 'data', 'news-cache.json');
  try {
    const parsed = JSON.parse(await fs.readFile(newsPath, 'utf8'));
    const updatedAt = parsed.updatedAt || nowIso;
    const newsBySymbol = parsed.newsBySymbol || {};

    let newsCount = 0;
    for (const [rawSym, entry] of Object.entries(newsBySymbol)) {
      if (!entry || typeof entry !== 'object') continue;
      const sym = rawSym.trim().toUpperCase();
      const stmt = `INSERT OR REPLACE INTO news_items (symbol, query, items_json, updated_at) VALUES (${sqlStr(sym)}, ${sqlStr(entry.query ?? '')}, ${sqlStr(JSON.stringify(entry.items ?? []))}, ${sqlStr(entry.updatedAt ?? updatedAt)});`;
      assertStmtSize(stmt, `news_items:${sym}`);
      statements.push(stmt);
      newsCount++;
    }

    if (newsCount > 0) {
      statements.push(
        `INSERT OR REPLACE INTO meta_kv (key, value_json, updated_at) VALUES ('news_updated_at', ${sqlStr(JSON.stringify(updatedAt))}, ${sqlStr(updatedAt)});`
      );
    }
    console.log(`[seed-sql] Prepared ${newsCount} news_items rows`);
  } catch (err) {
    if (err?.code === 'ENOENT') {
      console.log('[seed-sql] Skipping data/news-cache.json (not found)');
    } else {
      throw err;
    }
  }

  return statements;
}

async function main() {
  const statements = await buildSqlStatements();
  await fs.mkdir(path.dirname(outFile), { recursive: true });
  await fs.writeFile(outFile, `${statements.join('\n')}\n`, 'utf8');
  console.log(`[seed-sql] Wrote ${statements.length} SQL statements to ${outFile}`);

  if (generateOnly) {
    console.log(`[seed-sql] Run: npx wrangler d1 execute geniusstocks-db --remote --file="${outFile}"`);
    return;
  }

  const targetFlag = runRemote ? '--remote' : '--local';
  const wranglerBin = path.resolve(process.cwd(), 'node_modules', 'wrangler', 'bin', 'wrangler.js');
  console.log(`[seed-sql] Executing against ${targetFlag} D1 database geniusstocks-db...`);
  execFileSync(
    process.execPath,
    [wranglerBin, 'd1', 'execute', 'geniusstocks-db', targetFlag, `--file=${outFile}`, '--yes'],
    { stdio: 'inherit' }
  );
  console.log('[seed-sql] Done.');
}

main().catch((err) => {
  console.error('[seed-sql] Error:', err);
  process.exit(1);
});
