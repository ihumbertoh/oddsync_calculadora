// Endpoint serverless (Vercel) e middleware (Vite dev) para verificar evento e times online
// Consulta SofaScore (quando acessível), ESPN (API pública JSON) e TheSportsDB.

function normalizeText(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const WEAK_CLUB_TOKENS = new Set([
  'fc', 'cf', 'sc', 'ec', 'ac', 'cd', 'ud', 'sd', 'rc', 'ca', 'cs', 'se', 'cr',
  'aa', 'ae', 'af', 'as', 'ss', 'us', 'sv', 'bv', 'fk', 'nk', 'sk', 'if', 'bk',
  'de', 'da', 'do', 'dos', 'das', 'del', 'la', 'le', 'les', 'los', 'el', 'al',
  'the', 'and', 'club', 'clube', 'atletico', 'sport', 'real', 'city', 'united',
  'fc', 'new', 'san', 'los', 'las', 'sao', 'santa', 'st',
]);

function splitEventTeams(eventName) {
  const cleaned = String(eventName || '').trim();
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

function teamTokens(name) {
  return normalizeText(name)
    .split(' ')
    .filter((t) => t.length >= 2);
}

function teamsMatch(queryTeam, candidateTeam) {
  const qNorm = normalizeText(queryTeam);
  const cNorm = normalizeText(candidateTeam);
  if (!qNorm || !cNorm) return false;
  if (qNorm === cNorm) return true;
  if (qNorm.length >= 4 && cNorm.includes(qNorm)) return true;
  if (cNorm.length >= 4 && qNorm.includes(cNorm)) return true;

  const qTokens = teamTokens(queryTeam);
  const cTokens = teamTokens(candidateTeam);
  const qStrong = qTokens.filter((t) => !WEAK_CLUB_TOKENS.has(t) && t.length >= 3);
  const cStrong = cTokens.filter((t) => !WEAK_CLUB_TOKENS.has(t) && t.length >= 3);

  const poolQ = qStrong.length > 0 ? qStrong : qTokens;
  const poolC = cStrong.length > 0 ? cStrong : cTokens;

  return poolQ.some((qt) =>
    poolC.some((ct) => qt === ct || (qt.length >= 5 && ct.includes(qt)) || (ct.length >= 5 && qt.includes(ct)))
  );
}

function isDateClose(dateA, dateB) {
  if (!dateA || !dateB) return true;
  const tA = Date.parse(`${dateA.slice(0, 10)}T12:00:00Z`);
  const tB = Date.parse(`${dateB.slice(0, 10)}T12:00:00Z`);
  if (!Number.isFinite(tA) || !Number.isFinite(tB)) return true;
  const diffDays = Math.abs(tA - tB) / (1000 * 60 * 60 * 24);
  return diffDays <= 1.5;
}

function classifySport(source, rawSport, rawLeague) {
  const s = normalizeText(rawSport);
  const l = normalizeText(rawLeague);

  if (s === 'basketball' || s.includes('basquet') || l === 'nba' || l === 'wnba') {
    return { sportLabel: 'Basquete', isTwoWay: true };
  }
  if (s === 'tennis' || s.includes('tenis') || l.includes('atp') || l.includes('wta')) {
    return { sportLabel: 'Tênis', isTwoWay: true };
  }
  if (s === 'volleyball' || s.includes('volei')) {
    return { sportLabel: 'Vôlei', isTwoWay: true };
  }
  if (s === 'mma' || s.includes('ufc') || s === 'boxing' || s.includes('boxe') || s === 'fighting') {
    return { sportLabel: s.includes('box') ? 'Boxe' : 'MMA / UFC', isTwoWay: true };
  }
  if (s === 'baseball' || s.includes('beisebol') || l === 'mlb') {
    return { sportLabel: 'Beisebol', isTwoWay: true };
  }
  if ((source === 'ESPN' && s === 'football') || s.includes('american football') || l === 'nfl') {
    return { sportLabel: 'Futebol Americano', isTwoWay: true };
  }
  if (s === 'hockey' || s.includes('ice hockey') || l === 'nhl') {
    return { sportLabel: 'Hóquei no Gelo', isTwoWay: null };
  }
  if (s === 'soccer' || s === 'football' || s.includes('futebol')) {
    return { sportLabel: 'Futebol', isTwoWay: false };
  }
  if (s.includes('esport') || s.includes('counter strike') || s.includes('league of legends')) {
    return { sportLabel: 'eSports', isTwoWay: true };
  }
  return { sportLabel: rawSport || 'Esporte', isTwoWay: null };
}

async function fetchJsonWithTimeout(url, headers = {}, timeoutMs = 4200) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json, text/plain, */*',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        ...headers,
      },
    });
    if (!res.ok) return null;
    const text = await res.text();
    return JSON.parse(text);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function trySofaScore(teamA, teamB, targetDate) {
  const query = `${teamA} ${teamB}`.trim();
  const data = await fetchJsonWithTimeout(
    `https://api.sofascore.com/api/v1/search/events?q=${encodeURIComponent(query)}`,
    { Referer: 'https://www.sofascore.com/' },
    3500
  );
  const results = Array.isArray(data?.results) ? data.results : [];
  for (const item of results) {
    const ev = item?.entity;
    if (!ev?.homeTeam?.name || !ev?.awayTeam?.name) continue;
    const home = ev.homeTeam.name;
    const away = ev.awayTeam.name;
    const matchDirect =
      (teamsMatch(teamA, home) && teamsMatch(teamB, away)) ||
      (teamsMatch(teamA, away) && teamsMatch(teamB, home));
    if (!matchDirect) continue;

    const evDate = ev.startTimestamp
      ? new Date(ev.startTimestamp * 1000).toISOString().slice(0, 10)
      : '';
    if (targetDate && evDate && !isDateClose(targetDate, evDate)) continue;

    const sportRaw = ev.tournament?.category?.sport?.name || '';
    const sportSlug = ev.tournament?.category?.sport?.slug || 'football';
    const league = ev.tournament?.name || '';
    const { sportLabel, isTwoWay } = classifySport('SofaScore', sportRaw, league);

    return {
      status: 'confirmed',
      source: 'SofaScore',
      matchedEvent: {
        homeTeam: home,
        awayTeam: away,
        sport: sportLabel,
        league,
        isTwoWay,
        dateISO: evDate || targetDate || '',
        timeLabel: ev.startTimestamp
          ? new Date(ev.startTimestamp * 1000).toLocaleTimeString('pt-BR', {
              hour: '2-digit',
              minute: '2-digit',
              timeZone: 'America/Sao_Paulo',
            })
          : '',
        eventUrl:
          ev.slug && ev.customId && ev.id
            ? `https://www.sofascore.com/pt/${sportSlug}/match/${ev.slug}/${ev.customId}#id:${ev.id}`
            : 'https://www.sofascore.com/pt',
      },
    };
  }
  return null;
}

function normalizeEspnQuery(name) {
  return String(name || '')
    .trim()
    .replace(/\bny\b/gi, 'New York')
    .replace(/\bla\b/gi, 'Los Angeles')
    .replace(/\bno\b/gi, 'New Orleans')
    .replace(/\bgs\b/gi, 'Golden State')
    .replace(/\bsa\b/gi, 'San Antonio')
    .replace(/\bokc\b/gi, 'Oklahoma City');
}

async function fetchEspnTeamCandidates(teamName) {
  const expanded = normalizeEspnQuery(teamName);
  const data = await fetchJsonWithTimeout(
    `https://site.web.api.espn.com/apis/common/v3/search?region=us&lang=en&query=${encodeURIComponent(
      expanded
    )}&limit=5&mode=prefix&type=team`,
    {},
    3800
  );
  const items = Array.isArray(data?.items) ? data.items : [];
  return items.filter(
    (item) =>
      item?.id &&
      item?.sport &&
      item?.league &&
      item?.displayName &&
      (teamsMatch(teamName, item.displayName) || teamsMatch(expanded, item.displayName))
  );
}

async function tryEspn(teamA, teamB, targetDate) {
  const [candA, candB] = await Promise.all([
    fetchEspnTeamCandidates(teamA),
    fetchEspnTeamCandidates(teamB),
  ]);

  const probeTeams = [
    ...candA.slice(0, 2).map((c) => ({ cand: c, side: 'A' })),
    ...candB.slice(0, 2).map((c) => ({ cand: c, side: 'B' })),
  ];

  let dateMismatchSuggestion = null;

  for (const { cand, side } of probeTeams) {
    const sched = await fetchJsonWithTimeout(
      `https://site.api.espn.com/apis/site/v2/sports/${encodeURIComponent(
        cand.sport
      )}/${encodeURIComponent(cand.league)}/teams/${encodeURIComponent(cand.id)}/schedule`,
      {},
      4000
    );
    const events = Array.isArray(sched?.events) ? sched.events : [];
    const { sportLabel, isTwoWay } = classifySport('ESPN', cand.sport, cand.league);

    for (const ev of events) {
      const comp = ev?.competitions?.[0];
      const competitors = Array.isArray(comp?.competitors) ? comp.competitors : [];
      if (competitors.length < 2) continue;

      const homeComp = competitors.find((c) => c.homeAway === 'home') || competitors[0];
      const awayComp = competitors.find((c) => c.homeAway === 'away') || competitors[1];
      const home = homeComp?.team?.displayName || homeComp?.team?.name || '';
      const away = awayComp?.team?.displayName || awayComp?.team?.name || '';
      const evDateUTC = typeof ev.date === 'string' ? ev.date : '';
      const evDateBRT = evDateUTC
        ? new Date(evDateUTC).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
        : '';

      const matchesBoth =
        (teamsMatch(teamA, home) && teamsMatch(teamB, away)) ||
        (teamsMatch(teamA, away) && teamsMatch(teamB, home));

      if (matchesBoth && (!targetDate || isDateClose(targetDate, evDateBRT))) {
        return {
          status: 'confirmed',
          source: 'ESPN',
          matchedEvent: {
            homeTeam: home,
            awayTeam: away,
            sport: sportLabel,
            league: String(cand.league || '').toUpperCase(),
            isTwoWay,
            dateISO: evDateBRT || targetDate || '',
            timeLabel: evDateUTC
              ? new Date(evDateUTC).toLocaleTimeString('pt-BR', {
                  hour: '2-digit',
                  minute: '2-digit',
                  timeZone: 'America/Sao_Paulo',
                })
              : '',
            eventUrl: ev?.links?.[0]?.href || '',
          },
        };
      }

      // Se estamos pesquisando no dia específico e Team A (ou Team B) joga contra OUTRO adversário neste dia!
      if (targetDate && evDateBRT && evDateBRT === targetDate && !dateMismatchSuggestion) {
        const expectedOther = side === 'A' ? teamB : teamA;
        const queriedTeam = side === 'A' ? teamA : teamB;
        const actualOther = teamsMatch(queriedTeam, home) ? away : home;
        if (actualOther && !teamsMatch(expectedOther, actualOther)) {
          dateMismatchSuggestion = {
            status: 'opponent_mismatch',
            source: 'ESPN',
            matchedEvent: {
              homeTeam: home,
              awayTeam: away,
              sport: sportLabel,
              league: String(cand.league || '').toUpperCase(),
              isTwoWay,
              dateISO: evDateBRT,
              timeLabel: evDateUTC
                ? new Date(evDateUTC).toLocaleTimeString('pt-BR', {
                    hour: '2-digit',
                    minute: '2-digit',
                    timeZone: 'America/Sao_Paulo',
                  })
                : '',
              eventUrl: ev?.links?.[0]?.href || '',
            },
            mismatchDetail: `"${cand.displayName}" joga contra "${actualOther}" em ${evDateBRT.split('-').reverse().join('/')}, e não contra "${expectedOther}".`,
          };
        }
      }
    }
  }

  return dateMismatchSuggestion;
}

async function tryTheSportsDb(teamA, teamB, targetDate) {
  const queries = [
    `${teamA} vs ${teamB}`,
    `${teamB} vs ${teamA}`,
    teamA,
  ];
  for (const q of queries) {
    const data = await fetchJsonWithTimeout(
      `https://www.thesportsdb.com/api/v1/json/3/searchevents.php?e=${encodeURIComponent(q)}`,
      {},
      3800
    );
    const list = Array.isArray(data?.event) ? data.event : [];
    for (const ev of list) {
      const home = ev?.strHomeTeam || '';
      const away = ev?.strAwayTeam || '';
      if (!home || !away) continue;
      const matchesBoth =
        (teamsMatch(teamA, home) && teamsMatch(teamB, away)) ||
        (teamsMatch(teamA, away) && teamsMatch(teamB, home));
      if (!matchesBoth) continue;
      if (targetDate && ev.dateEvent && !isDateClose(targetDate, ev.dateEvent)) continue;

      const { sportLabel, isTwoWay } = classifySport('TheSportsDB', ev.strSport, ev.strLeague);
      return {
        status: 'confirmed',
        source: 'TheSportsDB',
        matchedEvent: {
          homeTeam: home,
          awayTeam: away,
          sport: sportLabel,
          league: ev.strLeague || '',
          isTwoWay,
          dateISO: ev.dateEvent || targetDate || '',
          timeLabel: typeof ev.strTime === 'string' ? ev.strTime.slice(0, 5) : '',
          eventUrl: '',
        },
      };
    }
  }
  return null;
}

export async function verifyEventOnlineCore(eventName, dateISO = '') {
  const teams = splitEventTeams(eventName);
  if (!teams) {
    return {
      status: 'invalid_query',
      message: 'Informe o evento no formato "Time A vs. Time B".',
    };
  }

  const [teamA, teamB] = teams;

  const sofa = await trySofaScore(teamA, teamB, dateISO);
  if (sofa) return sofa;

  const espn = await tryEspn(teamA, teamB, dateISO);
  if (espn && espn.status === 'confirmed') return espn;

  const tsdb = await tryTheSportsDb(teamA, teamB, dateISO);
  if (tsdb) return tsdb;

  if (espn && espn.status === 'opponent_mismatch') return espn;

  return {
    status: 'not_found',
    message: `Não foi possível confirmar "${teamA} vs. ${teamB}" nas fontes automáticas.`,
  };
}

export default async function handler(req, res) {
  try {
    const reqUrl = new URL(req.url || '/api/verify-event', 'http://localhost');
    const eventName = reqUrl.searchParams.get('event') || '';
    const dateISO = reqUrl.searchParams.get('date') || '';

    const result = await verifyEventOnlineCore(eventName, dateISO);

    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 's-maxage=120, stale-while-revalidate=300');
    res.end(JSON.stringify(result));
  } catch (err) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(
      JSON.stringify({
        status: 'unavailable',
        message: err instanceof Error ? err.message : 'Erro interno ao verificar evento.',
      })
    );
  }
}
