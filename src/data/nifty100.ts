import { SymbolMeta } from '../types';
import { NIFTY_500_SYMBOLS } from './nifty500';

export const NIFTY_100_SYMBOLS: SymbolMeta[] = NIFTY_500_SYMBOLS.filter((s) =>
  s.watchlists.includes('NIFTY 100')
);
