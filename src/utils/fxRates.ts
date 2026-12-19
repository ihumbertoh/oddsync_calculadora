export type LegCurrency = 'BRL' | 'USD' | 'USDT' | 'EUR';

export interface FxRatesToBRL {
  BRL: number;
  USD: number;
  USDT?: number;
  EUR: number;
  updatedAt?: string;
  isLive?: boolean;
}

const FX_BRL_CACHE_KEY = 'oddsync_fx_to_brl_v1';

export const DEFAULT_FX_TO_BRL: FxRatesToBRL = {
  BRL: 1,
  USD: 5.67,
  USDT: 5.67,
  EUR: 6.16,
  isLive: false,
};

export function loadCachedFxRatesToBRL(): FxRatesToBRL {
  try {
    const raw = localStorage.getItem(FX_BRL_CACHE_KEY);
    if (!raw) return { ...DEFAULT_FX_TO_BRL };
    const parsed = JSON.parse(raw) as Partial<FxRatesToBRL>;
    return {
      BRL: 1,
      USD: typeof parsed.USD === 'number' && parsed.USD > 0 ? parsed.USD : DEFAULT_FX_TO_BRL.USD,
      USDT:
        typeof parsed.USDT === 'number' && parsed.USDT > 0
          ? parsed.USDT
          : typeof parsed.USD === 'number' && parsed.USD > 0
            ? parsed.USD
            : DEFAULT_FX_TO_BRL.USD,
      EUR: typeof parsed.EUR === 'number' && parsed.EUR > 0 ? parsed.EUR : DEFAULT_FX_TO_BRL.EUR,
      updatedAt: parsed.updatedAt,
      isLive: Boolean(parsed.isLive),
    };
  } catch {
    return { ...DEFAULT_FX_TO_BRL };
  }
}

export async function fetchFxRatesToBRL(): Promise<FxRatesToBRL> {
  const cached = loadCachedFxRatesToBRL();

  // 1. Fonte principal em tempo real para mercado brasileiro: AwesomeAPI (comercial)
  try {
    const res = await fetch(
      'https://economia.awesomeapi.com.br/json/last/USD-BRL,EUR-BRL'
    );
    if (res.ok) {
      const data = (await res.json()) as {
        USDBRL?: { bid?: string; ask?: string };
        EURBRL?: { bid?: string; ask?: string };
      };
      const usdBid = Number(data.USDBRL?.bid);
      const usdAsk = Number(data.USDBRL?.ask);
      const eurBid = Number(data.EURBRL?.bid);
      const eurAsk = Number(data.EURBRL?.ask);

      const usdRate =
        Number.isFinite(usdBid) && usdBid > 0
          ? Number.isFinite(usdAsk) && usdAsk > 0
            ? (usdBid + usdAsk) / 2
            : usdBid
          : 0;

      const eurRate =
        Number.isFinite(eurBid) && eurBid > 0
          ? Number.isFinite(eurAsk) && eurAsk > 0
            ? (eurBid + eurAsk) / 2
            : eurBid
          : 0;

      if (usdRate > 0 && eurRate > 0) {
        const next: FxRatesToBRL = {
          BRL: 1,
          USD: Math.round(usdRate * 10000) / 10000,
          USDT: Math.round(usdRate * 10000) / 10000,
          EUR: Math.round(eurRate * 10000) / 10000,
          updatedAt: new Date().toLocaleTimeString('pt-BR', {
            hour: '2-digit',
            minute: '2-digit',
          }),
          isLive: true,
        };
        try {
          localStorage.setItem(FX_BRL_CACHE_KEY, JSON.stringify(next));
        } catch {
          // ignore storage errors
        }
        return next;
      }
    }
  } catch {
    // Fallback abaixo
  }

  // 2. Fallback: Frankfurter (BCE)
  try {
    const res = await fetch(
      'https://api.frankfurter.dev/v1/latest?base=BRL&symbols=USD,EUR'
    );
    if (!res.ok) return cached;
    const data = (await res.json()) as {
      rates?: { USD?: number; EUR?: number };
    };
    const usdPerBrl = data.rates?.USD;
    const eurPerBrl = data.rates?.EUR;
    if (
      typeof usdPerBrl === 'number' &&
      usdPerBrl > 0 &&
      typeof eurPerBrl === 'number' &&
      eurPerBrl > 0
    ) {
      const next: FxRatesToBRL = {
        BRL: 1,
        USD: Math.round((1 / usdPerBrl) * 10000) / 10000,
        USDT: Math.round((1 / usdPerBrl) * 10000) / 10000,
        EUR: Math.round((1 / eurPerBrl) * 10000) / 10000,
        updatedAt: new Date().toLocaleTimeString('pt-BR', {
          hour: '2-digit',
          minute: '2-digit',
        }),
        isLive: true,
      };
      try {
        localStorage.setItem(FX_BRL_CACHE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    }
  } catch {
    // offline fallback
  }
  return cached;
}

export function getCurrencyRateToBRL(
  currency: LegCurrency | undefined,
  rates: FxRatesToBRL
): number {
  if (!currency || currency === 'BRL') return 1;
  if (currency === 'USDT') return rates.USDT ?? rates.USD ?? 1;
  return rates[currency] ?? 1;
}

export function getCurrencySymbol(currency: LegCurrency | undefined): string {
  if (currency === 'USDT') return 'USDT';
  if (currency === 'USD') return 'US$';
  if (currency === 'EUR') return '€';
  return 'R$';
}
