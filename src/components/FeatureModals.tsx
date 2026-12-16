import React, { useMemo, useState } from 'react';
import { CandleBar } from '../types';
import {
  ANALYSIS_SEARCH_SCANS,
  CHART_PATTERN_SCANS,
  CustomQueryFilter,
  runCustomQuery,
  runScan,
} from '../utils/scanners';
import { WATCHLIST_GROUPS } from '../data/sampleData';

/* ---------- Scanner & Custom Query Modal ---------- */
export const ScannerModal: React.FC<{
  initialScan?: string;
  initialMode?: 'pattern' | 'analysis' | 'custom';
  barsBySymbol?: Record<string, CandleBar[]>;
  onOpenSymbol: (symbol: string) => void;
  onClose: () => void;
}> = ({ initialScan, initialMode = 'pattern', barsBySymbol, onOpenSymbol, onClose }) => {
  const [mode, setMode] = useState(initialMode);
  const [scanName, setScanName] = useState(
    initialScan ?? (initialMode === 'analysis' ? ANALYSIS_SEARCH_SCANS[0] : CHART_PATTERN_SCANS[0])
  );
  const [watchlist, setWatchlist] = useState<string>('All');
  const [resultFilter, setResultFilter] = useState('');
  const [queryFilter, setQueryFilter] = useState<CustomQueryFilter>({
    priceVsMa20: 'above',
    rsiMin: 30,
    rsiMax: 75,
    minVolumeMult: 0.5,
    minChangePct: -5,
  });

  const results = useMemo(() => {
    if (mode === 'custom') return runCustomQuery(queryFilter, barsBySymbol, watchlist);
    return runScan(scanName, watchlist, barsBySymbol);
  }, [mode, scanName, watchlist, queryFilter, barsBySymbol]);

  const visibleResults = useMemo(() => {
    const q = resultFilter.trim().toLowerCase();
    if (!q) return results;
    return results.filter(
      (r) =>
        r.symbol.toLowerCase().includes(q) ||
        r.name.toLowerCase().includes(q) ||
        r.sector.toLowerCase().includes(q)
    );
  }, [results, resultFilter]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="ks-modal wide" onClick={(e) => e.stopPropagation()}>
        <div className="ks-modal-header">
          <span>GeniusStocks Scanner &amp; Custom Query</span>
          <button className="ks-close" onClick={onClose}>×</button>
        </div>
        <div className="ks-modal-body">
          <div className="tab-strip">
            <button className={`ks-btn ${mode === 'pattern' ? 'primary' : ''}`} onClick={() => { setMode('pattern'); setScanName(CHART_PATTERN_SCANS[0]); }}>
              Scan Chart Pattern
            </button>
            <button className={`ks-btn ${mode === 'analysis' ? 'primary' : ''}`} onClick={() => { setMode('analysis'); setScanName(ANALYSIS_SEARCH_SCANS[0]); }}>
              Analysis Search
            </button>
            <button className={`ks-btn ${mode === 'custom' ? 'primary' : ''}`} onClick={() => setMode('custom')}>
              Custom Query
            </button>
          </div>

          {mode !== 'custom' ? (
            <div className="scan-controls">
              <select value={scanName} onChange={(e) => setScanName(e.target.value)}>
                {(mode === 'pattern' ? CHART_PATTERN_SCANS : ANALYSIS_SEARCH_SCANS).map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
              <select value={watchlist} onChange={(e) => setWatchlist(e.target.value)}>
                <option value="All">All Symbols</option>
                {WATCHLIST_GROUPS.map((g) => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </select>
            </div>
          ) : (
            <div className="custom-query-grid">
              <label className="ks-field">
                <span>Watchlist Universe</span>
                <select value={watchlist} onChange={(e) => setWatchlist(e.target.value)}>
                  <option value="All">All Symbols</option>
                  {WATCHLIST_GROUPS.map((g) => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                </select>
              </label>
              <label className="ks-field">
                <span>Price vs MA(20)</span>
                <select value={queryFilter.priceVsMa20} onChange={(e) => setQueryFilter({ ...queryFilter, priceVsMa20: e.target.value as CustomQueryFilter['priceVsMa20'] })}>
                  <option value="any">Any</option>
                  <option value="above">Close &gt; MA(20)</option>
                  <option value="below">Close &lt; MA(20)</option>
                </select>
              </label>
              <label className="ks-field">
                <span>RSI Min</span>
                <input type="number" value={queryFilter.rsiMin} onChange={(e) => setQueryFilter({ ...queryFilter, rsiMin: Number(e.target.value) })} />
              </label>
              <label className="ks-field">
                <span>RSI Max</span>
                <input type="number" value={queryFilter.rsiMax} onChange={(e) => setQueryFilter({ ...queryFilter, rsiMax: Number(e.target.value) })} />
              </label>
              <label className="ks-field">
                <span>Min Vol Mult</span>
                <input type="number" step="0.1" value={queryFilter.minVolumeMult} onChange={(e) => setQueryFilter({ ...queryFilter, minVolumeMult: Number(e.target.value) })} />
              </label>
              <label className="ks-field">
                <span>Min Chg %</span>
                <input type="number" step="0.5" value={queryFilter.minChangePct} onChange={(e) => setQueryFilter({ ...queryFilter, minChangePct: Number(e.target.value) })} />
              </label>
            </div>
          )}

          <div className="scan-summary-bar">
            <span>
              Showing {visibleResults.length} of {results.length} matches ({watchlist === 'All' ? 'All Symbols' : watchlist})
            </span>
            <input
              type="text"
              className="scan-filter-input"
              placeholder="Filter results by symbol or sector..."
              value={resultFilter}
              onChange={(e) => setResultFilter(e.target.value)}
            />
          </div>

          <div className="scan-table-wrap">
            <table className="ks-table">
              <thead>
                <tr>
                  <th>Symbol</th>
                  <th>Sector</th>
                  <th>Close</th>
                  <th>Chg %</th>
                  <th>Signal</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {visibleResults.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', opacity: 0.7, padding: '16px' }}>
                      No symbols matched the current scan filters.
                    </td>
                  </tr>
                ) : (
                  visibleResults.map((r) => (
                    <tr key={r.symbol}>
                      <td><b>{r.symbol}</b></td>
                      <td>{r.sector}</td>
                      <td>{r.lastClose.toFixed(2)}</td>
                      <td style={{ color: r.changePct >= 0 ? '#26A69A' : '#EF5350' }}>
                        {r.changePct >= 0 ? '+' : ''}{r.changePct.toFixed(2)}%
                      </td>
                      <td>{r.signal}</td>
                      <td>
                        <button className="ks-btn small" onClick={() => { onOpenSymbol(r.symbol); onClose(); }}>
                          Open Chart
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};

/* ---------- Risk Calculator Modal (riskcalclator.baml) ---------- */
export const RiskCalculatorModal: React.FC<{
  defaultEntry: number;
  onClose: () => void;
}> = ({ defaultEntry, onClose }) => {
  const [capital, setCapital] = useState(500000);
  const [riskPct, setRiskPct] = useState(1.5);
  const [entry, setEntry] = useState(defaultEntry);
  const [stopLoss, setStopLoss] = useState(Number((defaultEntry * 0.96).toFixed(2)));
  const [target, setTarget] = useState(Number((defaultEntry * 1.08).toFixed(2)));

  const riskAmt = (capital * riskPct) / 100;
  const perShareRisk = Math.max(0.01, Math.abs(entry - stopLoss));
  const qty = Math.floor(riskAmt / perShareRisk);
  const reward = Math.abs(target - entry) * qty;
  const rr = perShareRisk > 0 ? Math.abs(target - entry) / perShareRisk : 0;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="ks-modal" onClick={(e) => e.stopPropagation()}>
        <div className="ks-modal-header">
          <span>Risk Calculator</span>
          <button className="ks-close" onClick={onClose}>×</button>
        </div>
        <div className="ks-modal-body">
          <div className="custom-query-grid">
            <label className="ks-field"><span>Trading Capital (₹)</span><input type="number" value={capital} onChange={(e) => setCapital(Number(e.target.value))} /></label>
            <label className="ks-field"><span>Risk per Trade (%)</span><input type="number" step="0.25" value={riskPct} onChange={(e) => setRiskPct(Number(e.target.value))} /></label>
            <label className="ks-field"><span>Entry Price</span><input type="number" step="0.5" value={entry} onChange={(e) => setEntry(Number(e.target.value))} /></label>
            <label className="ks-field"><span>Stop Loss</span><input type="number" step="0.5" value={stopLoss} onChange={(e) => setStopLoss(Number(e.target.value))} /></label>
            <label className="ks-field"><span>Target Price</span><input type="number" step="0.5" value={target} onChange={(e) => setTarget(Number(e.target.value))} /></label>
          </div>
          <div className="risk-summary">
            <div><span>Max Risk Amount:</span><b>₹{riskAmt.toFixed(0)}</b></div>
            <div><span>Recommended Qty:</span><b>{qty} shares</b></div>
            <div><span>Position Value:</span><b>₹{(qty * entry).toFixed(0)}</b></div>
            <div><span>Potential Profit:</span><b style={{ color: '#26A69A' }}>₹{reward.toFixed(0)}</b></div>
            <div><span>Reward : Risk Ratio:</span><b>{rr.toFixed(2)} : 1</b></div>
          </div>
        </div>
        <div className="ks-modal-footer">
          <button className="ks-btn primary" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
};

/* ---------- Gann Pivots & Analytics Modal ---------- */
export const AnalyticsModal: React.FC<{
  symbol: string;
  bars: CandleBar[];
  onClose: () => void;
}> = ({ symbol, bars, onClose }) => {
  const last = bars[bars.length - 1];
  const pp = (last.high + last.low + last.close) / 3;
  const r1 = 2 * pp - last.low;
  const s1 = 2 * pp - last.high;
  const r2 = pp + (last.high - last.low);
  const s2 = pp - (last.high - last.low);
  const gannUp = Math.pow(Math.sqrt(last.close) + 0.125, 2);
  const gannDn = Math.pow(Math.sqrt(last.close) - 0.125, 2);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="ks-modal" onClick={(e) => e.stopPropagation()}>
        <div className="ks-modal-header">
          <span>Gann Pivots &amp; Range Analysis — {symbol}</span>
          <button className="ks-close" onClick={onClose}>×</button>
        </div>
        <div className="ks-modal-body">
          <div className="risk-summary">
            <div><span>Last Close ({last.date}):</span><b>{last.close.toFixed(2)}</b></div>
            <div><span>Pivot Point (PP):</span><b>{pp.toFixed(2)}</b></div>
            <div><span>Resistance R1 / R2:</span><b style={{ color: '#26A69A' }}>{r1.toFixed(2)} / {r2.toFixed(2)}</b></div>
            <div><span>Support S1 / S2:</span><b style={{ color: '#EF5350' }}>{s1.toFixed(2)} / {s2.toFixed(2)}</b></div>
            <div><span>Gann Square +45°:</span><b>{gannUp.toFixed(2)}</b></div>
            <div><span>Gann Square -45°:</span><b>{gannDn.toFixed(2)}</b></div>
          </div>
        </div>
        <div className="ks-modal-footer">
          <button className="ks-btn primary" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
};

/* ---------- Data Import / Update Modal (dataupdate.baml, importsymbols.baml) ---------- */
export const DataImportModal: React.FC<{
  onImportBars: (symbol: string, bars: CandleBar[]) => void;
  onClose: () => void;
}> = ({ onImportBars, onClose }) => {
  const [symName, setSymName] = useState('CUSTOM_SYM');
  const [status, setStatus] = useState('');

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const lines = text.trim().split(/\r?\n/);
    const parsed: CandleBar[] = [];
    for (const ln of lines) {
      const parts = ln.split(',').map((s) => s.trim());
      if (parts.length < 6) continue;
      const o = parseFloat(parts[1]), h = parseFloat(parts[2]), l = parseFloat(parts[3]), c = parseFloat(parts[4]), v = parseFloat(parts[5]);
      const oi = parts[6] ? parseFloat(parts[6]) : 0;
      if (Number.isFinite(o) && Number.isFinite(c)) {
        parsed.push({ date: parts[0], open: o, high: h, low: l, close: c, volume: v, oi });
      }
    }
    if (parsed.length > 0) {
      const cleanSym = symName.trim().toUpperCase() || file.name.replace(/\.[^.]+$/, '').toUpperCase();
      onImportBars(cleanSym, parsed);
      setStatus(`Imported ${parsed.length} OHLCV bars for ${cleanSym}!`);
    } else {
      setStatus('No valid Date,O,H,L,C,V[,OI] rows found.');
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="ks-modal" onClick={(e) => e.stopPropagation()}>
        <div className="ks-modal-header">
          <span>Import Symbols / Update EOD Data</span>
          <button className="ks-close" onClick={onClose}>×</button>
        </div>
        <div className="ks-modal-body">
          <p className="muted-note">
            Load any GeniusStocks <code>.txt</code> or <code>.csv</code> file formatted as{' '}
            <code>Date,Open,High,Low,Close,Volume,OI</code>.
          </p>
          <label className="ks-field">
            <span>Symbol Name</span>
            <input type="text" value={symName} onChange={(e) => setSymName(e.target.value)} />
          </label>
          <input type="file" accept=".txt,.csv" onChange={handleFile} />
          {status && <p className="status-ok">{status}</p>}
        </div>
        <div className="ks-modal-footer">
          <button className="ks-btn primary" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
};
