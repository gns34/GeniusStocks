import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { IndianMarketApiStatus } from '../types';
import { fetchIndianMarketStatus } from '../services/marketClient';
import { evaluateIndianMarketStatus, getIstParts } from '../utils/indianMarketTime';

export const MarketClock: React.FC = () => {
  const [now, setNow] = useState<Date>(() => new Date());
  const [liveApi, setLiveApi] = useState<IndianMarketApiStatus | null>(null);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  const loadMarketStatus = useCallback(async (forceRefresh = false, signal?: AbortSignal) => {
    try {
      if (forceRefresh) setRefreshing(true);
      const data = await fetchIndianMarketStatus({ refresh: forceRefresh, signal });
      setLiveApi(data);
    } catch {
      // Fall back to deterministic IST schedule + built-in NSE holiday calendar
    } finally {
      if (forceRefresh) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const tick = () => setNow(new Date());
    const id = window.setInterval(tick, 1000);
    const onVisibility = () => {
      if (!document.hidden) tick();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadMarketStatus(false, controller.signal);

    const pollId = window.setInterval(() => {
      const ist = getIstParts(new Date());
      const nearMarketWindow =
        !ist.isWeekend &&
        ist.secondsSinceMidnight >= 8 * 3600 + 55 * 60 &&
        ist.secondsSinceMidnight <= 15 * 3600 + 40 * 60;
      if (nearMarketWindow) {
        loadMarketStatus(false);
      }
    }, 60_000);

    const slowPollId = window.setInterval(() => {
      loadMarketStatus(false);
    }, 5 * 60_000);

    return () => {
      controller.abort();
      window.clearInterval(pollId);
      window.clearInterval(slowPollId);
    };
  }, [loadMarketStatus]);

  useEffect(() => {
    if (!popoverOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setPopoverOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPopoverOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [popoverOpen]);

  const ist = useMemo(() => getIstParts(now), [now]);
  const status = useMemo(
    () => evaluateIndianMarketStatus(now, ist, liveApi),
    [now, ist, liveApi]
  );

  return (
    <div
      ref={wrapRef}
      className="ks-market-clock-wrap"
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        className={`ks-market-live-btn ${status.isOpen ? 'is-live' : 'is-closed'}`}
        onClick={() => setPopoverOpen((v) => !v)}
        title={`${status.reason} • ${ist.dateLabel} ${ist.timeStr} IST`}
        aria-label={`India Market Status: ${status.reason}. Time: ${ist.timeStr} IST`}
        aria-expanded={popoverOpen}
      >
        <span className="ks-live-dot" aria-hidden="true" />
        <span className="ks-live-label">{status.badgeText}</span>
      </button>

      <span
        className="ks-ist-clock"
        title={`India Stock Market Time (IST): ${ist.dateLabel}`}
      >
        {ist.timeStr} <span className="ks-ist-tz">IST</span>
      </span>

      {popoverOpen && (
        <div
          className="ks-market-popover"
          role="dialog"
          aria-label="India Stock Market Status"
        >
          <div className="ks-market-popover-head">
            <span className={`ks-market-live-btn ${status.isOpen ? 'is-live' : 'is-closed'}`}>
              <span className="ks-live-dot" aria-hidden="true" />
              <span className="ks-live-label">{status.badgeText}</span>
            </span>
            <span className="ks-market-source">{status.sourceLabel}</span>
          </div>

          <div className="ks-market-popover-time">
            <div>{ist.timeStr} IST</div>
            <div className="ks-sym-sub">{ist.dateLabel}</div>
          </div>

          <div className="ks-kv-list">
            <div>
              <span>Status</span>
              <b>{status.reason}</b>
            </div>
            <div>
              <span>NSE / BSE Hours</span>
              <b>09:15 – 15:30 IST (Mon–Fri)</b>
            </div>
            {status.nextHoliday && (
              <div>
                <span>{status.holidayName ? 'Today Holiday' : 'Next Holiday'}</span>
                <b>
                  {status.nextHoliday.date} ({status.nextHoliday.name})
                </b>
              </div>
            )}
          </div>

          <button
            type="button"
            className="ks-btn small ks-market-refresh-btn"
            disabled={refreshing}
            onClick={() => loadMarketStatus(true)}
          >
            {refreshing ? 'Refreshing...' : 'Refresh NSE Status'}
          </button>
        </div>
      )}
    </div>
  );
};
