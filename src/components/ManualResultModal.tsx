import React, { useState } from 'react';
import { X } from 'lucide-react';
import { SurebetRecord } from '../types/surebet';
import { formatBRL } from '../utils/format';
import { DecimalInput } from './DecimalInput';

interface ManualResultModalProps {
  record: SurebetRecord;
  onClose: () => void;
  onConfirmManual: (recordId: string, realizedProfit: number, isVoid: boolean) => void;
}

export const ManualResultModal: React.FC<ManualResultModalProps> = ({
  record,
  onClose,
  onConfirmManual,
}) => {
  const [value, setValue] = useState<number>(
    record.realizedProfit ?? record.estimatedProfit
  );
  const [isNegative, setIsNegative] = useState<boolean>(
    (record.realizedProfit ?? record.estimatedProfit) < 0
  );

  const handleApply = () => {
    const absVal = Math.abs(value);
    const signed = isNegative ? -absVal : absVal;
    onConfirmManual(record.id, Math.round(signed * 100) / 100, false);
    onClose();
  };

  const handleVoid = () => {
    onConfirmManual(record.id, 0, true);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-[#222834] bg-[#151921] p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-[#222834] pb-3">
          <div>
            <h3 className="text-base font-semibold text-slate-100">
              Editar resultado manual
            </h3>
            <p className="mt-0.5 text-xs text-slate-400">{record.event}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-[#222834] hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsNegative(false)}
              className={`flex-1 rounded-xl border py-2 text-xs font-semibold transition-colors ${
                !isNegative
                  ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                  : 'border-[#222834] bg-[#0B0E11] text-slate-400'
              }`}
            >
              Lucro (+)
            </button>
            <button
              type="button"
              onClick={() => setIsNegative(true)}
              className={`flex-1 rounded-xl border py-2 text-xs font-semibold transition-colors ${
                isNegative
                  ? 'border-rose-500/60 bg-rose-500/15 text-rose-300'
                  : 'border-[#222834] bg-[#0B0E11] text-slate-400'
              }`}
            >
              Prejuízo (−)
            </button>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-400">
              Valor líquido realizado (R$)
            </label>
            <DecimalInput
              value={Math.abs(value)}
              onChange={(v) => setValue(v)}
              decimals={2}
              className="w-full rounded-xl border border-[#222834] bg-[#0B0E11] px-3.5 py-2.5 text-base font-semibold tabular-nums text-slate-100 focus:border-amber-500/60 focus:outline-none"
            />
            <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
              Resultado final:{' '}
              <span
                className={
                  isNegative
                    ? 'font-semibold text-rose-400'
                    : 'font-semibold text-emerald-400'
                }
              >
                {formatBRL(isNegative ? -Math.abs(value) : Math.abs(value), true)}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#222834] pt-4">
            <button
              type="button"
              onClick={handleVoid}
              className="rounded-xl border border-[#222834] bg-[#0B0E11] px-3 py-2 text-xs font-medium text-slate-300 hover:border-slate-500 hover:text-white"
            >
              Anulada / Void (R$ 0,00)
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-[#222834] px-3.5 py-2 text-xs font-medium text-slate-400 hover:text-slate-200"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleApply}
                className="rounded-xl bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400"
              >
                Salvar resultado
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
