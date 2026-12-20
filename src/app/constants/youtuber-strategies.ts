import { IndicatorConfig, IndicatorKind } from '../../types';
import {
  defaultIndicator,
  formatIndicatorTitle,
  normalizeIndicatorConfig,
} from '../../utils/indicators';

export type StrategyStyle = 'Swing' | 'Intraday' | 'Scalping' | 'Trend' | 'Reversal' | 'SSRN';

export interface StrategyIndicatorSpec {
  kind: IndicatorKind;
  overrides?: Partial<IndicatorConfig>;
}

export interface YoutuberStrategy {
  id: string;
  creator: string;
  title: string;
  style: StrategyStyle;
  timeframes: string;
  summary: string;
  rules: string[];
  indicators: StrategyIndicatorSpec[];
}

export const YOUTUBER_STRATEGIES: YoutuberStrategy[] = [
  {
    id: 'sb-44ma',
    creator: 'Siddharth Bhanushali',
    title: '44 Moving Average Swing Setup',
    style: 'Swing',
    timeframes: 'Daily / Weekly',
    summary: 'Rising 44 SMA bounce strategy with RSI momentum filter for positional equity swings.',
    rules: [
      'Confirm the 44 SMA is sloping upwards on Daily/Weekly chart.',
      'Wait for a bullish green candle taking support near or bouncing off the 44 SMA.',
      'Enter above the trigger candle high with stop-loss below its low (1:2+ R:R).',
    ],
    indicators: [
      { kind: 'MA', overrides: { length: 44, maType: 'SMA', color: '#2962FF' } },
      { kind: 'RSI', overrides: { length: 14, param2: 70, param3: 30, color: '#7E57C2' } },
    ],
  },
  {
    id: 'pos-5ema',
    creator: 'Power of Stocks (Subasish Pani)',
    title: '5 EMA Alert Candle Reversal',
    style: 'Intraday',
    timeframes: '5m / 15m / Daily',
    summary: 'Mean-reversion alert candle setup when price stretches completely away from 5 EMA.',
    rules: [
      'For Shorts: look for a candle whose Low is completely above the 5 EMA (not touching).',
      'Enter short when the next candle breaks below the alert candle Low; SL at alert High.',
      'Use 20 EMA + RSI (14) to gauge broader intraday trend context.',
    ],
    indicators: [
      { kind: 'MA', overrides: { length: 5, maType: 'EMA', color: '#EF5350' } },
      { kind: 'MA', overrides: { length: 20, maType: 'EMA', color: '#2962FF' } },
      { kind: 'RSI', overrides: { length: 14, param2: 70, param3: 30, color: '#7E57C2' } },
    ],
  },
  {
    id: 'bb-vwap-20ema',
    creator: 'Booming Bulls (Anish Singh Thakur)',
    title: '20 EMA + VWAP + RSI Intraday',
    style: 'Intraday',
    timeframes: '5m / 15m',
    summary: 'Institutional intraday trend setup combining VWAP anchor with 20 EMA and RSI 60/40.',
    rules: [
      'Bullish bias when price trades above both VWAP and rising 20 EMA with RSI > 60.',
      'Bearish bias when price stays below VWAP and 20 EMA with RSI < 40.',
      'Look for pullback rejections at VWAP or 20 EMA for high-probability entries.',
    ],
    indicators: [
      { kind: 'MA', overrides: { length: 20, maType: 'EMA', color: '#FF6D00' } },
      { kind: 'VWAP', overrides: { param2: 0, color: '#2962FF' } },
      { kind: 'RSI', overrides: { length: 14, param2: 60, param3: 40, color: '#7E57C2' } },
    ],
  },
  {
    id: 'gt-9-15-ema',
    creator: 'Ghanshyam Tech',
    title: '9 / 15 EMA + Pivot Scalping',
    style: 'Scalping',
    timeframes: '5m / 15m',
    summary: 'Fast index & stock scalping using 9/15 EMA crossovers aligned with Classic Pivots.',
    rules: [
      'Watch for 9 EMA crossing above/below 15 EMA near Classic Pivot Point levels.',
      'Confirm strong breakout/breakdown candle near P, R1, or S1.',
      'Trail stops quickly behind the 15 EMA during momentum bursts.',
    ],
    indicators: [
      { kind: 'MA', overrides: { length: 9, maType: 'EMA', color: '#26C6DA' } },
      { kind: 'MA', overrides: { length: 15, maType: 'EMA', color: '#FF6D00' } },
      { kind: 'PIVOT', overrides: { length: 20, param2: 2, pivotType: 'classic', color: '#AB47BC' } },
    ],
  },
  {
    id: 'prt-golden-cross',
    creator: 'Pushkar Raj Thakur',
    title: '50 / 200 EMA Golden Cross + RSI',
    style: 'Trend',
    timeframes: 'Daily / 1H',
    summary: 'Classic institutional Golden Cross & Death Cross momentum confirmation.',
    rules: [
      'Bullish Golden Cross triggers when 50 EMA crosses above 200 EMA.',
      'Confirm momentum strength with RSI holding above 50.',
      'Use pullbacks toward the 50 EMA as trend-continuation zones.',
    ],
    indicators: [
      { kind: 'MA', overrides: { length: 50, maType: 'EMA', color: '#26A69A' } },
      { kind: 'MA', overrides: { length: 200, maType: 'EMA', color: '#AB47BC' } },
      { kind: 'RSI', overrides: { length: 14, param2: 70, param3: 30, color: '#7E57C2' } },
    ],
  },
  {
    id: 'rr-44-200-bb',
    creator: 'CA Rachana Ranade',
    title: '44 & 200 SMA + Bollinger Swing',
    style: 'Swing',
    timeframes: 'Daily / Weekly',
    summary: 'Long-term trend filter (200 SMA) paired with 44 SMA and Bollinger Band squeezes.',
    rules: [
      'Trade bullish setups when price is above the 200 SMA and 44 SMA.',
      'Look for Bollinger Band contraction (squeeze) followed by an upper-band expansion.',
      'Use the middle band (20 SMA) and 44 SMA as trailing support.',
    ],
    indicators: [
      { kind: 'MA', overrides: { length: 44, maType: 'SMA', color: '#2962FF' } },
      { kind: 'MA', overrides: { length: 200, maType: 'SMA', color: '#AB47BC' } },
      { kind: 'BB', overrides: { length: 20, param2: 2, color: '#FF9800' } },
    ],
  },
  {
    id: 'twt-supertrend-macd',
    creator: 'Trade With Trend',
    title: 'Supertrend + MACD Momentum Rider',
    style: 'Trend',
    timeframes: '15m / 1H / Daily',
    summary: 'Dual-confirmation trend system pairing Supertrend (10, 3) with MACD crossovers.',
    rules: [
      'Enter long when Supertrend flips green and price holds above 20 EMA.',
      'Confirm entry when MACD line crosses above Signal line with rising histogram.',
      'Exit or reverse when Supertrend flips bearish.',
    ],
    indicators: [
      { kind: 'SUPERTREND', overrides: { length: 10, param2: 3, color: '#26A69A', secondaryColor: '#EF5350' } },
      { kind: 'MA', overrides: { length: 20, maType: 'EMA', color: '#FF9800' } },
      { kind: 'MACD', overrides: { fastLength: 12, slowLength: 26, signalLength: 9, color: '#2962FF' } },
    ],
  },
  {
    id: 'rt-trend-atr',
    creator: 'Rayner Teo',
    title: '20 / 50 EMA Pullback + ATR Stop',
    style: 'Swing',
    timeframes: 'Daily / 4H / 1H',
    summary: 'High-R:R trend following using 20/50 EMA value zone and ATR volatility stop sizing.',
    rules: [
      'Identify a clean trend where 20 EMA stays above 50 EMA.',
      'Enter on rejection candles inside the 20–50 EMA pullback value zone.',
      'Place stop-loss 1.5x ATR away from swing structure to avoid noise.',
    ],
    indicators: [
      { kind: 'MA', overrides: { length: 20, maType: 'EMA', color: '#2962FF' } },
      { kind: 'MA', overrides: { length: 50, maType: 'EMA', color: '#FF6D00' } },
      { kind: 'ATR', overrides: { length: 14, color: '#FF7043' } },
    ],
  },
  {
    id: 'tl-bb-rsi-stoch',
    creator: 'TradingLab',
    title: 'Bollinger + RSI + Stochastic Reversal',
    style: 'Reversal',
    timeframes: '15m / 1H / Daily',
    summary: 'Triple-oscillator exhaustion setup for catching range reversals at band extremes.',
    rules: [
      'Wait for price to tag or pierce the lower/upper Bollinger Band.',
      'Confirm oversold (< 30 RSI and < 20 Stochastic) or overbought (> 70 / > 80).',
      'Enter on Stochastic %K/%D crossover back inside the band toward the midline.',
    ],
    indicators: [
      { kind: 'BB', overrides: { length: 20, param2: 2, color: '#FF9800' } },
      { kind: 'RSI', overrides: { length: 14, param2: 70, param3: 30, color: '#7E57C2' } },
      { kind: 'SCO', overrides: { length: 14, smoothK: 1, smoothD: 3, param2: 80, param3: 20, color: '#2962FF' } },
    ],
  },
  {
    id: 'ichimoku-adx-breakout',
    creator: 'Chart Guys / Momentum',
    title: 'Ichimoku Cloud + ADX Breakout',
    style: 'Trend',
    timeframes: '1H / Daily',
    summary: 'Breakout confirmation above Kumo Cloud backed by ADX > 25 trend strength.',
    rules: [
      'Look for price breaking cleanly above the Ichimoku Kumo cloud with Tenkan > Kijun.',
      'Confirm strong trend expansion when ADX rises above 25 and +DI > -DI.',
      'Trail stop below Kijun-sen or opposite cloud edge.',
    ],
    indicators: [
      { kind: 'ICHIMOKU', overrides: { length: 9, param2: 26, param3: 52, color: '#2962FF' } },
      { kind: 'ADX', overrides: { length: 14, adxSmoothing: 14, param2: 25, color: '#26C6DA' } },
    ],
  },
  {
    id: 'abhishek-kar-ema-obv',
    creator: 'Abhishek Kar',
    title: '9 / 21 EMA + OBV Volume Breakout',
    style: 'Swing',
    timeframes: '15m / 1H / Daily',
    summary: 'Short-term EMA crossover backed by rising On-Balance Volume accumulation.',
    rules: [
      'Wait for 9 EMA to cross above 21 EMA after tight consolidation.',
      'Confirm smart-money accumulation with OBV making higher highs.',
      'Exit if price closes decisively below the 21 EMA.',
    ],
    indicators: [
      { kind: 'MA', overrides: { length: 9, maType: 'EMA', color: '#26A69A' } },
      { kind: 'MA', overrides: { length: 21, maType: 'EMA', color: '#2962FF' } },
      { kind: 'OBV', overrides: { color: '#FF9800' } },
    ],
  },
  {
    id: 'stock-burner-scalp',
    creator: 'Stock Burner (Dinesh Kirola)',
    title: '3 / 15 EMA + Stochastic Scalping',
    style: 'Scalping',
    timeframes: '1m / 5m',
    summary: 'Ultra-fast Nifty & BankNifty momentum scalping using 3/15 EMA and Stochastic.',
    rules: [
      'Enter quick momentum scalps when 3 EMA crosses 15 EMA with strong candle body.',
      'Confirm Stochastic %K crossing %D out of 20 (long) or 80 (short).',
      'Book quick targets at nearest swing high/low or when 3 EMA flattens.',
    ],
    indicators: [
      { kind: 'MA', overrides: { length: 3, maType: 'EMA', color: '#26C6DA' } },
      { kind: 'MA', overrides: { length: 15, maType: 'EMA', color: '#FF6D00' } },
      { kind: 'SCO', overrides: { length: 14, smoothK: 3, smoothD: 3, param2: 80, param3: 20, color: '#2962FF' } },
    ],
  },
  {
    id: 'pranjal-kamra-value-sma',
    creator: 'Pranjal Kamra (Finology)',
    title: '50 / 200 SMA + RSI Long-Term Trend',
    style: 'Trend',
    timeframes: 'Daily / Weekly',
    summary: 'Positional quality-stock trend filter combining 200 SMA, 50 SMA, and RSI.',
    rules: [
      'Prefer fundamentally strong stocks trading above their 200 SMA.',
      'Accumulate on pullbacks near 50 SMA when RSI dips into 40–45 support.',
      'Avoid fresh longs if price breaks below 200 SMA with weak RSI.',
    ],
    indicators: [
      { kind: 'MA', overrides: { length: 50, maType: 'SMA', color: '#2962FF' } },
      { kind: 'MA', overrides: { length: 200, maType: 'SMA', color: '#AB47BC' } },
      { kind: 'RSI', overrides: { length: 14, param2: 70, param3: 40, color: '#7E57C2' } },
    ],
  },
  {
    id: 'neeraj-joshi-bb-macd-mfi',
    creator: 'Neeraj Joshi',
    title: 'Bollinger + MACD + MFI Volume Swing',
    style: 'Swing',
    timeframes: '1H / Daily',
    summary: 'Multi-factor swing setup combining Bollinger Bands, MACD, and Money Flow Index.',
    rules: [
      'Watch for price bouncing off lower/mid Bollinger Band with MFI > 40.',
      'Confirm upward momentum as MACD histogram turns positive.',
      'Trail profits toward the upper Bollinger Band.',
    ],
    indicators: [
      { kind: 'BB', overrides: { length: 20, param2: 2, color: '#FF9800' } },
      { kind: 'MACD', overrides: { fastLength: 12, slowLength: 26, signalLength: 9, color: '#2962FF' } },
      { kind: 'MFI', overrides: { length: 14, param2: 80, param3: 20, color: '#26A69A' } },
    ],
  },
  {
    id: 'tushar-ghone-camarilla-vwap',
    creator: 'Tushar Ghone',
    title: 'Camarilla Pivots + VWAP Intraday',
    style: 'Intraday',
    timeframes: '5m / 15m',
    summary: 'High-accuracy intraday reversal & breakout levels using Camarilla Pivots + VWAP.',
    rules: [
      'Watch R3/S3 Camarilla reversals back toward VWAP during range-bound sessions.',
      'Trade strong breakouts above R3 or below S3 when price aligns with VWAP slope.',
      'Use RSI (14) divergence at Camarilla extremes for tight stops.',
    ],
    indicators: [
      { kind: 'PIVOT', overrides: { length: 20, param2: 3, pivotType: 'camarilla', color: '#AB47BC' } },
      { kind: 'VWAP', overrides: { param2: 1, color: '#FF9800', secondaryColor: '#2962FF' } },
      { kind: 'RSI', overrides: { length: 14, param2: 70, param3: 30, color: '#7E57C2' } },
    ],
  },
  {
    id: 'trading-chanakya-psar-adx',
    creator: 'Trading Chanakya',
    title: 'Parabolic SAR + ADX + 20 EMA',
    style: 'Trend',
    timeframes: '15m / 1H / Daily',
    summary: 'Clean trailing-stop trend system using Parabolic SAR dots and ADX strength.',
    rules: [
      'Enter when Parabolic SAR flips below price and candle closes above 20 EMA.',
      'Filter out choppy sideways markets by requiring ADX > 25.',
      'Trail your stop-loss dot-by-dot using Parabolic SAR.',
    ],
    indicators: [
      { kind: 'PSAR', overrides: { param2: 0.02, param3: 0.2, color: '#2962FF' } },
      { kind: 'MA', overrides: { length: 20, maType: 'EMA', color: '#FF9800' } },
      { kind: 'ADX', overrides: { length: 14, adxSmoothing: 14, param2: 25, color: '#26C6DA' } },
    ],
  },
  {
    id: 'sunil-miglani-keyzone-zigzag',
    creator: 'Sunil Miglani',
    title: 'KeyZone S/R + ZigZag Price Action',
    style: 'Reversal',
    timeframes: '1H / Daily',
    summary: 'Pure swing structure setup combining ZigZag pivots with supply/demand KeyZones.',
    rules: [
      'Use ZigZag (4%) to identify clean higher-high / higher-low market structure.',
      'Look for reversal price action inside Demand (support) or Supply (resistance) zones.',
      'Confirm exhaustion with RSI divergence at KeyZone boundaries.',
    ],
    indicators: [
      { kind: 'KEYZONE', overrides: { length: 50, param2: 1.5, param3: 3, color: '#EF5350', secondaryColor: '#26A69A' } },
      { kind: 'ZIGZAG', overrides: { length: 5, param2: 4, color: '#26A69A' } },
      { kind: 'RSI', overrides: { length: 14, param2: 70, param3: 30, color: '#7E57C2' } },
    ],
  },
  {
    id: 'vivek-bajaj-keltner-roc',
    creator: 'Vivek Bajaj (StockEdge)',
    title: 'Keltner Channel + 50 SMA + ROC',
    style: 'Trend',
    timeframes: 'Daily / Weekly',
    summary: 'Relative momentum breakout setup using Keltner volatility bands and Rate of Change.',
    rules: [
      'Spot momentum breakouts when price closes above the upper Keltner Channel.',
      'Confirm trend alignment with rising 50 SMA and positive ROC (> 0%).',
      'Hold positions while price stays above the Keltner EMA midline.',
    ],
    indicators: [
      { kind: 'KELTNER', overrides: { length: 20, param2: 2, param3: 10, color: '#00BCD4' } },
      { kind: 'MA', overrides: { length: 50, maType: 'SMA', color: '#2962FF' } },
      { kind: 'ROC', overrides: { length: 9, color: '#26A69A' } },
    ],
  },
  {
    id: 'conceptual-trading-vwap-st',
    creator: 'Conceptual Trading',
    title: 'VWAP + Supertrend + ATR Intraday',
    style: 'Intraday',
    timeframes: '5m / 15m',
    summary: 'Option-buying intraday momentum setup using VWAP, Supertrend (10, 2), and ATR.',
    rules: [
      'Buy/Sell when price breaks VWAP in the same direction as Supertrend (10, 2).',
      'Avoid entries when ATR is contracting tightly during midday chop.',
      'Trail stop-loss using Supertrend line for capturing big directional moves.',
    ],
    indicators: [
      { kind: 'VWAP', overrides: { param2: 0, color: '#FF9800' } },
      { kind: 'SUPERTREND', overrides: { length: 10, param2: 2, color: '#26A69A', secondaryColor: '#EF5350' } },
      { kind: 'ATR', overrides: { length: 14, color: '#FF7043' } },
    ],
  },
  {
    id: 'minervini-sepa-vcp',
    creator: 'Mark Minervini (SEPA / VCP)',
    title: '50 / 150 / 200 SMA Stage-2 + ATR',
    style: 'Swing',
    timeframes: 'Daily / Weekly',
    summary: 'Stage-2 uptrend template spotting tight Volatility Contraction Pattern (VCP) breakouts.',
    rules: [
      'Confirm Stage-2 alignment: Price > 50 SMA > 150 SMA > 200 SMA (with 200 SMA rising).',
      'Watch ATR (14) contracting during tight base consolidations before breakout.',
      'Enter as price breaks above pivot resistance with tight stop below the contraction low.',
    ],
    indicators: [
      { kind: 'MA', overrides: { length: 50, maType: 'SMA', color: '#2962FF' } },
      { kind: 'MA', overrides: { length: 150, maType: 'SMA', color: '#FF9800' } },
      { kind: 'MA', overrides: { length: 200, maType: 'SMA', color: '#AB47BC' } },
      { kind: 'ATR', overrides: { length: 14, color: '#FF7043' } },
    ],
  },
  {
    id: 'vishal-malkan-rsi-range',
    creator: 'Malkansview (Vishal Malkan)',
    title: 'RSI 60 / 40 Range Shift + 20 EMA',
    style: 'Swing',
    timeframes: 'Daily / Weekly',
    summary: 'Classic Indian swing setup using RSI 60/40 support-resistance shifts with 20 EMA.',
    rules: [
      'In a strong bull swing, RSI holds support near 40 and surges above 60.',
      'Enter on bullish candles bouncing off the 20 EMA while RSI crosses back above 60.',
      'Use Bollinger Bands (20, 2) to spot squeeze expansions.',
    ],
    indicators: [
      { kind: 'MA', overrides: { length: 20, maType: 'EMA', color: '#2962FF' } },
      { kind: 'BB', overrides: { length: 20, param2: 2, color: '#FF9800' } },
      { kind: 'RSI', overrides: { length: 14, param2: 60, param3: 40, color: '#7E57C2' } },
    ],
  },
  {
    id: 'sanket-awate-triple-ema',
    creator: 'Sanket Awate (Swing India)',
    title: '20 / 50 / 200 EMA + RSI Swing Stack',
    style: 'Swing',
    timeframes: 'Daily / 1H',
    summary: 'Multi-timeframe EMA ribbon stack for capturing clean multi-week swing legs.',
    rules: [
      'Confirm bullish alignment: 20 EMA > 50 EMA > 200 EMA.',
      'Buy pullbacks between the 20 EMA and 50 EMA when RSI stays above 45.',
      'Trail stop below the 50 EMA once the swing makes a new high.',
    ],
    indicators: [
      { kind: 'MA', overrides: { length: 20, maType: 'EMA', color: '#26A69A' } },
      { kind: 'MA', overrides: { length: 50, maType: 'EMA', color: '#2962FF' } },
      { kind: 'MA', overrides: { length: 200, maType: 'EMA', color: '#AB47BC' } },
      { kind: 'RSI', overrides: { length: 14, param2: 70, param3: 45, color: '#7E57C2' } },
    ],
  },
  {
    id: 'donchian-cmf-turtle-swing',
    creator: 'Turtle / Swing Breakout',
    title: 'Donchian 20 Breakout + CMF Flow',
    style: 'Swing',
    timeframes: 'Daily / Weekly',
    summary: '20-day channel breakout confirmed by institutional Chaikin Money Flow buying.',
    rules: [
      'Enter long when price closes above the 20-bar upper Donchian Channel.',
      'Confirm institutional accumulation with CMF (20) > 0 and price above 50 SMA.',
      'Trail stop-loss along the lower Donchian band or midline.',
    ],
    indicators: [
      { kind: 'DONCHIAN', overrides: { length: 20, color: '#2962FF' } },
      { kind: 'MA', overrides: { length: 50, maType: 'SMA', color: '#FF9800' } },
      { kind: 'CMF', overrides: { length: 20, color: '#43A047' } },
    ],
  },
  {
    id: 'linda-raschke-holy-grail',
    creator: 'Linda Raschke (Holy Grail)',
    title: '20 EMA + Strong ADX (>30) Pullback',
    style: 'Swing',
    timeframes: 'Daily / 1H',
    summary: 'High-probability pullback swing entry into the 20 EMA when ADX confirms strong trend.',
    rules: [
      'Wait for ADX (14) to rise above 30, signaling a powerful underlying trend.',
      'Enter when price pulls back to touch the 20 EMA and reverses back in trend direction.',
      'Set initial risk using 1x–1.5x ATR (14) beyond the pullback swing extreme.',
    ],
    indicators: [
      { kind: 'MA', overrides: { length: 20, maType: 'EMA', color: '#2962FF' } },
      { kind: 'ADX', overrides: { length: 14, adxSmoothing: 14, param2: 30, color: '#26C6DA' } },
      { kind: 'ATR', overrides: { length: 14, color: '#FF7043' } },
    ],
  },
  {
    id: 'chartcommando-willr-44sma',
    creator: 'ChartCommando Swing',
    title: '44 SMA + MACD + Williams %R Pullback',
    style: 'Swing',
    timeframes: 'Daily / 1H',
    summary: 'Combines the 44 SMA trend baseline with Williams %R timing and MACD confirmation.',
    rules: [
      'Filter for stocks trading above a rising 44 SMA.',
      'Spot swing dip entries when Williams %R recovers above -80.',
      'Confirm swing resumption when MACD histogram ticks higher.',
    ],
    indicators: [
      { kind: 'MA', overrides: { length: 44, maType: 'SMA', color: '#2962FF' } },
      { kind: 'MACD', overrides: { fastLength: 12, slowLength: 26, signalLength: 9, color: '#2962FF' } },
      { kind: 'WILLR', overrides: { length: 14, param2: -20, param3: -80, color: '#7E57C2' } },
    ],
  },
  {
    id: 'kunal-bothra-st-adx-swing',
    creator: 'Kunal Bothra Positional',
    title: 'Supertrend + 50 SMA + ADX Swing',
    style: 'Swing',
    timeframes: 'Daily / 1H',
    summary: 'Positional swing trend-catcher pairing Supertrend (10, 3) with 50 SMA & ADX.',
    rules: [
      'Look for Supertrend flipping bullish while price holds above the 50 SMA.',
      'Confirm trend acceleration with ADX rising above 22 and +DI > -DI.',
      'Hold the swing until Supertrend turns red or price closes below 50 SMA.',
    ],
    indicators: [
      { kind: 'SUPERTREND', overrides: { length: 10, param2: 3, color: '#26A69A', secondaryColor: '#EF5350' } },
      { kind: 'MA', overrides: { length: 50, maType: 'SMA', color: '#FF9800' } },
      { kind: 'ADX', overrides: { length: 14, adxSmoothing: 14, param2: 22, color: '#26C6DA' } },
    ],
  },
  {
    id: 'keltner-cci-obv-swing',
    creator: 'Momentum Swing Pro',
    title: 'Keltner Channel + CCI + OBV Swing',
    style: 'Swing',
    timeframes: 'Daily / 1H',
    summary: 'Volatility expansion swing setup combining Keltner Channels, CCI (+100), and OBV.',
    rules: [
      'Spot fresh swing breakouts when CCI crosses above +100 with OBV trending up.',
      'Enter on closes near upper Keltner or pullbacks to the 20 EMA Keltner midline.',
      'Exit when CCI drops back below 0 or price loses the lower Keltner band.',
    ],
    indicators: [
      { kind: 'KELTNER', overrides: { length: 20, param2: 2, param3: 10, color: '#00BCD4' } },
      { kind: 'CCI', overrides: { length: 20, param2: 100, param3: -100, color: '#2962FF' } },
      { kind: 'OBV', overrides: { color: '#26A69A' } },
    ],
  },
  {
    id: 'ssrn-faber-taa-200sma',
    creator: 'SSRN · Meb Faber (#962461)',
    title: 'Tactical Asset Allocation (200 SMA)',
    style: 'SSRN',
    timeframes: 'Daily / Weekly',
    summary: 'Faber (2007) SSRN paper: long above 10-month (~200-day) SMA, defensive cash below.',
    rules: [
      'Stay invested when price closes above the 200-day Simple Moving Average.',
      'Rotate to cash/defensive posture when price closes below the 200 SMA.',
      'Use ATR (14) to normalize position size across changing volatility regimes.',
    ],
    indicators: [
      { kind: 'MA', overrides: { length: 200, maType: 'SMA', color: '#2962FF' } },
      { kind: 'ATR', overrides: { length: 14, color: '#FF7043' } },
    ],
  },
  {
    id: 'ssrn-zarattini-vwap-alpha',
    creator: 'SSRN · Zarattini & Aziz (#4416622)',
    title: 'VWAP Intraday Trend Alpha',
    style: 'SSRN',
    timeframes: '5m / 15m',
    summary: 'Zarattini & Aziz (2023) SSRN paper: intraday momentum above/below VWAP ±1σ band.',
    rules: [
      'Go long when price holds above VWAP and upper +1σ VWAP deviation band.',
      'Go short when price breaks below VWAP and lower -1σ VWAP deviation band.',
      'Filter low-range chop using ATR (14) and exit on VWAP cross or session close.',
    ],
    indicators: [
      { kind: 'VWAP', overrides: { param2: 1, color: '#FF9800', secondaryColor: '#2962FF' } },
      { kind: 'ATR', overrides: { length: 14, color: '#FF7043' } },
    ],
  },
  {
    id: 'ssrn-brock-lakonishok-vma',
    creator: 'SSRN · Brock, Lakonishok & LeBaron',
    title: 'Dual SMA (50 / 200) & Range Breakout',
    style: 'SSRN',
    timeframes: 'Daily',
    summary: 'Classic BLL (1992) variable moving average & 50-bar trading-range breakout study.',
    rules: [
      'Buy signal when 50 SMA crosses above 200 SMA or price breaks 50-day Donchian High.',
      'Sell/defensive signal when 50 SMA crosses below 200 SMA or breaks 50-day Low.',
      'Reduces drawdowns by filtering sideways whipsaw periods.',
    ],
    indicators: [
      { kind: 'MA', overrides: { length: 50, maType: 'SMA', color: '#26A69A' } },
      { kind: 'MA', overrides: { length: 200, maType: 'SMA', color: '#AB47BC' } },
      { kind: 'DONCHIAN', overrides: { length: 50, color: '#2962FF' } },
    ],
  },
  {
    id: 'ssrn-moskowitz-tsmom',
    creator: 'SSRN · Moskowitz, Ooi & Pedersen (#2089463)',
    title: 'Time-Series Momentum (TSMOM)',
    style: 'SSRN',
    timeframes: 'Daily / Weekly',
    summary: 'AQR Time-Series Momentum factor using 60-day ROC, 200 SMA, and ATR vol-scaling.',
    rules: [
      'Go long when trailing Rate of Change (60) is positive and price > 200 SMA.',
      'Scale exposure inversely with ATR (14) volatility to stabilize portfolio risk.',
      'Rebalance periodically as ROC crosses zero.',
    ],
    indicators: [
      { kind: 'MA', overrides: { length: 200, maType: 'SMA', color: '#2962FF' } },
      { kind: 'ROC', overrides: { length: 60, color: '#26A69A' } },
      { kind: 'ATR', overrides: { length: 14, color: '#FF7043' } },
    ],
  },
  {
    id: 'ssrn-connors-rsi2',
    creator: 'SSRN · Short-Term Reversal (Connors RSI-2)',
    title: '2-Period RSI Pullback + 200 SMA',
    style: 'SSRN',
    timeframes: 'Daily',
    summary: 'Quant mean-reversion study: buy extreme 2-period RSI dips inside 200 SMA uptrends.',
    rules: [
      'Require long-term uptrend filter: Close must be above the 200 SMA.',
      'Enter long when 2-period RSI drops into deep oversold (< 10).',
      'Exit swing trade when price closes back above the fast 5 SMA or RSI(2) > 90.',
    ],
    indicators: [
      { kind: 'MA', overrides: { length: 200, maType: 'SMA', color: '#AB47BC' } },
      { kind: 'MA', overrides: { length: 5, maType: 'SMA', color: '#FF6D00' } },
      { kind: 'RSI', overrides: { length: 2, param2: 90, param3: 10, color: '#7E57C2' } },
    ],
  },
  {
    id: 'ssrn-clare-trend-momentum',
    creator: 'SSRN · Clare, Seaton, Smith & Thomas',
    title: 'Combined Trend + MACD Momentum',
    style: 'SSRN',
    timeframes: 'Daily / Weekly',
    summary: 'Clare et al. SSRN study combining trend-following MAs with MACD momentum alpha.',
    rules: [
      'Confirm secular trend with price above 200 SMA and 50 SMA.',
      'Add momentum confirmation only when MACD (12, 26, 9) is positive.',
      'Hold until both trend and MACD momentum deteriorate.',
    ],
    indicators: [
      { kind: 'MA', overrides: { length: 50, maType: 'SMA', color: '#2962FF' } },
      { kind: 'MA', overrides: { length: 200, maType: 'SMA', color: '#AB47BC' } },
      { kind: 'MACD', overrides: { fastLength: 12, slowLength: 26, signalLength: 9, color: '#26A69A' } },
    ],
  },
  {
    id: 'ssrn-donchian-adx-trend',
    creator: 'SSRN · Hurst, Ooi & Pedersen (#2491294)',
    title: 'Century Trend Following (Donchian + ADX)',
    style: 'SSRN',
    timeframes: 'Daily / Weekly',
    summary: 'Long-horizon trend-following breakout study combining Donchian channels, ADX & ATR.',
    rules: [
      'Enter breakouts above 20-bar Donchian High when ADX (14) > 20 confirms directional trend.',
      'Avoid range-bound whipsaws when ADX < 20.',
      'Size stops dynamically at 2x ATR (14) below breakout entry.',
    ],
    indicators: [
      { kind: 'DONCHIAN', overrides: { length: 20, color: '#2962FF' } },
      { kind: 'ADX', overrides: { length: 14, adxSmoothing: 14, param2: 20, color: '#26C6DA' } },
      { kind: 'ATR', overrides: { length: 14, color: '#FF7043' } },
    ],
  },
  {
    id: 'ssrn-bollinger-obv-confirm',
    creator: 'SSRN · Marshall, Cahan & Cahan',
    title: 'Bollinger Squeeze + OBV Volume Factor',
    style: 'SSRN',
    timeframes: 'Daily / 1H',
    summary: 'Technical analysis & volume study pairing Bollinger Bands with OBV and RSI confirmation.',
    rules: [
      'Look for Bollinger Band breakout accompanied by rising On-Balance Volume (OBV).',
      'Confirm momentum alignment with RSI > 55 for longs or < 45 for shorts.',
      'Use the Bollinger 20 SMA midline as trailing stop.',
    ],
    indicators: [
      { kind: 'BB', overrides: { length: 20, param2: 2, color: '#FF9800' } },
      { kind: 'OBV', overrides: { color: '#26A69A' } },
      { kind: 'RSI', overrides: { length: 14, param2: 70, param3: 30, color: '#7E57C2' } },
    ],
  },
];

export function buildStrategyIndicators(strategy: YoutuberStrategy): IndicatorConfig[] {
  const stamp = Date.now();
  return strategy.indicators.map((spec, idx) => {
    const base = defaultIndicator(spec.kind);
    return normalizeIndicatorConfig({
      ...base,
      ...(spec.overrides ?? {}),
      id: `${spec.kind}_${stamp}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
    });
  });
}

export function formatStrategyIndicatorLabel(spec: StrategyIndicatorSpec): string {
  const base = defaultIndicator(spec.kind);
  return formatIndicatorTitle({ ...base, ...(spec.overrides ?? {}) });
}
