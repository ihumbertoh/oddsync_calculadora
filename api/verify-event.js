// Endpoint serverless (Vercel) e middleware (Vite dev) para verificar evento e times online
// Consulta SofaScore, ESPN (busca de jogos + scoreboards diários de ligas + agendas de times) e TheSportsDB.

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
  'new', 'san', 'los', 'las', 'sao', 'santa', 'st', 'afc', 'rovers', 'wanderers',
  'albion', 'town', 'athletic', 'rovers',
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

function tokenEqualsOrSimilar(qt, ct) {
  if (qt === ct) return true;
  if (qt.replace(/s$/, '') === ct.replace(/s$/, '')) return true;
  if (qt.length >= 4 && ct.includes(qt)) return true;
  if (ct.length >= 4 && qt.includes(ct)) return true;
  return false;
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

  return poolQ.some((qt) => poolC.some((ct) => tokenEqualsOrSimilar(qt, ct)));
}

function isDateClose(dateA, dateB) {
  if (!dateA || !dateB) return true;
  const tA = Date.parse(`${dateA.slice(0, 10)}T12:00:00Z`);
  const tB = Date.parse(`${dateB.slice(0, 10)}T12:00:00Z`);
  if (!Number.isFinite(tA) || !Number.isFinite(tB)) return true;
  const diffDays = Math.abs(tA - tB) / (1000 * 60 * 60 * 24);
  return diffDays <= 1.5;
}

function formatDateCompactRange(dateISO) {
  const base = dateISO && /^\d{4}-\d{2}-\d{2}$/.test(dateISO)
    ? dateISO
    : new Date().toISOString().slice(0, 10);
  const d = new Date(`${base}T12:00:00Z`);
  const next = new Date(d.getTime() + 86400000);
  const fmt = (dt) => dt.toISOString().slice(0, 10).replace(/-/g, '');
  return `${fmt(d)}-${fmt(next)}`;
}

function formatTimeBRT(utcIso) {
  if (!utcIso) return '';
  try {
    return new Date(utcIso).toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'America/Sao_Paulo',
    });
  } catch {
    return '';
  }
}

function formatDateBRT(utcIso) {
  if (!utcIso) return '';
  try {
    return new Date(utcIso).toLocaleDateString('en-CA', {
      timeZone: 'America/Sao_Paulo',
    });
  } catch {
    return '';
  }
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

function matchSofaEventObject(ev, teamA, teamB, targetDate) {
  if (!ev?.homeTeam?.name || !ev?.awayTeam?.name) return null;
  const home = ev.homeTeam.name;
  const away = ev.awayTeam.name;
  const matchDirect =
    (teamsMatch(teamA, home) && teamsMatch(teamB, away)) ||
    (teamsMatch(teamA, away) && teamsMatch(teamB, home));
  if (!matchDirect) return null;

  const evDateUTC = ev.startTimestamp
    ? new Date(ev.startTimestamp * 1000).toISOString()
    : '';
  const evDateBRT = evDateUTC ? formatDateBRT(evDateUTC) : '';
  if (targetDate && evDateBRT && !isDateClose(targetDate, evDateBRT)) return null;

  const sportRaw = ev.tournament?.category?.sport?.name || 'Football';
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
      dateISO: evDateBRT || targetDate || '',
      timeLabel: evDateUTC ? formatTimeBRT(evDateUTC) : '',
      eventUrl:
        ev.slug && ev.customId && ev.id
          ? `https://www.sofascore.com/pt/${sportSlug}/match/${ev.slug}/${ev.customId}#id:${ev.id}`
          : 'https://www.sofascore.com/pt',
    },
  };
}

async function trySofaScore(teamA, teamB, targetDate) {
  const query = `${teamA} ${teamB}`.trim();
  const urls = [
    `https://api.sofascore.com/api/v1/search/events?q=${encodeURIComponent(query)}`,
    `https://api.sofascore.com/api/v1/search/all?q=${encodeURIComponent(teamA)}`,
  ];
  if (targetDate && /^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
    urls.push(`https://api.sofascore.com/api/v1/sport/football/scheduled-events/${targetDate}`);
  }

  const responses = await Promise.allSettled(
    urls.map((u) => fetchJsonWithTimeout(u, { Referer: 'https://www.sofascore.com/' }, 3200))
  );

  for (const r of responses) {
    if (r.status !== 'fulfilled' || !r.value) continue;
    const data = r.value;
    if (Array.isArray(data.results)) {
      for (const item of data.results) {
        const hit = matchSofaEventObject(item?.entity, teamA, teamB, targetDate);
        if (hit) return hit;
      }
    }
    if (Array.isArray(data.events)) {
      for (const ev of data.events) {
        const hit = matchSofaEventObject(ev, teamA, teamB, targetDate);
        if (hit) return hit;
      }
    }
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

const ESPN_SCOREBOARD_LEAGUES = [
  { sport: 'soccer', league: 'eng.1', label: 'Premier League' },
  { sport: 'soccer', league: 'eng.2', label: 'Championship' },
  { sport: 'soccer', league: 'eng.3', label: 'League One' },
  { sport: 'soccer', league: 'eng.fa', label: 'FA Cup' },
  { sport: 'soccer', league: 'esp.1', label: 'La Liga' },
  { sport: 'soccer', league: 'esp.2', label: 'La Liga 2' },
  { sport: 'soccer', league: 'ita.1', label: 'Serie A' },
  { sport: 'soccer', league: 'ita.2', label: 'Serie B' },
  { sport: 'soccer', league: 'ger.1', label: 'Bundesliga' },
  { sport: 'soccer', league: 'ger.2', label: '2. Bundesliga' },
  { sport: 'soccer', league: 'fra.1', label: 'Ligue 1' },
  { sport: 'soccer', league: 'por.1', label: 'Liga Portugal' },
  { sport: 'soccer', league: 'ned.1', label: 'Eredivisie' },
  { sport: 'soccer', league: 'tur.1', label: 'Süper Lig' },
  { sport: 'soccer', league: 'sco.1', label: 'Scottish Premiership' },
  { sport: 'soccer', league: 'bra.1', label: 'Brasileirão' },
  { sport: 'soccer', league: 'arg.1', label: 'Liga Argentina' },
  { sport: 'soccer', league: 'usa.1', label: 'MLS' },
  { sport: 'soccer', league: 'uefa.champions', label: 'Champions League' },
  { sport: 'soccer', league: 'uefa.europa', label: 'Europa League' },
  { sport: 'soccer', league: 'uefa.europa.conf', label: 'Conference League' },
  { sport: 'basketball', league: 'nba', label: 'NBA' },
  { sport: 'football', league: 'nfl', label: 'NFL' },
  { sport: 'hockey', league: 'nhl', label: 'NHL' },
  { sport: 'baseball', league: 'mlb', label: 'MLB' },
  { sport: 'tennis', league: 'atp', label: 'ATP' },
  { sport: 'tennis', league: 'wta', label: 'WTA' },
];

async function tryEspnScoreboards(teamA, teamB, targetDate) {
  const datesParam = formatDateCompactRange(targetDate);
  const requests = ESPN_SCOREBOARD_LEAGUES.map(async (item) => {
    const url = `https://site.api.espn.com/apis/site/v2/sports/${item.sport}/${item.league}/scoreboard?dates=${datesParam}`;
    const data = await fetchJsonWithTimeout(url, {}, 3800);
    return { meta: item, data };
  });

  const settled = await Promise.allSettled(requests);
  let mismatchFallback = null;

  for (const res of settled) {
    if (res.status !== 'fulfilled' || !res.value?.data) continue;
    const { meta, data } = res.value;
    const events = Array.isArray(data.events) ? data.events : [];
    const leagueName = data?.leagues?.[0]?.abbreviation || data?.leagues?.[0]?.name || meta.label;
    const { sportLabel, isTwoWay } = classifySport('ESPN', meta.sport, meta.league);

    for (const ev of events) {
      const competitors = ev?.competitions?.[0]?.competitors;
      if (!Array.isArray(competitors) || competitors.length < 2) continue;
      const homeComp = competitors.find((c) => c.homeAway === 'home') || competitors[0];
      const awayComp = competitors.find((c) => c.homeAway === 'away') || competitors[1];
      const home = homeComp?.team?.displayName || homeComp?.team?.name || '';
      const away = awayComp?.team?.displayName || awayComp?.team?.name || '';
      if (!home || !away) continue;

      const evDateUTC = typeof ev.date === 'string' ? ev.date : '';
      const evDateBRT = evDateUTC ? formatDateBRT(evDateUTC) : '';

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
            league: leagueName,
            isTwoWay,
            dateISO: evDateBRT || targetDate || '',
            timeLabel: formatTimeBRT(evDateUTC),
            eventUrl: ev?.links?.[0]?.href || '',
          },
        };
      }

      if (targetDate && evDateBRT === targetDate && !mismatchFallback) {
        const hitA = teamsMatch(teamA, home) || teamsMatch(teamA, away);
        const hitB = teamsMatch(teamB, home) || teamsMatch(teamB, away);
        if (hitA && !hitB) {
          const actualOpp = teamsMatch(teamA, home) ? away : home;
          mismatchFallback = {
            status: 'opponent_mismatch',
            source: 'ESPN',
            matchedEvent: {
              homeTeam: home,
              awayTeam: away,
              sport: sportLabel,
              league: leagueName,
              isTwoWay,
              dateISO: evDateBRT,
              timeLabel: formatTimeBRT(evDateUTC),
              eventUrl: ev?.links?.[0]?.href || '',
            },
            mismatchDetail: `"${teamA}" joga contra "${actualOpp}" em ${evDateBRT.split('-').reverse().join('/')}, e não contra "${teamB}".`,
          };
        } else if (hitB && !hitA) {
          const actualOpp = teamsMatch(teamB, home) ? away : home;
          mismatchFallback = {
            status: 'opponent_mismatch',
            source: 'ESPN',
            matchedEvent: {
              homeTeam: home,
              awayTeam: away,
              sport: sportLabel,
              league: leagueName,
              isTwoWay,
              dateISO: evDateBRT,
              timeLabel: formatTimeBRT(evDateUTC),
              eventUrl: ev?.links?.[0]?.href || '',
            },
            mismatchDetail: `"${teamB}" joga contra "${actualOpp}" em ${evDateBRT.split('-').reverse().join('/')}, e não contra "${teamA}".`,
          };
        }
      }
    }
  }

  return mismatchFallback;
}

async function fetchEspnTeamCandidates(teamName) {
  const expanded = normalizeEspnQuery(teamName);
  const data = await fetchJsonWithTimeout(
    `https://site.web.api.espn.com/apis/common/v3/search?region=us&lang=en&query=${encodeURIComponent(
      expanded
    )}&limit=6&mode=prefix&type=team`,
    {},
    3500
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

async function tryEspnTeamSchedules(teamA, teamB, targetDate) {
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
      3800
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
      const evDateBRT = evDateUTC ? formatDateBRT(evDateUTC) : '';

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
            timeLabel: formatTimeBRT(evDateUTC),
            eventUrl: ev?.links?.[0]?.href || '',
          },
        };
      }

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
              timeLabel: formatTimeBRT(evDateUTC),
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
  const urls = [
    `https://www.thesportsdb.com/api/v1/json/3/searchevents.php?e=${encodeURIComponent(`${teamA} vs ${teamB}`)}`,
    `https://www.thesportsdb.com/api/v1/json/3/searchevents.php?e=${encodeURIComponent(teamA)}`,
    `https://www.thesportsdb.com/api/v1/json/3/searchevents.php?e=${encodeURIComponent(teamB)}`,
  ];
  if (targetDate && /^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
    urls.unshift(`https://www.thesportsdb.com/api/v1/json/3/eventsday.php?d=${targetDate}&s=Soccer`);
    urls.unshift(`https://www.thesportsdb.com/api/v1/json/3/eventsday.php?d=${targetDate}&s=Basketball`);
  }

  const settled = await Promise.allSettled(
    urls.map((u) => fetchJsonWithTimeout(u, {}, 3800))
  );

  for (const res of settled) {
    if (res.status !== 'fulfilled' || !res.value) continue;
    const data = res.value;
    const list = Array.isArray(data.events)
      ? data.events
      : Array.isArray(data.event)
        ? data.event
        : [];
    for (const ev of list) {
      const home = ev?.strHomeTeam || '';
      const away = ev?.strAwayTeam || '';
      if (!home || !away) continue;
      const matchesBoth =
        (teamsMatch(teamA, home) && teamsMatch(teamB, away)) ||
        (teamsMatch(teamA, away) && teamsMatch(teamB, home));
      if (!matchesBoth) continue;
      if (targetDate && ev.dateEvent && !isDateClose(targetDate, ev.dateEvent)) continue;

      const utcString =
        ev.strTimestamp ||
        (ev.dateEvent && ev.strTime ? `${ev.dateEvent}T${ev.strTime.slice(0, 8)}Z` : '');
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
          timeLabel: utcString
            ? formatTimeBRT(utcString)
            : typeof ev.strTime === 'string'
              ? ev.strTime.slice(0, 5)
              : '',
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

  // Executa SofaScore, ESPN Scoreboards (27 ligas) e ESPN Team Schedules em paralelo para máxima velocidade e cobertura!
  const [sofaRes, scoreboardRes, scheduleRes, tsdbRes] = await Promise.allSettled([
    trySofaScore(teamA, teamB, dateISO),
    tryEspnScoreboards(teamA, teamB, dateISO),
    tryEspnTeamSchedules(teamA, teamB, dateISO),
    tryTheSportsDb(teamA, teamB, dateISO),
  ]);

  const candidates = [sofaRes, scoreboardRes, scheduleRes, tsdbRes]
    .filter((r) => r.status === 'fulfilled' && r.value)
    .map((r) => r.value);

  const confirmed = candidates.find((c) => c.status === 'confirmed');
  if (confirmed) return confirmed;

  const mismatch = candidates.find((c) => c.status === 'opponent_mismatch');
  if (mismatch) return mismatch;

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
