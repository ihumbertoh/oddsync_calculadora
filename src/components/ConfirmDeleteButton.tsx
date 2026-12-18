import React, { useEffect, useState } from 'react';
import { Trash2, X } from 'lucide-react';

interface ConfirmDeleteButtonProps {
  onConfirm: () => void;
  title?: string;
  compact?: boolean;
}

export const ConfirmDeleteButton: React.FC<ConfirmDeleteButtonProps> = ({
  onConfirm,
  title = 'Excluir aposta',
  compact = false,
}) => {
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (!confirming) return;
    const timer = setTimeout(() => setConfirming(false), 4000);
    return () => clearTimeout(timer);
  }, [confirming]);

  if (confirming) {
    return (
      <div className="inline-flex items-center gap-1">
        <button
          type="button"
          onClick={() => {
            setConfirming(false);
            onConfirm();
          }}
          className="rounded-lg bg-rose-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-rose-500 transition-colors"
        >
          Excluir?
        </button>
        <button
          type="button"
          onClick={() => setConfirming(false)}
          title="Cancelar exclusão"
          className="rounded-lg p-1 text-slate-400 hover:bg-[#151921] hover:text-slate-200 transition-colors"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => setConfirming(true)}
      title={title}
      className={`rounded-lg text-slate-400 hover:text-rose-400 transition-colors ${
        compact
          ? 'border border-[#222834] bg-[#0B0E11] p-1.5'
          : 'p-1.5 hover:bg-[#151921]'
      }`}
    >
      <Trash2 className={compact ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
    </button>
  );
};
