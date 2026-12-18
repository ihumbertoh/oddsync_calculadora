import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Calculator,
  Check,
  Copy,
  Delete,
  Trash2,
} from 'lucide-react';
import { formatDecimalBR } from '../utils/format.ts';

interface HistoryEntry {
  id: string;
  expression: string;
  result: number;
}

interface BasicCalculatorProps {
  variant?: 'compact' | 'full';
  onOpenFull?: () => void;
  onOpenConverter?: () => void;
}

interface EvalOutcome {
  ok: boolean;
  value: number;
}

/**
 * Avaliador seguro de expressões matemáticas básicas (+, -, *, /, %, parênteses).
 * Aceita vírgula ou ponto como separador decimal.
 */
export function evaluateBasicExpression(raw: string): EvalOutcome {
  const normalized = raw
    .trim()
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/,/g, '.')
    .replace(/\s+/g, '');

  if (!normalized) return { ok: false, value: 0 };

  let pos = 0;

  const peek = () => normalized[pos] ?? '';
  const consume = () => normalized[pos++];

  const parseFactor = (): { value: number; isPercent: boolean } => {
    if (peek() === '+') {
      consume();
      return parseFactor();
    }
    if (peek() === '-') {
      consume();
      const inner = parseFactor();
      return { value: -inner.value, isPercent: inner.isPercent };
    }
    if (peek() === '(') {
      consume();
      const val = parseExpression();
      if (peek() === ')') consume();
      let isPercent = false;
      let finalVal = val;
      if (peek() === '%') {
        consume();
        finalVal = val / 100;
        isPercent = true;
      }
      return { value: finalVal, isPercent };
    }

    const start = pos;
    let seenDot = false;
    while (pos < normalized.length) {
      const ch = normalized[pos];
      if (ch >= '0' && ch <= '9') {
        pos++;
      } else if (ch === '.' && !seenDot) {
        seenDot = true;
        pos++;
      } else {
        break;
      }
    }

    if (pos === start) {
      throw new Error('Token inválido');
    }

    const num = Number(normalized.slice(start, pos));
    if (!Number.isFinite(num)) throw new Error('Número inválido');

    if (peek() === '%') {
      consume();
      return { value: num / 100, isPercent: true };
    }
    return { value: num, isPercent: false };
  };

  const parseTerm = (): { value: number; isPercent: boolean } => {
    let left = parseFactor();
    while (peek() === '*' || peek() === '/') {
      const op = consume();
      const right = parseFactor();
      if (op === '*') {
        left = { value: left.value * right.value, isPercent: false };
      } else {
        if (right.value === 0) throw new Error('Divisão por zero');
        left = { value: left.value / right.value, isPercent: false };
      }
    }
    return left;
  };

  const parseExpression = (): number => {
    let leftVal = parseTerm().value;
    while (peek() === '+' || peek() === '-') {
      const op = consume();
      const right = parseTerm();
      // Em + e -, se o termo à direita for porcentagem direta (ex: 100+10%), aplica sobre o valor à esquerda
      const delta = right.isPercent ? leftVal * right.value : right.value;
      leftVal = op === '+' ? leftVal + delta : leftVal - delta;
    }
    return leftVal;
  };

  try {
    const value = parseExpression();
    if (pos !== normalized.length || !Number.isFinite(value)) {
      return { ok: false, value: 0 };
    }
    const rounded = Math.round(value * 1e10) / 1e10;
    return { ok: true, value: rounded };
  } catch {
    return { ok: false, value: 0 };
  }
}

function formatCalcResult(val: number): string {
  if (!Number.isFinite(val)) return '0';
  const safe = Math.abs(val) < 1e-10 ? 0 : val;
  return safe.toLocaleString('pt-BR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 6,
  });
}

const HISTORY_KEY = 'oddsync_basic_calc_history_v1';
const EXPR_KEY = 'oddsync_basic_calc_expr_v1';

export const BasicCalculator: React.FC<BasicCalculatorProps> = ({
  variant = 'compact',
  onOpenFull,
  onOpenConverter,
}) => {
  const [expr, setExpr] = useState(() => {
    try {
      return localStorage.getItem(EXPR_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [history, setHistory] = useState<HistoryEntry[]>(() => {
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as HistoryEntry[];
      return Array.isArray(parsed) ? parsed.slice(0, 12) : [];
    } catch {
      return [];
    }
  });
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    const syncFromStorage = () => {
      try {
        const storedExpr = localStorage.getItem(EXPR_KEY) ?? '';
        setExpr((cur) => (cur === storedExpr ? cur : storedExpr));
        const rawHist = localStorage.getItem(HISTORY_KEY);
        if (rawHist) {
          const parsed = JSON.parse(rawHist) as HistoryEntry[];
          if (Array.isArray(parsed)) setHistory(parsed.slice(0, 12));
        } else {
          setHistory([]);
        }
      } catch {
        // ignore
      }
    };
    window.addEventListener('oddsync-basic-calc-sync', syncFromStorage);
    return () => window.removeEventListener('oddsync-basic-calc-sync', syncFromStorage);
  }, []);

  useEffect(() => {
    try {
      const currentStored = localStorage.getItem(EXPR_KEY) ?? '';
      if (currentStored !== expr) {
        localStorage.setItem(EXPR_KEY, expr);
        window.dispatchEvent(new Event('oddsync-basic-calc-sync'));
      }
    } catch {
      // ignore
    }
  }, [expr]);

  const updateExpr = (updater: string | ((prev: string) => string)) => {
    setExpr(updater);
  };

  const liveEval = useMemo(() => evaluateBasicExpression(expr), [expr]);

  const saveHistory = (next: HistoryEntry[]) => {
    setHistory(next);
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
      queueMicrotask(() => {
        window.dispatchEvent(new Event('oddsync-basic-calc-sync'));
      });
    } catch {
      // ignore storage errors
    }
  };

  const appendToken = (token: string) => {
    updateExpr((prev) => {
      const operators = ['+', '-', '×', '÷'];
      const last = prev.slice(-1);
      if (operators.includes(token) && operators.includes(last)) {
        return prev.slice(0, -1) + token;
      }
      return prev + token;
    });
  };

  const handleClear = () => updateExpr('');

  const handleBackspace = () => updateExpr((prev) => prev.slice(0, -1));

  const handleEquals = () => {
    if (!expr.trim() || !liveEval.ok) return;
    const entry: HistoryEntry = {
      id: `calc-${Date.now()}`,
      expression: expr,
      result: liveEval.value,
    };
    const nextHistory = [entry, ...history].slice(0, 12);
    saveHistory(nextHistory);
    updateExpr(formatCalcResult(liveEval.value).replace(/\./g, ''));
  };

  const handleCopyValue = async (id: string, val: number) => {
    const text = (Math.round(val * 100) / 100).toFixed(2).replace('.', ',');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1400);
    } catch {
      // ignore
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleEquals();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      handleClear();
    }
  };

  const isCompact = variant === 'compact';

  const utilityKeys: Array<{
    label: string;
    value?: string;
    action?: () => void;
    isBackspace?: boolean;
    isClear?: boolean;
  }> = [
    { label: 'C', action: handleClear, isClear: true },
    { label: '(', value: '(' },
    { label: ')', value: ')' },
    { label: '%', value: '%' },
    { label: '⌫', action: handleBackspace, isBackspace: true },
  ];

  const mainKeys: Array<{
    label: string;
    value: string;
    kind: 'num' | 'op' | 'eq';
    action?: () => void;
  }> = [
    { label: '7', value: '7', kind: 'num' },
    { label: '8', value: '8', kind: 'num' },
    { label: '9', value: '9', kind: 'num' },
    { label: '÷', value: '÷', kind: 'op' },

    { label: '4', value: '4', kind: 'num' },
    { label: '5', value: '5', kind: 'num' },
    { label: '6', value: '6', kind: 'num' },
    { label: '×', value: '×', kind: 'op' },

    { label: '1', value: '1', kind: 'num' },
    { label: '2', value: '2', kind: 'num' },
    { label: '3', value: '3', kind: 'num' },
    { label: '-', value: '-', kind: 'op' },

    { label: '0', value: '0', kind: 'num' },
    { label: ',', value: ',', kind: 'num' },
    { label: '=', value: '=', kind: 'eq', action: handleEquals },
    { label: '+', value: '+', kind: 'op' },
  ];

  return (
    <div
      className={`rounded-2xl border border-[#222834] bg-[#151921] shadow-xl flex flex-col justify-between ${
        isCompact ? 'p-4 sm:p-5' : 'mx-auto w-full max-w-xl p-5 sm:p-7'
      }`}
    >
      <div>
        {/* Cabeçalho */}
        <div className="mb-3.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Calculator className="h-4 w-4 text-amber-400" />
            <h3 className={`font-semibold text-slate-200 ${isCompact ? 'text-sm' : 'text-base'}`}>
              Calculadora Básica
            </h3>
          </div>
          <div className="flex items-center gap-2">
            {onOpenConverter && (
              <button
                type="button"
                onClick={onOpenConverter}
                title="Abrir Conversor de Moedas"
                className="inline-flex items-center gap-1 rounded-full border border-[#222834] bg-[#0B0E11] px-2.5 py-1 text-[11px] font-medium text-slate-400 hover:border-amber-500/40 hover:text-amber-300 transition-colors"
              >
                <ArrowLeftRight className="h-3 w-3" />
                <span>Moedas</span>
              </button>
            )}
            {onOpenFull && isCompact && (
              <button
                type="button"
                onClick={onOpenFull}
                className="text-[11px] font-medium text-amber-400 hover:text-amber-300"
              >
                Expandir →
              </button>
            )}
          </div>
        </div>

        {/* Visor amplo e limpo (sem ícone colado nos números) */}
        <div
          className={`rounded-xl border border-[#2A303B] bg-[#0B0E11] ${
            isCompact ? 'p-3' : 'p-4 sm:p-5'
          }`}
        >
          <input
            type="text"
            value={expr}
            onChange={(e) => {
              const cleaned = e.target.value
                .replace(/\*/g, '×')
                .replace(/\//g, '÷')
                .replace(/[^0-9.,+\-×÷()%]/g, '');
              updateExpr(cleaned);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Ex: 46×3,25"
            aria-label="Expressão matemática"
            className={`w-full bg-transparent text-right font-medium tabular-nums text-slate-100 placeholder:text-slate-600 focus:outline-none ${
              isCompact ? 'text-lg' : 'text-2xl sm:text-3xl'
            }`}
          />

          <div
            className={`flex items-center justify-between border-t border-[#1C212B] ${
              isCompact ? 'mt-2 pt-2' : 'mt-3 pt-3'
            }`}
          >
            <span className="text-xs text-slate-500">Resultado</span>
            <div className="flex items-center gap-2.5">
              <span
                className={`font-bold tabular-nums text-emerald-400 ${
                  isCompact ? 'text-base' : 'text-xl sm:text-2xl'
                }`}
              >
                {liveEval.ok ? formatCalcResult(liveEval.value) : '—'}
              </span>
              {liveEval.ok && (
                <button
                  type="button"
                  onClick={() => void handleCopyValue('live', liveEval.value)}
                  title="Copiar resultado para colar na aposta"
                  className="inline-flex items-center gap-1 rounded-lg border border-[#222834] bg-[#151921] px-2 py-1 text-[11px] font-medium text-slate-300 hover:border-amber-500/40 hover:text-amber-300 transition-colors"
                >
                  {copiedId === 'live' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{copiedId === 'live' ? 'Copiado' : 'Copiar'}</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Barra de utilitários: C, (, ), %, Apagar */}
        <div className={`mt-3 grid grid-cols-5 ${isCompact ? 'gap-1.5' : 'gap-2.5'}`}>
          {utilityKeys.map((u) => (
            <button
              key={u.label}
              type="button"
              onClick={() => (u.action ? u.action() : u.value && appendToken(u.value))}
              title={
                u.isClear
                  ? 'Limpar tudo (Esc)'
                  : u.isBackspace
                    ? 'Apagar último número'
                    : u.label
              }
              className={`flex items-center justify-center rounded-xl border font-semibold transition-colors ${
                isCompact ? 'py-2 text-xs' : 'py-2.5 text-sm'
              } ${
                u.isClear
                  ? 'border-rose-500/30 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20'
                  : u.isBackspace
                    ? 'border-[#2A303B] bg-[#0B0E11] text-slate-200 hover:border-amber-500/40 hover:text-amber-300'
                    : 'border-[#222834] bg-[#0B0E11] text-slate-400 hover:text-slate-200 hover:bg-[#12161E]'
              }`}
            >
              {u.isBackspace ? <Delete className="h-4 w-4" /> : u.label}
            </button>
          ))}
        </div>

        {/* Teclado numérico principal */}
        <div className={`grid grid-cols-4 ${isCompact ? 'mt-1.5 gap-1.5' : 'mt-2.5 gap-2.5'}`}>
          {mainKeys.map((k) => (
            <button
              key={k.label}
              type="button"
              onClick={() => (k.action ? k.action() : appendToken(k.value))}
              className={`rounded-xl font-semibold tabular-nums transition-colors ${
                isCompact ? 'py-2.5 text-sm' : 'py-3.5 text-base'
              } ${
                k.kind === 'num'
                  ? 'border border-[#2A303B] bg-[#1B222E] text-slate-100 hover:bg-[#232C3B]'
                  : k.kind === 'op'
                    ? 'border border-amber-500/25 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
                    : 'bg-amber-500 text-slate-950 hover:bg-amber-400 font-bold'
              }`}
            >
              {k.label}
            </button>
          ))}
        </div>
      </div>

      {/* Histórico recente (igual rodapé da Calculadora Online) */}
      {history.length > 0 && (
        <div className="mt-4 border-t border-[#222834] pt-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[11px] font-medium text-slate-500">
              Últimos cálculos
            </span>
            <button
              type="button"
              onClick={() => saveHistory([])}
              title="Limpar histórico"
              className="inline-flex items-center gap-1 text-[10px] text-slate-500 hover:text-rose-400"
            >
              <Trash2 className="h-3 w-3" />
              <span>Limpar</span>
            </button>
          </div>
          <div
            className={`space-y-1.5 overflow-y-auto pr-1 ${
              isCompact ? 'max-h-24' : 'max-h-48'
            }`}
          >
            {history.slice(0, isCompact ? 3 : 8).map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-lg bg-[#0B0E11]/70 px-3 py-1.5 text-xs tabular-nums"
              >
                <button
                  type="button"
                  onClick={() => updateExpr(item.expression)}
                  title="Clique para reutilizar este cálculo"
                  className="truncate text-left text-slate-400 hover:text-slate-200"
                >
                  {item.expression} ={' '}
                  <strong className="text-emerald-400">
                    {formatDecimalBR(item.result, item.result % 1 === 0 ? 0 : 2)}
                  </strong>
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyValue(item.id, item.result)}
                  title="Copiar resultado"
                  className="shrink-0 text-slate-500 hover:text-amber-300"
                >
                  {copiedId === item.id ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
