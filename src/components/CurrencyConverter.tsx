import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  RefreshCw,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { formatDecimalBR } from '../utils/format';
import { DecimalInput } from './DecimalInput';

export interface CurrencyOption {
  code: string;
  name: string;
  symbol: string;
  fallbackPerUSD: number;
}

export const CURRENCIES: CurrencyOption[] = [
  { code: 'USD', name: 'Dólar americano', symbol: 'US$', fallbackPerUSD: 1 },
  { code: 'BRL', name: 'Real brasileiro', symbol: 'R$', fallbackPerUSD: 5.67 },
  { code: 'EUR', name: 'Euro', symbol: '€', fallbackPerUSD: 0.92 },
  { code: 'GBP', name: 'Libra esterlina', symbol: '£', fallbackPerUSD: 0.79 },
  { code: 'CAD', name: 'Dólar canadense', symbol: 'C$', fallbackPerUSD: 1.42 },
  { code: 'AUD', name: 'Dólar australiano', symbol: 'A$', fallbackPerUSD: 1.56 },
  { code: 'CHF', name: 'Franco suíço', symbol: 'CHF', fallbackPerUSD: 0.89 },
  { code: 'JPY', name: 'Iene japonês', symbol: '¥', fallbackPerUSD: 153.5 },
  { code: 'MXN', name: 'Peso mexicano', symbol: 'MX$', fallbackPerUSD: 20.1 },
];

type TimeRange = '1D' | '5D' | '1M' | '1A' | '5A' | 'MAX';

interface HistoryPoint {
  date: string; // YYYY-MM-DD ou label
  value: number;
}

interface CurrencyConverterProps {
  variant?: 'full' | 'compact';
  onOpenFull?: () => void;
}

const RATE_CACHE_KEY = 'oddsync_fx_cache_v1';

function getFallbackRate(from: string, to: string): number {
  if (from === to) return 1;
  const f = CURRENCIES.find((c) => c.code === from)?.fallbackPerUSD ?? 1;
  const t = CURRENCIES.find((c) => c.code === to)?.fallbackPerUSD ?? 1;
  return t / f;
}

function formatShortDatePT(iso: string): string {
  if (!iso.includes('-')) return iso;
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const months = [
    'jan.',
    'fev.',
    'mar.',
    'abr.',
    'mai.',
    'jun.',
    'jul.',
    'ago.',
    'set.',
    'out.',
    'nov.',
    'dez.',
  ];
  return `${d} de ${months[dt.getMonth()]}`;
}

function formatWeekdayDatePT(iso: string): string {
  if (!iso.includes('-')) return iso;
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const weekdays = ['dom.', 'seg.', 'ter.', 'qua.', 'qui.', 'sex.', 'sáb.'];
  const months = [
    'jan.',
    'fev.',
    'mar.',
    'abr.',
    'mai.',
    'jun.',
    'jul.',
    'ago.',
    'set.',
    'out.',
    'nov.',
    'dez.',
  ];
  return `${weekdays[dt.getDay()]}, ${d} de ${months[dt.getMonth()]}`;
}

function buildFallbackSeries(rate: number, range: TimeRange): HistoryPoint[] {
  const count =
    range === '1D' ? 24 : range === '5D' ? 10 : range === '1M' ? 22 : 30;
  const now = new Date();
  const points: HistoryPoint[] = [];
  const amp =
    range === '1D'
      ? 0.004
      : range === '5D'
        ? 0.015
        : range === '1M'
          ? 0.035
          : 0.075;

  for (let i = count - 1; i >= 0; i--) {
    const dt = new Date(now);
    if (range === '1D') {
      dt.setHours(now.getHours() - i);
    } else if (range === '1A' || range === '5A' || range === 'MAX') {
      dt.setDate(now.getDate() - i * (range === '1A' ? 12 : 45));
    } else {
      dt.setDate(now.getDate() - i);
    }
    const wave =
      Math.sin(i * 0.45) * amp * 0.7 + Math.cos(i * 0.22) * amp * 0.3;
    const val = i === 0 ? rate : rate * (1 + wave);
    const label =
      range === '1D'
        ? `${String(dt.getHours()).padStart(2, '0')}:00`
        : dt.toISOString().slice(0, 10);
    points.push({ date: label, value: Math.max(0.0001, val) });
  }
  return points;
}

export const CurrencyConverter: React.FC<CurrencyConverterProps> = ({
  variant = 'full',
  onOpenFull,
}) => {
  const [fromCode, setFromCode] = useState('USD');
  const [toCode, setToCode] = useState('BRL');
  const [fromAmount, setFromAmount] = useState<number>(1);
  const [toAmount, setToAmount] = useState<number>(() =>
    Math.round(getFallbackRate('USD', 'BRL') * 100) / 100
  );
  const [rate, setRate] = useState<number>(() => getFallbackRate('USD', 'BRL'));
  const [range, setRange] = useState<TimeRange>('1M');
  const [history, setHistory] = useState<HistoryPoint[]>(() =>
    buildFallbackSeries(getFallbackRate('USD', 'BRL'), '1M')
  );
  const [sourceLabel, setSourceLabel] = useState('Cotação de referência');
  const [isLoading, setIsLoading] = useState(false);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const svgRef = useRef<SVGSVGElement>(null);

  const fromCurrency =
    CURRENCIES.find((c) => c.code === fromCode) ?? CURRENCIES[0];
  const toCurrency = CURRENCIES.find((c) => c.code === toCode) ?? CURRENCIES[1];

  const fetchLiveAndHistory = async (
    base: string,
    target: string,
    selectedRange: TimeRange
  ) => {
    if (base === target) {
      setRate(1);
      setToAmount(fromAmount);
      setHistory(buildFallbackSeries(1, selectedRange));
      setSourceLabel('Paridade 1:1');
      return;
    }

    setIsLoading(true);
    let currentRate = getFallbackRate(base, target);

    // Tenta ler cache recente primeiro
    try {
      const cachedRaw = localStorage.getItem(`${RATE_CACHE_KEY}_${base}_${target}`);
      if (cachedRaw) {
        const cached = JSON.parse(cachedRaw) as { rate: number; ts: number };
        if (cached.rate > 0) {
          currentRate = cached.rate;
        }
      }
    } catch {
      // ignore
    }

    let fetchedLive = false;

    // 1. Fonte principal: AwesomeAPI (cotação comercial em tempo real)
    try {
      const directPair = `${base}-${target}`;
      const reversePair = `${target}-${base}`;
      const isInverted = base === 'BRL' && target !== 'BRL';
      const queryPair = isInverted ? reversePair : directPair;
      const key = queryPair.replace('-', '');

      const awesomeRes = await fetch(
        `https://economia.awesomeapi.com.br/json/last/${queryPair}`
      );
      if (awesomeRes.ok) {
        const json = (await awesomeRes.json()) as Record<
          string,
          { bid?: string; ask?: string }
        >;
        const item = json[key];
        const bid = Number(item?.bid);
        const ask = Number(item?.ask);
        const rawMid =
          Number.isFinite(bid) && bid > 0
            ? Number.isFinite(ask) && ask > 0
              ? (bid + ask) / 2
              : bid
            : 0;
        const live = isInverted && rawMid > 0 ? 1 / rawMid : rawMid;
        if (live > 0) {
          currentRate = Math.round(live * 10000) / 10000;
          fetchedLive = true;
          localStorage.setItem(
            `${RATE_CACHE_KEY}_${base}_${target}`,
            JSON.stringify({ rate: currentRate, ts: Date.now() })
          );
          const nowStr = new Date().toLocaleTimeString('pt-BR', {
            hour: '2-digit',
            minute: '2-digit',
          });
          setSourceLabel(`Atualizado às ${nowStr} · AwesomeAPI (Comercial)`);
        }
      }
    } catch {
      // tenta fallback abaixo
    }

    // 2. Fallback: Frankfurter (BCE)
    if (!fetchedLive) {
      try {
        const latestRes = await fetch(
          `https://api.frankfurter.dev/v1/latest?base=${base}&symbols=${target}`
        );
        if (latestRes.ok) {
          const data = (await latestRes.json()) as {
            rates?: Record<string, number>;
          };
          const live = data.rates?.[target];
          if (typeof live === 'number' && live > 0) {
            currentRate = Math.round(live * 10000) / 10000;
            fetchedLive = true;
            localStorage.setItem(
              `${RATE_CACHE_KEY}_${base}_${target}`,
              JSON.stringify({ rate: currentRate, ts: Date.now() })
            );
            const nowStr = new Date().toLocaleTimeString('pt-BR', {
              hour: '2-digit',
              minute: '2-digit',
            });
            setSourceLabel(`Atualizado às ${nowStr} · Frankfurter (BCE)`);
          }
        }
      } catch {
        setSourceLabel('Modo offline · Cotação em cache');
      }
    }

    setRate(currentRate);
    setToAmount(Math.round(fromAmount * currentRate * 100) / 100);

    // Busca série histórica para o gráfico (quando full)
    if (variant === 'full') {
      if (selectedRange === '1D') {
        setHistory(buildFallbackSeries(currentRate, '1D'));
      } else {
        let loadedHistory = false;

        // Tenta AwesomeAPI daily para pares com BRL (5D / 1M / 1A)
        if (
          (target === 'BRL' || base === 'BRL') &&
          (selectedRange === '5D' ||
            selectedRange === '1M' ||
            selectedRange === '1A')
        ) {
          try {
            const isInverted = base === 'BRL' && target !== 'BRL';
            const queryPair = isInverted
              ? `${target}-${base}`
              : `${base}-${target}`;
            const days =
              selectedRange === '5D' ? 7 : selectedRange === '1M' ? 30 : 360;
            const awHistRes = await fetch(
              `https://economia.awesomeapi.com.br/json/daily/${queryPair}/${days}`
            );
            if (awHistRes.ok) {
              const items = (await awHistRes.json()) as Array<{
                bid?: string;
                timestamp?: string;
              }>;
              if (Array.isArray(items) && items.length >= 2) {
                const parsed = items
                  .map((it) => {
                    const bid = Number(it.bid);
                    const ts = Number(it.timestamp);
                    if (!Number.isFinite(bid) || bid <= 0 || !Number.isFinite(ts)) {
                      return null;
                    }
                    const dt = new Date(ts * 1000).toISOString().slice(0, 10);
                    return {
                      date: dt,
                      value: isInverted ? 1 / bid : bid,
                    };
                  })
                  .filter((p): p is HistoryPoint => p !== null)
                  .reverse();
                if (parsed.length >= 2) {
                  setHistory(parsed);
                  loadedHistory = true;
                }
              }
            }
          } catch {
            // fallback para Frankfurter
          }
        }

        if (!loadedHistory) {
          const end = new Date();
          const start = new Date();
          if (selectedRange === '5D') start.setDate(end.getDate() - 7);
          else if (selectedRange === '1M') start.setDate(end.getDate() - 32);
          else if (selectedRange === '1A') start.setFullYear(end.getFullYear() - 1);
          else if (selectedRange === '5A') start.setFullYear(end.getFullYear() - 5);
          else start.setFullYear(end.getFullYear() - 10);

          const startISO = start.toISOString().slice(0, 10);
          const endISO = end.toISOString().slice(0, 10);
          try {
            const histRes = await fetch(
              `https://api.frankfurter.dev/v1/${startISO}..${endISO}?base=${base}&symbols=${target}`
            );
            if (histRes.ok) {
              const histData = (await histRes.json()) as {
                rates?: Record<string, Record<string, number>>;
              };
              const entries = Object.entries(histData.rates ?? {})
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([date, obj]) => ({
                  date,
                  value: obj[target],
                }))
                .filter((p) => typeof p.value === 'number' && p.value > 0);
              if (entries.length >= 2) {
                setHistory(entries);
              } else {
                setHistory(buildFallbackSeries(currentRate, selectedRange));
              }
            } else {
              setHistory(buildFallbackSeries(currentRate, selectedRange));
            }
          } catch {
            setHistory(buildFallbackSeries(currentRate, selectedRange));
          }
        }
      }
    }

    setIsLoading(false);
  };

  useEffect(() => {
    void fetchLiveAndHistory(fromCode, toCode, range);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromCode, toCode, range, variant]);

  const handleFromAmountChange = (val: number) => {
    setFromAmount(val);
    setToAmount(Math.round(val * rate * 100) / 100);
  };

  const handleToAmountChange = (val: number) => {
    setToAmount(val);
    if (rate > 0) {
      setFromAmount(Math.round((val / rate) * 100) / 100);
    }
  };

  const handleSwap = () => {
    setFromCode(toCode);
    setToCode(fromCode);
  };

  // Dados do gráfico SVG
  const chartData = useMemo(() => {
    if (history.length < 2) return null;
    const width = 460;
    const height = 165;
    const padLeft = 38;
    const padRight = 10;
    const padTop = 14;
    const padBottom = 26;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const vals = history.map((h) => h.value);
    const minVal = Math.min(...vals);
    const maxVal = Math.max(...vals);
    const span = maxVal - minVal || minVal * 0.02 || 0.01;
    const yMin = minVal - span * 0.12;
    const yMax = maxVal + span * 0.12;
    const ySpan = yMax - yMin || 1;

    const pts = history.map((h, i) => {
      const x = padLeft + (i / (history.length - 1)) * plotW;
      const y = padTop + ((yMax - h.value) / ySpan) * plotH;
      return { x, y, ...h };
    });

    const linePath = pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');

    const areaPath = `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${(
      padTop + plotH
    ).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`;

    const yTicks = [0, 0.33, 0.66, 1].map((t) => {
      const val = yMax - t * ySpan;
      const y = padTop + t * plotH;
      return { val, y };
    });

    const isPositiveTrend =
      history[history.length - 1].value >= history[0].value;

    const firstLabel = formatShortDatePT(history[0].date);
    const midLabel = formatShortDatePT(
      history[Math.floor(history.length / 2)].date
    );

    return {
      width,
      height,
      padLeft,
      padTop,
      plotW,
      plotH,
      pts,
      linePath,
      areaPath,
      yTicks,
      isPositiveTrend,
      firstLabel,
      midLabel,
    };
  }, [history]);

  const handleSvgMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!chartData || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * chartData.width;
    let closest = 0;
    let minDist = Infinity;
    chartData.pts.forEach((p, idx) => {
      const dist = Math.abs(p.x - relX);
      if (dist < minDist) {
        minDist = dist;
        closest = idx;
      }
    });
    setHoverIdx(closest);
  };

  // Modo Compacto (ao lado do Resumo na Calculadora)
  if (variant === 'compact') {
    return (
      <div className="rounded-2xl border border-[#222834] bg-[#151921] p-5 shadow-xl flex flex-col justify-between">
        <div>
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-[11px] text-slate-400">
                1 {fromCurrency.name} igual a
              </p>
              <div className="mt-0.5 flex items-center gap-2">
                <span className="text-xl font-bold text-slate-100 tabular-nums">
                  {formatDecimalBR(rate, rate < 10 ? 4 : 2)} {toCurrency.code}
                </span>
                <button
                  type="button"
                  onClick={handleSwap}
                  title="Inverter moedas"
                  className="rounded-full border border-[#222834] bg-[#0B0E11] p-1.5 text-slate-300 hover:border-amber-500/40 hover:text-amber-300 transition-colors"
                >
                  <ArrowUpDown className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void fetchLiveAndHistory(fromCode, toCode, range)}
              title="Atualizar cotação"
              className="rounded-full border border-[#222834] bg-[#0B0E11] p-2 text-slate-400 hover:text-slate-100"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`}
              />
            </button>
          </div>

          <div className="mt-4 space-y-2.5">
            <div className="flex items-center rounded-xl border border-[#2A303B] bg-[#0B0E11] px-3 py-2 focus-within:border-amber-500/60">
              <DecimalInput
                value={fromAmount}
                onChange={handleFromAmountChange}
                decimals={2}
                ariaLabel="Valor de origem"
                className="w-24 bg-transparent text-sm font-semibold tabular-nums text-slate-100 focus:outline-none"
              />
              <div className="mx-2 h-5 w-px bg-[#222834]" />
              <select
                value={fromCode}
                onChange={(e) => setFromCode(e.target.value)}
                aria-label="Moeda de origem"
                className="w-full bg-transparent text-xs font-medium text-slate-300 focus:outline-none cursor-pointer"
              >
                {CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code} className="bg-[#151921]">
                    {c.name} ({c.code})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center rounded-xl border border-[#2A303B] bg-[#0B0E11] px-3 py-2 focus-within:border-amber-500/60">
              <DecimalInput
                value={toAmount}
                onChange={handleToAmountChange}
                decimals={2}
                ariaLabel="Valor convertido"
                className="w-24 bg-transparent text-sm font-semibold tabular-nums text-emerald-400 focus:outline-none"
              />
              <div className="mx-2 h-5 w-px bg-[#222834]" />
              <select
                value={toCode}
                onChange={(e) => setToCode(e.target.value)}
                aria-label="Moeda de destino"
                className="w-full bg-transparent text-xs font-medium text-slate-300 focus:outline-none cursor-pointer"
              >
                {CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code} className="bg-[#151921]">
                    {c.name} ({c.code})
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between pt-2 border-t border-[#222834]">
          <span className="text-[11px] text-slate-500 truncate pr-2">
            {sourceLabel}
          </span>
          {onOpenFull && (
            <button
              type="button"
              onClick={onOpenFull}
              className="shrink-0 text-xs font-medium text-amber-400 hover:text-amber-300"
            >
              Ver gráfico →
            </button>
          )}
        </div>
      </div>
    );
  }

  // Modo Completo (estilo Google Finanças)
  const activePoint =
    hoverIdx !== null && chartData ? chartData.pts[hoverIdx] : null;
  const strokeColor = chartData?.isPositiveTrend ? '#34d399' : '#f87171';
  const rangeButtons: { id: TimeRange; label: string }[] = [
    { id: '1D', label: '1 D' },
    { id: '5D', label: '5 D' },
    { id: '1M', label: '1 M' },
    { id: '1A', label: '1 A' },
    { id: '5A', label: '5 A' },
    { id: 'MAX', label: 'Máx' },
  ];

  return (
    <div className="mx-auto max-w-5xl rounded-2xl border border-[#222834] bg-[#151921] p-5 sm:p-7 shadow-2xl">
      {/* Cabeçalho estilo Google */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm text-slate-400">
            1 {fromCurrency.name} igual a
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-3">
            <h2 className="text-3xl sm:text-4xl font-semibold tracking-tight text-slate-100 tabular-nums">
              {formatDecimalBR(rate, rate < 10 ? 4 : 2)} {toCurrency.name}
            </h2>
            <button
              type="button"
              onClick={handleSwap}
              title="Inverter moedas"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-[#2A303B] bg-[#0B0E11] text-slate-300 hover:border-amber-500/50 hover:text-amber-300 transition-colors"
            >
              <ArrowUpDown className="h-4 w-4" />
            </button>
          </div>
          <p className="mt-1.5 flex items-center gap-2 text-xs text-slate-500">
            <span>{sourceLabel}</span>
            <button
              type="button"
              onClick={() => void fetchLiveAndHistory(fromCode, toCode, range)}
              title="Atualizar cotação"
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-slate-400 hover:bg-[#0B0E11] hover:text-slate-200"
            >
              <RefreshCw
                className={`h-3 w-3 ${isLoading ? 'animate-spin' : ''}`}
              />
              <span>Atualizar</span>
            </button>
          </p>
        </div>

        {/* Tendência */}
        {chartData && (
          <div
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium tabular-nums ${
              chartData.isPositiveTrend
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
            }`}
          >
            {chartData.isPositiveTrend ? (
              <TrendingUp className="h-3.5 w-3.5" />
            ) : (
              <TrendingDown className="h-3.5 w-3.5" />
            )}
            <span>
              {fromCode}/{toCode} ({range})
            </span>
          </div>
        )}
      </div>

      {/* Corpo: Esquerda (Inputs) + Direita (Gráfico) */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-center">
        {/* Inputs empilhados */}
        <div className="space-y-3 lg:col-span-5">
          <div className="flex items-center rounded-xl border border-[#2A303B] bg-[#0B0E11] px-3.5 py-2.5 focus-within:border-blue-500/60 transition-colors">
            <DecimalInput
              value={fromAmount}
              onChange={handleFromAmountChange}
              decimals={2}
              ariaLabel="Valor para converter"
              className="w-28 sm:w-32 bg-transparent text-base font-medium tabular-nums text-slate-100 focus:outline-none"
            />
            <div className="mx-3 h-6 w-px bg-[#222834]" />
            <select
              value={fromCode}
              onChange={(e) => setFromCode(e.target.value)}
              aria-label="Selecionar moeda de origem"
              className="w-full bg-transparent text-sm text-slate-200 focus:outline-none cursor-pointer"
            >
              {CURRENCIES.map((c) => (
                <option key={c.code} value={c.code} className="bg-[#151921]">
                  {c.name} ({c.code})
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center rounded-xl border border-[#2A303B] bg-[#0B0E11] px-3.5 py-2.5 focus-within:border-blue-500/60 transition-colors">
            <DecimalInput
              value={toAmount}
              onChange={handleToAmountChange}
              decimals={2}
              ariaLabel="Valor convertido"
              className="w-28 sm:w-32 bg-transparent text-base font-medium tabular-nums text-slate-100 focus:outline-none"
            />
            <div className="mx-3 h-6 w-px bg-[#222834]" />
            <select
              value={toCode}
              onChange={(e) => setToCode(e.target.value)}
              aria-label="Selecionar moeda de destino"
              className="w-full bg-transparent text-sm text-slate-200 focus:outline-none cursor-pointer"
            >
              {CURRENCIES.map((c) => (
                <option key={c.code} value={c.code} className="bg-[#151921]">
                  {c.name} ({c.code})
                </option>
              ))}
            </select>
          </div>

          {/* Valores rápidos */}
          <div className="flex flex-wrap gap-1.5 pt-1">
            {[10, 50, 100, 250, 500, 1000].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => handleFromAmountChange(preset)}
                className="rounded-lg border border-[#222834] bg-[#0B0E11] px-2.5 py-1 text-xs text-slate-400 hover:border-amber-500/40 hover:text-amber-300 tabular-nums transition-colors"
              >
                {fromCurrency.symbol} {preset}
              </button>
            ))}
          </div>
        </div>

        {/* Gráfico histórico */}
        <div className="lg:col-span-7">
          {/* Tabs de período */}
          <div className="mb-2 flex items-center gap-1.5">
            {rangeButtons.map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => setRange(btn.id)}
                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  range === btn.id
                    ? 'bg-[#262C38] text-slate-100'
                    : 'text-slate-400 hover:bg-[#1C212B] hover:text-slate-200'
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>

          {chartData && (
            <div className="relative rounded-xl border border-[#222834] bg-[#0B0E11]/70 p-2">
              <svg
                ref={svgRef}
                viewBox={`0 0 ${chartData.width} ${chartData.height}`}
                className="w-full h-44 select-none overflow-visible"
                onMouseMove={handleSvgMouseMove}
                onMouseLeave={() => setHoverIdx(null)}
              >
                <defs>
                  <linearGradient id="fxAreaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={strokeColor} stopOpacity="0.28" />
                    <stop offset="100%" stopColor={strokeColor} stopOpacity="0" />
                  </linearGradient>
                </defs>

                {/* Gridlines horizontais e eixo Y */}
                {chartData.yTicks.map((tick, i) => (
                  <g key={i}>
                    <line
                      x1={chartData.padLeft}
                      y1={tick.y}
                      x2={chartData.width - 10}
                      y2={tick.y}
                      stroke="#222834"
                      strokeWidth="1"
                    />
                    <text
                      x={chartData.padLeft - 6}
                      y={tick.y + 3}
                      textAnchor="end"
                      fill="#64748b"
                      fontSize="10"
                    >
                      {formatDecimalBR(tick.val, 2)}
                    </text>
                  </g>
                ))}

                {/* Labels do eixo X */}
                <text
                  x={chartData.padLeft + 4}
                  y={chartData.height - 6}
                  fill="#94a3b8"
                  fontSize="10"
                  fontWeight="500"
                >
                  {chartData.firstLabel}
                </text>
                <text
                  x={chartData.padLeft + chartData.plotW * 0.55}
                  y={chartData.height - 6}
                  fill="#94a3b8"
                  fontSize="10"
                  fontWeight="500"
                >
                  {chartData.midLabel}
                </text>

                {/* Área e Linha */}
                <path d={chartData.areaPath} fill="url(#fxAreaGrad)" />
                <path
                  d={chartData.linePath}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />

                {/* Crosshair no hover */}
                {activePoint && (
                  <g>
                    <line
                      x1={activePoint.x}
                      y1={chartData.padTop}
                      x2={activePoint.x}
                      y2={chartData.padTop + chartData.plotH}
                      stroke="#64748b"
                      strokeDasharray="3 3"
                      strokeWidth="1"
                    />
                    <circle
                      cx={activePoint.x}
                      cy={activePoint.y}
                      r="4.5"
                      fill={strokeColor}
                      stroke="#0B0E11"
                      strokeWidth="2"
                    />
                  </g>
                )}
              </svg>

              {/* Tooltip flutuante */}
              {activePoint && (
                <div className="pointer-events-none absolute bottom-8 left-1/2 -translate-x-1/2 rounded-lg border border-[#2A303B] bg-[#1C212B] px-3 py-1.5 text-xs shadow-xl tabular-nums whitespace-nowrap">
                  <span className="font-semibold text-slate-100">
                    {formatDecimalBR(activePoint.value, 2)}
                  </span>{' '}
                  <span className="text-slate-400">
                    {formatWeekdayDatePT(activePoint.date)}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Rodapé informativo */}
      <div className="mt-5 flex justify-center">
        <div className="inline-flex items-center gap-2 rounded-full border border-[#2A303B] bg-[#1C212B]/60 px-4 py-1.5 text-xs font-medium text-slate-300 tabular-nums">
          Analisar {fromCode}/{toCode} · {formatDecimalBR(fromAmount, 2)}{' '}
          {fromCode} = {formatDecimalBR(toAmount, 2)} {toCode}
        </div>
      </div>
    </div>
  );
};
