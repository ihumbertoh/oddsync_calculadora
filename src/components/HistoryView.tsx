import React, { useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  Pencil,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import { SurebetRecord } from '../types/surebet';
import {
  formatBRL,
  formatDateBR,
  formatPercent,
} from '../utils/format';
import { loadCachedFxRatesToBRL } from '../utils/fxRates';
import { evaluateLegs } from '../utils/surebetMath';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { LegSettlementControls } from './LegSettlementControls';
import { ManualResultModal } from './ManualResultModal';

interface HistoryViewProps {
  records: SurebetRecord[];
  onSettleLeg: (recordId: string, winningLegId: string, realizedProfit: number) => void;
  onSettleDuplo: (recordId: string, winningLegIds: string[], realizedProfit: number) => void;
  onSettleManual: (recordId: string, realizedProfit: number, isVoid: boolean) => void;
  onEditInCalculator: (record: SurebetRecord) => void;
  onDeleteRecord: (recordId: string) => void;
}

type StatusFilter = 'all' | 'open' | 'settled';

interface DateGroup {
  dateISO: string;
  items: SurebetRecord[];
  realizedSum: number;
  openSum: number;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  records,
  onSettleLeg,
  onSettleDuplo,
  onSettleManual,
  onEditInCalculator,
  onDeleteRecord,
}) => {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [manualTarget, setManualTarget] = useState<SurebetRecord | null>(null);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records
      .filter((rec) => {
        if (statusFilter !== 'all' && rec.status !== statusFilter) return false;
        if (dateFrom && rec.eventDate < dateFrom) return false;
        if (dateTo && rec.eventDate > dateTo) return false;
        if (q) {
          const inEvent = rec.event.toLowerCase().includes(q);
          const inLegs = rec.legs.some((l) =>
            l.bookmaker.toLowerCase().includes(q)
          );
          if (!inEvent && !inLegs) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.eventDate !== b.eventDate) {
          return b.eventDate.localeCompare(a.eventDate);
        }
        return b.createdAt.localeCompare(a.createdAt);
      });
  }, [records, statusFilter, searchQuery, dateFrom, dateTo]);

  // Agrupa apostas por data para facilitar a leitura visual
  const dateGroups = useMemo<DateGroup[]>(() => {
    const map = new Map<string, DateGroup>();
    for (const rec of filteredRecords) {
      let group = map.get(rec.eventDate);
      if (!group) {
        group = {
          dateISO: rec.eventDate,
          items: [],
          realizedSum: 0,
          openSum: 0,
        };
        map.set(rec.eventDate, group);
      }
      group.items.push(rec);
      if (rec.status === 'settled') {
        group.realizedSum += rec.realizedProfit ?? 0;
      } else {
        group.openSum += rec.estimatedProfit;
      }
    }
    return Array.from(map.values());
  }, [filteredRecords]);

  const summary = useMemo(() => {
    let totalInvested = 0;
    let totalRealized = 0;
    let totalOpen = 0;
    for (const rec of filteredRecords) {
      totalInvested += rec.totalInvested;
      if (rec.status === 'settled') {
        totalRealized += rec.realizedProfit ?? 0;
      } else {
        totalOpen += rec.estimatedProfit;
      }
    }
    return { totalInvested, totalRealized, totalOpen };
  }, [filteredRecords]);

  const openCount = records.filter((r) => r.status === 'open').length;
  const settledCount = records.filter((r) => r.status === 'settled').length;
  const fxRates = loadCachedFxRatesToBRL();

  return (
    <div className="space-y-4">
      {/* Barra de Filtros */}
      <div className="rounded-2xl border border-[#222834] bg-[#151921] p-4 shadow-xl">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {/* Filtro Status */}
          <div className="inline-flex rounded-full border border-[#222834] bg-[#0B0E11] p-1 self-start">
            <button
              type="button"
              onClick={() => setStatusFilter('open')}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                statusFilter === 'open'
                  ? 'bg-amber-500/15 text-amber-300 border border-amber-500/40'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              Em aberto ({openCount})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('settled')}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                statusFilter === 'settled'
                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              Finalizadas ({settledCount})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                statusFilter === 'all'
                  ? 'bg-[#1D2330] text-slate-100 border border-[#2F384A]'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              Todas ({records.length})
            </button>
          </div>

          {/* Busca + Período */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:w-64 sm:flex-initial">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar time ou casa..."
                className="w-full rounded-xl border border-[#222834] bg-[#0B0E11] py-2 pl-9 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-500/50 focus:outline-none"
              />
            </div>

            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              aria-label="Data inicial"
              className="rounded-xl border border-[#222834] bg-[#0B0E11] px-2.5 py-2 text-xs text-slate-300 focus:border-amber-500/50 focus:outline-none"
            />
            <span className="text-xs text-slate-500">até</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              aria-label="Data final"
              className="rounded-xl border border-[#222834] bg-[#0B0E11] px-2.5 py-2 text-xs text-slate-300 focus:border-amber-500/50 focus:outline-none"
            />

            {(dateFrom || dateTo || searchQuery) && (
              <button
                type="button"
                onClick={() => {
                  setDateFrom('');
                  setDateTo('');
                  setSearchQuery('');
                }}
                className="rounded-xl border border-[#222834] bg-[#0B0E11] px-2.5 py-2 text-xs text-slate-400 hover:text-slate-200"
              >
                Limpar
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Resumo rápido das apostas filtradas */}
      {filteredRecords.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-[#222834] bg-[#151921] px-4 py-3">
            <p className="text-[11px] uppercase tracking-wider text-slate-500">
              Apostas exibidas
            </p>
            <p className="mt-0.5 text-lg font-bold text-slate-100 tabular-nums">
              {filteredRecords.length}
            </p>
          </div>
          <div className="rounded-xl border border-[#222834] bg-[#151921] px-4 py-3">
            <p className="text-[11px] uppercase tracking-wider text-slate-500">
              Volume investido
            </p>
            <p className="mt-0.5 text-lg font-bold text-slate-100 tabular-nums">
              {formatBRL(summary.totalInvested)}
            </p>
          </div>
          <div className="rounded-xl border border-[#222834] bg-[#151921] px-4 py-3">
            <p className="text-[11px] uppercase tracking-wider text-slate-500">
              Lucro líquido
            </p>
            <p className="mt-0.5 text-lg font-bold tabular-nums">
              <span
                className={
                  summary.totalRealized >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }
              >
                {formatBRL(summary.totalRealized, true)}
              </span>
              {summary.totalOpen > 0.05 && (
                <span className="ml-2 text-xs font-semibold text-amber-400">
                  · ≈ {formatBRL(summary.totalOpen, true)}
                </span>
              )}
            </p>
          </div>
        </div>
      )}

      {/* Lista de Apostas agrupada por dia */}
      {filteredRecords.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#222834] bg-[#151921] py-14 text-center">
          <p className="text-sm text-slate-400">
            Nenhuma aposta encontrada com os filtros atuais.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {dateGroups.map((group) => (
            <section key={group.dateISO} className="space-y-3">
              {/* Cabeçalho do dia */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-300">
                  <Calendar className="h-3.5 w-3.5 text-slate-500" />
                  <span className="tabular-nums">{formatDateBR(group.dateISO)}</span>
                  <span className="text-slate-600">•</span>
                  <span className="font-normal text-slate-400">
                    {group.items.length}{' '}
                    {group.items.length === 1 ? 'aposta' : 'apostas'}
                  </span>
                </div>

                <div className="text-xs font-semibold tabular-nums">
                  {group.realizedSum !== 0 && (
                    <span
                      className={
                        group.realizedSum >= 0
                          ? 'text-emerald-400'
                          : 'text-rose-400'
                      }
                    >
                      {formatBRL(group.realizedSum, true)}
                    </span>
                  )}
                  {group.openSum > 0.05 && (
                    <span className="ml-2 text-amber-400">
                      ≈ {formatBRL(group.openSum, true)} em aberto
                    </span>
                  )}
                </div>
              </div>

              {/* Cards das apostas do dia */}
              <div className="space-y-3">
                {group.items.map((rec) => {
                  const evalRes = evaluateLegs(
                    rec.legs,
                    rec.mode,
                    rec.targetLegId,
                    fxRates
                  );
                  const isOpen = rec.status === 'open';
                  const displayProfit = isOpen
                    ? rec.estimatedProfit
                    : rec.realizedProfit ?? 0;

                  return (
                    <div
                      key={rec.id}
                      className={`rounded-2xl border bg-[#151921] p-4 sm:p-5 shadow-lg transition-colors ${
                        isOpen ? 'border-amber-500/35' : 'border-[#222834]'
                      }`}
                    >
                      {/* Cabeçalho do card */}
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                                isOpen
                                  ? 'bg-amber-500/15 text-amber-300'
                                  : 'bg-emerald-500/15 text-emerald-300'
                              }`}
                            >
                              {isOpen ? (
                                <>
                                  <Clock className="h-3 w-3" />
                                  Em aberto
                                </>
                              ) : (
                                <>
                                  <CheckCircle2 className="h-3 w-3" />
                                  Finalizada
                                </>
                              )}
                            </span>

                            <span className="text-xs text-slate-400 tabular-nums">
                              Investido:{' '}
                              <strong className="font-medium text-slate-200">
                                {formatBRL(rec.totalInvested)}
                              </strong>{' '}
                              <span className="text-slate-500">
                                ({formatPercent(rec.roiPercent)})
                              </span>
                            </span>

                            {rec.winningLegId === 'void' && (
                              <span className="rounded bg-slate-700/60 px-2 py-0.5 text-[10px] font-medium text-slate-300">
                                Void / Anulada
                              </span>
                            )}
                            {rec.winningLegId === 'manual' && (
                              <span className="rounded bg-blue-500/15 px-2 py-0.5 text-[10px] font-medium text-blue-300">
                                Ajuste manual
                              </span>
                            )}
                            {rec.winningLegId === 'duplo' && (
                              <span className="rounded bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                                DUPLO
                              </span>
                            )}
                            {rec.winningLegId === 'lost' && (
                              <span className="rounded bg-rose-500/20 px-2 py-0.5 text-[10px] font-bold text-rose-300">
                                RED
                              </span>
                            )}
                            {rec.legs.length === 1 && (
                              <span className="rounded bg-sky-500/15 px-2 py-0.5 text-[10px] font-medium text-sky-300">
                                1 perna
                              </span>
                            )}
                          </div>

                          <h3 className="mt-1.5 text-base font-semibold text-slate-100 truncate">
                            {rec.event}
                          </h3>
                        </div>

                        <div className="flex items-center justify-between gap-3 sm:justify-end shrink-0">
                          <div className="text-left sm:text-right tabular-nums">
                            <span className="block text-[10px] uppercase tracking-wider text-slate-500">
                              {isOpen ? 'Estimado' : 'Realizado'}
                            </span>
                            <span
                              className={`text-lg font-bold ${
                                isOpen
                                  ? 'text-amber-400'
                                  : displayProfit >= 0
                                    ? 'text-emerald-400'
                                    : 'text-rose-400'
                              }`}
                            >
                              {isOpen ? '≈ ' : ''}
                              {formatBRL(displayProfit, true)}
                            </span>
                          </div>

                          <div className="flex items-center gap-1 rounded-xl border border-[#222834] bg-[#0B0E11] p-1">
                            <button
                              type="button"
                              onClick={() => setManualTarget(rec)}
                              title="Editar resultado manual ou Void"
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-[#151921] hover:text-amber-300 transition-colors"
                            >
                              <SlidersHorizontal className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onEditInCalculator(rec)}
                              title="Abrir na calculadora para editar"
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-[#151921] hover:text-slate-100 transition-colors"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <ConfirmDeleteButton
                              onConfirm={() => onDeleteRecord(rec.id)}
                            />
                          </div>
                        </div>
                      </div>

                      {/* Pernas alinhadas em tabela limpa */}
                      <LegSettlementControls
                        record={rec}
                        evaluatedLegs={evalRes.legs}
                        onSettleLeg={onSettleLeg}
                        onSettleDuplo={onSettleDuplo}
                      />
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {manualTarget && (
        <ManualResultModal
          record={manualTarget}
          onClose={() => setManualTarget(null)}
          onConfirmManual={onSettleManual}
        />
      )}
    </div>
  );
};
