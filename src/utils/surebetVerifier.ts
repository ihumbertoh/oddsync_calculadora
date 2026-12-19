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

type StatCategory =
  | 'double_double'
  | 'triple_double'
  | 'pra'
  | 'pts_reb'
  | 'pts_ast'
  | 'reb_ast'
  | 'points'
  | 'rebounds'
  | 'assists'
  | 'threes'
  | 'blocks'
  | 'steals'
  | 'turnovers'
  | 'goals'
  | 'corners'
  | 'cards'
  | 'shots_on_target'
  | 'shots'
  | 'tackles'
  | 'saves';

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
  signedLine?: number; // Para handicap (+3.5 => 3.5, -4.5 => -4.5)
  statCategory: StatCategory | null;
  isPlayerProp: boolean;
  period: string | null;
  teamSide: 'A' | 'B' | 'both' | 'foreign' | 'none';
  matchedTeamName?: string;
  explicitExternalCode?: string;
  subjectWords: string[];
  residualWords: string[];
  hasTwoWayHint: boolean;
  isDnb: boolean;
  hasEarlyPayout: boolean;
  dcMask?: number; // Bitmask {1=TeamA, 2=Draw, 4=TeamB}
  raw: string;
}

// Mapa completo de siglas e nomes da NBA para reconhecimento instantâneo (ex: NYK <-> NY Knicks)
const NBA_TEAM_ALIASES: Record<string, string[]> = {
  atl: ['atlanta', 'hawks'],
  bos: ['boston', 'celtics'],
  bkn: ['brooklyn', 'nets', 'brk'],
  brk: ['brooklyn', 'nets', 'bkn'],
  cha: ['charlotte', 'hornets', 'cho'],
  cho: ['charlotte', 'hornets', 'cha'],
  chi: ['chicago', 'bulls'],
  cle: ['cleveland', 'cavaliers', 'cavs'],
  dal: ['dallas', 'mavericks', 'mavs'],
  den: ['denver', 'nuggets'],
  det: ['detroit', 'pistons'],
  gsw: ['golden', 'state', 'warriors'],
  hou: ['houston', 'rockets'],
  ind: ['indiana', 'pacers'],
  lac: ['clippers', 'los angeles clippers'],
  lal: ['lakers', 'los angeles lakers'],
  mem: ['memphis', 'grizzlies'],
  mia: ['miami', 'heat'],
  mil: ['milwaukee', 'bucks'],
  min: ['minnesota', 'timberwolves', 'wolves'],
  nop: ['pelicans', 'new orleans pelicans'],
  nyk: ['knicks', 'new york knicks', 'ny'],
  okc: ['oklahoma', 'thunder'],
  orl: ['orlando', 'magic'],
  phi: ['philadelphia', '76ers', 'sixers'],
  phx: ['phoenix', 'suns', 'pho'],
  pho: ['phoenix', 'suns', 'phx'],
  por: ['portland', 'trail', 'blazers'],
  sac: ['sacramento', 'kings'],
  sas: ['san antonio', 'spurs'],
  tor: ['toronto', 'raptors'],
  uta: ['utah', 'jazz'],
  was: ['washington', 'wizards', 'wsh'],
  wsh: ['washington', 'wizards', 'was'],
};

const NBA_STRONG_NAMES = new Set(
  Object.values(NBA_TEAM_ALIASES)
    .flat()
    .flatMap((s) => s.split(' '))
    .filter((w) => w.length >= 4 && !['state', 'york', 'city', 'trail'].includes(w))
);

const STAT_CATEGORY_LABELS: Record<StatCategory, string> = {
  double_double: 'Duplo-Duplo',
  triple_double: 'Triplo-Duplo',
  pra: 'Pontos + Rebotes + Assistências',
  pts_reb: 'Pontos + Rebotes',
  pts_ast: 'Pontos + Assistências',
  reb_ast: 'Rebotes + Assistências',
  points: 'Pontos',
  rebounds: 'Rebotes',
  assists: 'Assistências',
  threes: 'Bolas de 3',
  blocks: 'Tocos',
  steals: 'Roubos de bola',
  turnovers: 'Turnovers',
  goals: 'Gols',
  corners: 'Escanteios',
  cards: 'Cartões',
  shots_on_target: 'Chutes ao Gol',
  shots: 'Chutes / Finalizações',
  tackles: 'Desarmes',
  saves: 'Defesas',
};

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
  'new', 'san', 'sao', 'santa', 'st', 'ny', 'los', 'las',
]);

// Termos de mercado e props que NÃO representam nome de time nem de jogador
const MARKET_STOPWORDS = new Set([
  'total', 'totais', 'de', 'da', 'do', 'dos', 'das', 'gols', 'gol', 'golos', 'golo',
  'goals', 'pontos', 'ponto', 'pts', 'rebotes', 'rebote', 'reb', 'rebs',
  'assistencias', 'assistencia', 'ast', 'asts', 'cestas', 'cesta', 'bolas', 'bola',
  'tres', '3pt', '3pts', '3pm', 'triplos', 'triplo', 'duplo', 'dupla', 'double',
  'triple', 'pra', 'tocos', 'toco', 'blocks', 'blk', 'roubos', 'roubo', 'steals',
  'stl', 'turnovers', 'turnover', 'escanteios', 'escanteio', 'cantos', 'canto',
  'corners', 'cartoes', 'cartao', 'cards', 'amarelo', 'amarelos', 'vermelho',
  'chutes', 'chute', 'finalizacoes', 'finalizacao', 'arremates', 'arremesso',
  'arremessos', 'alvo', 'desarmes', 'defesas', 'saves', 'faltas', 'falta',
  'impedimentos', 'impedimento', 'laterais', 'lateral', 'mais', 'menos', 'acima',
  'abaixo', 'over', 'under', 'ou', 'e', 'com', 'sem', 'para', 'fazer', 'um', 'uma', 'marcam', 'marca', 'marcara',
  'marcar', 'anotar', 'receber', 'ambas', 'ambos', 'equipes', 'times', 'btts', 'sim',
  'nao', 'yes', 'no', 'empate', 'draw', 'anula', 'dnb', 'vence', 'vencer', 'ganha',
  'ganhar', 'vencedor', 'winner', 'moneyline', 'ml', 'resultado', 'final', 'placar',
  'exato', 'dupla', 'chance', 'hipotese', 'casa', 'fora', 'visitante', 'mandante',
  'home', 'away', 'handicap', 'hc', 'spread', 'asiatico', 'europeu', 'ah', 'eh',
  'linha', 'linhas', 'tempo', '1o', '2o', '1t', '2t', 'primeiro', 'segundo', 'metade',
  'half', 'ht', 'ft', 'quarto', 'quarter', '1q', '2q', '3q', '4q', 'set', 'sets',
  'game', 'games', 'partidas', 'partida', 'prorrogacao', 'incluso', 'incluindo', 'ot',
  'regular', 'regulamentar', 'not', 'lay', 'back', 'super', 'odd', 'superodd', 'boost',
  'freebet', 'aposta', 'no', 'na', 'nos', 'nas', 'em', 'ao', 'aos', 'a', 'o', 'os',
  'as', '1x', 'x2', '12', 'vias', 'via', 'perna', 'equipe', 'equipa', 'equipas', 'time',
  'clubes', 'selecao', 'qualquer', 'momento', 'jogador', 'player', 'team', 'ter',
  'conseguir', 'alcancar', 'pelo', 'menos', 'jogo', 'completo', 'inteiro', 'gg', 'ng',
  'sot', 'duas', 'dois', 'marcarem', 'fazerem', 'both', 'teams', 'score', 'scores', 'to',
  'pagamento', 'antecipado', 'antecipada', 'pa', 'early', 'payout', 'vantagem', '2gols',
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

function expandTeamTokens(rawName: string): string[] {
  const baseWords = cleanWords(rawName).filter((w) => w.length >= 2);
  const expanded = new Set<string>(baseWords);

  const norm = normalizeText(rawName);
  if (/\bny\b/.test(norm)) {
    expanded.add('new');
    expanded.add('york');
    if (norm.includes('knick')) expanded.add('nyk');
  }
  if (/\bla\b/.test(norm)) {
    expanded.add('los');
    expanded.add('angeles');
  }
  if (/\bno\b/.test(norm)) {
    expanded.add('new');
    expanded.add('orleans');
  }

  for (const [code, aliases] of Object.entries(NBA_TEAM_ALIASES)) {
    const matchesCode = baseWords.includes(code);
    const matchesAlias = aliases.some((a) =>
      a.includes(' ') ? norm.includes(a) : baseWords.includes(a)
    );
    if (matchesCode || matchesAlias) {
      expanded.add(code);
      aliases.forEach((a) => a.split(' ').forEach((w) => expanded.add(w)));
    }
  }

  return Array.from(expanded);
}

interface EventTeamContext {
  teamA: string;
  teamB: string;
  tokensA: string[];
  tokensB: string[];
  allKnownTeamTokens: Set<string>;
  isKnownTwoWaySport: boolean;
}

function buildEventContext(
  eventName: string,
  onlineEvent?: OnlineEventVerification | null
): EventTeamContext | null {
  const parsed = parseEventTeams(eventName);
  if (!parsed) return null;

  const [teamA, teamB] = parsed;
  const tokensASet = new Set(expandTeamTokens(teamA));
  const tokensBSet = new Set(expandTeamTokens(teamB));

  let isKnownTwoWaySport =
    /\b(nba|wnba|nfl|mlb|ufc|mma|atp|wta|tenis|basquete|volei|esports)\b/.test(
      normalizeText(eventName)
    ) ||
    Array.from(tokensASet).some((t) => NBA_STRONG_NAMES.has(t) || t in NBA_TEAM_ALIASES) ||
    Array.from(tokensBSet).some((t) => NBA_STRONG_NAMES.has(t) || t in NBA_TEAM_ALIASES);

  if (onlineEvent?.status === 'confirmed' && onlineEvent.matchedEvent) {
    const { homeTeam, awayTeam, isTwoWay } = onlineEvent.matchedEvent;
    if (isTwoWay === true) isKnownTwoWaySport = true;
    const homeWords = expandTeamTokens(homeTeam);
    const awayWords = expandTeamTokens(awayTeam);

    const aHitsHome = homeWords.some((w) => !WEAK_TEAM_TOKENS.has(w) && tokensASet.has(w));
    const bHitsAway = awayWords.some((w) => !WEAK_TEAM_TOKENS.has(w) && tokensBSet.has(w));
    const aHitsAway = awayWords.some((w) => !WEAK_TEAM_TOKENS.has(w) && tokensASet.has(w));
    const bHitsHome = homeWords.some((w) => !WEAK_TEAM_TOKENS.has(w) && tokensBSet.has(w));

    if (aHitsHome || bHitsAway) {
      homeWords.forEach((w) => tokensASet.add(w));
      awayWords.forEach((w) => tokensBSet.add(w));
    } else if (aHitsAway || bHitsHome) {
      awayWords.forEach((w) => tokensASet.add(w));
      homeWords.forEach((w) => tokensBSet.add(w));
    }
  }

  const shared = new Set<string>();
  for (const t of tokensASet) {
    if (tokensBSet.has(t)) shared.add(t);
  }

  const filterDistinct = (set: Set<string>) => {
    const all = Array.from(set).filter((t) => !shared.has(t));
    const strong = all.filter((t) => !WEAK_TEAM_TOKENS.has(t) && t.length >= 3);
    return strong.length > 0 ? strong : all.filter((t) => t.length >= 2);
  };

  const allKnownTeamTokens = new Set<string>([...tokensASet, ...tokensBSet]);

  return {
    teamA,
    teamB,
    tokensA: filterDistinct(tokensASet),
    tokensB: filterDistinct(tokensBSet),
    allKnownTeamTokens,
    isKnownTwoWaySport,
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

function detectStatCategory(norm: string): StatCategory | null {
  if (/tripl[oa][\s-]*dupl[oa]|triple[\s-]*double/.test(norm)) return 'triple_double';
  if (/dupl[oa][\s-]*dupl[oa]|double[\s-]*double/.test(norm)) return 'double_double';
  if (
    /pontos?\s*[+e]\s*rebotes?\s*[+e]\s*assist|pts\s*\+\s*reb\s*\+\s*ast|\bpra\b/.test(
      norm
    )
  ) {
    return 'pra';
  }
  if (/pontos?\s*[+e]\s*rebotes?|pts\s*\+\s*reb/.test(norm)) return 'pts_reb';
  if (/pontos?\s*[+e]\s*assist|pts\s*\+\s*ast/.test(norm)) return 'pts_ast';
  if (/rebotes?\s*[+e]\s*assist|reb\s*\+\s*ast/.test(norm)) return 'reb_ast';
  if (/bolas?\s*de\s*(?:3|tres)|cestas?\s*de\s*(?:3|tres)|arremessos?\s*de\s*(?:3|tres)|\b3\s*pontos\b|\b3pts?\b|\b3pm\b/.test(norm)) {
    return 'threes';
  }
  if (/\bpontos?\b|\bpts?\b/.test(norm)) return 'points';
  if (/\brebotes?\b|\brebs?\b/.test(norm)) return 'rebounds';
  if (/\bassistencias?\b|\basts?\b/.test(norm)) return 'assists';
  if (/\btocos?\b|\bblocks?\b|\bblk\b/.test(norm)) return 'blocks';
  if (/\broubos?\b|\bsteals?\b|\bstl\b/.test(norm)) return 'steals';
  if (/\bturnovers?\b/.test(norm)) return 'turnovers';
  if (/chutes?\s*(?:ao?|no)\s*gol|finalizacoes?\s*(?:no\s*gol|ao?\s*gol|certas)|no\s*alvo|shots?\s*on\s*target|\bsot\b/.test(norm)) {
    return 'shots_on_target';
  }
  if (/\bchutes?\b|\bfinalizacoes?\b|\barremates?\b|\bshots?\b/.test(norm)) return 'shots';
  if (/\bescanteios?\b|\bcantos?\b|\bcorners?\b/.test(norm)) return 'corners';
  if (/\bcartoes?\b|\bcartao\b|\bcards?\b/.test(norm)) return 'cards';
  if (/\bdesarmes?\b|\btackles?\b/.test(norm)) return 'tackles';
  if (/\bdefesas?\b|\bsaves?\b/.test(norm)) return 'saves';
  if (/\bgols?\b|\bgoals?\b/.test(norm)) return 'goals';
  return null;
}

function detectPeriod(norm: string): string | null {
  if (/\b(1o?\s*quarto|1º\s*quarto|1q|1st\s*quarter)\b/.test(norm)) return '1q';
  if (/\b(2o?\s*quarto|2º\s*quarto|2q|2nd\s*quarter)\b/.test(norm)) return '2q';
  if (/\b(3o?\s*quarto|3º\s*quarto|3q|3rd\s*quarter)\b/.test(norm)) return '3q';
  if (/\b(4o?\s*quarto|4º\s*quarto|4q|4th\s*quarter)\b/.test(norm)) return '4q';
  if (/\b(1o?\s*tempo|1º\s*tempo|1t|primeiro\s*tempo|1st\s*half|\bht\b)\b/.test(norm)) {
    return '1h';
  }
  if (/\b(2o?\s*tempo|2º\s*tempo|2t|segundo\s*tempo|2nd\s*half)\b/.test(norm)) {
    return '2h';
  }
  return null;
}

function detectExplicitExternalTeamCode(
  rawLabel: string,
  words: string[],
  eventCtx: EventTeamContext | null
): string | undefined {
  if (!eventCtx) return undefined;

  // Verifica códigos entre parênteses ex: "(NYK)", "(MIA)" ou códigos NBA isolados
  const parenCodes = Array.from(rawLabel.matchAll(/\(([a-zA-Z]{2,4})\)/g)).map((m) =>
    m[1].toLowerCase()
  );
  for (const code of parenCodes) {
    if (code in NBA_TEAM_ALIASES && !eventCtx.allKnownTeamTokens.has(code)) {
      return code.toUpperCase();
    }
  }
  for (const w of words) {
    if (w in NBA_TEAM_ALIASES && !eventCtx.allKnownTeamTokens.has(w)) {
      return w.toUpperCase();
    }
  }
  return undefined;
}

function parseMarketFromLabel(
  label: string,
  eventCtx: EventTeamContext | null
): ParsedMarket {
  const norm = normalizeText(label);
  const words = cleanWords(label);
  const period = detectPeriod(norm);
  const statCategory = detectStatCategory(norm);
  const isDnb = /\b(dnb|empate\s+anula|draw\s+no\s+bet)\b/.test(norm);
  const hasEarlyPayout = /\b(pagamento\s+antecipad[oa]|early\s+payout|2\s*gols?\s*de\s*vantagem|\bpa\b)\b/.test(
    norm
  );
  const isBttsPhrase =
    /(?:amb[oa]s|as\s+duas|os\s+dois|both)(?:\s+as|\s+os)?(?:\s+equipes?|\s+equipas?|\s+times?|\s+clubes?|\s+teams?)?(?:\s+to)?\s+(?:marcam|marcarem|marcar|score)|\bbtts\b|\bgg\b|\bng\b/.test(
      norm
    );
  const hasTwoWayHint =
    isDnb ||
    /\b(ml|moneyline|prorrogacao|sem\s+empate|2\s*vias|nba|wnba|nfl|mlb|ufc|mma|atp|wta|tenis|basquete|volei|esports)\b/.test(
      norm
    );

  // Palavras de conteúdo (possível nome de time ou jogador)
  const contentWords = words.filter(
    (w) =>
      w.length >= 3 &&
      !/^\d+$/.test(w) &&
      !MARKET_STOPWORDS.has(w) &&
      !WEAK_TEAM_TOKENS.has(w)
  );

  const hasExplicitPlayerPhrase =
    /\b(para\s+fazer|para\s+marcar|para\s+anotar|para\s+receber|dupl[oa][\s-]*dupl[oa]|tripl[oa][\s-]*dupl[oa]|jogador|player)\b/.test(
      norm
    );
  const isNbaPlayerStat =
    statCategory === 'double_double' ||
    statCategory === 'triple_double' ||
    statCategory === 'pra' ||
    statCategory === 'pts_reb' ||
    statCategory === 'pts_ast' ||
    statCategory === 'reb_ast' ||
    statCategory === 'rebounds' ||
    statCategory === 'assists' ||
    statCategory === 'threes' ||
    statCategory === 'blocks' ||
    statCategory === 'steals' ||
    statCategory === 'turnovers';

  // Só trata como prop de jogador se houver frase de jogador, stat típica de jogador NBA ou nome de jogador no texto
  const isPlayerProp =
    hasExplicitPlayerPhrase ||
    (isNbaPlayerStat && contentWords.length > 0) ||
    (statCategory !== null &&
      !['goals', 'corners', 'cards'].includes(statCategory) &&
      contentWords.length > 0);

  const explicitExternalCode = detectExplicitExternalTeamCode(label, words, eventCtx);

  let teamSide: ParsedMarket['teamSide'] = 'none';
  let matchedTeamName: string | undefined;
  let residualWords: string[] = [];
  let subjectWords: string[] = [];

  if (eventCtx) {
    const hitsA = words.filter((w) => tokenMatchesList(w, eventCtx.tokensA));
    const hitsB = words.filter((w) => tokenMatchesList(w, eventCtx.tokensB));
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
    }

    if (explicitExternalCode) {
      teamSide = 'foreign';
      residualWords = [explicitExternalCode.toLowerCase()];
    } else if (isBttsPhrase) {
      teamSide = 'none';
    } else if (isPlayerProp) {
      // Em Props de jogador (ex: "Karl-Anthony Towns (NYK) Para fazer um Duplo Duplo"),
      // as palavras restantes sem código de time são o nome do JOGADOR, não um time estrangeiro!
      subjectWords = unmatched;
      if (teamSide === 'none' && unmatched.length === 0) {
        subjectWords = contentWords;
      }
    } else if (teamSide === 'none' && unmatched.length > 0) {
      teamSide = 'foreign';
      residualWords = unmatched;
    }
  } else {
    subjectWords = isPlayerProp ? contentWords : [];
    residualWords = isPlayerProp ? [] : contentWords;
  }

  if (!norm) {
    return {
      kind: 'unknown',
      statCategory,
      isPlayerProp,
      period,
      teamSide,
      matchedTeamName,
      explicitExternalCode,
      subjectWords,
      residualWords,
      hasTwoWayHint,
      isDnb,
      hasEarlyPayout,
      raw: label,
    };
  }

  // 1. Over / Under explícito (Mais / Acima / Over vs Menos / Abaixo / Under — com ou sem "de")
  const overMatch = norm.match(
    /(?:mais(?:\s+de)?|acima(?:\s+de)?|over)\s*(\d+(?:[.,]\d+)?)/i
  );
  const underMatch = norm.match(
    /(?:menos(?:\s+de)?|abaixo(?:\s+de)?|under)\s*(\d+(?:[.,]\d+)?)/i
  );
  // Formato "25+ pontos" / "25 ou mais" => Over (25 - 0.5)
  const plusThresholdMatch = norm.match(/\b(\d+)\s*(?:\+|ou\s+mais\b)/i);

  if (overMatch && !/handicap|spread/.test(norm)) {
    return {
      kind: 'over_under',
      side: 'over',
      line: Number(overMatch[1].replace(',', '.')),
      statCategory,
      isPlayerProp,
      period,
      teamSide,
      matchedTeamName,
      explicitExternalCode,
      subjectWords,
      residualWords,
      hasTwoWayHint,
      isDnb,
      hasEarlyPayout,
      raw: label,
    };
  }
  if (underMatch && !/handicap|spread/.test(norm)) {
    return {
      kind: 'over_under',
      side: 'under',
      line: Number(underMatch[1].replace(',', '.')),
      statCategory,
      isPlayerProp,
      period,
      teamSide,
      matchedTeamName,
      explicitExternalCode,
      subjectWords,
      residualWords,
      hasTwoWayHint,
      isDnb,
      hasEarlyPayout,
      raw: label,
    };
  }
  if (plusThresholdMatch && !/handicap|spread/.test(norm) && (statCategory || isPlayerProp)) {
    const n = Number(plusThresholdMatch[1]);
    return {
      kind: 'over_under',
      side: 'over',
      line: n - 0.5,
      statCategory,
      isPlayerProp,
      period,
      teamSide,
      matchedTeamName,
      explicitExternalCode,
      subjectWords,
      residualWords,
      hasTwoWayHint,
      isDnb,
      hasEarlyPayout,
      raw: label,
    };
  }

  // 1b. Prop binária implícita (ex: "Para fazer um Duplo Duplo", "Duplo-Duplo Sim", "Marcar Gol Sim", "Não fará Duplo-Duplo")
  if (
    statCategory === 'double_double' ||
    statCategory === 'triple_double' ||
    /para\s+(?:fazer|marcar|anotar|ter|conseguir|alcancar)/.test(norm)
  ) {
    const isNegative = /\b(nao|no|nem|sem|jamais)\b/.test(norm);
    return {
      kind: 'over_under',
      side: isNegative ? 'under' : 'over',
      line: 0.5,
      statCategory: statCategory ?? 'goals',
      isPlayerProp: true,
      period,
      teamSide,
      matchedTeamName,
      explicitExternalCode,
      subjectWords,
      residualWords,
      hasTwoWayHint,
      isDnb,
      hasEarlyPayout,
      raw: label,
    };
  }

  // 2. Ambas marcam / BTTS
  if (isBttsPhrase) {
    if (/\bsim\b|\byes\b|\bgg\b/.test(norm)) {
      return {
        kind: 'btts',
        side: 'yes',
        statCategory: 'goals',
        isPlayerProp: false,
        period,
        teamSide: explicitExternalCode ? 'foreign' : 'none',
        matchedTeamName,
        explicitExternalCode,
        subjectWords,
        residualWords,
        hasTwoWayHint,
        isDnb,
        hasEarlyPayout,
        raw: label,
      };
    }
    if (/\bnao\b|\bno\b|\bng\b/.test(norm)) {
      return {
        kind: 'btts',
        side: 'no',
        statCategory: 'goals',
        isPlayerProp: false,
        period,
        teamSide: explicitExternalCode ? 'foreign' : 'none',
        matchedTeamName,
        explicitExternalCode,
        subjectWords,
        residualWords,
        hasTwoWayHint,
        isDnb,
        hasEarlyPayout,
        raw: label,
      };
    }
  }

  // 3. Handicap / Spread com sinal (+3,5 / -3,5 / +0,5 / -0,5 / AH 0.0)
  const hcMatch = norm.match(/([+-]\s*\d+(?:[.,]\d+)?)/);
  if (hcMatch) {
    const cleaned = hcMatch[1].replace(/\s+/g, '').replace(',', '.');
    const val = Number(cleaned);
    if (Number.isFinite(val)) {
      let hcDcMask: number | undefined;
      if (val >= 0.5) {
        // +0,5 (ou +1,5 etc.) no Time A garante vitória/empate do Time A (1X); no Time B garante Empate/Time B (X2)
        hcDcMask = teamSide === 'A' ? 1 | 2 : teamSide === 'B' ? 2 | 4 : undefined;
      } else if (Math.abs(val + 0.5) < 0.001) {
        // -0,5 equivale exatamente à vitória seca do time
        hcDcMask = teamSide === 'A' ? 1 : teamSide === 'B' ? 4 : undefined;
      }
      return {
        kind: 'handicap',
        side: val >= 0 ? 'plus' : 'minus',
        line: Math.abs(val),
        signedLine: val,
        statCategory,
        isPlayerProp: false,
        period,
        teamSide,
        matchedTeamName,
        explicitExternalCode,
        subjectWords,
        residualWords,
        hasTwoWayHint,
        isDnb,
        hasEarlyPayout,
        dcMask: hcDcMask,
        raw: label,
      };
    }
  }
  if (/\bah\s*0(?:[.,]0+)?\b|\bhandicap\s*(?:asiatico\s*)?0(?:[.,]0+)?\b/.test(norm)) {
    return {
      kind: 'handicap',
      side: 'plus',
      line: 0,
      signedLine: 0,
      statCategory,
      isPlayerProp: false,
      period,
      teamSide,
      matchedTeamName,
      explicitExternalCode,
      subjectWords,
      residualWords,
      hasTwoWayHint,
      isDnb: true,
      hasEarlyPayout,
      raw: label,
    };
  }

  // 4. Dupla chance / Not team / Empate
  if (/ou\s+empate|empate\s+ou|dupla\s+chance|\b1x\b|\bx2\b|\b12\b/.test(norm)) {
    let dcMask: number | undefined;
    if (/\b1x\b/.test(norm) || (teamSide === 'A' && /(?:ou\s+empate|empate\s+ou)/.test(norm))) {
      dcMask = 1 | 2;
    } else if (/\bx2\b/.test(norm) || (teamSide === 'B' && /(?:ou\s+empate|empate\s+ou)/.test(norm))) {
      dcMask = 2 | 4;
    } else if (/\b12\b/.test(norm) || teamSide === 'both') {
      dcMask = 1 | 4;
    }
    return {
      kind: 'double_chance',
      statCategory,
      isPlayerProp: false,
      period,
      teamSide,
      matchedTeamName,
      explicitExternalCode,
      subjectWords,
      residualWords,
      hasTwoWayHint,
      isDnb,
      hasEarlyPayout,
      dcMask,
      raw: label,
    };
  }
  if (/\bnot\s+[a-z0-9]+/.test(norm)) {
    return {
      kind: 'not_team',
      statCategory,
      isPlayerProp: false,
      period,
      teamSide,
      matchedTeamName,
      explicitExternalCode,
      subjectWords,
      residualWords,
      hasTwoWayHint,
      isDnb,
      hasEarlyPayout,
      raw: label,
    };
  }
  if ((/^empate$|—\s*empate\b|\bempate\b|\bdraw\b/.test(norm)) && !isDnb) {
    return {
      kind: 'draw',
      statCategory,
      isPlayerProp: false,
      period,
      teamSide,
      matchedTeamName,
      explicitExternalCode,
      subjectWords,
      residualWords,
      hasTwoWayHint,
      isDnb,
      hasEarlyPayout,
      dcMask: 2,
      raw: label,
    };
  }

  // 5. Seleção nominal de time/vencedor
  if (teamSide === 'A' || teamSide === 'B' || teamSide === 'foreign' || contentWords.length > 0) {
    return {
      kind: 'team_winner',
      statCategory,
      isPlayerProp: false,
      period,
      teamSide,
      matchedTeamName,
      explicitExternalCode,
      subjectWords,
      residualWords,
      hasTwoWayHint,
      isDnb,
      hasEarlyPayout,
      dcMask: teamSide === 'A' ? 1 : teamSide === 'B' ? 4 : undefined,
      raw: label,
    };
  }

  return {
    kind: 'unknown',
    statCategory,
    isPlayerProp,
    period,
    teamSide,
    matchedTeamName,
    explicitExternalCode,
    subjectWords,
    residualWords,
    hasTwoWayHint,
    isDnb,
    hasEarlyPayout,
    raw: label,
  };
}

function subjectsShareName(wordsA: string[], wordsB: string[]): boolean {
  if (wordsA.length === 0 && wordsB.length === 0) return true;
  if (wordsA.length === 0 || wordsB.length === 0) return false;
  return wordsA.some((wa) =>
    wordsB.some((wb) => wa === wb || (wa.length >= 5 && wb.includes(wa)) || (wb.length >= 5 && wa.includes(wb)))
  );
}

function verifyMarketCoverage(
  legs: SurebetLeg[],
  eventName: string,
  onlineEvent?: OnlineEventVerification | null
): VerifierCheck[] {
  const results: VerifierCheck[] = [];
  const eventCtx = buildEventContext(eventName, onlineEvent);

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

  // Bloqueia times/siglas externas fora do evento
  if (eventCtx) {
    const foreignLegs = parsed.filter((p) => p.market.teamSide === 'foreign');
    for (const fl of foreignLegs) {
      const codeInfo = fl.market.explicitExternalCode
        ? ` (sigla ${fl.market.explicitExternalCode})`
        : '';
      results.push({
        level: 'error',
        label: 'Time fora do evento detectado!',
        detail: `"${fl.leg.bookmaker.trim()}"${codeInfo} não corresponde a "${eventCtx.teamA}" nem a "${eventCtx.teamB}". Confira se não há times de jogos diferentes!`,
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

    // Back vs Lay
    if (pA.leg.type !== pB.leg.type) {
      const sameText = normA === normB;
      const sameTeam =
        a.teamSide !== 'none' &&
        a.teamSide !== 'foreign' &&
        a.teamSide === b.teamSide &&
        a.kind === b.kind &&
        a.signedLine === b.signedLine;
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
        label: 'Back e Lay com seleções diferentes',
        detail: `Verifique se Back "${pA.leg.bookmaker.trim()}" e Lay "${pB.leg.bookmaker.trim()}" representam exatamente o mesmo resultado.`,
      });
      return results;
    }

    // Descrições idênticas
    if (normA === normB) {
      results.push({
        level: 'error',
        label: 'Mercados repetidos!',
        detail:
          'Há duas pernas com exatamente a mesma seleção. Confira se não apostou no mesmo lado duas vezes.',
      });
      return results;
    }

    // Checagem de período divergente (1º tempo vs 2º tempo / 1Q vs jogo inteiro)
    if (
      (a.period && b.period && a.period !== b.period) ||
      (Boolean(a.period) !== Boolean(b.period) && a.kind === b.kind)
    ) {
      results.push({
        level: 'warn',
        label: 'Atenção ao período dos mercados',
        detail:
          'Uma perna indica um período específico (ex: 1º tempo ou 1º quarto) e a outra não indica o mesmo período.',
      });
    }

    // 1. Over / Under (Futebol Gols/Escanteios/Cartões + NBA Pontos/Rebotes/Duplo-Duplo)
    if (a.kind === 'over_under' && b.kind === 'over_under') {
      // Verifica se são estatísticas incompatíveis (ex: Pontos vs Rebotes, Gols vs Escanteios)
      if (a.statCategory && b.statCategory && a.statCategory !== b.statCategory) {
        results.push({
          level: 'error',
          label: 'Estatísticas diferentes nas pernas!',
          detail: `Uma perna é "${STAT_CATEGORY_LABELS[a.statCategory]}" e a outra é "${STAT_CATEGORY_LABELS[b.statCategory]}" — mercados não se cobrem!`,
        });
        return results;
      }

      // Verifica escopo de jogador em Props da NBA/Futebol
      if (a.isPlayerProp || b.isPlayerProp) {
        if (
          a.subjectWords.length > 0 &&
          b.subjectWords.length > 0 &&
          !subjectsShareName(a.subjectWords, b.subjectWords)
        ) {
          results.push({
            level: 'error',
            label: 'Jogadores diferentes nas pernas!',
            detail: `"${pA.leg.bookmaker.trim()}" e "${pB.leg.bookmaker.trim()}" parecem ser de jogadores diferentes.`,
          });
          return results;
        }
        if ((a.subjectWords.length > 0) !== (b.subjectWords.length > 0)) {
          results.push({
            level: 'warn',
            label: 'Confira o nome do jogador nas duas pernas',
            detail: 'Apenas uma perna informa o nome do jogador/sujeito.',
          });
        }
      }

      // Verifica escopo de time diferente (ex: Gols do Time A vs Gols do Time B)
      if (
        eventCtx &&
        (a.teamSide === 'A' || a.teamSide === 'B') &&
        (b.teamSide === 'A' || b.teamSide === 'B') &&
        a.teamSide !== b.teamSide
      ) {
        results.push({
          level: 'error',
          label: 'Times diferentes nos Totais!',
          detail: `Uma perna é de "${a.matchedTeamName}" e a outra de "${b.matchedTeamName}" — não são opostas!`,
        });
        return results;
      }

      // Verifica se uma perna é de totais de um time específico e a outra parece totais da partida inteira (quando não é prop de jogador)
      if (
        eventCtx &&
        !a.isPlayerProp &&
        !b.isPlayerProp &&
        ((a.teamSide === 'A' || a.teamSide === 'B') !== (b.teamSide === 'A' || b.teamSide === 'B'))
      ) {
        results.push({
          level: 'warn',
          label: 'Confira escopo: Total do Time vs. Total do Jogo',
          detail:
            'Uma perna cita um time específico e a outra parece total da partida inteira. Confirme se ambas são do mesmo escopo.',
        });
      }

      if (a.side === b.side) {
        results.push({
          level: 'error',
          label: 'Mesmo lado (Mais / Menos)!',
          detail:
            'As duas pernas estão do mesmo lado (ambas Acima/Mais ou ambas Abaixo/Menos). Não há cobertura!',
        });
        return results;
      }

      if (a.line !== undefined && b.line !== undefined) {
        const statLabel = a.statCategory
          ? STAT_CATEGORY_LABELS[a.statCategory]
          : b.statCategory
            ? STAT_CATEGORY_LABELS[b.statCategory]
            : null;
        const propPrefix = statLabel ? `${statLabel}: ` : '';

        if (Math.abs(a.line - b.line) < 0.001) {
          results.push({
            level: 'ok',
            label: statLabel
              ? `Mercados opostos confirmados (${statLabel})`
              : 'Mercados opostos confirmados',
            detail: `${propPrefix}Mais/Acima de ${formatDecimalBR(a.line, 1)} ↔ Menos/Abaixo de ${formatDecimalBR(b.line, 1)} — cobertura total sem buraco de linha.`,
          });
          return results;
        }

        const overLine = a.side === 'over' ? a.line : b.line;
        const underLine = a.side === 'under' ? a.line : b.line;
        if (overLine > underLine) {
          results.push({
            level: 'error',
            label: 'Buraco entre as linhas!',
            detail: `${propPrefix}Mais/Acima de ${formatDecimalBR(overLine, 1)} vs. Menos/Abaixo de ${formatDecimalBR(underLine, 1)} deixa pontuação/gols descobertos onde ambas perdem!`,
          });
          return results;
        }
        results.push({
          level: 'ok',
          label: 'Linhas com faixa dupla (duplo green)',
          detail: `${propPrefix}Mais de ${formatDecimalBR(overLine, 1)} vs. Menos de ${formatDecimalBR(underLine, 1)} cobre tudo e ainda gera duplo green no meio.`,
        });
        return results;
      }
    }

    // 2. Ambas Marcam Sim vs Não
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
        label: 'Mercados opostos confirmados (Ambas Marcam)',
        detail: 'Ambas Marcam Sim ↔ Ambas Marcam Não — cobertura completa em qualquer placar.',
      });
      return results;
    }

    // 3. Handicap / Spread (+X vs -X) com verificação matemática de cobertura por time
    if (a.kind === 'handicap' && b.kind === 'handicap') {
      if (a.side === b.side && !a.isDnb && !b.isDnb) {
        results.push({
          level: 'error',
          label: 'Sinal igual no Handicap / Spread!',
          detail: 'As duas pernas têm o mesmo sinal (+/-). Confira os times e linhas do handicap.',
        });
        return results;
      }

      if (
        eventCtx &&
        (a.teamSide === 'A' || a.teamSide === 'B') &&
        (b.teamSide === 'A' || b.teamSide === 'B') &&
        a.teamSide === b.teamSide
      ) {
        results.push({
          level: 'error',
          label: 'Mesmo time no Handicap!',
          detail: `As duas apostas de handicap apontam para "${a.matchedTeamName}". Para cobrir, o handicap oposto deve ser no outro time.`,
        });
        return results;
      }

      if (a.signedLine !== undefined && b.signedLine !== undefined) {
        const sum = a.signedLine + b.signedLine;
        if (sum < -0.001) {
          results.push({
            level: 'error',
            label: 'Buraco entre as linhas do Handicap!',
            detail: `Linhas ${formatDecimalBR(a.signedLine, 1)} e +${formatDecimalBR(b.signedLine, 1)} deixam placar descoberto onde ambas perdem!`,
          });
          return results;
        }
        if (sum > 0.001) {
          results.push({
            level: 'ok',
            label: 'Handicaps com faixa de duplo green',
            detail: `Linhas ${a.signedLine >= 0 ? '+' : ''}${formatDecimalBR(a.signedLine, 1)} ↔ ${b.signedLine >= 0 ? '+' : ''}${formatDecimalBR(b.signedLine, 1)} — cobertura completa com chance de duplo green.`,
          });
          return results;
        }
        results.push({
          level: 'ok',
          label: 'Handicaps opostos confirmados',
          detail: `Linha ${a.signedLine >= 0 ? '+' : ''}${formatDecimalBR(a.signedLine, 1)} ↔ ${b.signedLine >= 0 ? '+' : ''}${formatDecimalBR(b.signedLine, 1)} — cobertura alinhada.`,
        });
        return results;
      }
    }

    // 4. Cobertura 1X2 / Dupla Chance / Handicap +0,5 ou -0,5 com bitmask {1=A, 2=Empate, 4=B}
    if (
      eventCtx &&
      a.dcMask !== undefined &&
      b.dcMask !== undefined &&
      (a.kind === 'double_chance' ||
        b.kind === 'double_chance' ||
        a.kind === 'draw' ||
        b.kind === 'draw' ||
        (a.kind === 'handicap' && b.kind !== 'handicap') ||
        (b.kind === 'handicap' && a.kind !== 'handicap'))
    ) {
      const union = a.dcMask | b.dcMask;
      const overlap = a.dcMask & b.dcMask;
      const hasPa = a.hasEarlyPayout || b.hasEarlyPayout;
      const hasWideHc =
        (a.kind === 'handicap' && (a.signedLine ?? 0) > 0.5) ||
        (b.kind === 'handicap' && (b.signedLine ?? 0) > 0.5);

      if (union === 7) {
        results.push({
          level: 'ok',
          label: hasPa
            ? 'Cobertura total confirmada (Pagamento Antecipado)'
            : hasWideHc
              ? 'Cobertura total com faixa dupla (Handicap + Vencedor)'
              : overlap > 0
                ? 'Cobertura total com faixa dupla (Dupla Chance)'
                : 'Cobertura total confirmada (1X2 / Dupla Chance)',
          detail: hasPa
            ? `"${pA.leg.bookmaker.trim()}" ↔ "${pB.leg.bookmaker.trim()}" cobrem Casa, Empate e Fora (com chance de duplo green no Pagamento Antecipado).`
            : `"${pA.leg.bookmaker.trim()}" ↔ "${pB.leg.bookmaker.trim()}" cobrem Casa, Empate e Fora sem buracos.`,
        });
        return results;
      }
      const missing: string[] = [];
      if ((union & 1) === 0) missing.push(eventCtx.teamA);
      if ((union & 2) === 0) missing.push('Empate');
      if ((union & 4) === 0) missing.push(eventCtx.teamB);
      results.push({
        level: 'error',
        label: 'Cobertura incompleta de resultados!',
        detail: `Falta cobrir: ${missing.join(' e ')}. Se acontecer ${missing.join('/')}, ambas as apostas perdem!`,
      });
      return results;
    }

    // Fallback de Empate sem Dupla Chance quando evento não está em 1X2
    if (
      (a.kind === 'draw' && b.kind !== 'double_chance' && b.kind !== 'not_team') ||
      (b.kind === 'draw' && a.kind !== 'double_chance' && a.kind !== 'not_team')
    ) {
      results.push({
        level: 'warn',
        label: 'Atenção à cobertura de 3 vias',
        detail:
          'Uma perna é Empate, mas a outra não indica Dupla Chance (12). Confirme que não falta a 3ª via.',
      });
      return results;
    }

    // 5. Famílias incompatíveis (ex: Time/Handicap/DC de um lado vs Over/Under ou BTTS do outro)
    const isLineMarket = (k: ParsedMarket['kind']) =>
      k === 'over_under' || k === 'btts';
    const isOutcomeMarket = (k: ParsedMarket['kind']) =>
      k === 'team_winner' || k === 'handicap' || k === 'double_chance';

    if (
      (isLineMarket(a.kind) && isOutcomeMarket(b.kind)) ||
      (isLineMarket(b.kind) && isOutcomeMarket(a.kind)) ||
      (a.kind === 'btts' && b.kind === 'over_under') ||
      (b.kind === 'btts' && a.kind === 'over_under')
    ) {
      results.push({
        level: 'error',
        label: 'Mercados incompatíveis entre as pernas!',
        detail: `"${pA.leg.bookmaker.trim()}" e "${pB.leg.bookmaker.trim()}" pertencem a mercados de tipos diferentes — há placares em que ambas perdem!`,
      });
      return results;
    }

    // 6. Duas pernas de time/vencedor (Back vs Back)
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
        const eventSoccerHint =
          /\b(futebol|soccer|brasileirao|libertadores|champions|premier\s+league|la\s+liga|serie\s+a|bundesliga)\b/.test(
            eventNorm
          );

        const onlineIsTwoWay =
          onlineEvent?.status === 'confirmed' ? onlineEvent.matchedEvent?.isTwoWay : null;

        if (a.isDnb && b.isDnb) {
          results.push({
            level: 'ok',
            label: 'Empate Anula (DNB) opostos confirmados',
            detail: `"${eventCtx.teamA}" ↔ "${eventCtx.teamB}" com reembolso no empate — cobertura completa.`,
          });
          return results;
        }

        if (
          onlineIsTwoWay === true ||
          eventCtx.isKnownTwoWaySport ||
          a.hasTwoWayHint ||
          b.hasTwoWayHint
        ) {
          const sportBadge =
            onlineEvent?.status === 'confirmed' && onlineEvent.matchedEvent?.sport
              ? `${onlineEvent.matchedEvent.sport}${
                  onlineEvent.matchedEvent.league ? ` · ${onlineEvent.matchedEvent.league}` : ''
                }`
              : 'esporte de 2 vias (sem empate)';
          results.push({
            level: 'ok',
            label: `Times opostos confirmados (${sportBadge})`,
            detail: `"${eventCtx.teamA}" ↔ "${eventCtx.teamB}" — cobertura total no confronto.`,
          });
          return results;
        }

        if (onlineIsTwoWay === false || eventSoccerHint) {
          results.push({
            level: 'warn',
            label: 'Atenção à 3ª via (Empate)!',
            detail: `Em Futebol, "${eventCtx.teamA}" vs. "${eventCtx.teamB}" seco perde se houver empate (use Empate Anula / DNB ou Dupla Chance).`,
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

    if (!eventCtx) {
      results.push({
        level: 'warn',
        label: 'Evento não informado para validar times',
        detail: `Preencha o jogo como "Time A vs. Time B" para validar se "${pA.leg.bookmaker.trim()}" e "${pB.leg.bookmaker.trim()}" pertencem ao mesmo evento.`,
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
    const masks = parsed.map((p) => p.market.dcMask ?? 0);
    const union = masks[0] | masks[1] | masks[2];
    if (union === 7) {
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

  // 2. Alerta financeiro se houver prejuízo em alguma perna ou zero a zero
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

  // 3. Verificação semântica de evento, times, props e mercados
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
