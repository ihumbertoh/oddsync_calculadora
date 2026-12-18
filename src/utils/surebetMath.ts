import type {
  CalcMode,
  EvaluatedLeg,
  RoundingStep,
  SurebetEvaluation,
  SurebetLeg,
} from '../types/surebet';
import {
  DEFAULT_FX_TO_BRL,
  type FxRatesToBRL,
  getCurrencyRateToBRL,
} from './fxRates.ts';

interface LegFactors {
  effectiveOdd: number;
  fxRate: number; // taxa de conversão da moeda da perna para BRL
  u: number; // desembolso em BRL por unidade de stake na moeda da perna
  w: number; // retorno em BRL se vencer por unidade de stake na moeda da perna
  l: number; // retorno em BRL se perder (cashback) por unidade de stake
  delta: number; // w - l (em BRL)
  d: number; // u - l (em BRL)
}

export function computeLegFactors(
  leg: SurebetLeg,
  fxRates: FxRatesToBRL = DEFAULT_FX_TO_BRL
): LegFactors {
  const odd = leg.odd > 1 ? leg.odd : 1.01;
  const comm = Math.min(Math.max(leg.commission || 0, 0), 99) / 100;
  const cashback = Math.min(Math.max(leg.cashback || 0, 0), 100) / 100;
  const boost = Math.max(leg.boost || 0, 0) / 100;
  const fx = getCurrencyRateToBRL(leg.currency, fxRates);

  if (leg.type === 'lay') {
    const u = (odd - 1) * fx;
    const w = ((odd - 1) + (1 - comm)) * fx;
    const l = 0;
    return {
      effectiveOdd: 1 + (1 - comm) / (odd - 1),
      fxRate: fx,
      u,
      w,
      l,
      delta: w - l,
      d: u - l,
    };
  }

  // Back bet
  const boostedOdd = 1 + (odd - 1) * (1 + boost);
  const netProfitFactor = (boostedOdd - 1) * (1 - comm);
  const effectiveOdd = 1 + netProfitFactor;

  if (leg.isFreebet) {
    // SNR (Stake Not Returned): desembolso real = 0
    const u = 0;
    const w = netProfitFactor * fx;
    const l = 0;
    return {
      effectiveOdd,
      fxRate: fx,
      u,
      w,
      l,
      delta: w - l,
      d: u - l,
    };
  }

  const u = 1 * fx;
  const w = (1 + netProfitFactor) * fx;
  const l = cashback * fx;
  return {
    effectiveOdd,
    fxRate: fx,
    u,
    w,
    l,
    delta: w - l,
    d: u - l,
  };
}

export function roundStakeValue(value: number, step: RoundingStep): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (step === 0) return Math.round(value * 100) / 100;
  return Math.max(step, Math.round(value / step) * step);
}

export function evaluateLegs(
  legs: SurebetLeg[],
  mode: CalcMode,
  targetLegId?: string,
  fxRates: FxRatesToBRL = DEFAULT_FX_TO_BRL
): SurebetEvaluation {
  if (legs.length === 0) {
    return {
      legs: [],
      totalInvested: 0,
      minProfit: 0,
      maxProfit: 0,
      avgProfit: 0,
      roiPercent: 0,
      hasImbalance: false,
      isValid: false,
    };
  }

  const factorsList = legs.map((l) => computeLegFactors(l, fxRates));
  const totalInvested = legs.reduce(
    (sum, leg, idx) => sum + factorsList[idx].u * (leg.stake || 0),
    0
  );
  const totalNetLossCost = legs.reduce(
    (sum, leg, idx) => sum + factorsList[idx].d * (leg.stake || 0),
    0
  );

  const evaluated: EvaluatedLeg[] = legs.map((leg, idx) => {
    const f = factorsList[idx];
    const stake = leg.stake || 0;
    const cashOutlay = f.u * stake;
    const liability = leg.type === 'lay' ? (Math.max(leg.odd, 1) - 1) * stake : 0;
    const profitIfWin = f.delta * stake - totalNetLossCost;
    return {
      leg,
      effectiveOdd: f.effectiveOdd,
      cashOutlay,
      liability,
      profitIfWin,
    };
  });

  const isPopulated = (l: SurebetLeg) => l.odd > 1 && (l.stake > 0 || l.isFreebet);
  const isTouched = (l: SurebetLeg) =>
    l.stake > 0 ||
    l.odd > 1 ||
    l.bookmaker.trim() !== '' ||
    (l.house?.trim() ?? '') !== '' ||
    l.isFreebet;

  const activeEvaluated = evaluated.filter((e) => isPopulated(e.leg));
  const touchedLegs = legs.filter(isTouched);

  const profits = (activeEvaluated.length > 0 ? activeEvaluated : evaluated).map(
    (e) => e.profitIfWin
  );
  const isSingleBet = activeEvaluated.length === 1 && touchedLegs.length === 1;

  const minProfit = isSingleBet ? -totalInvested : Math.min(...profits);
  const maxProfit = Math.max(...profits);
  const avgProfit = profits.reduce((a, b) => a + b, 0) / profits.length;

  let expectedProfit = avgProfit;
  if (mode === 'duplo') {
    const target = evaluated.find((e) => e.leg.id === targetLegId) ?? evaluated[0];
    expectedProfit = target ? target.profitIfWin : avgProfit;
  }

  const roiPercent = totalInvested > 0 ? (expectedProfit / totalInvested) * 100 : 0;

  // Detecta desequilíbrio entre os lucros das pernas no modo arbitragem (apenas quando 2+ pernas)
  let hasImbalance = false;
  if (totalInvested > 0 && activeEvaluated.length >= 2) {
    if (mode === 'arbitragem') {
      hasImbalance = maxProfit - minProfit > 0.5;
    } else {
      const targetId = targetLegId ?? legs[0].id;
      const nonTargetProfits = evaluated
        .filter((e) => e.leg.id !== targetId)
        .map((e) => Math.abs(e.profitIfWin));
      hasImbalance = nonTargetProfits.some((p) => p > 0.5);
    }
  }

  const isValid =
    activeEvaluated.length >= 1 &&
    touchedLegs.every(isPopulated) &&
    totalInvested > 0;

  return {
    legs: evaluated,
    totalInvested,
    minProfit,
    maxProfit,
    avgProfit,
    roiPercent,
    hasImbalance,
    isValid,
  };
}

/**
 * Recalcula automaticamente os valores (stakes) das pernas não travadas.
 */
export function recalculateLegs(
  legs: SurebetLeg[],
  mode: CalcMode,
  rounding: RoundingStep,
  targetLegId?: string,
  anchorLegId?: string,
  fxRates: FxRatesToBRL = DEFAULT_FX_TO_BRL
): SurebetLeg[] {
  if (legs.length < 2) return legs;
  const factors = legs.map((l) => computeLegFactors(l, fxRates));

  // Determina a perna âncora (prioriza perna travada ou anchorLegId explícita ou primeira perna)
  const lockedIndex = legs.findIndex((l) => l.isLocked);
  const explicitAnchorIdx = anchorLegId
    ? legs.findIndex((l) => l.id === anchorLegId)
    : -1;
  const refIndex =
    lockedIndex !== -1
      ? lockedIndex
      : explicitAnchorIdx !== -1
        ? explicitAnchorIdx
        : 0;

  if (legs[refIndex].odd <= 1) return legs;

  if (mode === 'arbitragem') {
    const refFactor = factors[refIndex];
    const refStake = legs[refIndex].stake || 0;
    const targetPayout = refFactor.delta * refStake;
    if (targetPayout <= 0) return legs;

    return legs.map((leg, idx) => {
      if (idx === refIndex || leg.isLocked || leg.odd <= 1) return leg;
      const rawStake = targetPayout / factors[idx].delta;
      return {
        ...leg,
        stake: roundStakeValue(rawStake, rounding),
      };
    });
  }

  // Modo Proteção de Duplo: perna alvo concentra o lucro, demais ficam em 0
  if (legs.some((l) => l.odd <= 1)) return legs;
  const targetIdxRaw = targetLegId
    ? legs.findIndex((l) => l.id === targetLegId)
    : 0;
  const targetIdx = targetIdxRaw !== -1 ? targetIdxRaw : 0;

  // Soma de d_j / delta_j para todas as pernas não-alvo
  let nonTargetRatioSum = 0;
  for (let i = 0; i < legs.length; i++) {
    if (i !== targetIdx) {
      nonTargetRatioSum += factors[i].d / factors[i].delta;
    }
  }
  const denom = 1 - nonTargetRatioSum;
  if (denom <= 0.0001) {
    // Odds insuficientes para proteção de duplo; faz fallback seguro
    return legs;
  }

  let D = 0;
  if (refIndex === targetIdx) {
    const targetStake = legs[targetIdx].stake || 0;
    D = (factors[targetIdx].d * targetStake) / denom;
  } else {
    const nonTargetStake = legs[refIndex].stake || 0;
    D = factors[refIndex].delta * nonTargetStake;
  }

  if (D <= 0) return legs;

  return legs.map((leg, idx) => {
    if (idx === refIndex || leg.isLocked) return leg;
    if (idx === targetIdx) {
      const fTarget = factors[targetIdx];
      if (fTarget.d <= 0) return leg;
      const rawTargetStake = (D * denom) / fTarget.d;
      return {
        ...leg,
        stake: roundStakeValue(rawTargetStake, rounding),
      };
    }
    const rawStake = D / factors[idx].delta;
    return {
      ...leg,
      stake: roundStakeValue(rawStake, rounding),
    };
  });
}

export function computeMultiLegWinProfit(
  legs: SurebetLeg[],
  winningLegIds: string[],
  fxRates: FxRatesToBRL = DEFAULT_FX_TO_BRL
): number {
  if (legs.length === 0 || winningLegIds.length === 0) return 0;
  const winSet = new Set(winningLegIds);
  const factorsList = legs.map((l) => computeLegFactors(l, fxRates));

  let totalWinDelta = 0;
  let totalNetLossCost = 0;

  legs.forEach((leg, idx) => {
    const f = factorsList[idx];
    const stake = leg.stake || 0;
    totalNetLossCost += f.d * stake;
    if (winSet.has(leg.id)) {
      totalWinDelta += f.delta * stake;
    }
  });

  return Math.round((totalWinDelta - totalNetLossCost) * 100) / 100;
}

export function computeRecordEstimatedProfit(record: {
  mode: CalcMode;
  targetLegId?: string;
  legs: SurebetLeg[];
}): number {
  const evalResult = evaluateLegs(record.legs, record.mode, record.targetLegId);
  if (record.mode === 'duplo') {
    const target =
      evalResult.legs.find((l) => l.leg.id === record.targetLegId) ??
      evalResult.legs[0];
    return target ? target.profitIfWin : evalResult.avgProfit;
  }
  return evalResult.avgProfit;
}
