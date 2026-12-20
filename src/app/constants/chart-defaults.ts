import {
  ChartSettings,
  ChartSheet,
  DrawingProps,
  DrawingToolType,
  SkinSettings,
} from '../../types';
import { defaultIndicator } from '../../utils/indicators';

export interface ThemePreset {
  id: string;
  name: string;
  mode: 'dark' | 'light';
  description: string;
  skin: SkinSettings;
}

export const DARK_SKIN: SkinSettings = {
  preset: 'dark',
  chartBackground: '#131722',
  indicatorBackground: '#131722',
  toolbarColor: '#1E2130',
  buttonsBackground: '#2A2E39',
  buttonsForeground: '#D1D4DC',
  tickColor: '#B2B5BE',
  upCandle: '#26A69A',
  downCandle: '#EF5350',
  applyToAllSheets: true,
};

export const LIGHT_SKIN: SkinSettings = {
  preset: 'light',
  chartBackground: '#FDFDFD',
  indicatorBackground: '#F8F9FA',
  toolbarColor: '#F0F3FA',
  buttonsBackground: '#E0E3EB',
  buttonsForeground: '#333333',
  tickColor: '#666666',
  upCandle: '#107C10',
  downCandle: '#E81123',
  applyToAllSheets: true,
};

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'dark',
    name: 'Trading Dark',
    mode: 'dark',
    description: 'Classic charcoal trading desk',
    skin: DARK_SKIN,
  },
  {
    id: 'midnight',
    name: 'Midnight Navy',
    mode: 'dark',
    description: 'Deep ocean blue with mint & rose',
    skin: {
      preset: 'midnight',
      chartBackground: '#0B1020',
      indicatorBackground: '#0E1529',
      toolbarColor: '#111A30',
      buttonsBackground: '#1B2744',
      buttonsForeground: '#E2E8F0',
      tickColor: '#94A3B8',
      upCandle: '#00E5A3',
      downCandle: '#FF5C7A',
      applyToAllSheets: true,
    },
  },
  {
    id: 'nord',
    name: 'Nord Frost',
    mode: 'dark',
    description: 'Arctic slate & muted glacier tones',
    skin: {
      preset: 'nord',
      chartBackground: '#2E3440',
      indicatorBackground: '#272C36',
      toolbarColor: '#242933',
      buttonsBackground: '#3B4252',
      buttonsForeground: '#ECEFF4',
      tickColor: '#D8DEE9',
      upCandle: '#8FBCBB',
      downCandle: '#BF616A',
      applyToAllSheets: true,
    },
  },
  {
    id: 'tokyo',
    name: 'Tokyo Night',
    mode: 'dark',
    description: 'Indigo twilight with crisp lime & coral',
    skin: {
      preset: 'tokyo',
      chartBackground: '#1A1B26',
      indicatorBackground: '#161720',
      toolbarColor: '#16161E',
      buttonsBackground: '#292E42',
      buttonsForeground: '#C0CAF5',
      tickColor: '#9AA5CE',
      upCandle: '#9ECE6A',
      downCandle: '#F7768E',
      applyToAllSheets: true,
    },
  },
  {
    id: 'terminal',
    name: 'Terminal Amber',
    mode: 'dark',
    description: 'High-contrast OLED black & amber ticks',
    skin: {
      preset: 'terminal',
      chartBackground: '#090B0E',
      indicatorBackground: '#0D1015',
      toolbarColor: '#12151C',
      buttonsBackground: '#1E232E',
      buttonsForeground: '#F3F4F6',
      tickColor: '#FFB000',
      upCandle: '#00D67F',
      downCandle: '#FF3B5C',
      applyToAllSheets: true,
    },
  },
  {
    id: 'monokai',
    name: 'Monokai Pro',
    mode: 'dark',
    description: 'Warm espresso dark with vivid accents',
    skin: {
      preset: 'monokai',
      chartBackground: '#1E1F1C',
      indicatorBackground: '#191A17',
      toolbarColor: '#272822',
      buttonsBackground: '#3E3D32',
      buttonsForeground: '#F8F8F2',
      tickColor: '#CFCFC2',
      upCandle: '#A6E22E',
      downCandle: '#F92672',
      applyToAllSheets: true,
    },
  },
  {
    id: 'light',
    name: 'Classic Light',
    mode: 'light',
    description: 'Crisp white & traditional green/red',
    skin: LIGHT_SKIN,
  },
  {
    id: 'slate-light',
    name: 'Cool Slate',
    mode: 'light',
    description: 'Soft ice gray with teal & crimson',
    skin: {
      preset: 'slate-light',
      chartBackground: '#F1F5F9',
      indicatorBackground: '#E8EEF5',
      toolbarColor: '#E2E8F0',
      buttonsBackground: '#CBD5E1',
      buttonsForeground: '#0F172A',
      tickColor: '#475569',
      upCandle: '#0D9488',
      downCandle: '#E11D48',
      applyToAllSheets: true,
    },
  },
  {
    id: 'solarized-light',
    name: 'Solarized Light',
    mode: 'light',
    description: 'Low-glare cream & balanced contrast',
    skin: {
      preset: 'solarized-light',
      chartBackground: '#FDF6E3',
      indicatorBackground: '#F5EEDB',
      toolbarColor: '#EEE8D5',
      buttonsBackground: '#E1DAC6',
      buttonsForeground: '#073642',
      tickColor: '#586E75',
      upCandle: '#2AA198',
      downCandle: '#DC322F',
      applyToAllSheets: true,
    },
  },
  {
    id: 'warm-paper',
    name: 'Warm Paper',
    mode: 'light',
    description: 'Editorial parchment easy on the eyes',
    skin: {
      preset: 'warm-paper',
      chartBackground: '#F7F3EB',
      indicatorBackground: '#EFEAE0',
      toolbarColor: '#EDE6D8',
      buttonsBackground: '#DDD4C3',
      buttonsForeground: '#292524',
      tickColor: '#57534E',
      upCandle: '#15803D',
      downCandle: '#B91C1C',
      applyToAllSheets: true,
    },
  },
];

export function isLightHexColor(hex: string): boolean | null {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return null;
  let raw = match[1];
  if (raw.length === 3) {
    raw = raw
      .split('')
      .map((c) => c + c)
      .join('');
  }
  const r = parseInt(raw.slice(0, 2), 16);
  const g = parseInt(raw.slice(2, 4), 16);
  const b = parseInt(raw.slice(4, 6), 16);
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 140;
}

export function isLightSkin(skin: SkinSettings): boolean {
  const byLum = isLightHexColor(skin.chartBackground);
  if (byLum !== null) return byLum;
  return skin.preset === 'light' || skin.preset.endsWith('-light');
}

export const DEFAULT_CHART_SETTINGS: ChartSettings = {
  maxCandles: 120,
  chartStyle: 'candles',
  showGrid: true,
  showVolume: true,
  showCrosshair: true,
  dataType: 'EOD',
  timeframe: 'D',
};

export const DEFAULT_DRAWING_PROPS: DrawingProps = {
  color: '#2962FF',
  thickness: 2,
  dashed: false,
  opacity: 1,
  extendLeft: false,
  extendRight: true,
  fib236: true,
  fib382: true,
  fib618: true,
  fib786: true,
};

export const GENIUSSTOCKS_SHEETS: { title: string; symbol: string }[] = [
  { title: 'Tab1', symbol: 'RELIANCE' },
  { title: 'Tab2', symbol: 'TCS' },
  { title: 'LT H/L', symbol: 'HDFCBANK' },
  { title: 'DB', symbol: 'INFY' },
  { title: 'DT', symbol: 'ICICIBANK' },
  { title: 'TB', symbol: 'SBIN' },
  { title: 'TT', symbol: 'TATAMOTORS' },
  { title: 'Tab8', symbol: 'ITC' },
  { title: 'Harmonic', symbol: 'NIFTY50' },
  { title: 'CD', symbol: 'BANKNIFTY' },
  { title: 'CHP3', symbol: 'BAJFINANCE' },
  { title: 'CHP6', symbol: 'TATASTEEL' },
  { title: '4th Wave', symbol: 'HINDUNILVR' },
];

export const TIMEFRAMES: { label: string; value: ChartSettings['timeframe']; title: string }[] = [
  { label: '5', value: '5m', title: '5 Min' },
  { label: '15', value: '15m', title: '15 Min' },
  { label: '1H', value: '1H', title: '1 Hour' },
  { label: 'D', value: 'D', title: 'Daily Chart' },
  { label: 'W', value: 'W', title: 'Weekly Chart' },
];

export const RIGHT_DRAW_TOOLS: { id: DrawingToolType; label: string; short: string }[] = [
  { id: 'cursor', label: 'Select / Crosshair', short: '✛' },
  { id: 'rect', label: 'Add Rectangle', short: '▭' },
  { id: 'text', label: 'Write Text', short: 'T' },
  { id: 'triangle', label: 'Draw Triangle', short: '△' },
  { id: 'hline', label: 'Draw Horizontal Line', short: '─' },
  { id: 'vline', label: 'Draw Vertical Line', short: '│' },
  { id: 'tline', label: 'Draw Trend Line', short: '╱' },
  { id: 'ellipse', label: 'Draw Ellipse', short: '◯' },
  { id: 'fib', label: 'Fibonacci Retracement', short: 'Fib' },
];

export const MA_ANALYSIS_ITEMS = [
  'MA Slope',
  'Moving Average Crossover',
  'MA Band Query',
  'Price and MA Crossover',
  'MA Convergance',
  'MA SAR Query',
  'MA Price Difference',
  'MA-BB-Price Convergence',
];

export function createSheet(title: string, symbol: string): ChartSheet {
  return {
    id: `sheet_${title}_${Math.random().toString(36).slice(2, 6)}`,
    title,
    symbol,
    skin: { ...LIGHT_SKIN },
    chartSettings: { ...DEFAULT_CHART_SETTINGS },
    indicators: [defaultIndicator('MA')],
    drawings: [],
  };
}
