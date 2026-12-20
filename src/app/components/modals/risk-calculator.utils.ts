import { CandleBar } from '../../../types';
import { calcSMA } from '../../../utils/indicators';

export type RiskStrategyMode = '44ma' | 'custom';
export type RiskLimitMode = 'percent' | 'fixed';

export interface Ma44SetupAnalysis {
  hasEnoughData: boolean;
  ma44: number | null;
  prevMa44: number | null;
  isMaRising: boolean;
  triggerCandleIndex: number;
  triggerCandle: CandleBar | null;
  isBullishNear44Ma: boolean;
  suggestedEntry: number;
  suggestedStopLoss: number;
  suggestedTarget: number;
  statusMessage: string;
}

export interface RiskCalculationInput {
  strategyMode: RiskStrategyMode;
  riskLimitMode: RiskLimitMode;
  capital: number;
  riskPct: number;
  fixedRiskAmount: number;
  entry: number;
  stopLoss: number;
  target: number;
}

export interface RiskCalculationResult {
  maxRiskAmount: number;
  effectiveRiskPct: number;
  perShareRisk: number;
  quantity: number;
  positionValue: number;
  capitalExceeded: boolean;
  maxAffordableQty: number;
  rewardPerShare: number;
  potentialProfit: number;
  rrRatio: number;
  isValidStopLoss: boolean;
}

function round2(value: number): number {
  return Number(value.toFixed(2));
}

function sanitizeNonNegative(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * Analyzes chart bars using Siddharth Bhanushali's 44 Moving Average setup:
 * rising 44 SMA, a bullish green candle near/bouncing off the 44 SMA,
 * entry above the candle high, stop-loss below the candle low, and 1:2+ R:R target.
 */
export function analyze44MaSetup(
  bars: CandleBar[],
  buffer = 0,
  rrMultiplier = 2
): Ma44SetupAnalysis {
  if (!bars || bars.length === 0) {
    return {
      hasEnoughData: false,
      ma44: null,
      prevMa44: null,
      isMaRising: false,
      triggerCandleIndex: -1,
      triggerCandle: null,
      isBullishNear44Ma: false,
      suggestedEntry: 100,
      suggestedStopLoss: 96,
      suggestedTarget: 108,
      statusMessage: 'No candle data available for the active symbol.',
    };
  }

  const safeBuffer = sanitizeNonNegative(buffer);
  const safeRr = rrMultiplier > 0 && Number.isFinite(rrMultiplier) ? rrMultiplier : 2;
  const sma44 = calcSMA(bars, 44);
  const lastIdx = bars.length - 1;
  const latestMa = sma44[lastIdx];

  if (latestMa === null) {
    const fallback = bars[lastIdx];
    const suggestedEntry = round2(fallback.high + safeBuffer);
    const suggestedStopLoss = round2(Math.max(0.01, fallback.low - safeBuffer));
    const perShareRisk = Math.max(0, suggestedEntry - suggestedStopLoss);
    return {
      hasEnoughData: false,
      ma44: null,
      prevMa44: null,
      isMaRising: false,
      triggerCandleIndex: lastIdx,
      triggerCandle: fallback,
      isBullishNear44Ma: false,
      suggestedEntry,
      suggestedStopLoss,
      suggestedTarget: round2(suggestedEntry + perShareRisk * safeRr),
      statusMessage: 'Need at least 44 candles to compute 44 MA; using latest candle levels.',
    };
  }

  const slopeLookbackIdx = Math.max(43, lastIdx - 5);
  const prevMa44 = sma44[slopeLookbackIdx];
  const isMaRising = prevMa44 !== null ? latestMa > prevMa44 : false;

  let triggerIdx = -1;
  let isBullishNear44Ma = false;

  const bounceStart = Math.max(43, lastIdx - 4);
  for (let i = lastIdx; i >= bounceStart; i--) {
    const bar = bars[i];
    const maVal = sma44[i];
    if (
      maVal !== null &&
      bar.close > bar.open &&
      bar.low <= maVal * 1.02 &&
      bar.close >= maVal * 0.99
    ) {
      triggerIdx = i;
      isBullishNear44Ma = true;
      break;
    }
  }

  if (triggerIdx === -1) {
    const greenStart = Math.max(0, lastIdx - 2);
    for (let i = lastIdx; i >= greenStart; i--) {
      if (bars[i].close > bars[i].open) {
        triggerIdx = i;
        break;
      }
    }
  }

  if (triggerIdx === -1) {
    triggerIdx = lastIdx;
  }

  const triggerCandle = bars[triggerIdx];
  const suggestedEntry = round2(triggerCandle.high + safeBuffer);
  const suggestedStopLoss = round2(Math.max(0.01, triggerCandle.low - safeBuffer));
  const perShareRisk = Math.max(0, suggestedEntry - suggestedStopLoss);
  const suggestedTarget = round2(suggestedEntry + perShareRisk * safeRr);

  let statusMessage: string;
  if (isMaRising && isBullishNear44Ma) {
    statusMessage = 'Rising 44 MA with a bullish green confirmation candle near 44 MA.';
  } else if (!isMaRising && isBullishNear44Ma) {
    statusMessage =
      'Green candle near 44 MA, but 44 MA is flat/falling (strategy requires rising 44 MA).';
  } else if (isMaRising) {
    statusMessage =
      '44 MA is rising; no recent bounce candle in last 5 bars (using latest reference candle).';
  } else {
    statusMessage =
      '44 MA is flat/falling and no 44 MA bounce candle detected (wait for rising 44 MA).';
  }

  return {
    hasEnoughData: true,
    ma44: round2(latestMa),
    prevMa44: prevMa44 !== null ? round2(prevMa44) : null,
    isMaRising,
    triggerCandleIndex: triggerIdx,
    triggerCandle,
    isBullishNear44Ma,
    suggestedEntry,
    suggestedStopLoss,
    suggestedTarget,
    statusMessage,
  };
}

/**
 * Computes position size, rupee risk, potential profit, and R:R ratio.
 * In 44 MA mode (long swing trade), Stop Loss must be strictly below Entry Price.
 */
export function calculatePositionRisk(input: RiskCalculationInput): RiskCalculationResult {
  const capital = sanitizeNonNegative(input.capital);
  const riskPct = sanitizeNonNegative(input.riskPct);
  const fixedRiskAmount = sanitizeNonNegative(input.fixedRiskAmount);
  const entry = sanitizeNonNegative(input.entry);
  const stopLoss = sanitizeNonNegative(input.stopLoss);
  const target = sanitizeNonNegative(input.target);

  const maxRiskAmount =
    input.riskLimitMode === 'percent' ? (capital * riskPct) / 100 : fixedRiskAmount;

  const effectiveRiskPct = capital > 0 ? (maxRiskAmount / capital) * 100 : 0;

  const isValidStopLoss =
    input.strategyMode === '44ma'
      ? entry > 0 && stopLoss > 0 && entry > stopLoss
      : entry > 0 && Math.abs(entry - stopLoss) > 0;

  const rawRiskPerShare =
    input.strategyMode === '44ma' ? entry - stopLoss : Math.abs(entry - stopLoss);
  const perShareRisk = isValidStopLoss && rawRiskPerShare > 0 ? rawRiskPerShare : 0;

  const quantity =
    perShareRisk > 0 && maxRiskAmount > 0 ? Math.floor(maxRiskAmount / perShareRisk) : 0;
  const positionValue = quantity * entry;
  const maxAffordableQty = entry > 0 && capital > 0 ? Math.floor(capital / entry) : 0;
  const capitalExceeded = capital > 0 && positionValue > capital;

  const rewardPerShare =
    input.strategyMode === '44ma'
      ? Math.max(0, target - entry)
      : Math.abs(target - entry);
  const potentialProfit = rewardPerShare * quantity;
  const rrRatio = perShareRisk > 0 ? rewardPerShare / perShareRisk : 0;

  return {
    maxRiskAmount,
    effectiveRiskPct,
    perShareRisk,
    quantity,
    positionValue,
    capitalExceeded,
    maxAffordableQty,
    rewardPerShare,
    potentialProfit,
    rrRatio,
    isValidStopLoss,
  };
}
