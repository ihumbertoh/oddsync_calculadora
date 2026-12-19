export interface OnlineMatchedEvent {
  homeTeam: string;
  awayTeam: string;
  sport: string;
  league: string;
  isTwoWay: boolean | null;
  dateISO: string;
  timeLabel?: string;
  eventUrl?: string;
}

export interface OnlineEventVerification {
  status:
    | 'idle'
    | 'loading'
    | 'confirmed'
    | 'opponent_mismatch'
    | 'not_found'
    | 'invalid_query'
    | 'unavailable';
  source?: 'SofaScore' | 'ESPN' | 'TheSportsDB';
  matchedEvent?: OnlineMatchedEvent;
  mismatchDetail?: string;
  message?: string;
}

const cache = new Map<string, OnlineEventVerification>();

export function buildExternalSearchLinks(eventName: string, sofaDirectUrl?: string) {
  const clean = eventName.trim();
  const sofaGoogleSearch = clean
    ? `https://www.google.com/search?q=${encodeURIComponent(`site:sofascore.com/pt ${clean}`)}`
    : 'https://www.sofascore.com/pt';
  const flashGoogleSearch = clean
    ? `https://www.google.com/search?q=${encodeURIComponent(`site:flashscore.com ${clean}`)}`
    : 'https://www.flashscore.com/';

  return {
    sofascoreUrl:
      sofaDirectUrl && sofaDirectUrl.includes('sofascore.com')
        ? sofaDirectUrl
        : 'https://www.sofascore.com/pt',
    flashscoreUrl: 'https://www.flashscore.com/',
    sofaSearchUrl: sofaGoogleSearch,
    flashSearchUrl: flashGoogleSearch,
  };
}

function normalizeBasic(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const WEAK_WORDS = new Set([
  'fc', 'cf', 'sc', 'ec', 'ac', 'cd', 'ud', 'sd', 'rc', 'ca', 'cs', 'se', 'cr',
  'de', 'da', 'do', 'la', 'el', 'al', 'the', 'and', 'club', 'clube', 'atletico',
  'sport', 'real', 'city', 'united', 'new', 'san', 'los', 'las', 'sao', 'st',
  'rovers', 'wanderers', 'albion', 'town', 'athletic', 'afc',
]);

function clientTeamsMatch(queryTeam: string, candidateTeam: string): boolean {
  const qNorm = normalizeBasic(queryTeam);
  const cNorm = normalizeBasic(candidateTeam);
  if (!qNorm || !cNorm) return false;
  if (qNorm === cNorm) return true;
  if (qNorm.length >= 4 && cNorm.includes(qNorm)) return true;
  if (cNorm.length >= 4 && qNorm.includes(cNorm)) return true;

  const qAll = qNorm.split(' ').filter((w) => w.length >= 2);
  const cAll = cNorm.split(' ').filter((w) => w.length >= 2);
  const qStrong = qAll.filter((w) => !WEAK_WORDS.has(w) && w.length >= 3);
  const cStrong = cAll.filter((w) => !WEAK_WORDS.has(w) && w.length >= 3);

  const poolQ = qStrong.length > 0 ? qStrong : qAll;
  const poolC = cStrong.length > 0 ? cStrong : cAll;

  return poolQ.some((qt) =>
    poolC.some(
      (ct) =>
        qt === ct ||
        qt.replace(/s$/, '') === ct.replace(/s$/, '') ||
        (qt.length >= 4 && ct.includes(qt)) ||
        (ct.length >= 4 && qt.includes(ct))
    )
  );
}

function formatTimeBRTClient(utcIso: string): string {
  if (!utcIso) return '';
  try {
    const formatted = new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZone: 'America/Sao_Paulo',
    }).format(new Date(utcIso));
    return /^\d{2}:\d{2}$/.test(formatted) ? formatted : '';
  } catch {
    return '';
  }
}

function formatDateBRTClient(utcIso: string): string {
  if (!utcIso) return '';
  try {
    return new Date(utcIso).toLocaleDateString('en-CA', {
      timeZone: 'America/Sao_Paulo',
    });
  } catch {
    return '';
  }
}

const CLIENT_ESPN_LEAGUES = [
  { sport: 'soccer', league: 'eng.1', label: 'Premier League', sportPT: 'Futebol', isTwoWay: false },
  { sport: 'soccer', league: 'eng.2', label: 'Championship', sportPT: 'Futebol', isTwoWay: false },
  { sport: 'soccer', league: 'esp.1', label: 'La Liga', sportPT: 'Futebol', isTwoWay: false },
  { sport: 'soccer', league: 'ita.1', label: 'Serie A', sportPT: 'Futebol', isTwoWay: false },
  { sport: 'soccer', league: 'ger.1', label: 'Bundesliga', sportPT: 'Futebol', isTwoWay: false },
  { sport: 'soccer', league: 'fra.1', label: 'Ligue 1', sportPT: 'Futebol', isTwoWay: false },
  { sport: 'soccer', league: 'por.1', label: 'Liga Portugal', sportPT: 'Futebol', isTwoWay: false },
  { sport: 'soccer', league: 'ned.1', label: 'Eredivisie', sportPT: 'Futebol', isTwoWay: false },
  { sport: 'soccer', league: 'bra.1', label: 'Brasileirão', sportPT: 'Futebol', isTwoWay: false },
  { sport: 'soccer', league: 'arg.1', label: 'Liga Argentina', sportPT: 'Futebol', isTwoWay: false },
  { sport: 'soccer', league: 'usa.1', label: 'MLS', sportPT: 'Futebol', isTwoWay: false },
  { sport: 'soccer', league: 'uefa.champions', label: 'Champions League', sportPT: 'Futebol', isTwoWay: false },
  { sport: 'soccer', league: 'uefa.europa', label: 'Europa League', sportPT: 'Futebol', isTwoWay: false },
  { sport: 'basketball', league: 'nba', label: 'NBA', sportPT: 'Basquete', isTwoWay: true },
  { sport: 'football', league: 'nfl', label: 'NFL', sportPT: 'Futebol Americano', isTwoWay: true },
  { sport: 'hockey', league: 'nhl', label: 'NHL', sportPT: 'Hóquei no Gelo', isTwoWay: null },
  { sport: 'baseball', league: 'mlb', label: 'MLB', sportPT: 'Beisebol', isTwoWay: true },
] as const;

async function queryEspnDirectBrowser(
  teamA: string,
  teamB: string,
  dateISO: string
): Promise<OnlineEventVerification | null> {
  const compactDate =
    dateISO && /^\d{4}-\d{2}-\d{2}$/.test(dateISO)
      ? dateISO.replace(/-/g, '')
      : new Date().toISOString().slice(0, 10).replace(/-/g, '');

  const settled = await Promise.allSettled(
    CLIENT_ESPN_LEAGUES.map(async (meta) => {
      const url = `https://site.api.espn.com/apis/site/v2/sports/${meta.sport}/${meta.league}/scoreboard?dates=${compactDate}`;
      const res = await fetch(url);
      if (!res.ok) return null;
      const json = (await res.json()) as {
        leagues?: Array<{ abbreviation?: string; name?: string }>;
        events?: Array<{
          date?: string;
          links?: Array<{ href?: string }>;
          competitions?: Array<{
            competitors?: Array<{
              homeAway?: string;
              team?: { displayName?: string; name?: string };
            }>;
          }>;
        }>;
      };
      return { meta, json };
    })
  );

  let mismatch: OnlineEventVerification | null = null;

  for (const r of settled) {
    if (r.status !== 'fulfilled' || !r.value) continue;
    const { meta, json } = r.value;
    const leagueName =
      json.leagues?.[0]?.abbreviation || json.leagues?.[0]?.name || meta.label;

    for (const ev of json.events ?? []) {
      const comps = ev.competitions?.[0]?.competitors;
      if (!comps || comps.length < 2) continue;
      const homeComp = comps.find((c) => c.homeAway === 'home') ?? comps[0];
      const awayComp = comps.find((c) => c.homeAway === 'away') ?? comps[1];
      const home = homeComp.team?.displayName || homeComp.team?.name || '';
      const away = awayComp.team?.displayName || awayComp.team?.name || '';
      if (!home || !away) continue;

      const utc = ev.date || '';
      const evDateBRT = formatDateBRTClient(utc);
      const timeLabel = formatTimeBRTClient(utc);

      const matchesBoth =
        (clientTeamsMatch(teamA, home) && clientTeamsMatch(teamB, away)) ||
        (clientTeamsMatch(teamA, away) && clientTeamsMatch(teamB, home));

      if (matchesBoth) {
        return {
          status: 'confirmed',
          source: 'ESPN',
          matchedEvent: {
            homeTeam: home,
            awayTeam: away,
            sport: meta.sportPT,
            league: leagueName,
            isTwoWay: meta.isTwoWay,
            dateISO: evDateBRT || dateISO,
            timeLabel,
            eventUrl: ev.links?.[0]?.href || '',
          },
        };
      }

      if (!mismatch) {
        const hitA = clientTeamsMatch(teamA, home) || clientTeamsMatch(teamA, away);
        const hitB = clientTeamsMatch(teamB, home) || clientTeamsMatch(teamB, away);
        if (hitA && !hitB) {
          const actualOpp = clientTeamsMatch(teamA, home) ? away : home;
          mismatch = {
            status: 'opponent_mismatch',
            source: 'ESPN',
            matchedEvent: {
              homeTeam: home,
              awayTeam: away,
              sport: meta.sportPT,
              league: leagueName,
              isTwoWay: meta.isTwoWay,
              dateISO: evDateBRT || dateISO,
              timeLabel,
            },
            mismatchDetail: `"${teamA}" joga contra "${actualOpp}" em ${(evDateBRT || dateISO).split('-').reverse().join('/')}, e não contra "${teamB}".`,
          };
        } else if (hitB && !hitA) {
          const actualOpp = clientTeamsMatch(teamB, home) ? away : home;
          mismatch = {
            status: 'opponent_mismatch',
            source: 'ESPN',
            matchedEvent: {
              homeTeam: home,
              awayTeam: away,
              sport: meta.sportPT,
              league: leagueName,
              isTwoWay: meta.isTwoWay,
              dateISO: evDateBRT || dateISO,
              timeLabel,
            },
            mismatchDetail: `"${teamB}" joga contra "${actualOpp}" em ${(evDateBRT || dateISO).split('-').reverse().join('/')}, e não contra "${teamA}".`,
          };
        }
      }
    }
  }

  return mismatch;
}

export async function verifyEventOnline(
  eventName: string,
  dateISO: string,
  forceRefresh = false
): Promise<OnlineEventVerification> {
  const cleanEvent = eventName.trim();
  if (!cleanEvent) {
    return { status: 'idle' };
  }

  const key = `${normalizeBasic(cleanEvent)}|${dateISO || ''}`;
  if (!forceRefresh && cache.has(key)) {
    return cache.get(key)!;
  }

  // 1. Tenta o endpoint serverless (/api/verify-event — Vercel e Vite dev)
  try {
    const res = await fetch(
      `/api/verify-event?event=${encodeURIComponent(cleanEvent)}&date=${encodeURIComponent(dateISO || '')}`
    );
    if (res.ok) {
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const data = (await res.json()) as OnlineEventVerification;
        if (data.status === 'confirmed' || data.status === 'opponent_mismatch') {
          cache.set(key, data);
          return data;
        }
      }
    }
  } catch {
    // Fallback direto abaixo
  }

  // 2. Fallback direto no navegador: ESPN Scoreboards + TheSportsDB
  try {
    const parts = cleanEvent
      .split(/\s+(?:vs\.?|x|@|v)\s+/i)
      .map((p) => p.trim())
      .filter(Boolean);

    if (parts.length >= 2) {
      const [teamA, teamB] = [parts[0], parts.slice(1).join(' ')];

      const espnDirect = await queryEspnDirectBrowser(teamA, teamB, dateISO);
      if (espnDirect) {
        cache.set(key, espnDirect);
        return espnDirect;
      }

      const queries = [
        dateISO && /^\d{4}-\d{2}-\d{2}$/.test(dateISO)
          ? `https://www.thesportsdb.com/api/v1/json/3/eventsday.php?d=${dateISO}&s=Soccer`
          : '',
        `https://www.thesportsdb.com/api/v1/json/3/searchevents.php?e=${encodeURIComponent(`${teamA} vs ${teamB}`)}`,
      ].filter(Boolean);

      for (const qUrl of queries) {
        try {
          const tsdbRes = await fetch(qUrl);
          if (!tsdbRes.ok) continue;
          const tsdbJson = (await tsdbRes.json()) as {
            events?: Array<{
              strHomeTeam?: string;
              strAwayTeam?: string;
              strSport?: string;
              strLeague?: string;
              dateEvent?: string;
              strTime?: string;
            }> | null;
            event?: Array<{
              strHomeTeam?: string;
              strAwayTeam?: string;
              strSport?: string;
              strLeague?: string;
              dateEvent?: string;
              strTime?: string;
            }> | null;
          };
          const list = tsdbJson.events ?? tsdbJson.event ?? [];
          const matched = list.find((ev) => {
            const h = ev.strHomeTeam || '';
            const a = ev.strAwayTeam || '';
            return (
              (clientTeamsMatch(teamA, h) && clientTeamsMatch(teamB, a)) ||
              (clientTeamsMatch(teamA, a) && clientTeamsMatch(teamB, h))
            );
          });
          if (matched?.strHomeTeam && matched?.strAwayTeam) {
            const sportNorm = normalizeBasic(matched.strSport || '');
            const isTwoWay =
              sportNorm.includes('basketball') ||
              sportNorm.includes('tennis') ||
              sportNorm.includes('volleyball') ||
              sportNorm.includes('fighting') ||
              sportNorm.includes('baseball') ||
              sportNorm.includes('american football')
                ? true
                : sportNorm.includes('soccer') || sportNorm === 'football'
                  ? false
                  : null;

            const result: OnlineEventVerification = {
              status: 'confirmed',
              source: 'TheSportsDB',
              matchedEvent: {
                homeTeam: matched.strHomeTeam,
                awayTeam: matched.strAwayTeam,
                sport: matched.strSport || 'Esporte',
                league: matched.strLeague || '',
                isTwoWay,
                dateISO: matched.dateEvent || dateISO,
                timeLabel: matched.strTime ? matched.strTime.slice(0, 5) : '',
              },
            };
            cache.set(key, result);
            return result;
          }
        } catch {
          // tenta próxima URL
        }
      }
    }
  } catch {
    // Sem acesso CORS direto ou offline
  }

  return {
    status: 'not_found',
    message: 'Jogo não encontrado na busca automática.',
  };
}
