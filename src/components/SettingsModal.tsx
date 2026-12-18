import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  Download,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { AppData, RoundingStep } from '../types/surebet';
import { exportAppDataJSON, normalizeAppData } from '../utils/storage';
import { DecimalInput } from './DecimalInput';

interface SettingsModalProps {
  data: AppData;
  onClose: () => void;
  onUpdateSettings: (patch: Partial<AppData['settings']>) => void;
  onImportData: (nextData: AppData) => void;
  onLoadDemo: () => void;
  onClearAll: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  data,
  onClose,
  onUpdateSettings,
  onImportData,
  onLoadDemo,
  onClearAll,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<AppData>;
      if (!Array.isArray(parsed.records)) {
        throw new Error('Arquivo JSON inválido');
      }
      const normalized = normalizeAppData(parsed);
      onImportData(normalized);
      setFeedback({
        type: 'ok',
        text: `Backup importado: ${normalized.records.length} aposta(s).`,
      });
    } catch {
      setFeedback({
        type: 'err',
        text: 'Não foi possível ler este arquivo JSON de backup.',
      });
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-[#222834] bg-[#151921] p-5 shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#222834] pb-3">
          <h3 className="text-base font-semibold text-slate-100">
            Configurações &amp; Backup
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-[#222834] hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-5">
          {feedback && (
            <div
              className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
                feedback.type === 'ok'
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                  : 'border-rose-500/40 bg-rose-500/10 text-rose-300'
              }`}
            >
              {feedback.type === 'ok' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          {/* Preferências */}
          <div className="space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Preferências da Calculadora e Meta
            </h4>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-slate-400">
                  Arredondamento padrão
                </label>
                <select
                  value={data.settings.defaultRounding}
                  onChange={(e) =>
                    onUpdateSettings({
                      defaultRounding: Number(e.target.value) as RoundingStep,
                    })
                  }
                  className="w-full rounded-xl border border-[#222834] bg-[#0B0E11] px-3 py-2 text-sm text-slate-100 focus:border-amber-500/50 focus:outline-none"
                >
                  <option value={0}>Exato (centavos)</option>
                  <option value={1}>Múltiplo de R$ 1</option>
                  <option value={5}>Múltiplo de R$ 5</option>
                  <option value={10}>Múltiplo de R$ 10</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs text-slate-400">
                  Meta mensal padrão (R$)
                </label>
                <DecimalInput
                  value={data.settings.defaultGoal}
                  onChange={(val) =>
                    onUpdateSettings({ defaultGoal: val > 0 ? val : 2000 })
                  }
                  decimals={2}
                  className="w-full rounded-xl border border-[#222834] bg-[#0B0E11] px-3 py-2 text-sm tabular-nums text-slate-100 focus:border-amber-500/50 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Backup JSON */}
          <div className="space-y-2.5 border-t border-[#222834] pt-4">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Backup Local (JSON)
            </h4>
            <p className="text-xs text-slate-500">
              Seus dados ficam salvos automaticamente neste navegador. Exporte
              periodicamente um backup JSON para segurança.
            </p>
            <div className="flex flex-wrap gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  exportAppDataJSON(data);
                  setFeedback({
                    type: 'ok',
                    text: 'Backup JSON exportado com sucesso.',
                  });
                }}
                className="inline-flex items-center gap-2 rounded-xl border border-[#222834] bg-[#0B0E11] px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300"
              >
                <Download className="h-3.5 w-3.5" />
                Exportar Backup (JSON)
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-xl border border-[#222834] bg-[#0B0E11] px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-amber-500/50 hover:text-amber-300"
              >
                <Upload className="h-3.5 w-3.5" />
                Importar Backup (JSON)
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleFileChange}
                className="hidden"
              />
            </div>
          </div>

          {/* Dados de demonstração e Reset */}
          <div className="space-y-2.5 border-t border-[#222834] pt-4">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Teste e Limpeza
            </h4>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  onLoadDemo();
                  setFeedback({
                    type: 'ok',
                    text: 'Dados de demonstração carregados no calendário e histórico.',
                  });
                }}
                className="inline-flex items-center gap-2 rounded-xl border border-[#222834] bg-[#0B0E11] px-3.5 py-2 text-xs font-medium text-slate-300 hover:border-blue-500/50 hover:text-blue-300"
              >
                <Database className="h-3.5 w-3.5" />
                Carregar dados de demonstração
              </button>

              {!confirmClear ? (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="inline-flex items-center gap-2 rounded-xl border border-[#222834] bg-[#0B0E11] px-3.5 py-2 text-xs font-medium text-rose-400 hover:border-rose-500/50 hover:bg-rose-500/10"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Limpar tudo
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onClearAll();
                      setConfirmClear(false);
                      setFeedback({
                        type: 'ok',
                        text: 'Todos os dados foram removidos.',
                      });
                    }}
                    className="rounded-xl bg-rose-600 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-500"
                  >
                    Confirmar limpeza
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="rounded-xl border border-[#222834] px-3 py-2 text-xs text-slate-400 hover:text-slate-200"
                  >
                    Cancelar
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
