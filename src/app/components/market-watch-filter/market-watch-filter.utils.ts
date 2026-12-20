export type PriceSortOrder = 'none' | 'asc' | 'desc';

export interface PriceRangeFilter {
  min: string;
  max: string;
}

export const PRICE_PRESETS: { label: string; min: string; max: string }[] = [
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
