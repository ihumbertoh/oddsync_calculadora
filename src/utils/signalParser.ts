import type { BetType, LegCurrency, SurebetLeg } from '../types/surebet';
import { parseFlexibleNumber } from './format.ts';

export interface ParsedDiscordSignal {
  legs: SurebetLeg[];
  eventSuggestion?: string;
  sourceLabel?: string;
}

const IGNORED_DOMAINS = new Set([
  'calculadora.suregoat.com.br',
  'suregoat.com.br',
  'discord.com',
  'discordapp.com',
  'cdn.discordapp.com',
  'bettracker.com.br',
]);

export function formatBookmakerFromUrl(rawUrl: string): string | null {
  try {
    const url = new URL(rawUrl);
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    if (IGNORED_DOMAINS.has(host)) return null;
    if (host === 'sx.bet') return 'SX.bet';

    const base = host.split('.')[0].replace(/^br-/, '');
    if (!base) return null;

    const cleaned = base.replace(/-\d+$/, '');
    return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  } catch {
    return null;
  }
}

export function extractEventNameFromText(text: string): string | undefined {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (const line of lines) {
    // Procura "Time A vs. Time B" ou "Time A vs Time B"
    const match = line.match(
      /([A-Za-zÀ-ÿ0-9.'-]{2,}(?:\s+[A-Za-zÀ-ÿ0-9.'-]{1,}){0,4})\s+vs\.?\s+([A-Za-zÀ-ÿ0-9.'-]{2,}(?:\s+[A-Za-zÀ-ÿ0-9.'-]{1,}){0,4})/i
    );
    if (match) {
      let teamA = match[1].replace(/^(?:iW|pedid|&\s*|\W+)\s+/i, '').trim();
      let teamB = match[2].replace(/\s+[x×]$/i, '').trim();
      // Remove prefixos curtos de ruído de OCR (1-2 letras minúsculas/símbolos antes do time)
      teamA = teamA.replace(/^[a-z]{1,2}\s+(?=[A-ZÀ-Ý])/, '').trim();
      if (teamA.length >= 2 && teamB.length >= 2) {
        return `${teamA} vs. ${teamB}`;
      }
    }
  }
  return undefined;
}

function makeLegId(index: number): string {
  return `leg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${index}`;
}

/**
 * Extrai sinal a partir de um link de calculadora (ex: calculadora.suregoat.com.br/?prongs=3&...)
 * ou de uma mensagem completa copiada do Discord contendo o link da calculadora, evento e links das casas.
 */
export function parseDiscordSignal(rawText: string): ParsedDiscordSignal | null {
  const text = rawText.trim();
  if (!text) return null;

  const eventSuggestion = extractEventNameFromText(text);
  const urlMatches = text.match(/https?:\/\/[^\s<>()]+/gi) ?? [];
  const calcUrlRaw = urlMatches.find((u) => /odd-0=|prongs=/i.test(u));

  const bookmakerNames: string[] = [];
  for (const u of urlMatches) {
    if (u === calcUrlRaw) continue;
    const name = formatBookmakerFromUrl(u);
    if (name) bookmakerNames.push(name);
  }

  let queryString = '';
  if (calcUrlRaw) {
    try {
      queryString = new URL(calcUrlRaw).search;
    } catch {
      const idx = calcUrlRaw.indexOf('?');
      if (idx !== -1) queryString = calcUrlRaw.slice(idx);
    }
  } else if (text.includes('odd-0=')) {
    queryString = text.startsWith('?') ? text : `?${text}`;
  }

  if (!queryString) {
    return null;
  }

  const params = new URLSearchParams(queryString);
  const prongsParam = Number(params.get('prongs') || '0');

  let detectedCount = 0;
  for (let i = 0; i < 10; i++) {
    if (params.has(`odd-${i}`) || params.has(`stake-${i}`)) {
      detectedCount = i + 1;
    }
  }

  const count = Math.max(2, prongsParam || detectedCount);
  if (detectedCount === 0) return null;

  const fixedParam = params.get('fixed') ?? '0';
  const fixedIdx = /^\d+$/.test(fixedParam) ? Number(fixedParam) : 0;

  const legs: SurebetLeg[] = [];
  for (let i = 0; i < count; i++) {
    const oddRaw = params.get(`odd-${i}`) ?? '0';
    const stakeRaw = params.get(`stake-${i}`) ?? '0';
    const commRaw = params.get(`comm-${i}`) ?? params.get(`commission-${i}`) ?? '0';
    const cashbackRaw = params.get(`cashback-${i}`) ?? '0';
    const boostRaw = params.get(`boost-${i}`) ?? '0';
    const typeRaw = (params.get(`type-${i}`) ?? params.get(`bl-${i}`) ?? 'back').toLowerCase();
    const freebetRaw = (params.get(`freebet-${i}`) ?? '').toLowerCase();
    const currRaw = (params.get(`curr-${i}`) ?? params.get(`currency-${i}`) ?? 'BRL').toUpperCase();

    const odd = parseFlexibleNumber(oddRaw);
    const stake = parseFlexibleNumber(stakeRaw);
    const commission = parseFlexibleNumber(commRaw);
    const cashback = parseFlexibleNumber(cashbackRaw);
    const boost = parseFlexibleNumber(boostRaw);
    const type: BetType = typeRaw === 'lay' ? 'lay' : 'back';
    const isFreebet = freebetRaw === 'true' || freebetRaw === '1';
    const currency: LegCurrency =
      currRaw === 'USDT' || currRaw === 'USD' || currRaw === 'EUR' ? currRaw : 'BRL';

    const book = bookmakerNames[i] ?? '';
    legs.push({
      id: makeLegId(i),
      house: book,
      bookmaker: '',
      stake,
      odd,
      type,
      currency,
      commission: commission || (book === 'SX.bet' ? 1 : 0),
      cashback,
      boost,
      isLocked: i === fixedIdx,
      isFreebet,
    });
  }

  if (!legs.some((l) => l.isLocked) && legs.length > 0) {
    legs[0].isLocked = true;
  }

  return {
    legs,
    eventSuggestion,
    sourceLabel: `${legs.length} pernas importadas${
      bookmakerNames.length > 0 ? ` (${bookmakerNames.join(', ')})` : ''
    }`,
  };
}
