import React, { useState } from 'react';
import { Check, Sparkles, X } from 'lucide-react';
import { EvaluatedLeg, SurebetRecord } from '../types/surebet';
import { formatBRL, formatDecimalBR } from '../utils/format';
import { getCurrencySymbol, loadCachedFxRatesToBRL } from '../utils/fxRates';
import { computeMultiLegWinProfit } from '../utils/surebetMath';

interface LegSettlementControlsProps {
  record: SurebetRecord;
  evaluatedLegs: EvaluatedLeg[];
  onSettleLeg: (recordId: string, winningLegId: string, realizedProfit: number) => void;
  onSettleDuplo: (recordId: string, winningLegIds: string[], realizedProfit: number) => void;
  compact?: boolean;
}

export const LegSettlementControls: React.FC<LegSettlementControlsProps> = ({
  record,
  evaluatedLegs,
  onSettleLeg,
  onSettleDuplo,
  compact = false,
}) => {
  const [duploMode, setDuploMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>(
    record.winningLegIds ?? []
  );

  const isOpen = record.status === 'open';
  const isSettledDuplo = !isOpen && record.winningLegId === 'duplo';
  const isSingleBet = record.legs.length === 1;
  const isSettledLost = !isOpen && record.winningLegId === 'lost';

  const toggleLeg = (legId: string) => {
    setSelectedIds((prev) =>
      prev.includes(legId) ? prev.filter((id) => id !== legId) : [...prev, legId]
    );
  };

  const duploProfit = computeMultiLegWinProfit(
    record.legs,
    selectedIds,
    loadCachedFxRatesToBRL()
  );

  if (duploMode) {
    return (
      <div className="mt-3 rounded-xl border border-amber-500/35 bg-amber-500/5 p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className="text-[11px] font-medium text-amber-300">
            Marque as 2 (ou mais) pernas que bateram no Duplo / Pagamento Antecipado:
          </p>
          <button
            type="button"
            onClick={() => setDuploMode(false)}
            className="rounded p-0.5 text-slate-400 hover:text-slate-200"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="space-y-1.5">
          {evaluatedLegs.map((evLeg, i) => {
            const checked = selectedIds.includes(evLeg.leg.id);
            return (
              <button
                key={evLeg.leg.id}
                type="button"
                onClick={() => toggleLeg(evLeg.leg.id)}
                className={`flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2 text-xs transition-colors tabular-nums ${
                  checked
                    ? 'border-amber-400 bg-amber-500/20 text-amber-200 font-semibold'
                    : 'border-[#222834] bg-[#0B0E11] text-slate-300 hover:border-amber-500/40'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                      checked
                        ? 'border-amber-400 bg-amber-400 text-slate-950'
                        : 'border-slate-600'
                    }`}
                  >
                    {checked && <Check className="h-3 w-3" />}
                  </span>
                  {evLeg.leg.house?.trim() && (
                    <span className="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                      {evLeg.leg.house.trim()}
                    </span>
                  )}
                  <span className="truncate">
                    {evLeg.leg.bookmaker || `Perna ${i + 1}`}
                  </span>
                </div>
                <span className="shrink-0 text-slate-400">
                  {getCurrencySymbol(evLeg.leg.currency)}{' '}
                  {formatDecimalBR(evLeg.leg.stake, 2)} @{' '}
                  {formatDecimalBR(evLeg.leg.odd, 2)}
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-amber-500/20 pt-2.5">
          <span className="text-xs text-slate-300 tabular-nums">
            Lucro combinado:{' '}
            <strong
              className={
                selectedIds.length >= 2
                  ? duploProfit >= 0
                    ? 'text-emerald-400'
                    : 'text-rose-400'
                  : 'text-slate-500'
              }
            >
              {selectedIds.length >= 2 ? formatBRL(duploProfit, true) : 'selecione 2+ pernas'}
            </strong>
          </span>

          <button
            type="button"
            disabled={selectedIds.length < 2}
            onClick={() => {
              onSettleDuplo(record.id, selectedIds, duploProfit);
              setDuploMode(false);
            }}
            className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-40"
          >
            Confirmar Duplo
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mt-3">
      <div className="mb-1.5 flex items-center justify-between gap-2 px-1">
        <span className="text-[11px] font-medium text-slate-500">
          {isSingleBet
            ? isOpen
              ? 'Super-Odd simples — marque Green ou Red:'
              : 'Resultado da Super-Odd (clique para alterar)'
            : isOpen
              ? 'Clique na perna vencedora para liquidar:'
              : 'Pernas (clique para alterar vencedora)'}
        </span>
        {!isSingleBet && (
          <button
            type="button"
            onClick={() => {
              setSelectedIds(record.winningLegIds ?? []);
              setDuploMode(true);
            }}
            title="Registrar Duplo (quando 2 pernas vencem por Pagamento Antecipado)"
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
              isSettledDuplo
                ? 'border-amber-400/60 bg-amber-500/15 text-amber-300'
                : 'border-[#222834] bg-[#0B0E11] text-amber-300/80 hover:border-amber-500/50 hover:text-amber-300'
            }`}
          >
            <Sparkles className="h-3 w-3" />
            <span>Duplo!</span>
          </button>
        )}
      </div>

      <div className="overflow-hidden rounded-xl border border-[#222834] bg-[#0B0E11]/75 divide-y divide-[#222834]/70">
        {evaluatedLegs.map((evLeg, i) => {
          const isSingleWinner = !isOpen && record.winningLegId === evLeg.leg.id;
          const isDuploWinner =
            isSettledDuplo && (record.winningLegIds?.includes(evLeg.leg.id) ?? false);
          const isWinner = isSingleWinner || isDuploWinner;

          return (
            <button
              key={evLeg.leg.id}
              type="button"
              onClick={() =>
                onSettleLeg(
                  record.id,
                  evLeg.leg.id,
                  Math.round(evLeg.profitIfWin * 100) / 100
                )
              }
              className={`flex w-full items-center justify-between gap-3 text-left transition-colors tabular-nums ${
                compact ? 'px-3 py-2 text-xs' : 'px-3.5 py-2.5 text-xs sm:text-sm'
              } ${
                isWinner
                  ? 'bg-emerald-500/[0.09] hover:bg-emerald-500/[0.14]'
                  : 'hover:bg-[#151921]/90'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                    isWinner
                      ? 'border-emerald-400 bg-emerald-500/20 text-emerald-300'
                      : 'border-slate-700 bg-transparent'
                  }`}
                >
                  {isWinner && <Check className="h-2.5 w-2.5" />}
                </span>
                {evLeg.leg.house?.trim() && (
                  <span className="shrink-0 rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                    {evLeg.leg.house.trim()}
                  </span>
                )}
                <span
                  className={`truncate font-medium ${
                    isWinner ? 'text-emerald-200' : 'text-slate-300'
                  }`}
                >
                  {evLeg.leg.bookmaker || `Perna ${i + 1}`}
                </span>
              </div>

              <div className="flex items-center gap-3 sm:gap-6 shrink-0 text-xs">
                {!compact && (
                  <span className="w-20 text-right text-slate-400">
                    {getCurrencySymbol(evLeg.leg.currency)}{' '}
                    {formatDecimalBR(evLeg.leg.stake, 2)}
                  </span>
                )}
                <span className="w-12 text-right text-slate-400">
                  @{formatDecimalBR(evLeg.leg.odd, 2)}
                </span>
                <span
                  className={`w-20 text-right font-semibold ${
                    evLeg.profitIfWin >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {formatBRL(evLeg.profitIfWin, true)}
                </span>
              </div>
            </button>
          );
        })}

        {isSingleBet && (
          <button
            type="button"
            onClick={() =>
              onSettleLeg(
                record.id,
                'lost',
                Math.round(-record.totalInvested * 100) / 100
              )
            }
            className={`flex w-full items-center justify-between gap-3 text-left transition-colors tabular-nums ${
              compact ? 'px-3 py-2 text-xs' : 'px-3.5 py-2.5 text-xs sm:text-sm'
            } ${
              isSettledLost
                ? 'bg-rose-500/[0.10] hover:bg-rose-500/[0.15]'
                : 'hover:bg-[#151921]/90'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                  isSettledLost
                    ? 'border-rose-400 bg-rose-500/20 text-rose-300'
                    : 'border-slate-700 bg-transparent'
                }`}
              >
                {isSettledLost && <X className="h-2.5 w-2.5" />}
              </span>
              <span
                className={`truncate font-medium ${
                  isSettledLost ? 'text-rose-200' : 'text-slate-400'
                }`}
              >
                Red / Aposta não bateu
              </span>
            </div>

            <span className="text-xs font-semibold text-rose-400 shrink-0">
              {formatBRL(-record.totalInvested)}
            </span>
          </button>
        )}
      </div>
    </div>
  );
};
