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
    sofascoreUrl: sofaDirectUrl && sofaDirectUrl.includes('sofascore.com')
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
        if (data.status && data.status !== 'unavailable') {
          cache.set(key, data);
        }
        return data;
      }
    }
  } catch {
    // Fallback direto abaixo caso a rota /api não exista no host atual
  }

  // 2. Fallback direto no navegador (caso api/ ainda não esteja publicada)
  try {
    const parts = cleanEvent
      .split(/\s+(?:vs\.?|x|@|v)\s+/i)
      .map((p) => p.trim())
      .filter(Boolean);

    if (parts.length >= 2) {
      const [teamA, teamB] = [parts[0], parts.slice(1).join(' ')];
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
          const normA = normalizeBasic(teamA).replace(/s$/, '');
          const normB = normalizeBasic(teamB).replace(/s$/, '');
          const matched = list.find((ev) => {
            const h = normalizeBasic(ev.strHomeTeam || '').replace(/s$/, '');
            const a = normalizeBasic(ev.strAwayTeam || '').replace(/s$/, '');
            return (
              ((h.includes(normA) || normA.includes(h)) && (a.includes(normB) || normB.includes(a))) ||
              ((h.includes(normB) || normB.includes(h)) && (a.includes(normA) || normA.includes(a)))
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
    status: 'unavailable',
    message: 'Consulta automática indisponível neste servidor; usando validação local + atalhos SofaScore/Flashscore.',
  };
}
