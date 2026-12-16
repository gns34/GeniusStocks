import React, { useCallback, useEffect, useRef, useState } from 'react';
import { SkinSettings, StockDetailsData, SymbolMeta } from '../types';
import { fetchStockDetails } from '../services/marketClient';

interface StockNewsViewProps {
  symbol: string;
  symbolMeta?: SymbolMeta;
  skin: SkinSettings;
  cacheVersion?: number;
}

function fmtNum(val: number | null | undefined, digits = 2): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return val.toLocaleString('en-IN', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function fmtInt(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return Math.round(val).toLocaleString('en-IN');
}

function fmtMarketCap(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const crores = val / 1e7;
  if (crores >= 100000) {
    return `₹${(crores / 100000).toFixed(2)} L Cr`;
  }
  if (crores >= 1) {
    return `₹${crores.toLocaleString('en-IN', { maximumFractionDigits: 0 })} Cr`;
  }
  return `₹${val.toLocaleString('en-IN')}`;
}

function fmtTradedValue(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const crores = val / 1e7;
  if (crores >= 1) {
    return `₹${crores.toLocaleString('en-IN', { maximumFractionDigits: 2 })} Cr`;
  }
  return `₹${val.toLocaleString('en-IN')}`;
}

function fmtNewsDate(raw: string): string {
  const ts = Date.parse(raw);
  if (!Number.isFinite(ts)) return raw;
  return new Date(ts).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export const StockNewsView: React.FC<StockNewsViewProps> = ({
  symbol,
  symbolMeta,
  skin,
  cacheVersion = 0,
}) => {
  const [data, setData] = useState<StockDetailsData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const prevRefreshTickRef = useRef(0);

  const load = useCallback(
    (forceRefresh: boolean, signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      fetchStockDetails(symbol, {
        name: symbolMeta?.name,
        refresh: forceRefresh,
        signal,
      })
        .then((res) => {
          setData(res);
          setLoading(false);
        })
        .catch((err) => {
          if (signal?.aborted) return;
          setError(err instanceof Error ? err.message : 'Failed to load stock news & details');
          setLoading(false);
        });
    },
    [symbol, symbolMeta?.name]
  );

  useEffect(() => {
    const controller = new AbortController();
    const isManualRefresh = refreshTick > prevRefreshTickRef.current;
    prevRefreshTickRef.current = refreshTick;
    load(isManualRefresh, controller.signal);
    return () => controller.abort();
  }, [load, refreshTick, cacheVersion]);

  const q = data?.quote;
  const isUp = (q?.change ?? 0) >= 0;
  const changeColor = isUp ? skin.upCandle : skin.downCandle;

  return (
    <div
      className="ks-news-view"
      style={{ background: skin.chartBackground, color: skin.buttonsForeground }}
    >
      {/* Top Stock Summary Banner */}
      <section className="ks-news-hero" style={{ background: skin.toolbarColor }}>
        <div className="ks-news-hero-left">
          <div className="ks-news-title-row">
            <h2 className="ks-news-sym">{symbol}</h2>
            {data && data.resolvedSymbol !== symbol && (
              <span className="ks-news-badge">NSE: {data.resolvedSymbol}</span>
            )}
            {q?.series && <span className="ks-news-badge">{q.series}</span>}
            {q?.isin && <span className="ks-news-badge">ISIN: {q.isin}</span>}
            {q?.status && <span className="ks-news-badge">{q.status}</span>}
          </div>
          <div className="ks-news-company">
            {q?.companyName ?? symbolMeta?.name ?? symbol}
          </div>
          <div className="ks-news-tags">
            {[q?.macro, q?.sector ?? symbolMeta?.sector, q?.industry, q?.basicIndustry]
              .filter(Boolean)
              .map((tag, idx) => (
                <span key={`${tag}-${idx}`} className="ks-news-tag">
                  {tag}
                </span>
              ))}
            {q?.listingDate && (
              <span className="ks-news-tag">Listed: {q.listingDate.split(' ')[0]}</span>
            )}
          </div>
        </div>

        <div className="ks-news-hero-right">
          <div className="ks-news-price-block">
            <div className="ks-news-ltp">
              {q?.lastPrice !== null && q?.lastPrice !== undefined
                ? `₹${fmtNum(q.lastPrice)}`
                : '—'}
            </div>
            <div className="ks-news-chg" style={{ color: changeColor }}>
              {q?.change !== null && q?.change !== undefined
                ? `${q.change >= 0 ? '+' : ''}${fmtNum(q.change)} (${
                    q.changePct !== null && q.changePct !== undefined
                      ? `${q.changePct >= 0 ? '+' : ''}${fmtNum(q.changePct)}%`
                      : '—'
                  })`
                : '—'}
            </div>
            <div className="ks-news-submeta">
              {q?.lastUpdateTime
                ? `NSE: ${q.lastUpdateTime}`
                : data?.fetchedAt
                  ? `Fetched: ${new Date(data.fetchedAt).toLocaleTimeString('en-IN')}`
                  : ''}
            </div>
          </div>
          <button
            className="ks-btn primary"
            disabled={loading}
            onClick={() => setRefreshTick((t) => t + 1)}
          >
            {loading ? 'Loading...' : 'Refresh'}
          </button>
        </div>
      </section>

      {error && (
        <div className="ks-news-alert error">
          <span>{error}</span>
          <button className="ks-btn small" onClick={() => setRefreshTick((t) => t + 1)}>
            Retry
          </button>
        </div>
      )}

      {loading && !data ? (
        <div className="ks-news-loading" style={{ background: skin.toolbarColor }}>
          Fetching NSE quote, fundamentals, corporate announcements, and latest news for{' '}
          <b>{symbol}</b>...
        </div>
      ) : (
        <>
          {/* Detailed Metrics Grid */}
          <section className="ks-news-metrics-grid">
            <div className="ks-news-card" style={{ background: skin.toolbarColor }}>
              <h3>Price &amp; Range</h3>
              <div className="ks-kv-list">
                <div><span>Open</span><b>{fmtNum(q?.open)}</b></div>
                <div><span>Previous Close</span><b>{fmtNum(q?.previousClose)}</b></div>
                <div><span>Day High / Low</span><b>{fmtNum(q?.dayHigh)} / {fmtNum(q?.dayLow)}</b></div>
                <div><span>VWAP</span><b>{fmtNum(q?.vwap)}</b></div>
                <div>
                  <span>52W High</span>
                  <b>{fmtNum(q?.yearHigh)} {q?.yearHighDate ? `(${q.yearHighDate.split(' ')[0]})` : ''}</b>
                </div>
                <div>
                  <span>52W Low</span>
                  <b>{fmtNum(q?.yearLow)} {q?.yearLowDate ? `(${q.yearLowDate.split(' ')[0]})` : ''}</b>
                </div>
                <div><span>Price Band</span><b>{q?.priceBand ?? '—'}</b></div>
                <div><span>Tick Size</span><b>{fmtNum(q?.tickSize)}</b></div>
              </div>
            </div>

            <div className="ks-news-card" style={{ background: skin.toolbarColor }}>
              <h3>Volume &amp; Volatility</h3>
              <div className="ks-kv-list">
                <div><span>Traded Volume</span><b>{fmtInt(q?.volume)}</b></div>
                <div><span>Traded Value</span><b>{fmtTradedValue(q?.tradedValue)}</b></div>
                <div><span>Delivery Quantity</span><b>{fmtInt(q?.deliveryQuantity)}</b></div>
                <div>
                  <span>Delivery %</span>
                  <b>{q?.deliveryPct !== null && q?.deliveryPct !== undefined ? `${fmtNum(q.deliveryPct)}%` : '—'}</b>
                </div>
                <div>
                  <span>Daily Volatility</span>
                  <b>{q?.dailyVolatility !== null && q?.dailyVolatility !== undefined ? `${fmtNum(q.dailyVolatility)}%` : '—'}</b>
                </div>
                <div>
                  <span>Annual Volatility</span>
                  <b>{q?.annualVolatility !== null && q?.annualVolatility !== undefined ? `${fmtNum(q.annualVolatility)}%` : '—'}</b>
                </div>
                <div>
                  <span>Applicable Margin</span>
                  <b>{q?.applicableMargin !== null && q?.applicableMargin !== undefined ? `${fmtNum(q.applicableMargin)}%` : '—'}</b>
                </div>
              </div>
            </div>

            <div className="ks-news-card" style={{ background: skin.toolbarColor }}>
              <h3>Valuation &amp; Ratios</h3>
              <div className="ks-kv-list">
                <div><span>Total Market Cap</span><b>{fmtMarketCap(q?.totalMarketCap)}</b></div>
                <div><span>Free Float Cap</span><b>{fmtMarketCap(q?.freeFloatMarketCap)}</b></div>
                <div><span>Symbol P/E</span><b>{fmtNum(q?.symbolPe)}</b></div>
                <div><span>Sector P/E</span><b>{fmtNum(q?.sectorPe)}</b></div>
                <div><span>Face Value</span><b>{fmtNum(q?.faceValue)}</b></div>
                <div><span>Debt / Equity</span><b>{fmtNum(data?.ratios?.debtToEquity)}</b></div>
                <div><span>Interest Cover</span><b>{fmtNum(data?.ratios?.interestCoverage)}</b></div>
              </div>
            </div>
          </section>

          {/* Index Memberships */}
          {q && q.indexList.length > 0 && (
            <section className="ks-news-card" style={{ background: skin.toolbarColor }}>
              <h3>Index Memberships ({q.indexList.length})</h3>
              <div className="ks-news-chips">
                {q.indexList.map((idxName) => (
                  <span key={idxName} className="ks-news-chip">
                    {idxName}
                  </span>
                ))}
              </div>
            </section>
          )}

          {/* Wikipedia Company Summary */}
          {data?.wiki && (
            <section className="ks-news-card" style={{ background: skin.toolbarColor }}>
              <div className="ks-news-card-head">
                <h3>About {data.wiki.title}</h3>
                <a
                  href={data.wiki.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ks-news-link"
                >
                  Wikipedia ↗
                </a>
              </div>
              <p className="ks-news-about">{data.wiki.extract}</p>
            </section>
          )}

          {/* Quarterly Financials */}
          {data && data.quarters.length > 0 && (
            <section className="ks-news-card" style={{ background: skin.toolbarColor }}>
              <h3>Quarterly Financial Results (NSE Filings — ₹ Crore)</h3>
              <div className="scan-table-wrap" style={{ maxHeight: 260 }}>
                <table className="ks-table">
                  <thead>
                    <tr>
                      <th>Quarter Ended</th>
                      <th>Basis</th>
                      <th>Total Income (Cr)</th>
                      <th>PBT (Cr)</th>
                      <th>Net Profit (Cr)</th>
                      <th>EPS (₹)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.quarters.map((qr) => (
                      <tr key={qr.quarterEnded}>
                        <td><b>{qr.quarterEnded}</b></td>
                        <td>{qr.consolidated}</td>
                        <td>{fmtNum(qr.incomeCr)}</td>
                        <td>{fmtNum(qr.pbtCr)}</td>
                        <td
                          style={{
                            color:
                              qr.netProfitCr !== null
                                ? qr.netProfitCr >= 0
                                  ? skin.upCandle
                                  : skin.downCandle
                                : undefined,
                          }}
                        >
                          {fmtNum(qr.netProfitCr)}
                        </td>
                        <td>{fmtNum(qr.eps)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* News & Corporate Announcements */}
          <section className="ks-news-feeds-grid">
            <div className="ks-news-card" style={{ background: skin.toolbarColor }}>
              <div className="ks-news-card-head">
                <h3>Latest News ({data?.news.length ?? 0})</h3>
                <span className="ks-sym-sub">
                  {data?.newsUpdatedAt
                    ? `Google News RSS · Cached ${new Date(data.newsUpdatedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`
                    : 'Google News RSS'}
                </span>
              </div>
              {data && data.news.length > 0 ? (
                <div className="ks-news-feed-list">
                  {data.news.map((item, idx) => (
                    <a
                      key={`${item.link}-${idx}`}
                      href={item.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="ks-news-feed-item"
                    >
                      <div className="ks-news-feed-title">{item.title}</div>
                      <div className="ks-news-feed-meta">
                        <span className="ks-news-source">{item.source}</span>
                        <span>{fmtNewsDate(item.pubDate)}</span>
                      </div>
                    </a>
                  ))}
                </div>
              ) : (
                <p className="muted-note">No recent Google News headlines found for {symbol}.</p>
              )}
            </div>

            <div className="ks-news-card" style={{ background: skin.toolbarColor }}>
              <div className="ks-news-card-head">
                <h3>NSE Corporate Announcements ({data?.announcements.length ?? 0})</h3>
                <span className="ks-sym-sub">NSE Exchange Filings</span>
              </div>
              {data && data.announcements.length > 0 ? (
                <div className="ks-news-feed-list">
                  {data.announcements.map((ann, idx) => (
                    <div key={`${ann.date}-${idx}`} className="ks-news-ann-item">
                      <div className="ks-news-feed-meta">
                        <span className="ks-news-source">{ann.subject}</span>
                        <span>{ann.date}</span>
                      </div>
                      <div className="ks-news-ann-body">
                        {ann.summary || ann.details || 'No description provided.'}
                      </div>
                      {ann.attachmentUrl && (
                        <a
                          href={ann.attachmentUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="ks-news-link"
                        >
                          Open NSE Filing PDF{ann.fileSize ? ` (${ann.fileSize})` : ''} ↗
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="muted-note">
                  {data?.isIndex
                    ? 'Corporate announcements apply to individual equities rather than index symbols.'
                    : `No recent NSE corporate announcements returned for ${symbol}.`}
                </p>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
};
