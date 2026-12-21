#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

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
const MAX_BATCH_FILE_BYTES = 4 * 1024 * 1024;

export function sqlStr(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function assertStmtSize(stmt, label, maxBytes = MAX_STMT_BYTES) {
  const bytes = Buffer.byteLength(stmt, 'utf8');
  if (bytes > maxBytes) {
    throw new Error(`Statement for ${label} is ${bytes} bytes (exceeds ${maxBytes})`);
  }
}

/**
 * Splits a JSON string into chunks whose SQL-escaped UTF-8 byte length fits under maxSqlBytes.
 */
function splitSqlStringChunks(raw, maxSqlBytes) {
  const chunks = [];
  let start = 0;
  while (start < raw.length) {
    let end = Math.min(raw.length, start + maxSqlBytes);
    // Avoid splitting a UTF-16 surrogate pair
    if (end < raw.length) {
      const code = raw.charCodeAt(end - 1);
      if (code >= 0xd800 && code <= 0xdbff) {
        end--;
      }
    }
    let slice = raw.slice(start, end);
    let escapedBytes = Buffer.byteLength(sqlStr(slice), 'utf8');
    while (escapedBytes > maxSqlBytes && end > start + 1) {
      end = start + Math.max(1, Math.floor(((end - start) * maxSqlBytes) / escapedBytes) - 16);
      const code = raw.charCodeAt(end - 1);
      if (code >= 0xd800 && code <= 0xdbff && end > start + 1) {
        end--;
      }
      slice = raw.slice(start, end);
      escapedBytes = Buffer.byteLength(sqlStr(slice), 'utf8');
    }
    chunks.push(slice);
    start = end;
  }
  return chunks;
}

/**
 * Builds one or more SQL statements to upsert a symbol's price_bars row under maxStmtBytes.
 */
export function buildPriceBarStatements(sym, bars, updatedAt, maxStmtBytes = MAX_STMT_BYTES) {
  const cleanSym = sym.trim().toUpperCase();
  const lastDate = bars.length > 0 ? bars[bars.length - 1].date ?? null : null;
  const barsJson = JSON.stringify(bars);
  const singleStmt = `INSERT OR REPLACE INTO price_bars (symbol, bars_json, bar_count, last_bar_date, updated_at) VALUES (${sqlStr(cleanSym)}, ${sqlStr(barsJson)}, ${bars.length}, ${lastDate ? sqlStr(lastDate) : 'NULL'}, ${sqlStr(updatedAt)});`;
  if (Buffer.byteLength(singleStmt, 'utf8') <= maxStmtBytes) {
    return [singleStmt];
  }

  const overheadBytes = Buffer.byteLength(
    `INSERT OR REPLACE INTO price_bars (symbol, bars_json, bar_count, last_bar_date, updated_at) VALUES (${sqlStr(cleanSym)}, '', ${bars.length}, ${lastDate ? sqlStr(lastDate) : 'NULL'}, ${sqlStr(updatedAt)});`,
    'utf8'
  );
  const maxChunkBytes = Math.max(1024, maxStmtBytes - overheadBytes - 128);
  const chunks = splitSqlStringChunks(barsJson, maxChunkBytes);
  const stmts = [];
  for (let i = 0; i < chunks.length; i++) {
    const stmt =
      i === 0
        ? `INSERT OR REPLACE INTO price_bars (symbol, bars_json, bar_count, last_bar_date, updated_at) VALUES (${sqlStr(cleanSym)}, ${sqlStr(chunks[0])}, ${bars.length}, ${lastDate ? sqlStr(lastDate) : 'NULL'}, ${sqlStr(updatedAt)});`
        : `UPDATE price_bars SET bars_json = bars_json || ${sqlStr(chunks[i])} WHERE symbol = ${sqlStr(cleanSym)};`;
    assertStmtSize(stmt, `price_bars:${cleanSym}#${i}`, maxStmtBytes);
    stmts.push(stmt);
  }
  return stmts;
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
      const stmts = buildPriceBarStatements(sym, bars, updatedAt, MAX_STMT_BYTES);
      statements.push(...stmts);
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
  const env = { ...process.env };
  if (runLocal) {
    const xdgConfigDir = path.resolve(process.cwd(), '.wrangler', 'xdg');
    await fs.mkdir(xdgConfigDir, { recursive: true });
    env.XDG_CONFIG_HOME = env.XDG_CONFIG_HOME || xdgConfigDir;
  }

  // Split statements into <= MAX_BATCH_FILE_BYTES batch files to avoid Miniflare/D1 request limits
  const batchFiles = [];
  let currentBatch = [];
  let currentBytes = 0;
  const parsedOut = path.parse(outFile);

  const flushBatch = async () => {
    if (currentBatch.length === 0) return;
    const partIdx = String(batchFiles.length + 1).padStart(2, '0');
    const partFile = path.join(parsedOut.dir, `${parsedOut.name}.part-${partIdx}${parsedOut.ext}`);
    await fs.writeFile(partFile, `${currentBatch.join('\n')}\n`, 'utf8');
    batchFiles.push(partFile);
    currentBatch = [];
    currentBytes = 0;
  };

  for (const stmt of statements) {
    const stmtBytes = Buffer.byteLength(stmt, 'utf8') + 1;
    // Never split a symbol's UPDATE ... || continuation from its preceding INSERT
    const isContinuation = stmt.startsWith('UPDATE price_bars SET bars_json = bars_json ||');
    if (currentBatch.length > 0 && !isContinuation && currentBytes + stmtBytes > MAX_BATCH_FILE_BYTES) {
      await flushBatch();
    }
    currentBatch.push(stmt);
    currentBytes += stmtBytes;
  }
  await flushBatch();

  console.log(
    `[seed-sql] Executing ${batchFiles.length} batch file(s) against ${targetFlag} D1 database geniusstocks-db...`
  );
  for (let i = 0; i < batchFiles.length; i++) {
    const partFile = batchFiles[i];
    console.log(`[seed-sql] Batch ${i + 1}/${batchFiles.length}: ${path.basename(partFile)}`);
    execFileSync(
      process.execPath,
      [wranglerBin, 'd1', 'execute', 'geniusstocks-db', targetFlag, `--file=${partFile}`, '--yes'],
      { stdio: 'inherit', env }
    );
  }
  console.log('[seed-sql] Done.');
}

const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  main().catch((err) => {
    console.error('[seed-sql] Error:', err);
    process.exit(1);
  });
}
