import { createWorker } from 'tesseract.js';
import type {
  BetType,
  LegCurrency,
  SubBookmakerEntry,
  SurebetLeg,
} from '../types/surebet';
import { parseFlexibleNumber } from './format.ts';
import { loadCachedFxRatesToBRL } from './fxRates.ts';
import {
  extractEventNameFromText,
  formatBookmakerFromUrl,
} from './signalParser.ts';

export interface OcrParseResult {
  legs: SurebetLeg[];
  eventSuggestion?: string;
  rawText: string;
}

function makeLegId(index: number): string {
  return `leg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${index}`;
}

async function preprocessImageForOcr(
  file: Blob,
  mode: 'auto' | 'dark-invert' | 'light-contrast' = 'auto'
): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(file);
  const scale = bitmap.width < 900 ? 2.5 : bitmap.width < 1500 ? 2.0 : 1.5;
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    return canvas;
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;

  let invert = mode === 'dark-invert';
  if (mode === 'auto') {
    let lumSum = 0;
    let sampleCount = 0;
    for (let i = 0; i < data.length; i += 16) {
      lumSum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      sampleCount++;
    }
    const avgLum = sampleCount > 0 ? lumSum / sampleCount : 128;
    invert = avgLum < 128;
  }

  for (let i = 0; i < data.length; i += 4) {
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    const val = invert
      ? Math.max(0, Math.min(255, Math.round(255 - (lum - 35) * 2.4)))
      : Math.max(0, Math.min(255, Math.round((lum - 60) * 2.0)));
    data[i] = val;
    data[i + 1] = val;
    data[i + 2] = val;
    data[i + 3] = 255;
  }

  ctx.putImageData(imgData, 0, 0);
  return canvas;
}

function normalizeOddCandidate(
  token: string,
  nextToken?: string,
  stake?: number,
  expectedReturn?: number
): number {
  const num = parseFlexibleNumber(token);
  if (num <= 1) return 0;

  const hasSep = token.includes('.') || token.includes(',');
  if (!hasSep && num >= 101 && num <= 9999) {
    if (stake && stake > 0 && expectedReturn && expectedReturn > stake) {
      const div100 = num / 100;
      const div1000 = num / 1000;
      const err100 = Math.abs(div100 * stake - expectedReturn);
      const err1000 = Math.abs(div1000 * stake - expectedReturn);
      if (div100 > 1 && err100 < expectedReturn * 0.1) return div100;
      if (div1000 > 1 && err1000 < expectedReturn * 0.1) return div1000;
    }
    if (nextToken) {
      const nextNum = parseFlexibleNumber(nextToken);
      if (Math.abs(nextNum - num * 10) < 5) {
        return num / 100;
      }
    }
    if (num >= 101 && num <= 999) return num / 100;
    if (num >= 1001 && num <= 9999) return num / 1000;
  }

  return num;
}

function normalizeCommissionCandidate(token: string): number {
  if (token === '00' || token === '0') return 0;
  const val = parseFlexibleNumber(token);
  if (val < 0 || val > 50) return 0;
  return val;
}

function detectCurrencyInLine(line: string): LegCurrency {
  if (/\bUSDT\b/i.test(line)) return 'USDT';
  if (/\bUSD\b/i.test(line)) return 'USD';
  if (/\bEUR\b/i.test(line)) return 'EUR';
  return 'BRL';
}

/**
 * Extrai pernas de aposta a partir do texto OCR de dois formatos:
 * 1) Tabela SureGoat: [BACK/LAY] Odd OddReal Comm Valor [R$ Lucro]
 * 2) Tabela multi-moeda cinza: Odd Comm% OddReal Aposta (BRL|USD|EUR) Lucro
 * Além disso, detecta o nome do evento (Time A vs. Time B) e casas pelas URLs.
 */
export function parseOcrCalculatorText(rawText: string): OcrParseResult {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const eventSuggestion = extractEventNameFromText(rawText);

  // Coleta nomes de casas a partir de URLs presentes no texto OCR
  const urlMatches = rawText.match(/https?:\/\/[^\s<>()]+/gi) ?? [];
  const detectedBookmakers: string[] = [];
  for (const u of urlMatches) {
    const name = formatBookmakerFromUrl(u);
    if (name) detectedBookmakers.push(name);
  }

  // Tenta extrair Total Apostado se aparecer na imagem
  let totalApostado = 0;
  for (const line of lines) {
    if (/total/i.test(line)) {
      const nums: string[] = Array.from(line.match(/\d+(?:[.,]\d+)?/g) ?? []);
      if (nums.length > 0) {
        const candidate = parseFlexibleNumber(nums[0] ?? '0');
        if (candidate > 1) totalApostado = candidate;
      }
    }
  }

  const legs: SurebetLeg[] = [];

  for (const line of lines) {
    if (
      /odd\s*real|comiss|freebet|total\s*apostado|aposta\s*total|lucro\s*de/i.test(
        line
      )
    ) {
      continue;
    }

    const lineCurrency = detectCurrencyInLine(line);
    const hasCurrencyTag = /\b(BRL|USDT|USD|EUR)\b/i.test(line);
    const hasPercentTag = /%/.test(line);
    const hasProfitRS = /R[\$S]/i.test(line);
    const hasBackLay = /\b(BACK|LAY)\b/i.test(line);

    const numTokens: string[] = Array.from(
      line.match(/(?<![A-Za-z])\d+(?:[.,]\d+)?(?![A-Za-z])/g) ?? []
    );
    if (numTokens.length < 3) continue;

    if (!hasProfitRS && !hasBackLay && !hasCurrencyTag && numTokens.length < 4) {
      continue;
    }

    // Formato 2: Tabela cinza multi-moeda (Odd | Comm% | OddReal | Aposta | BRL/USD | Lucro)
    if (hasCurrencyTag && (hasPercentTag || numTokens.length >= 4)) {
      const odd = normalizeOddCandidate(numTokens[0] ?? '0', numTokens[2]);
      const commission = normalizeCommissionCandidate(numTokens[1] ?? '0');
      const stake =
        numTokens.length >= 5
          ? parseFlexibleNumber(numTokens[3] ?? '0')
          : parseFlexibleNumber(numTokens[2] ?? '0');

      if (odd > 1 && stake > 0) {
        legs.push({
          id: makeLegId(legs.length),
          bookmaker: '',
          stake,
          odd,
          type: 'back',
          currency: lineCurrency,
          commission,
          cashback: 0,
          boost: 0,
          isLocked: legs.length === 0,
          isFreebet: false,
        });
      }
      continue;
    }

    // Formato 1: Tabela SureGoat ([BACK/LAY] Odd OddReal Comm Valor [R$ Lucro])
    const type: BetType = /\bLAY\b/i.test(line) ? 'lay' : 'back';
    let oddToken = numTokens[0] ?? '0';
    let oddRealToken: string | undefined = numTokens[1];
    let commToken = '0';
    let stakeToken = '0';
    let profitVal = 0;

    if (numTokens.length >= 5) {
      oddToken = numTokens[0] ?? '0';
      oddRealToken = numTokens[1];
      commToken = numTokens[2] ?? '0';
      stakeToken = numTokens[3] ?? '0';
      profitVal = parseFlexibleNumber(numTokens[4] ?? '0');
    } else if (numTokens.length === 4) {
      const t0 = parseFlexibleNumber(numTokens[0] ?? '0');
      const t1 = parseFlexibleNumber(numTokens[1] ?? '0');
      if (Math.abs(t0 - t1) < 0.05 || Math.abs(t1 - t0 * 10) < 5) {
        oddToken = numTokens[0] ?? '0';
        oddRealToken = numTokens[1];
        stakeToken = numTokens[2] ?? '0';
        profitVal = parseFlexibleNumber(numTokens[3] ?? '0');
      } else {
        oddToken = numTokens[0] ?? '0';
        oddRealToken = undefined;
        commToken = numTokens[1] ?? '0';
        stakeToken = numTokens[2] ?? '0';
        profitVal = parseFlexibleNumber(numTokens[3] ?? '0');
      }
    } else {
      oddToken = numTokens[0] ?? '0';
      oddRealToken = undefined;
      stakeToken = numTokens[1] ?? '0';
      profitVal = parseFlexibleNumber(numTokens[2] ?? '0');
    }

    let stake = parseFlexibleNumber(stakeToken);
    if (
      totalApostado > 0 &&
      stake > totalApostado &&
      !stakeToken.includes('.') &&
      !stakeToken.includes(',')
    ) {
      stake = stake / 100;
    }
    const expectedReturn =
      totalApostado > 0 ? totalApostado + profitVal : undefined;
    const odd = normalizeOddCandidate(
      oddToken,
      oddRealToken,
      stake,
      expectedReturn
    );
    const commission = normalizeCommissionCandidate(commToken);

    if (odd > 1 && stake > 0) {
      legs.push({
        id: makeLegId(legs.length),
        bookmaker: '',
        stake,
        odd,
        type,
        currency: lineCurrency,
        commission,
        cashback: 0,
        boost: 0,
        isLocked: legs.length === 0,
        isFreebet: false,
      });
    }
  }

  // Fallback para print completo de canal #super-odd (quando a tabela é muito pequena, mas os cards/limites são legíveis)
  if (legs.length < 2 && detectedBookmakers.length >= 2) {
    const limitMatches = Array.from(
      rawText.matchAll(/limite\s+(\d+(?:[.,]\d+)?)\s*(?:reais|r\$)?/gi)
    ).map((m) => parseFlexibleNumber(m[1] ?? '0'));

    const oddCardMatches = Array.from(
      rawText.matchAll(/(?:»|>>|46%|%)\s*(\d+[.,]\d{2})\b/g)
    )
      .map((m) => parseFlexibleNumber(m[1] ?? '0'))
      .filter((o) => o > 1.05 && o < 50);

    const uniqueCardOdds: number[] = [];
    for (const o of oddCardMatches) {
      if (
        uniqueCardOdds.length === 0 ||
        Math.abs(uniqueCardOdds[uniqueCardOdds.length - 1] - o) > 0.01
      ) {
        uniqueCardOdds.push(o);
      }
    }

    if (uniqueCardOdds.length >= 2 && limitMatches.length >= 1) {
      const hasSxBet = detectedBookmakers.some((b) => b === 'SX.bet');
      const superOddBooks = detectedBookmakers.filter((b) => b !== 'SX.bet');

      let subEntries: SubBookmakerEntry[] | undefined;
      let leg1Stake = limitMatches[0] ?? 0;
      let leg1Book = superOddBooks[0] ?? detectedBookmakers[0] ?? '';

      if (superOddBooks.length >= 2 && limitMatches.length >= 2) {
        subEntries = superOddBooks.slice(0, limitMatches.length).map((b, i) => ({
          id: `sub-${Date.now()}-${i}`,
          bookmaker: b,
          stake: limitMatches[i] ?? 0,
        }));
        leg1Stake = subEntries.reduce((s, e) => s + e.stake, 0);
        leg1Book = subEntries.map((e) => e.bookmaker).join(' + ');
      }

      const leg2Book = hasSxBet
        ? 'SX.bet'
        : detectedBookmakers[detectedBookmakers.length - 1] ?? '';

      legs.length = 0;
      legs.push({
        id: makeLegId(0),
        house: leg1Book,
        bookmaker: '',
        stake: leg1Stake,
        odd: uniqueCardOdds[0],
        type: 'back',
        currency: 'BRL',
        subEntries,
        commission: 0,
        cashback: 0,
        boost: 0,
        isLocked: true,
        isFreebet: false,
      });
      const leg2Fx = hasSxBet ? loadCachedFxRatesToBRL().USD : 1;
      const leg2EffectiveOdd = hasSxBet
        ? 1 + (uniqueCardOdds[1] - 1) * 0.99
        : uniqueCardOdds[1];
      const leg2Stake =
        leg1Stake > 0
          ? Math.round(
              ((leg1Stake * uniqueCardOdds[0]) / (leg2EffectiveOdd * leg2Fx)) *
                100
            ) / 100
          : 0;

      legs.push({
        id: makeLegId(1),
        house: leg2Book,
        bookmaker: '',
        stake: leg2Stake,
        odd: uniqueCardOdds[1],
        type: 'back',
        currency: hasSxBet ? 'USDT' : 'BRL',
        commission: hasSxBet ? 1 : 0,
        cashback: 0,
        boost: 0,
        isLocked: false,
        isFreebet: false,
      });
    }
  } else if (legs.length >= 2 && detectedBookmakers.length >= 2) {
    // Atribui nomes de casas detectadas se as pernas da tabela estiverem sem nome
    const nonSx = detectedBookmakers.filter((b) => b !== 'SX.bet');
    if (
      legs.length === 2 &&
      nonSx.length >= 2 &&
      detectedBookmakers.includes('SX.bet')
    ) {
      legs[0].house = legs[0].house || nonSx.join(' + ');
      legs[1].house = legs[1].house || 'SX.bet';
    } else {
      legs.forEach((l, i) => {
        if (!l.house && detectedBookmakers[i]) {
          l.house = detectedBookmakers[i];
        }
      });
    }
  }

  return { legs, eventSuggestion, rawText };
}

export async function recognizeSignalFromImage(
  file: Blob,
  onStatus?: (msg: string) => void
): Promise<OcrParseResult> {
  onStatus?.('Preparando imagem...');
  const canvasPrimary = await preprocessImageForOcr(file, 'auto');

  onStatus?.('Lendo odds e valores...');
  const worker = await createWorker('eng');
  try {
    const primaryRes = await worker.recognize(canvasPrimary);
    const parsedPrimary = parseOcrCalculatorText(primaryRes.data.text);
    if (parsedPrimary.legs.length >= 2) {
      return parsedPrimary;
    }

    // Segunda tentativa com contraste claro (útil para tabelas cinzas em prints do Discord)
    onStatus?.('Tentando leitura alternativa...');
    const canvasLight = await preprocessImageForOcr(file, 'light-contrast');
    const secondaryRes = await worker.recognize(canvasLight);
    const combinedText = `${primaryRes.data.text}\n${secondaryRes.data.text}`;
    return parseOcrCalculatorText(combinedText);
  } finally {
    await worker.terminate();
  }
}
