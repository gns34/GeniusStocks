import React from 'react';
import { ArrowDownIcon, ArrowUpIcon } from './Icons';

export type PriceSortOrder = 'none' | 'asc' | 'desc';

export interface PriceRangeFilter {
  min: string;
  max: string;
}

const PRICE_PRESETS: { label: string; min: string; max: string }[] = [
  { label: '< 500', min: '', max: '500' },
  { label: '500–2k', min: '500', max: '2000' },
  { label: '2k–5k', min: '2000', max: '5000' },
  { label: '5k+', min: '5000', max: '' },
];

export function parsePriceBound(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return parsed;
}

export function filterAndSortSymbols<T extends { symbol: string }>(
  items: T[],
  getPrice: (symbol: string) => number | undefined,
  range: PriceRangeFilter,
  sortOrder: PriceSortOrder
): T[] {
  const minVal = parsePriceBound(range.min);
  const maxVal = parsePriceBound(range.max);
  const hasRange = minVal !== null || maxVal !== null;

  const filtered = hasRange
    ? items.filter((item) => {
        const price = getPrice(item.symbol);
        if (price === undefined || !Number.isFinite(price)) return false;
        if (minVal !== null && price < minVal) return false;
        if (maxVal !== null && price > maxVal) return false;
        return true;
      })
    : items;

  if (sortOrder === 'none') {
    return filtered;
  }

  return [...filtered].sort((a, b) => {
    const priceA = getPrice(a.symbol) ?? 0;
    const priceB = getPrice(b.symbol) ?? 0;
    const diff = sortOrder === 'asc' ? priceA - priceB : priceB - priceA;
    return diff !== 0 ? diff : a.symbol.localeCompare(b.symbol);
  });
}

interface MarketWatchFilterPanelProps {
  range: PriceRangeFilter;
  sortOrder: PriceSortOrder;
  onRangeChange: (next: PriceRangeFilter) => void;
  onSortOrderChange: (next: PriceSortOrder) => void;
  onReset: () => void;
  onClose: () => void;
}

export const MarketWatchFilterPanel: React.FC<MarketWatchFilterPanelProps> = ({
  range,
  sortOrder,
  onRangeChange,
  onSortOrderChange,
  onReset,
  onClose,
}) => {
  const minVal = parsePriceBound(range.min);
  const maxVal = parsePriceBound(range.max);
  const isInvalidRange = minVal !== null && maxVal !== null && minVal > maxVal;
  const hasAnyFilter =
    sortOrder !== 'none' || range.min.trim() !== '' || range.max.trim() !== '';

  return (
    <div
      className="ks-mw-filter-panel"
      role="region"
      aria-label="Price range and sort order filter"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="ks-mw-filter-head">
        <span>Price Filter &amp; Order</span>
        {hasAnyFilter && (
          <button
            type="button"
            className="ks-mw-filter-reset"
            onClick={onReset}
            title="Clear price filter and sort order"
          >
            Reset
          </button>
        )}
      </div>

      <div className="ks-mw-filter-inputs">
        <label className="ks-mw-filter-field">
          <span>Min</span>
          <input
            type="number"
            min={0}
            step="any"
            placeholder="0"
            value={range.min}
            aria-label="Minimum price"
            onChange={(e) => onRangeChange({ ...range, min: e.target.value })}
          />
        </label>
        <span className="ks-mw-filter-dash">–</span>
        <label className="ks-mw-filter-field">
          <span>Max</span>
          <input
            type="number"
            min={0}
            step="any"
            placeholder="Any"
            value={range.max}
            aria-label="Maximum price"
            onChange={(e) => onRangeChange({ ...range, max: e.target.value })}
          />
        </label>
      </div>

      {isInvalidRange && (
        <div className="ks-mw-filter-warn" role="alert">
          Min price exceeds Max price
        </div>
      )}

      <div className="ks-mw-filter-presets" role="group" aria-label="Quick price ranges">
        {PRICE_PRESETS.map((preset) => {
          const isSelected = range.min === preset.min && range.max === preset.max;
          return (
            <button
              key={preset.label}
              type="button"
              className={`ks-mw-chip ${isSelected ? 'active' : ''}`}
              aria-pressed={isSelected}
              onClick={() =>
                onRangeChange(
                  isSelected ? { min: '', max: '' } : { min: preset.min, max: preset.max }
                )
              }
            >
              {preset.label}
            </button>
          );
        })}
      </div>

      <div className="ks-mw-sort-group" role="group" aria-label="Sort by price">
        <button
          type="button"
          className={`ks-mw-sort-btn ${sortOrder === 'none' ? 'active' : ''}`}
          aria-pressed={sortOrder === 'none'}
          title="Default watchlist order"
          onClick={() => onSortOrderChange('none')}
        >
          Default
        </button>
        <button
          type="button"
          className={`ks-mw-sort-btn ${sortOrder === 'asc' ? 'active' : ''}`}
          aria-pressed={sortOrder === 'asc'}
          title="Sort price ascending (Low to High)"
          onClick={() => onSortOrderChange('asc')}
        >
          <ArrowUpIcon size={11} /> Asc
        </button>
        <button
          type="button"
          className={`ks-mw-sort-btn ${sortOrder === 'desc' ? 'active' : ''}`}
          aria-pressed={sortOrder === 'desc'}
          title="Sort price descending (High to Low)"
          onClick={() => onSortOrderChange('desc')}
        >
          <ArrowDownIcon size={11} /> Desc
        </button>
      </div>
    </div>
  );
};
