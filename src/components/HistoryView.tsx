import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Home,
  Pencil,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import { SurebetRecord } from '../types/surebet';
import {
  formatBRL,
  formatDateBR,
  formatDecimalBR,
  formatPercent,
  getTodayISO,
  toISODateLocal,
} from '../utils/format';
import { getCurrencySymbol, loadCachedFxRatesToBRL } from '../utils/fxRates';
import { evaluateLegs } from '../utils/surebetMath';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { LegSettlementControls } from './LegSettlementControls';
import { ManualResultModal } from './ManualResultModal';

interface HistoryViewProps {
  records: SurebetRecord[];
  selectedDate: string;
  onChangeSelectedDate: (dateISO: string) => void;
  highlightRecordId?: string | null;
  onClearHighlight?: () => void;
  onSettleLeg: (recordId: string, winningLegId: string, realizedProfit: number) => void;
  onSettleDuplo: (recordId: string, winningLegIds: string[], realizedProfit: number) => void;
  onSettleManual: (recordId: string, realizedProfit: number, isVoid: boolean) => void;
  onEditInCalculator: (record: SurebetRecord) => void;
  onDeleteRecord: (recordId: string) => void;
}

type StatusFilter = 'all' | 'open' | 'settled';

function shiftDateISO(iso: string, deltaDays: number): string {
  const parts = iso.split('-').map(Number);
  if (parts.length !== 3) return getTodayISO();
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  dt.setDate(dt.getDate() + deltaDays);
  return toISODateLocal(dt);
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  records,
  selectedDate,
  onChangeSelectedDate,
  highlightRecordId,
  onClearHighlight,
  onSettleLeg,
  onSettleDuplo,
  onSettleManual,
  onEditInCalculator,
  onDeleteRecord,
}) => {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [houseFilter, setHouseFilter] = useState<string>('');
  const [manualTarget, setManualTarget] = useState<SurebetRecord | null>(null);

  // Ao clicar em "Ver em Apostas" no lembrete, limpa filtros, mostra a aposta e rola direto até ela
  useEffect(() => {
    if (!highlightRecordId) return;
    setStatusFilter('all');
    setSearchQuery('');
    setHouseFilter('');

    const scrollTimer = setTimeout(() => {
      const el = document.getElementById(`bet-card-${highlightRecordId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 90);

    const clearTimer = setTimeout(() => {
      onClearHighlight?.();
    }, 4500);

    return () => {
      clearTimeout(scrollTimer);
      clearTimeout(clearTimer);
    };
  }, [highlightRecordId, onClearHighlight]);

  const todayISO = getTodayISO();

  // Apostas pertencentes exclusivamente à data selecionada
  const recordsOnSelectedDate = useMemo(
    () => records.filter((rec) => rec.eventDate === selectedDate),
    [records, selectedDate]
  );

  // Lista de casas presentes na data selecionada (para localizar onde está o dinheiro para sacar)
  const houseBreakdown = useMemo(() => {
    const map = new Map<
      string,
      { house: string; count: number; wonReturnBRL: number; openCount: number; wonCurrencySummary: string[] }
    >();

    const fxRates = loadCachedFxRatesToBRL();

    for (const rec of recordsOnSelectedDate) {
      const evalRes = evaluateLegs(rec.legs, rec.mode, rec.targetLegId, fxRates);

      for (const evLeg of evalRes.legs) {
        const houseName = evLeg.leg.house?.trim();
        if (!houseName) continue;

        const key = houseName.toLowerCase();
        let entry = map.get(key);
        if (!entry) {
          entry = {
            house: houseName,
            count: 0,
            wonReturnBRL: 0,
            openCount: 0,
            wonCurrencySummary: [],
          };
          map.set(key, entry);
        }
        entry.count++;

        if (rec.status === 'open') {
          entry.openCount++;
        } else {
          const isSingleWinner = rec.winningLegId === evLeg.leg.id;
          const isDuploWinner =
            rec.winningLegId === 'duplo' &&
            (rec.winningLegIds?.includes(evLeg.leg.id) ?? false);
          if (isSingleWinner || isDuploWinner) {
            const retNative = evLeg.leg.stake * evLeg.effectiveOdd;
            const sym = getCurrencySymbol(evLeg.leg.currency);
            entry.wonCurrencySummary.push(
              `${sym} ${formatDecimalBR(retNative, 2)}`
            );
            entry.wonReturnBRL += evLeg.cashOutlay + evLeg.profitIfWin;
          }
        }
      }
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [recordsOnSelectedDate]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const hFilter = houseFilter.trim().toLowerCase();

    return recordsOnSelectedDate
      .filter((rec) => {
        if (statusFilter !== 'all' && rec.status !== statusFilter) return false;
        if (hFilter) {
          const hasHouse = rec.legs.some(
            (l) => (l.house?.trim().toLowerCase() ?? '') === hFilter
          );
          if (!hasHouse) return false;
        }
        if (q) {
          const inEvent = rec.event.toLowerCase().includes(q);
          const inLegs = rec.legs.some(
            (l) =>
              l.bookmaker.toLowerCase().includes(q) ||
              (l.house?.toLowerCase().includes(q) ?? false)
          );
          if (!inEvent && !inLegs) return false;
        }
        return true;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [recordsOnSelectedDate, statusFilter, searchQuery, houseFilter]);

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

  const openCount = recordsOnSelectedDate.filter((r) => r.status === 'open').length;
  const settledCount = recordsOnSelectedDate.filter((r) => r.status === 'settled').length;
  const fxRates = loadCachedFxRatesToBRL();

  return (
    <div className="space-y-4">
      {/* Barra de Data + Filtros */}
      <div className="rounded-2xl border border-[#222834] bg-[#151921] p-4 shadow-xl space-y-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {/* Seletor de Dia (somente o dia escolhido) */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-full border border-[#2A303B] bg-[#0B0E11] p-1">
              <button
                type="button"
                onClick={() => {
                  setHouseFilter('');
                  onChangeSelectedDate(shiftDateISO(selectedDate, -1));
                }}
                title="Dia anterior"
                className="rounded-full p-1.5 text-slate-400 hover:bg-[#151921] hover:text-slate-100 transition-colors"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>

              <div className="relative flex items-center px-1">
                <Calendar className="pointer-events-none mr-1.5 h-3.5 w-3.5 text-amber-400" />
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => {
                    if (e.target.value) {
                      setHouseFilter('');
                      onChangeSelectedDate(e.target.value);
                    }
                  }}
                  aria-label="Selecionar dia das apostas"
                  className="bg-transparent text-xs sm:text-sm font-semibold text-slate-100 focus:outline-none cursor-pointer"
                />
              </div>

              <button
                type="button"
                onClick={() => {
                  setHouseFilter('');
                  onChangeSelectedDate(shiftDateISO(selectedDate, 1));
                }}
                title="Próximo dia"
                className="rounded-full p-1.5 text-slate-400 hover:bg-[#151921] hover:text-slate-100 transition-colors"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {selectedDate !== todayISO && (
              <button
                type="button"
                onClick={() => {
                  setHouseFilter('');
                  onChangeSelectedDate(todayISO);
                }}
                className="rounded-full border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/25 transition-colors"
              >
                Ir para Hoje
              </button>
            )}
          </div>

          {/* Filtro Status + Busca */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-full border border-[#222834] bg-[#0B0E11] p-1">
              <button
                type="button"
                onClick={() => setStatusFilter('open')}
                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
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
                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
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
                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  statusFilter === 'all'
                    ? 'bg-[#1D2330] text-slate-100 border border-[#2F384A]'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                Todas ({recordsOnSelectedDate.length})
              </button>
            </div>

            <div className="relative flex-1 sm:w-56 sm:flex-initial">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar jogo, mercado ou casa..."
                className="w-full rounded-full border border-[#222834] bg-[#0B0E11] py-1.5 pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-500/50 focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Filtro rápido por Casa (onde está o dinheiro para sacar) */}
        {houseBreakdown.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-[#222834] pt-3">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
              <Home className="h-3.5 w-3.5 text-amber-400" />
              <span>Casas do dia:</span>
            </span>

            <button
              type="button"
              onClick={() => setHouseFilter('')}
              className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                houseFilter === ''
                  ? 'border-slate-500 bg-[#1D2330] text-slate-100'
                  : 'border-[#222834] bg-[#0B0E11] text-slate-400 hover:text-slate-200'
              }`}
            >
              Todas
            </button>

            {houseBreakdown.map((hb) => {
              const active = houseFilter.toLowerCase() === hb.house.toLowerCase();
              return (
                <button
                  key={hb.house}
                  type="button"
                  onClick={() =>
                    setHouseFilter(active ? '' : hb.house)
                  }
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition-colors tabular-nums ${
                    active
                      ? 'border-amber-400 bg-amber-500/15 text-amber-200 font-semibold'
                      : 'border-[#222834] bg-[#0B0E11] text-slate-300 hover:border-amber-500/40'
                  }`}
                >
                  <span>{hb.house}</span>
                  {hb.wonCurrencySummary.length > 0 ? (
                    <span className="font-semibold text-emerald-400">
                      ({hb.wonCurrencySummary.join(' + ')})
                    </span>
                  ) : hb.openCount > 0 ? (
                    <span className="text-amber-400/90">
                      ({hb.openCount} aberta)
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Resumo rápido do dia selecionado */}
      {filteredRecords.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-[#222834] bg-[#151921] px-4 py-3">
            <p className="text-[11px] uppercase tracking-wider text-slate-500">
              Apostas de {selectedDate === todayISO ? 'Hoje' : formatDateBR(selectedDate)}
            </p>
            <p className="mt-0.5 text-lg font-bold text-slate-100 tabular-nums">
              {filteredRecords.length}
            </p>
          </div>
          <div className="rounded-xl border border-[#222834] bg-[#151921] px-4 py-3">
            <p className="text-[11px] uppercase tracking-wider text-slate-500">
              Volume investido no dia
            </p>
            <p className="mt-0.5 text-lg font-bold text-slate-100 tabular-nums">
              {formatBRL(summary.totalInvested)}
            </p>
          </div>
          <div className="rounded-xl border border-[#222834] bg-[#151921] px-4 py-3">
            <p className="text-[11px] uppercase tracking-wider text-slate-500">
              Lucro líquido do dia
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

      {/* Lista de Apostas do dia selecionado */}
      {filteredRecords.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#222834] bg-[#151921] py-14 text-center">
          <p className="text-sm text-slate-400">
            Nenhuma aposta encontrada para {formatDateBR(selectedDate)}
            {houseFilter ? ` na casa ${houseFilter}` : ''}.
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Use as setas ou o seletor de data acima para consultar outros dias.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredRecords.map((rec) => {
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

            const isHighlighted = highlightRecordId === rec.id;

            return (
              <div
                key={rec.id}
                id={`bet-card-${rec.id}`}
                className={`rounded-2xl border bg-[#151921] p-4 sm:p-5 shadow-lg transition-all ${
                  isHighlighted
                    ? 'border-amber-400 ring-2 ring-amber-400/70 shadow-[0_0_24px_rgba(245,158,11,0.3)]'
                    : isOpen
                      ? 'border-amber-500/35'
                      : 'border-[#222834]'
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

                      {rec.eventTime && (
                        <span
                          title={
                            isOpen
                              ? 'Lembrete programado 30 min antes do início'
                              : 'Horário do jogo'
                          }
                          className="inline-flex items-center gap-1 rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[10px] font-medium text-sky-300 tabular-nums"
                        >
                          <Clock className="h-2.5 w-2.5" />
                          {rec.eventTime}
                        </span>
                      )}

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
