import React, { useState } from 'react';
import {
  CheckCircle2,
  Clock,
  ListChecks,
  Pencil,
  Plus,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { SurebetRecord } from '../types/surebet';
import { formatBRL, formatDateBR } from '../utils/format';
import { loadCachedFxRatesToBRL } from '../utils/fxRates';
import { evaluateLegs } from '../utils/surebetMath';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { LegSettlementControls } from './LegSettlementControls';
import { ManualResultModal } from './ManualResultModal';

interface DayDetailModalProps {
  dateISO: string;
  records: SurebetRecord[];
  onClose: () => void;
  onSettleLeg: (recordId: string, winningLegId: string, realizedProfit: number) => void;
  onSettleDuplo: (recordId: string, winningLegIds: string[], realizedProfit: number) => void;
  onSettleManual: (recordId: string, realizedProfit: number, isVoid: boolean) => void;
  onEditInCalculator: (record: SurebetRecord) => void;
  onDeleteRecord: (recordId: string) => void;
  onNewBetOnDate: (dateISO: string) => void;
  onOpenInApostas?: (dateISO: string) => void;
}

export const DayDetailModal: React.FC<DayDetailModalProps> = ({
  dateISO,
  records,
  onClose,
  onSettleLeg,
  onSettleDuplo,
  onSettleManual,
  onEditInCalculator,
  onDeleteRecord,
  onNewBetOnDate,
  onOpenInApostas,
}) => {
  const [manualTarget, setManualTarget] = useState<SurebetRecord | null>(null);

  const realizedTotal = records
    .filter((r) => r.status === 'settled')
    .reduce((sum, r) => sum + (r.realizedProfit ?? 0), 0);

  const openTotal = records
    .filter((r) => r.status === 'open')
    .reduce((sum, r) => sum + r.estimatedProfit, 0);

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col rounded-2xl border border-[#222834] bg-[#151921] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#222834] px-5 py-4">
          <div>
            <h3 className="text-base font-semibold text-slate-100">
              Apostas de {formatDateBR(dateISO)}
            </h3>
            <p className="mt-0.5 text-xs text-slate-400 tabular-nums">
              Realizado:{' '}
              <span
                className={
                  realizedTotal >= 0
                    ? 'font-semibold text-emerald-400'
                    : 'font-semibold text-rose-400'
                }
              >
                {formatBRL(realizedTotal, true)}
              </span>
              {openTotal > 0 && (
                <>
                  {' · '}
                  <span className="font-semibold text-amber-400">
                    ≈ {formatBRL(openTotal, true)} em aberto
                  </span>
                </>
              )}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {onOpenInApostas && (
              <button
                type="button"
                onClick={() => {
                  onOpenInApostas(dateISO);
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#222834] bg-[#0B0E11] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-amber-500/40 hover:text-amber-300"
              >
                <ListChecks className="h-3.5 w-3.5" />
                Ver em Apostas
              </button>
            )}
            <button
              type="button"
              onClick={() => onNewBetOnDate(dateISO)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400"
            >
              <Plus className="h-3.5 w-3.5" />
              Nova aposta
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-[#222834] hover:text-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Lista */}
        <div className="flex-1 space-y-3 overflow-y-auto p-5">
          {records.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#222834] bg-[#0B0E11] py-10 text-center">
              <p className="text-sm text-slate-400">
                Nenhuma aposta registrada neste dia.
              </p>
              <button
                type="button"
                onClick={() => onNewBetOnDate(dateISO)}
                className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs font-medium text-amber-300 hover:bg-amber-500/20"
              >
                <Plus className="h-3.5 w-3.5" />
                Registrar surebet para {formatDateBR(dateISO)}
              </button>
            </div>
          ) : (
            records.map((rec) => {
              const evalRes = evaluateLegs(
                rec.legs,
                rec.mode,
                rec.targetLegId,
                loadCachedFxRatesToBRL()
              );
              const isOpen = rec.status === 'open';
              const displayProfit = isOpen
                ? rec.estimatedProfit
                : rec.realizedProfit ?? 0;

              return (
                <div
                  key={rec.id}
                  className={`rounded-xl border p-4 ${
                    isOpen
                      ? 'border-amber-500/35 bg-[#12151A]'
                      : 'border-[#222834] bg-[#12151A]'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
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
                        <span className="text-[11px] text-slate-500 tabular-nums">
                          Investido: {formatBRL(rec.totalInvested)}
                        </span>
                      </div>
                      <h4 className="mt-1.5 text-sm font-semibold text-slate-100">
                        {rec.event}
                      </h4>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span
                        className={`mr-2 text-sm font-bold tabular-nums ${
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
                      <button
                        type="button"
                        onClick={() => setManualTarget(rec)}
                        title="Editar resultado manual / Void"
                        className="rounded-lg border border-[#222834] bg-[#0B0E11] p-1.5 text-slate-400 hover:text-amber-300"
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onEditInCalculator(rec)}
                        title="Editar na calculadora"
                        className="rounded-lg border border-[#222834] bg-[#0B0E11] p-1.5 text-slate-400 hover:text-slate-100"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <ConfirmDeleteButton
                        onConfirm={() => onDeleteRecord(rec.id)}
                        compact
                      />
                    </div>
                  </div>

                  {/* Liquidação rápida em 1 clique + Duplo */}
                  <LegSettlementControls
                    record={rec}
                    evaluatedLegs={evalRes.legs}
                    onSettleLeg={onSettleLeg}
                    onSettleDuplo={onSettleDuplo}
                    compact
                  />
                </div>
              );
            })
          )}
        </div>
      </div>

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
