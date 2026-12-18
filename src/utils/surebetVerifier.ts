import type { SurebetEvaluation } from '../types/surebet';
import { formatBRL, formatDecimalBR, formatPercent } from './format.ts';
import { type FxRatesToBRL, DEFAULT_FX_TO_BRL } from './fxRates.ts';
import { computeLegFactors } from './surebetMath.ts';

export type VerifierStatus = 'safe' | 'warning' | 'danger' | 'idle';

export interface VerifierCheck {
  level: 'ok' | 'warn' | 'error';
  label: string;
  detail: string;
}

export interface SurebetVerificationResult {
  status: VerifierStatus;
  headline: string;
  impliedProbSum: number; // ex: 94.29 (%)
  checks: VerifierCheck[];
}

interface ParsedMarket {
  kind: 'over_under' | 'btts' | 'handicap' | 'draw' | 'not_team' | 'double_chance' | 'unknown';
  side?: 'over' | 'under' | 'yes' | 'no' | 'plus' | 'minus';
  line?: number;
  raw: string;
}

function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function parseMarketFromLabel(label: string): ParsedMarket {
  const norm = normalizeText(label);
  if (!norm) return { kind: 'unknown', raw: label };

  // 1. Over / Under (Mais de / Menos de / Over / Under)
  const overMatch = norm.match(
    /(?:mais\s+de|acima\s+de|over|\+)\s*(\d+(?:[.,]\d+)?)/i
  );
  const underMatch = norm.match(
    /(?:menos\s+de|abaixo\s+de|under)\s*(\d+(?:[.,]\d+)?)/i
  );
  // Evita confundir "+3,5" de handicap quando não tiver palavra de gols/pontos/escanteios/over/mais
  const looksLikeTotals =
    /mais\s+de|menos\s+de|acima|abaixo|over|under|gols|gol|pontos|escanteios|cartoes|chutes|total/.test(
      norm
    );

  if (overMatch && !/handicap|spread/.test(norm) && looksLikeTotals) {
    return {
      kind: 'over_under',
      side: 'over',
      line: Number(overMatch[1].replace(',', '.')),
      raw: label,
    };
  }
  if (underMatch && !/handicap|spread/.test(norm)) {
    return {
      kind: 'over_under',
      side: 'under',
      line: Number(underMatch[1].replace(',', '.')),
      raw: label,
    };
  }

  // 2. Ambas marcam / BTTS
  if (/amb[oa]s\s+marcam|btts/.test(norm)) {
    if (/\bsim\b|\byes\b/.test(norm)) {
      return { kind: 'btts', side: 'yes', raw: label };
    }
    if (/\bnao\b|\bno\b/.test(norm)) {
      return { kind: 'btts', side: 'no', raw: label };
    }
  }

  // 3. Handicap / Spread com sinal (+3,5 / -3,5)
  const hcMatch = norm.match(/([+-]\s*\d+(?:[.,]\d+)?)/);
  if (hcMatch) {
    const cleaned = hcMatch[1].replace(/\s+/g, '').replace(',', '.');
    const val = Number(cleaned);
    if (Number.isFinite(val)) {
      return {
        kind: 'handicap',
        side: val >= 0 ? 'plus' : 'minus',
        line: Math.abs(val),
        raw: label,
      };
    }
  }

  // 4. Dupla chance / Not team / Empate
  if (/ou\s+empate|dupla\s+chance|\b1x\b|\bx2\b|\b12\b/.test(norm)) {
    return { kind: 'double_chance', raw: label };
  }
  if (/\bnot\s+[a-z0-9]+/.test(norm)) {
    return { kind: 'not_team', raw: label };
  }
  if (/^empate$|—\s*empate\b|\bempate\b/.test(norm)) {
    return { kind: 'draw', raw: label };
  }

  return { kind: 'unknown', raw: label };
}

function verifyMarketCoverage(labels: string[]): VerifierCheck {
  const nonEmpty = labels.map((l) => l.trim()).filter(Boolean);
  if (nonEmpty.length < 2) {
    return {
      level: 'ok',
      label: 'Conferência de mercados',
      detail:
        'Se quiser validação automática das linhas (ex: Mais de 3,5 vs Menos de 3,5), informe o mercado em cada casa.',
    };
  }

  // Verifica descrições idênticas em 2 pernas (erro muito comum de ctrl+c/ctrl+v)
  const normalizedList = nonEmpty.map(normalizeText);
  if (new Set(normalizedList).size < normalizedList.length) {
    return {
      level: 'error',
      label: 'Mercados repetidos!',
      detail:
        'Há duas pernas com exatamente a mesma descrição de mercado. Confira se não apostou no mesmo lado duas vezes.',
    };
  }

  const parsed = nonEmpty.map(parseMarketFromLabel);

  // Checagem específica para 2 pernas
  if (parsed.length === 2) {
    const [a, b] = parsed;

    // Over / Under
    if (a.kind === 'over_under' && b.kind === 'over_under') {
      if (a.side === b.side) {
        return {
          level: 'error',
          label: 'Mesmo lado (Over/Under)!',
          detail:
            'As duas pernas estão do mesmo lado (ambas Mais de ou ambas Menos de). Não há cobertura!',
        };
      }
      if (a.line !== undefined && b.line !== undefined) {
        if (Math.abs(a.line - b.line) < 0.001) {
          return {
            level: 'ok',
            label: 'Mercados opostos confirmados',
            detail: `Mais de ${formatDecimalBR(a.line, 1)} ↔ Menos de ${formatDecimalBR(b.line, 1)} — cobertura total sem buraco de linha.`,
          };
        }
        const overLine = a.side === 'over' ? a.line : b.line;
        const underLine = a.side === 'under' ? a.line : b.line;
        if (overLine > underLine) {
          return {
            level: 'error',
            label: 'Buraco entre as linhas!',
            detail: `Mais de ${formatDecimalBR(overLine, 1)} vs. Menos de ${formatDecimalBR(underLine, 1)} deixa resultados descobertos onde ambas perdem!`,
          };
        }
        return {
          level: 'ok',
          label: 'Linhas com faixa dupla',
          detail: `Mais de ${formatDecimalBR(overLine, 1)} vs. Menos de ${formatDecimalBR(underLine, 1)} cobre tudo e ainda gera duplo green no meio.`,
        };
      }
    }

    // Ambas Marcam Sim vs Não
    if (a.kind === 'btts' && b.kind === 'btts') {
      if (a.side === b.side) {
        return {
          level: 'error',
          label: 'Mesmo lado em Ambas Marcam!',
          detail: 'As duas pernas estão marcadas com o mesmo lado (Sim/Sim ou Não/Não).',
        };
      }
      return {
        level: 'ok',
        label: 'Mercados opostos confirmados',
        detail: 'Ambas Marcam Sim ↔ Ambas Marcam Não — cobertura completa.',
      };
    }

    // Handicap (+X vs -X)
    if (a.kind === 'handicap' && b.kind === 'handicap') {
      if (a.side === b.side) {
        return {
          level: 'error',
          label: 'Sinal igual no Handicap!',
          detail: 'As duas pernas têm o mesmo sinal (+/-). Confira os times e linhas do handicap.',
        };
      }
      if (a.line !== undefined && b.line !== undefined) {
        if (Math.abs(a.line - b.line) < 0.001) {
          return {
            level: 'ok',
            label: 'Handicaps opostos confirmados',
            detail: `Linha -${formatDecimalBR(a.line, 1)} ↔ +${formatDecimalBR(b.line, 1)} — cobertura alinhada.`,
          };
        }
        return {
          level: 'warn',
          label: 'Linhas diferentes no Handicap',
          detail: `Linhas ${formatDecimalBR(a.line, 1)} e ${formatDecimalBR(b.line, 1)} diferem. Confirme se não há buraco ou se é aposta de meio.`,
        };
      }
    }

    // Empate sem Dupla Chance
    if (
      (a.kind === 'draw' && b.kind !== 'double_chance' && b.kind !== 'not_team') ||
      (b.kind === 'draw' && a.kind !== 'double_chance' && a.kind !== 'not_team')
    ) {
      return {
        level: 'warn',
        label: 'Atenção à cobertura de 3 vias',
        detail:
          'Uma perna é Empate, mas a outra não indica Dupla Chance (12) ou Lay. Confirme que não falta a 3ª via.',
      };
    }
  }

  return {
    level: 'ok',
    label: `${nonEmpty.length} seleções preenchidas`,
    detail:
      'Confirme visualmente que as seleções são mutuamente exclusivas e cobrem todos os resultados do evento.',
  };
}

export function verifySurebetCoverage(
  evaluation: SurebetEvaluation,
  fxRates: FxRatesToBRL = DEFAULT_FX_TO_BRL
): SurebetVerificationResult {
  const activeLegs = evaluation.legs.filter(
    (e) => e.leg.odd > 1 && (e.leg.stake > 0 || e.leg.isFreebet)
  );

  if (!evaluation.isValid || activeLegs.length === 0) {
    return {
      status: 'idle',
      headline: 'Aguardando odds e valores válidos para verificar a cobertura.',
      impliedProbSum: 0,
      checks: [],
    };
  }

  if (activeLegs.length === 1) {
    const single = activeLegs[0];
    const f = computeLegFactors(single.leg, fxRates);
    const implied = f.effectiveOdd > 1 ? (1 / f.effectiveOdd) * 100 : 0;
    return {
      status: 'warning',
      headline: 'Super-Odd / Aposta simples (1 perna, sem proteção).',
      impliedProbSum: implied,
      checks: [
        {
          level: 'warn',
          label: 'Sem cobertura oposta',
          detail: `Se bater: ${formatBRL(single.profitIfWin, true)} · Se não bater: ${formatBRL(-evaluation.totalInvested)}.`,
        },
      ],
    };
  }

  const checks: VerifierCheck[] = [];

  // 1. Soma das probabilidades implícitas (com odds efetivas pós-comissão/aumento)
  const hasFreebet = evaluation.legs.some((l) => l.leg.isFreebet);
  let impliedProbSum = 0;
  for (const evLeg of evaluation.legs) {
    const f = computeLegFactors(evLeg.leg, fxRates);
    if (f.effectiveOdd > 1) {
      impliedProbSum += (1 / f.effectiveOdd) * 100;
    }
  }

  if (!hasFreebet && impliedProbSum >= 99.95) {
    checks.push({
      level: 'error',
      label: 'Odds não fecham surebet!',
      detail: `Soma das odds efetivas está em ${formatPercent(impliedProbSum)} (acima de 100%). Há perda matemática garantida se equalizar.`,
    });
  }

  // 2. Só adiciona alerta financeiro se houver prejuízo em alguma perna ou zero a zero
  const losingLegs = evaluation.legs.filter((l) => l.profitIfWin < -0.05);
  if (losingLegs.length > 0) {
    const worst = losingLegs.reduce((a, b) =>
      a.profitIfWin < b.profitIfWin ? a : b
    );
    const worstName = worst.leg.bookmaker.trim() || 'uma das pernas';
    checks.push({
      level: 'error',
      label: 'Risco de prejuízo detectado!',
      detail: `Se bater "${worstName}", você perde ${formatBRL(Math.abs(worst.profitIfWin))}. Ajuste os valores ou clique em Equalizar.`,
    });
  } else if (evaluation.minProfit >= -0.05 && evaluation.minProfit < 0.05) {
    checks.push({
      level: 'warn',
      label: 'Cobertura no zero a zero',
      detail: `Uma perna devolve o investimento (lucro mín. ${formatBRL(evaluation.minProfit)} e máx. ${formatBRL(evaluation.maxProfit)}).`,
    });
  }

  // 3. Verificação semântica de mercados (linhas / lados opostos / duplicatas)
  const marketCheck = verifyMarketCoverage(
    evaluation.legs.map((l) => l.leg.bookmaker)
  );
  checks.push(marketCheck);

  const hasError = checks.some((c) => c.level === 'error');
  const hasWarn = checks.some((c) => c.level === 'warn');

  let status: VerifierStatus = 'safe';
  let headline = 'Aposta correta! A surebet se cobre totalmente em qualquer resultado.';
  if (hasError) {
    status = 'danger';
    headline = 'Atenção: a aposta NÃO se cobre ou possui erro — revise antes de confirmar!';
  } else if (hasWarn) {
    status = 'warning';
    headline = 'Aposta sem prejuízo, mas revise os pontos de atenção abaixo.';
  }

  return {
    status,
    headline,
    impliedProbSum,
    checks,
  };
}
