import type { SurebetEvaluation, SurebetLeg } from '../types/surebet';
import type { OnlineEventVerification } from './eventLookup.ts';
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
  kind:
    | 'over_under'
    | 'btts'
    | 'handicap'
    | 'draw'
    | 'not_team'
    | 'double_chance'
    | 'team_winner'
    | 'unknown';
  side?: 'over' | 'under' | 'yes' | 'no' | 'plus' | 'minus';
  line?: number;
  period?: '1h' | '2h' | null;
  teamSide: 'A' | 'B' | 'both' | 'foreign' | 'none';
  matchedTeamName?: string;
  residualWords: string[];
  hasTwoWayHint: boolean;
  raw: string;
}

function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function cleanWords(s: string): string[] {
  return normalizeText(s)
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

const WEAK_TEAM_TOKENS = new Set([
  'fc', 'cf', 'sc', 'ec', 'ac', 'cd', 'ud', 'sd', 'rc', 'ca', 'cs', 'se', 'cr',
  'aa', 'ae', 'af', 'as', 'ss', 'us', 'sv', 'bv', 'fk', 'nk', 'sk', 'if', 'bk',
  'de', 'da', 'do', 'dos', 'das', 'del', 'la', 'le', 'les', 'los', 'el', 'al',
  'the', 'and', 'club', 'clube', 'sport', 'real', 'city', 'united', 'atletico',
  'new', 'san', 'sao', 'santa', 'st',
]);

// Termos comuns de mercado/aposta que NÃO indicam nome de time estrangeiro
const MARKET_STOPWORDS = new Set([
  'total', 'de', 'da', 'do', 'dos', 'das', 'gols', 'gol', 'pontos', 'ponto', 'pts',
  'escanteios', 'escanteio', 'cantos', 'canto', 'cartoes', 'cartao', 'amarelo', 'amarelos',
  'vermelho', 'chutes', 'chute', 'finalizacoes', 'finalizacao', 'rebotes', 'assistencias',
  'mais', 'menos', 'acima', 'abaixo', 'over', 'under', 'ou', 'e', 'com', 'sem', 'para',
  'ambas', 'ambos', 'marcam', 'marca', 'marcara', 'marcar', 'btts', 'sim', 'nao', 'yes', 'no',
  'empate', 'draw', 'anula', 'dnb', 'vence', 'vencer', 'ganha', 'ganhar', 'vencedor',
  'winner', 'moneyline', 'ml', 'resultado', 'final', 'placar', 'exato', 'dupla', 'chance',
  'hipotese', 'casa', 'fora', 'visitante', 'mandante', 'home', 'away', 'handicap', 'hc',
  'spread', 'asiatico', 'europeu', 'ah', 'eh', 'linha', 'linhas', 'tempo', '1o', '2o',
  '1t', '2t', 'primeiro', 'segundo', 'metade', 'half', 'ht', 'ft', 'quarto', 'quarter',
  '1q', '2q', '3q', '4q', 'set', 'sets', 'game', 'games', 'partidas', 'partida',
  'prorrogacao', 'incluso', 'incluindo', 'ot', 'regular', 'regulamentar', 'not', 'lay',
  'back', 'super', 'odd', 'superodd', 'boost', 'freebet', 'aposta', 'no', 'na', 'em',
  'ao', 'a', 'o', 'os', 'as', '1x', 'x2', '12', 'vias', 'via', 'perna', 'equipe', 'time',
  'selecao', 'qualquer', 'momento', 'anotar', 'jogador', 'player', 'team',
]);

export function parseEventTeams(eventName: string): [string, string] | null {
  const cleaned = eventName.trim();
  if (!cleaned) return null;
  const separators = [/\s+vs\.?\s+/i, /\s+x\s+/i, /\s+@\s+/i, /\s+v\s+/i, /\s+[—–-]\s+/];
  for (const sep of separators) {
    const parts = cleaned.split(sep).map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2) {
      return [parts[0], parts.slice(1).join(' ')];
    }
  }
  return null;
}

interface EventTeamContext {
  teamA: string;
  teamB: string;
  tokensA: string[];
  tokensB: string[];
  fullA: string;
  fullB: string;
}

function buildEventContext(
  eventName: string,
  onlineEvent?: OnlineEventVerification | null
): EventTeamContext | null {
  const parsed = parseEventTeams(eventName);
  if (!parsed) return null;

  let [teamA, teamB] = parsed;
  const fullA = normalizeText(teamA);
  const fullB = normalizeText(teamB);

  const tokensASet = new Set(cleanWords(teamA).filter((w) => w.length >= 2));
  const tokensBSet = new Set(cleanWords(teamB).filter((w) => w.length >= 2));

  // Se a verificação online confirmou os nomes canônicos, adiciona ao conjunto correspondente
  if (onlineEvent?.status === 'confirmed' && onlineEvent.matchedEvent) {
    const home = onlineEvent.matchedEvent.homeTeam;
    const away = onlineEvent.matchedEvent.awayTeam;
    const homeWords = cleanWords(home);
    const awayWords = cleanWords(away);

    const aMatchesHome = homeWords.some((w) => !WEAK_TEAM_TOKENS.has(w) && tokensASet.has(w));
    const aMatchesAway = awayWords.some((w) => !WEAK_TEAM_TOKENS.has(w) && tokensASet.has(w));
    const bMatchesHome = homeWords.some((w) => !WEAK_TEAM_TOKENS.has(w) && tokensBSet.has(w));
    const bMatchesAway = awayWords.some((w) => !WEAK_TEAM_TOKENS.has(w) && tokensBSet.has(w));

    if (aMatchesHome || bMatchesAway) {
      homeWords.forEach((w) => w.length >= 2 && tokensASet.add(w));
      awayWords.forEach((w) => w.length >= 2 && tokensBSet.add(w));
    } else if (aMatchesAway || bMatchesHome) {
      awayWords.forEach((w) => w.length >= 2 && tokensASet.add(w));
      homeWords.forEach((w) => w.length >= 2 && tokensBSet.add(w));
    }
  }

  // Tokens que aparecem nos DOIS times (ex: "Real" em "Real Ávila vs Real Madrid") não diferenciam um time do outro
  const shared = new Set<string>();
  for (const t of tokensASet) {
    if (tokensBSet.has(t)) shared.add(t);
  }

  const filterDistinct = (set: Set<string>) => {
    const all = Array.from(set).filter((t) => !shared.has(t));
    const strong = all.filter((t) => !WEAK_TEAM_TOKENS.has(t) && t.length >= 3);
    return strong.length > 0 ? strong : all.filter((t) => t.length >= 2);
  };

  return {
    teamA,
    teamB,
    tokensA: filterDistinct(tokensASet),
    tokensB: filterDistinct(tokensBSet),
    fullA,
    fullB,
  };
}

function tokenMatchesList(word: string, targets: string[]): boolean {
  if (targets.length === 0) return false;
  return targets.some(
    (t) =>
      word === t ||
      (word.length >= 4 && t.includes(word)) ||
      (t.length >= 4 && word.includes(t))
  );
}

function detectPeriod(norm: string): '1h' | '2h' | null {
  if (/\b(1o?\s*tempo|1º\s*tempo|1t|primeiro\s*tempo|1st\s*half|\bht\b|1q|1o?\s*quarto)\b/.test(norm)) {
    return '1h';
  }
  if (/\b(2o?\s*tempo|2º\s*tempo|2t|segundo\s*tempo|2nd\s*half|2q|2o?\s*quarto)\b/.test(norm)) {
    return '2h';
  }
  return null;
}

function parseMarketFromLabel(
  label: string,
  eventCtx: EventTeamContext | null
): ParsedMarket {
  const norm = normalizeText(label);
  const words = cleanWords(label);
  const period = detectPeriod(norm);
  const hasTwoWayHint =
    /\b(dnb|empate\s+anula|draw\s+no\s+bet|ml|moneyline|prorrogacao|sem\s+empate|2\s*vias|nba|wnba|nfl|mlb|ufc|mma|atp|wta|tenis|basquete|volei|esports)\b/.test(
      norm
    );

  // Palavras que sobram após tirar termos genéricos de mercado e números
  const contentWords = words.filter(
    (w) =>
      w.length >= 3 &&
      !/^\d+$/.test(w) &&
      !MARKET_STOPWORDS.has(w) &&
      !WEAK_TEAM_TOKENS.has(w)
  );

  let teamSide: ParsedMarket['teamSide'] = 'none';
  let matchedTeamName: string | undefined;
  let residualWords: string[] = [];

  if (eventCtx && contentWords.length > 0) {
    const hitsA = contentWords.filter((w) => tokenMatchesList(w, eventCtx.tokensA));
    const hitsB = contentWords.filter((w) => tokenMatchesList(w, eventCtx.tokensB));
    const unmatched = contentWords.filter(
      (w) =>
        !tokenMatchesList(w, eventCtx.tokensA) &&
        !tokenMatchesList(w, eventCtx.tokensB)
    );

    if (hitsA.length > 0 && hitsB.length > 0) {
      teamSide = 'both';
    } else if (hitsA.length > 0) {
      teamSide = 'A';
      matchedTeamName = eventCtx.teamA;
    } else if (hitsB.length > 0) {
      teamSide = 'B';
      matchedTeamName = eventCtx.teamB;
    } else if (unmatched.length > 0) {
      teamSide = 'foreign';
      residualWords = unmatched;
    }
  } else if (contentWords.length > 0) {
    residualWords = contentWords;
  }

  if (!norm) {
    return {
      kind: 'unknown',
      period,
      teamSide,
      matchedTeamName,
      residualWords,
      hasTwoWayHint,
      raw: label,
    };
  }

  // 1. Over / Under (Mais de / Menos de / Over / Under)
  const overMatch = norm.match(
    /(?:mais\s+de|acima\s+de|over|\+)\s*(\d+(?:[.,]\d+)?)/i
  );
  const underMatch = norm.match(
    /(?:menos\s+de|abaixo\s+de|under)\s*(\d+(?:[.,]\d+)?)/i
  );
  const looksLikeTotals =
    /mais\s+de|menos\s+de|acima|abaixo|over|under|gols|gol|pontos|escanteios|cartoes|chutes|total/.test(
      norm
    );

  if (overMatch && !/handicap|spread/.test(norm) && looksLikeTotals) {
    return {
      kind: 'over_under',
      side: 'over',
      line: Number(overMatch[1].replace(',', '.')),
      period,
      teamSide,
      matchedTeamName,
      residualWords,
      hasTwoWayHint,
      raw: label,
    };
  }
  if (underMatch && !/handicap|spread/.test(norm)) {
    return {
      kind: 'over_under',
      side: 'under',
      line: Number(underMatch[1].replace(',', '.')),
      period,
      teamSide,
      matchedTeamName,
      residualWords,
      hasTwoWayHint,
      raw: label,
    };
  }

  // 2. Ambas marcam / BTTS
  if (/amb[oa]s\s+marcam|btts/.test(norm)) {
    if (/\bsim\b|\byes\b/.test(norm)) {
      return {
        kind: 'btts',
        side: 'yes',
        period,
        teamSide,
        matchedTeamName,
        residualWords,
        hasTwoWayHint,
        raw: label,
      };
    }
    if (/\bnao\b|\bno\b/.test(norm)) {
      return {
        kind: 'btts',
        side: 'no',
        period,
        teamSide,
        matchedTeamName,
        residualWords,
        hasTwoWayHint,
        raw: label,
      };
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
        period,
        teamSide,
        matchedTeamName,
        residualWords,
        hasTwoWayHint,
        raw: label,
      };
    }
  }

  // 4. Dupla chance / Not team / Empate
  if (/ou\s+empate|dupla\s+chance|\b1x\b|\bx2\b|\b12\b/.test(norm)) {
    return {
      kind: 'double_chance',
      period,
      teamSide,
      matchedTeamName,
      residualWords,
      hasTwoWayHint,
      raw: label,
    };
  }
  if (/\bnot\s+[a-z0-9]+/.test(norm)) {
    return {
      kind: 'not_team',
      period,
      teamSide,
      matchedTeamName,
      residualWords,
      hasTwoWayHint,
      raw: label,
    };
  }
  if (/^empate$|—\s*empate\b|\bempate\b/.test(norm) && !/anula/.test(norm)) {
    return {
      kind: 'draw',
      period,
      teamSide,
      matchedTeamName,
      residualWords,
      hasTwoWayHint,
      raw: label,
    };
  }

  // 5. Seleção nominal de time/vencedor
  if (teamSide === 'A' || teamSide === 'B' || teamSide === 'foreign' || contentWords.length > 0) {
    return {
      kind: 'team_winner',
      period,
      teamSide,
      matchedTeamName,
      residualWords,
      hasTwoWayHint,
      raw: label,
    };
  }

  return {
    kind: 'unknown',
    period,
    teamSide,
    matchedTeamName,
    residualWords,
    hasTwoWayHint,
    raw: label,
  };
}

function verifyMarketCoverage(
  legs: SurebetLeg[],
  eventName: string,
  onlineEvent?: OnlineEventVerification | null
): VerifierCheck[] {
  const results: VerifierCheck[] = [];
  const eventCtx = buildEventContext(eventName, onlineEvent);

  // Checagem de confronto divergente confirmado online
  if (onlineEvent?.status === 'opponent_mismatch' && onlineEvent.mismatchDetail) {
    results.push({
      level: 'error',
      label: `Confronto divergente (${onlineEvent.source ?? 'agenda oficial'})!`,
      detail: onlineEvent.mismatchDetail,
    });
  }

  const nonEmptyLegs = legs.filter((l) => l.bookmaker.trim().length > 0);
  if (nonEmptyLegs.length === 0) {
    if (legs.length >= 2) {
      results.push({
        level: 'warn',
        label: 'Mercados/seleções em branco',
        detail:
          'Preencha o campo Mercado de cada perna (ex: Time A, Time B, Mais de 2,5 / Menos de 2,5) para validar a cobertura.',
      });
    }
    return results;
  }

  const parsed = nonEmptyLegs.map((leg) => ({
    leg,
    market: parseMarketFromLabel(leg.bookmaker, eventCtx),
  }));

  // Checa se alguma perna menciona um time que NÃO pertence ao evento informado
  if (eventCtx) {
    const foreignLegs = parsed.filter((p) => p.market.teamSide === 'foreign');
    for (const fl of foreignLegs) {
      results.push({
        level: 'error',
        label: 'Time fora do evento detectado!',
        detail: `"${fl.leg.bookmaker.trim()}" não corresponde a "${eventCtx.teamA}" nem a "${eventCtx.teamB}". Confira se não há times de jogos diferentes!`,
      });
    }
    if (foreignLegs.length > 0) {
      return results;
    }
  }

  if (nonEmptyLegs.length < 2) {
    if (legs.length >= 2) {
      results.push({
        level: 'warn',
        label: 'Conferência incompleta',
        detail:
          'Informe o mercado em todas as pernas para confirmar se os lados são realmente opostos.',
      });
    }
    return results;
  }

  // Checagem específica para 2 pernas
  if (parsed.length === 2) {
    const [pA, pB] = parsed;
    const a = pA.market;
    const b = pB.market;
    const normA = normalizeText(pA.leg.bookmaker);
    const normB = normalizeText(pB.leg.bookmaker);

    // Back vs Lay na mesma seleção / mesmo time
    const isBackLayPair = pA.leg.type !== pB.leg.type;
    if (isBackLayPair) {
      const sameText = normA === normB;
      const sameTeam =
        a.teamSide !== 'none' &&
        a.teamSide !== 'foreign' &&
        a.teamSide === b.teamSide &&
        a.kind === b.kind;
      if (sameText || sameTeam) {
        results.push({
          level: 'ok',
          label: 'Mercados opostos confirmados (Back ↔ Lay)',
          detail: `Entrada a favor e contra na mesma seleção ("${pA.leg.bookmaker.trim()}") — cobertura completa.`,
        });
        return results;
      }
      results.push({
        level: 'warn',
        label: 'Back e Lay com descrições diferentes',
        detail: `Verifique se Back "${pA.leg.bookmaker.trim()}" e Lay "${pB.leg.bookmaker.trim()}" representam exatamente o mesmo resultado.`,
      });
      return results;
    }

    // Descrições idênticas (Back + Back ou Lay + Lay)
    if (normA === normB) {
      results.push({
        level: 'error',
        label: 'Mercados repetidos!',
        detail:
          'Há duas pernas com exatamente a mesma seleção. Confira se não apostou no mesmo lado duas vezes.',
      });
      return results;
    }

    // Períodos divergentes (ex: 1º tempo vs 2º tempo ou 1º tempo vs jogo inteiro)
    if (
      (a.period && b.period && a.period !== b.period) ||
      (Boolean(a.period) !== Boolean(b.period) && a.kind === b.kind)
    ) {
      results.push({
        level: 'warn',
        label: 'Atenção ao período dos mercados',
        detail:
          'Uma das pernas cita um período específico (ex: 1º tempo) e a outra não indica o mesmo período. Confirme antes de fechar.',
      });
    }

    // Over / Under
    if (a.kind === 'over_under' && b.kind === 'over_under') {
      if (
        eventCtx &&
        (a.teamSide === 'A' || a.teamSide === 'B') &&
        (b.teamSide === 'A' || b.teamSide === 'B') &&
        a.teamSide !== b.teamSide
      ) {
        results.push({
          level: 'error',
          label: 'Times diferentes nos Totais!',
          detail: `Uma perna aposta nos totais de "${a.matchedTeamName}" e a outra nos de "${b.matchedTeamName}". Não são opostas!`,
        });
        return results;
      }

      if (a.side === b.side) {
        results.push({
          level: 'error',
          label: 'Mesmo lado (Over/Under)!',
          detail:
            'As duas pernas estão do mesmo lado (ambas Mais de ou ambas Menos de). Não há cobertura!',
        });
        return results;
      }

      if (a.line !== undefined && b.line !== undefined) {
        if (Math.abs(a.line - b.line) < 0.001) {
          results.push({
            level: 'ok',
            label: 'Mercados opostos confirmados',
            detail: `Mais de ${formatDecimalBR(a.line, 1)} ↔ Menos de ${formatDecimalBR(b.line, 1)} — cobertura total sem buraco de linha.`,
          });
          return results;
        }
        const overLine = a.side === 'over' ? a.line : b.line;
        const underLine = a.side === 'under' ? a.line : b.line;
        if (overLine > underLine) {
          results.push({
            level: 'error',
            label: 'Buraco entre as linhas!',
            detail: `Mais de ${formatDecimalBR(overLine, 1)} vs. Menos de ${formatDecimalBR(underLine, 1)} deixa resultados descobertos onde ambas perdem!`,
          });
          return results;
        }
        results.push({
          level: 'ok',
          label: 'Linhas com faixa dupla',
          detail: `Mais de ${formatDecimalBR(overLine, 1)} vs. Menos de ${formatDecimalBR(underLine, 1)} cobre tudo e ainda gera duplo green no meio.`,
        });
        return results;
      }
    }

    // Ambas Marcam Sim vs Não
    if (a.kind === 'btts' && b.kind === 'btts') {
      if (a.side === b.side) {
        results.push({
          level: 'error',
          label: 'Mesmo lado em Ambas Marcam!',
          detail: 'As duas pernas estão marcadas com o mesmo lado (Sim/Sim ou Não/Não).',
        });
        return results;
      }
      results.push({
        level: 'ok',
        label: 'Mercados opostos confirmados',
        detail: 'Ambas Marcam Sim ↔ Ambas Marcam Não — cobertura completa.',
      });
      return results;
    }

    // Handicap (+X vs -X)
    if (a.kind === 'handicap' && b.kind === 'handicap') {
      if (a.side === b.side) {
        results.push({
          level: 'error',
          label: 'Sinal igual no Handicap!',
          detail: 'As duas pernas têm o mesmo sinal (+/-). Confira os times e linhas do handicap.',
        });
        return results;
      }
      if (a.line !== undefined && b.line !== undefined) {
        if (Math.abs(a.line - b.line) < 0.001) {
          results.push({
            level: 'ok',
            label: 'Handicaps opostos confirmados',
            detail: `Linha -${formatDecimalBR(a.line, 1)} ↔ +${formatDecimalBR(b.line, 1)} — cobertura alinhada.`,
          });
          return results;
        }
        results.push({
          level: 'warn',
          label: 'Linhas diferentes no Handicap',
          detail: `Linhas ${formatDecimalBR(a.line, 1)} e ${formatDecimalBR(b.line, 1)} diferem. Confirme se não há buraco ou se é aposta de meio.`,
        });
        return results;
      }
    }

    // Empate sem Dupla Chance
    if (
      (a.kind === 'draw' && b.kind !== 'double_chance' && b.kind !== 'not_team') ||
      (b.kind === 'draw' && a.kind !== 'double_chance' && a.kind !== 'not_team')
    ) {
      results.push({
        level: 'warn',
        label: 'Atenção à cobertura de 3 vias',
        detail:
          'Uma perna é Empate, mas a outra não indica Dupla Chance (12) ou Lay. Confirme que não falta a 3ª via.',
      });
      return results;
    }

    // Famílias incompatíveis (ex: Time/Handicap de um lado e Over/Under ou BTTS do outro)
    const isLineMarket = (k: ParsedMarket['kind']) =>
      k === 'over_under' || k === 'btts';
    const isOutcomeMarket = (k: ParsedMarket['kind']) =>
      k === 'team_winner' || k === 'handicap' || k === 'double_chance';

    if (
      (isLineMarket(a.kind) && isOutcomeMarket(b.kind)) ||
      (isLineMarket(b.kind) && isOutcomeMarket(a.kind))
    ) {
      results.push({
        level: 'error',
        label: 'Mercados incompatíveis entre as pernas!',
        detail: `"${pA.leg.bookmaker.trim()}" e "${pB.leg.bookmaker.trim()}" são mercados de tipos diferentes — há cenários em que ambas as apostas perdem!`,
      });
      return results;
    }

    // Duas pernas de time/vencedor (Back vs Back) com evento preenchido
    if (eventCtx && a.kind === 'team_winner' && b.kind === 'team_winner') {
      if ((a.teamSide === 'A' && b.teamSide === 'A') || (a.teamSide === 'B' && b.teamSide === 'B')) {
        results.push({
          level: 'error',
          label: 'Mesmo time nas duas pernas!',
          detail: `As duas seleções apontam para "${a.matchedTeamName}". Falta cobrir o outro lado do confronto!`,
        });
        return results;
      }

      if (
        (a.teamSide === 'A' && b.teamSide === 'B') ||
        (a.teamSide === 'B' && b.teamSide === 'A')
      ) {
        const eventNorm = normalizeText(eventName);
        const eventTwoWayHint =
          /\b(nba|wnba|nfl|mlb|ufc|mma|atp|wta|tenis|basquete|volei|esports)\b/.test(
            eventNorm
          );
        const eventSoccerHint =
          /\b(futebol|soccer|brasileirao|libertadores|champions|premier\s+league|la\s+liga|serie\s+a|bundesliga)\b/.test(
            eventNorm
          );

        const onlineIsTwoWay =
          onlineEvent?.status === 'confirmed' ? onlineEvent.matchedEvent?.isTwoWay : null;

        if (onlineIsTwoWay === true || eventTwoWayHint || a.hasTwoWayHint || b.hasTwoWayHint) {
          const sportBadge =
            onlineEvent?.status === 'confirmed' && onlineEvent.matchedEvent?.sport
              ? `${onlineEvent.matchedEvent.sport}${
                  onlineEvent.matchedEvent.league ? ` · ${onlineEvent.matchedEvent.league}` : ''
                }`
              : 'esporte de 2 vias';
          results.push({
            level: 'ok',
            label: `Times opostos confirmados (${sportBadge})`,
            detail: `"${eventCtx.teamA}" ↔ "${eventCtx.teamB}" — confronto válido sem empate, cobertura completa.`,
          });
          return results;
        }

        if (onlineIsTwoWay === false || eventSoccerHint) {
          results.push({
            level: 'warn',
            label: 'Atenção à 3ª via (Empate)!',
            detail: `Em Futebol, "${eventCtx.teamA}" vs. "${eventCtx.teamB}" seco perde se houver empate (a menos que seja Empate Anula / DNB).`,
          });
          return results;
        }

        results.push({
          level: 'warn',
          label: `Times opostos do evento (${eventCtx.teamA} ↔ ${eventCtx.teamB})`,
          detail:
            'Times conferem com o evento, mas confirme se o esporte não tem empate (ex: Basquete/Tênis) ou se ambas são Empate Anula (DNB).',
        });
        return results;
      }
    }

    // Sem evento preenchido ou mercados não reconhecidos automaticamente: NÃO validar como verde seguro!
    if (!eventCtx) {
      results.push({
        level: 'warn',
        label: 'Evento não informado para validar times',
        detail: `Preencha o campo do jogo como "Time A vs. Time B" para conferir se "${pA.leg.bookmaker.trim()}" e "${pB.leg.bookmaker.trim()}" pertencem ao mesmo evento.`,
      });
      return results;
    }

    results.push({
      level: 'warn',
      label: 'Mercados não confirmados automaticamente',
      detail:
        'Confirme visualmente se as duas seleções se cobrem totalmente sem buracos ou risco de empate.',
    });
    return results;
  }

  // Checagem específica para 3 pernas (ex: 1X2 no futebol)
  if (parsed.length === 3 && eventCtx) {
    const hasA = parsed.some((p) => p.market.teamSide === 'A' && p.market.kind === 'team_winner');
    const hasB = parsed.some((p) => p.market.teamSide === 'B' && p.market.kind === 'team_winner');
    const hasDraw = parsed.some((p) => p.market.kind === 'draw');
    if (hasA && hasB && hasDraw) {
      results.push({
        level: 'ok',
        label: 'Cobertura 3 vias (1X2) confirmada',
        detail: `"${eventCtx.teamA}" · Empate · "${eventCtx.teamB}" — tempo regulamentar totalmente coberto.`,
      });
      return results;
    }
  }

  results.push({
    level: 'warn',
    label: `${nonEmptyLegs.length} seleções preenchidas`,
    detail:
      'Confirme visualmente que as seleções são mutuamente exclusivas e cobrem todos os resultados do evento.',
  });
  return results;
}

export function verifySurebetCoverage(
  evaluation: SurebetEvaluation,
  fxRates: FxRatesToBRL = DEFAULT_FX_TO_BRL,
  eventName = '',
  onlineEvent?: OnlineEventVerification | null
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
    const singleChecks: VerifierCheck[] = [
      {
        level: 'warn',
        label: 'Sem cobertura oposta',
        detail: `Se bater: ${formatBRL(single.profitIfWin, true)} · Se não bater: ${formatBRL(-evaluation.totalInvested)}.`,
      },
    ];

    const eventCtx = buildEventContext(eventName, onlineEvent);
    if (eventCtx && single.leg.bookmaker.trim()) {
      const parsedSingle = parseMarketFromLabel(single.leg.bookmaker, eventCtx);
      if (parsedSingle.teamSide === 'foreign') {
        singleChecks.unshift({
          level: 'error',
          label: 'Time fora do evento detectado!',
          detail: `"${single.leg.bookmaker.trim()}" não corresponde a "${eventCtx.teamA}" nem a "${eventCtx.teamB}".`,
        });
      }
    }

    if (onlineEvent?.status === 'opponent_mismatch' && onlineEvent.mismatchDetail) {
      singleChecks.unshift({
        level: 'error',
        label: `Confronto divergente (${onlineEvent.source ?? 'agenda oficial'})!`,
        detail: onlineEvent.mismatchDetail,
      });
    }

    const hasSingleError = singleChecks.some((c) => c.level === 'error');
    return {
      status: hasSingleError ? 'danger' : 'warning',
      headline: hasSingleError
        ? 'Atenção: o time/jogo informado não confere!'
        : 'Super-Odd / Aposta simples (1 perna, sem proteção).',
      impliedProbSum: implied,
      checks: singleChecks,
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

  // 3. Verificação semântica de evento, times e mercados
  const marketChecks = verifyMarketCoverage(
    evaluation.legs.map((l) => l.leg),
    eventName,
    onlineEvent
  );
  checks.push(...marketChecks);

  const hasError = checks.some((c) => c.level === 'error');
  const hasWarn = checks.some((c) => c.level === 'warn');

  let status: VerifierStatus = 'safe';
  let headline = 'Aposta correta! A surebet se cobre totalmente em qualquer resultado.';
  if (hasError) {
    status = 'danger';
    headline = 'Atenção: a aposta NÃO se cobre ou possui erro — revise antes de confirmar!';
  } else if (hasWarn) {
    status = 'warning';
    headline = 'Sem prejuízo matemático, mas revise os pontos de atenção abaixo.';
  }

  return {
    status,
    headline,
    impliedProbSum,
    checks,
  };
}
