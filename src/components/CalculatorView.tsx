import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calculator as CalculatorIcon,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Clock,
  Copy,
  ExternalLink,
  Gift,
  Globe,
  Home,
  ImagePlus,
  Layers,
  Link2,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Scale,
  Settings2,
  Share2,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
  Sparkles,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import {
  BetType,
  LegCurrency,
  RoundingStep,
  SubBookmakerEntry,
  SurebetLeg,
  SurebetRecord,
} from '../types/surebet';
import {
  formatBRL,
  formatDecimalBR,
  formatPercent,
  getTodayISO,
} from '../utils/format';
import {
  fetchFxRatesToBRL,
  type FxRatesToBRL,
  getCurrencyRateToBRL,
  getCurrencySymbol,
  loadCachedFxRatesToBRL,
} from '../utils/fxRates';
import {
  buildExternalSearchLinks,
  type OnlineEventVerification,
  verifyEventOnline,
} from '../utils/eventLookup';
import { recognizeSignalFromImage } from '../utils/imageSignalOcr';
import { parseDiscordSignal } from '../utils/signalParser';
import { evaluateLegs, recalculateLegs } from '../utils/surebetMath';
import { parseEventTeams, verifySurebetCoverage } from '../utils/surebetVerifier';
import { BasicCalculator } from './BasicCalculator';
import { DecimalInput } from './DecimalInput';

interface CalculatorViewProps {
  defaultRounding: RoundingStep;
  initialRecord?: SurebetRecord | null;
  initialDate?: string | null;
  onSaveRecord: (record: SurebetRecord) => void;
  onCancelEdit?: () => void;
  onOpenBasicCalc?: () => void;
  onOpenConverter?: () => void;
}

function createLeg(index: number, isLocked = false): SurebetLeg {
  return {
    id: `leg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${index}`,
    house: '',
    bookmaker: '',
    stake: 0,
    odd: 0,
    type: 'back',
    currency: 'BRL',
    commission: 0,
    cashback: 0,
    boost: 0,
    isLocked,
    isFreebet: false,
  };
}

const CALC_DRAFT_KEY = 'oddsync_calc_draft_v1';

interface CalcDraft {
  event: string;
  eventDate: string;
  eventTime?: string;
  rounding: RoundingStep;
  legs: SurebetLeg[];
}

function loadCalcDraft(): CalcDraft | null {
  try {
    const raw = localStorage.getItem(CALC_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CalcDraft>;
    if (!Array.isArray(parsed.legs) || parsed.legs.length < 1) return null;
    return {
      event: typeof parsed.event === 'string' ? parsed.event : '',
      eventDate: typeof parsed.eventDate === 'string' ? parsed.eventDate : getTodayISO(),
      eventTime: typeof parsed.eventTime === 'string' ? parsed.eventTime : '',
      rounding:
        parsed.rounding === 1 || parsed.rounding === 5 || parsed.rounding === 10
          ? parsed.rounding
          : 0,
      legs: parsed.legs,
    };
  } catch {
    return null;
  }
}

export const CalculatorView: React.FC<CalculatorViewProps> = ({
  defaultRounding,
  initialRecord,
  initialDate,
  onSaveRecord,
  onCancelEdit,
  onOpenBasicCalc,
  onOpenConverter,
}) => {
  const mode = 'arbitragem' as const;
  const savedDraft = useMemo(
    () => (!initialRecord && !initialDate ? loadCalcDraft() : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
  const [event, setEvent] = useState(
    initialRecord?.event ?? savedDraft?.event ?? ''
  );
  const [eventDate, setEventDate] = useState(
    initialRecord?.eventDate ?? initialDate ?? savedDraft?.eventDate ?? getTodayISO()
  );
  const [eventTime, setEventTime] = useState(
    initialRecord?.eventTime ?? savedDraft?.eventTime ?? ''
  );
  const manualTimeClearedRef = useRef(false);
  const lastAutoTimeRef = useRef<string>('');
  const [rounding, setRounding] = useState<RoundingStep>(
    savedDraft?.rounding ?? defaultRounding
  );
  const [showRoundingMenu, setShowRoundingMenu] = useState(false);

  const [legs, setLegs] = useState<SurebetLeg[]>(() => {
    if (initialRecord && initialRecord.legs.length >= 1) {
      return initialRecord.legs.map((l) => ({ ...l }));
    }
    if (savedDraft && savedDraft.legs.length >= 1) {
      return savedDraft.legs;
    }
    const first = createLeg(0, true);
    const second = createLeg(1, false);
    return recalculateLegs([first, second], 'arbitragem', defaultRounding, first.id, first.id);
  });

  // Modal/painel rápido para "Salvar como Finalizada" escolhendo qual perna venceu
  const [showSettleChoice, setShowSettleChoice] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [signalInput, setSignalInput] = useState('');
  const [copiedLegId, setCopiedLegId] = useState<string | null>(null);
  const [ocrStatus, setOcrStatus] = useState<string | null>(null);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [isDraggingImage, setIsDraggingImage] = useState(false);
  const [fxRates, setFxRates] = useState<FxRatesToBRL>(() => loadCachedFxRatesToBRL());
  const [onlineEvent, setOnlineEvent] = useState<OnlineEventVerification | null>(null);

  const imageInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void fetchFxRatesToBRL().then(setFxRates);
  }, []);

  useEffect(() => {
    if (!parseEventTeams(event)) {
      setOnlineEvent(null);
      return;
    }

    let active = true;
    setOnlineEvent((prev) =>
      prev?.status === 'confirmed' ? prev : { status: 'loading' }
    );

    const timer = setTimeout(() => {
      void verifyEventOnline(event, eventDate).then((res) => {
        if (!active) return;
        setOnlineEvent(res);
        if (
          res.status === 'confirmed' &&
          res.matchedEvent?.timeLabel &&
          /^\d{2}:\d{2}$/.test(res.matchedEvent.timeLabel) &&
          !manualTimeClearedRef.current
        ) {
          const foundTime = res.matchedEvent.timeLabel;
          setEventTime((prev) => {
            if (!prev || prev === lastAutoTimeRef.current) {
              lastAutoTimeRef.current = foundTime;
              return foundTime;
            }
            return prev;
          });
        }
      });
    }, 650);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [event, eventDate]);

  const handleRefreshOnlineEvent = () => {
    if (!parseEventTeams(event)) {
      triggerToast('Informe o evento como "Time A vs. Time B" para verificar.');
      return;
    }
    manualTimeClearedRef.current = false;
    setOnlineEvent({ status: 'loading' });
    void verifyEventOnline(event, eventDate, true).then((res) => {
      setOnlineEvent(res);
      if (
        res.status === 'confirmed' &&
        res.matchedEvent?.timeLabel &&
        /^\d{2}:\d{2}$/.test(res.matchedEvent.timeLabel)
      ) {
        const foundTime = res.matchedEvent.timeLabel;
        lastAutoTimeRef.current = foundTime;
        setEventTime(foundTime);
      }
    });
  };

  useEffect(() => {
    if (initialRecord || initialDate) return;
    try {
      const draft: CalcDraft = { event, eventDate, eventTime, rounding, legs };
      localStorage.setItem(CALC_DRAFT_KEY, JSON.stringify(draft));
    } catch {
      // ignore storage errors
    }
  }, [event, eventDate, rounding, legs, initialRecord, initialDate]);

  const evaluation = useMemo(
    () => evaluateLegs(legs, mode, undefined, fxRates),
    [legs, fxRates]
  );

  const verification = useMemo(
    () => verifySurebetCoverage(evaluation, fxRates, event, onlineEvent),
    [evaluation, fxRates, event, onlineEvent]
  );

  const externalLinks = useMemo(
    () =>
      buildExternalSearchLinks(
        event,
        onlineEvent?.status === 'confirmed' ? onlineEvent.matchedEvent?.eventUrl : undefined
      ),
    [event, onlineEvent]
  );

  const triggerToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 2600);
  };

  const applyRecalc = (
    nextLegs: SurebetLeg[],
    nextRounding: RoundingStep,
    anchorId?: string,
    rates: FxRatesToBRL = fxRates
  ) => {
    const recalculated = recalculateLegs(
      nextLegs,
      mode,
      nextRounding,
      undefined,
      anchorId,
      rates
    );
    setLegs(recalculated);
  };

  const handleRoundingChange = (step: RoundingStep) => {
    setRounding(step);
    setShowRoundingMenu(false);
    applyRecalc(legs, step);
  };

  const handleStakeChange = (legId: string, stake: number) => {
    const targetLeg = legs.find((l) => l.id === legId);
    const nextLegs = legs.map((l) => (l.id === legId ? { ...l, stake } : l));
    const hasOtherLocked = legs.some((l) => l.id !== legId && l.isLocked);

    // Se esta perna estiver travada OU nenhuma outra estiver travada, recalcula as demais.
    // Se outra perna estiver travada e o usuário editar esta livre, mantém edição manual (mostrando aviso de desequilíbrio).
    if (targetLeg?.isLocked || !hasOtherLocked) {
      applyRecalc(nextLegs, rounding, legId);
    } else {
      setLegs(nextLegs);
    }
  };

  const handleLegParamChange = (
    legId: string,
    patch: Partial<SurebetLeg>,
    shouldRecalc = true
  ) => {
    const nextLegs = legs.map((l) => (l.id === legId ? { ...l, ...patch } : l));
    if (shouldRecalc) {
      applyRecalc(nextLegs, rounding);
    } else {
      setLegs(nextLegs);
    }
  };

  const handleToggleLock = (legId: string) => {
    const currentlyLocked = legs.find((l) => l.id === legId)?.isLocked;
    const nextLegs = legs.map((l) =>
      l.id === legId
        ? { ...l, isLocked: !currentlyLocked }
        : { ...l, isLocked: false }
    );
    if (!currentlyLocked) {
      applyRecalc(nextLegs, rounding, legId);
    } else {
      setLegs(nextLegs);
    }
  };

  const handleAddLeg = () => {
    const newLeg: SurebetLeg = {
      id: `leg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      house: '',
      bookmaker: '',
      stake: 0,
      odd: 0,
      type: 'back',
      currency: 'BRL',
      commission: 0,
      cashback: 0,
      boost: 0,
      isLocked: false,
      isFreebet: false,
    };
    const nextLegs = [...legs, newLeg];
    applyRecalc(nextLegs, rounding);
  };

  const handleToggleSplitLeg = (legId: string) => {
    const nextLegs = legs.map((l) => {
      if (l.id !== legId) return l;
      if (l.subEntries && l.subEntries.length > 0) {
        return { ...l, subEntries: undefined };
      }
      const firstSub: SubBookmakerEntry = {
        id: `sub-${Date.now()}-1`,
        bookmaker: l.house || '',
        stake: l.stake > 0 ? l.stake : 0,
      };
      const secondSub: SubBookmakerEntry = {
        id: `sub-${Date.now()}-2`,
        bookmaker: '',
        stake: 0,
      };
      return { ...l, subEntries: [firstSub, secondSub] };
    });
    setLegs(nextLegs);
  };

  const handleSubEntryChange = (
    legId: string,
    subId: string,
    patch: Partial<SubBookmakerEntry>
  ) => {
    const targetLeg = legs.find((l) => l.id === legId);
    if (!targetLeg?.subEntries) return;

    const nextSubs = targetLeg.subEntries.map((s) =>
      s.id === subId ? { ...s, ...patch } : s
    );
    const totalStake = Math.round(nextSubs.reduce((acc, s) => acc + (s.stake || 0), 0) * 100) / 100;
    const combinedBookmakers = nextSubs
      .map((s) => s.bookmaker.trim())
      .filter(Boolean)
      .join(' + ');

    const nextLegs = legs.map((l) =>
      l.id === legId
        ? {
            ...l,
            subEntries: nextSubs,
            stake: totalStake,
            house: combinedBookmakers || l.house,
          }
        : l
    );

    const hasOtherLocked = legs.some((l) => l.id !== legId && l.isLocked);
    if (patch.stake !== undefined && (targetLeg.isLocked || !hasOtherLocked)) {
      applyRecalc(nextLegs, rounding, legId);
    } else {
      setLegs(nextLegs);
    }
  };

  const handleAddSubEntry = (legId: string) => {
    const nextLegs = legs.map((l) => {
      if (l.id !== legId) return l;
      const existing = l.subEntries ?? [];
      return {
        ...l,
        subEntries: [
          ...existing,
          {
            id: `sub-${Date.now()}-${existing.length + 1}`,
            bookmaker: '',
            stake: 0,
          },
        ],
      };
    });
    setLegs(nextLegs);
  };

  const handleRemoveSubEntry = (legId: string, subId: string) => {
    const targetLeg = legs.find((l) => l.id === legId);
    if (!targetLeg?.subEntries) return;

    const remaining = targetLeg.subEntries.filter((s) => s.id !== subId);
    if (remaining.length <= 1) {
      const only = remaining[0];
      const nextLegs = legs.map((l) =>
        l.id === legId
          ? {
              ...l,
              subEntries: undefined,
              house: only?.bookmaker ?? l.house,
              stake: only?.stake ?? l.stake,
            }
          : l
      );
      applyRecalc(nextLegs, rounding, legId);
      return;
    }

    const totalStake = Math.round(remaining.reduce((acc, s) => acc + (s.stake || 0), 0) * 100) / 100;
    const combinedBookmakers = remaining
      .map((s) => s.bookmaker.trim())
      .filter(Boolean)
      .join(' + ');

    const nextLegs = legs.map((l) =>
      l.id === legId
        ? {
            ...l,
            subEntries: remaining,
            stake: totalStake,
            house: combinedBookmakers || l.house,
          }
        : l
    );
    applyRecalc(nextLegs, rounding, legId);
  };

  const handleRemoveLeg = (legId: string) => {
    if (legs.length <= 2) return;
    const nextLegs = legs.filter((l) => l.id !== legId);
    applyRecalc(nextLegs, rounding);
  };

  const handleEqualizeNow = () => {
    applyRecalc(legs, rounding);
    triggerToast('Valores equalizados!');
  };

  const clearPreviewImage = () => {
    if (previewImageUrl) {
      URL.revokeObjectURL(previewImageUrl);
    }
    setPreviewImageUrl(null);
  };

  const resetCalculator = () => {
    const first = createLeg(0, true);
    const second = createLeg(1, false);
    setEvent('');
    setEventDate(initialDate ?? getTodayISO());
    setEventTime('');
    manualTimeClearedRef.current = false;
    lastAutoTimeRef.current = '';
    setLegs([first, second]);
    setShowSettleChoice(false);
    clearPreviewImage();
    if (!initialRecord && !initialDate) {
      try {
        localStorage.removeItem(CALC_DRAFT_KEY);
      } catch {
        // ignore
      }
    }
  };

  const handleCopySummary = async () => {
    const title = event.trim() || 'Surebet 100Calculator';
    const lines = evaluation.legs.map(
      (evLeg, i) =>
        `- ${evLeg.leg.bookmaker || `Perna ${i + 1}`}: R$ ${formatDecimalBR(evLeg.leg.stake, 2)} @ ${formatDecimalBR(evLeg.leg.odd, 2)} (${evLeg.leg.type}) -> ${formatBRL(evLeg.profitIfWin, true)}`
    );
    const text = [
      title,
      ...lines,
      `Valor Investido: ${formatBRL(evaluation.totalInvested)}`,
      `ROI: ${formatPercent(evaluation.roiPercent)}`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      triggerToast('Resumo copiado!');
    } catch {
      triggerToast('Não foi possível copiar automaticamente.');
    }
  };

  const handleClear = () => {
    resetCalculator();
  };

  const handleImportSignal = (raw: string) => {
    const parsed = parseDiscordSignal(raw);
    if (!parsed) {
      triggerToast('Nenhum link de sinal válido encontrado.');
      return;
    }
    if (parsed.eventSuggestion && !event.trim()) {
      setEvent(parsed.eventSuggestion);
    }
    const nextLegs =
      rounding > 0
        ? recalculateLegs(parsed.legs, mode, rounding, undefined, undefined, fxRates)
        : parsed.legs;
    setLegs(nextLegs);
    setSignalInput('');
    triggerToast(`Sinal importado: ${parsed.sourceLabel ?? 'pronto!'}`);
  };

  const handleProcessImageFile = async (file: Blob) => {
    clearPreviewImage();
    const objUrl = URL.createObjectURL(file);
    setPreviewImageUrl(objUrl);
    setOcrStatus('Preparando imagem...');

    try {
      const result = await recognizeSignalFromImage(file, (msg) =>
        setOcrStatus(msg)
      );
      if (result.eventSuggestion && !event.trim()) {
        setEvent(result.eventSuggestion);
      }
      if (result.legs.length >= 2) {
        const nextLegs =
          rounding > 0
            ? recalculateLegs(result.legs, mode, rounding, undefined, undefined, fxRates)
            : result.legs;
        setLegs(nextLegs);
        triggerToast(`Foto lida: ${result.legs.length} pernas importadas!`);
      } else {
        const fallbackUrl = parseDiscordSignal(result.rawText);
        if (fallbackUrl) {
          if (fallbackUrl.eventSuggestion && !event.trim()) {
            setEvent(fallbackUrl.eventSuggestion);
          }
          setLegs(fallbackUrl.legs);
          triggerToast(`Foto lida: ${fallbackUrl.sourceLabel ?? 'pronto!'}`);
        } else {
          triggerToast(
            'Não consegui ler todas as odds da foto. Veja a imagem abaixo para preencher.'
          );
        }
      }
    } catch {
      triggerToast('Erro ao processar a foto. Confira a imagem abaixo.');
    } finally {
      setOcrStatus(null);
    }
  };

  const handleSetupSuperOdd3 = () => {
    if (legs.length === 2) {
      const third = createLeg(2, false);
      const next = [...legs, third];
      setLegs(next);
      triggerToast('Modo Super-Odd (3 vias) pronto!');
      return;
    }
    const l1 = createLeg(0, true);
    const l2 = createLeg(1, false);
    const l3 = createLeg(2, false);
    setLegs([l1, l2, l3]);
    triggerToast('Modo Super-Odd (3 vias) pronto!');
  };

  const handleCopyStake = async (legId: string, stake: number) => {
    if (stake <= 0) return;
    const text = stake.toFixed(2);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedLegId(legId);
      setTimeout(() => setCopiedLegId((cur) => (cur === legId ? null : cur)), 1400);
      triggerToast(`Valor ${text} copiado!`);
    } catch {
      triggerToast('Não foi possível copiar automaticamente.');
    }
  };

  const buildRecord = (
    status: 'open' | 'settled',
    winningLegId?: string
  ): SurebetRecord => {
    const estProfit = evaluation.avgProfit;
    const validLegs = legs.filter(
      (l) => l.odd > 1 && (l.stake > 0 || l.isFreebet)
    );

    let realizedProfit: number | undefined;
    if (status === 'settled') {
      if (winningLegId === 'lost') {
        realizedProfit = -evaluation.totalInvested;
      } else {
        const winner = evaluation.legs.find((e) => e.leg.id === winningLegId);
        realizedProfit = winner ? winner.profitIfWin : estProfit;
      }
    }

    return {
      id: initialRecord?.id ?? `sb-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      event: event.trim() || 'Evento sem título',
      eventDate: eventDate || getTodayISO(),
      eventTime: eventTime.trim() || undefined,
      reminderDismissed:
        initialRecord && initialRecord.eventTime === (eventTime.trim() || undefined)
          ? initialRecord.reminderDismissed
          : false,
      mode,
      legs: validLegs.map((l) => ({
        ...l,
        house: l.house?.trim() || undefined,
        bookmaker: l.bookmaker.trim() || l.house?.trim() || 'Mercado',
      })),
      totalInvested: Math.round(evaluation.totalInvested * 100) / 100,
      estimatedProfit: Math.round(estProfit * 100) / 100,
      roiPercent: Math.round(evaluation.roiPercent * 100) / 100,
      status,
      winningLegId: status === 'settled' ? winningLegId : undefined,
      realizedProfit:
        realizedProfit !== undefined ? Math.round(realizedProfit * 100) / 100 : undefined,
      createdAt: initialRecord?.createdAt ?? new Date().toISOString(),
      settledAt: status === 'settled' ? new Date().toISOString() : undefined,
    };
  };

  const handleSaveOpen = () => {
    if (!evaluation.isValid) {
      triggerToast('Preencha odds (> 1,00) e valores válidos antes de registrar.');
      return;
    }
    const rec = buildRecord('open');
    onSaveRecord(rec);
    triggerToast(
      initialRecord ? 'Aposta atualizada!' : 'Surebet registrada como Em aberto!'
    );
    if (!initialRecord) {
      resetCalculator();
    }
  };

  const handleSaveSettled = (winningLegId: string) => {
    if (!evaluation.isValid) return;
    const rec = buildRecord('settled', winningLegId);
    onSaveRecord(rec);
    triggerToast('Surebet registrada como Finalizada!');
    if (!initialRecord) {
      resetCalculator();
    }
  };

  const headerProfitColor =
    evaluation.roiPercent > 0.005
      ? 'text-emerald-400'
      : evaluation.roiPercent < -0.005
        ? 'text-rose-400'
        : 'text-amber-400';

  return (
    <div className="space-y-4">
      {toastMsg && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-[#151921] px-4 py-3 text-sm font-medium text-emerald-300 shadow-2xl">
          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          {toastMsg}
        </div>
      )}

      {initialRecord && onCancelEdit && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onCancelEdit}
            className="rounded-lg border border-[#222834] bg-[#151921] px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-[#1c222d]"
          >
            Cancelar edição
          </button>
        </div>
      )}

      {/* Barra rápida: Importar Link / Foto / Sinal do Discord */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDraggingImage(true);
        }}
        onDragLeave={() => setIsDraggingImage(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDraggingImage(false);
          const droppedFile = Array.from(e.dataTransfer.files).find((f) =>
            f.type.startsWith('image/')
          );
          if (droppedFile) {
            void handleProcessImageFile(droppedFile);
          }
        }}
        className={`rounded-2xl border bg-[#151921] px-4 py-2.5 transition-colors ${
          isDraggingImage
            ? 'border-amber-400 bg-amber-500/10'
            : 'border-[#222834]'
        }`}
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2 text-xs font-medium text-amber-300 shrink-0">
            <ClipboardPaste className="h-4 w-4" />
            <span>Importar sinal (Discord):</span>
          </div>

          <div className="flex flex-1 flex-wrap items-center gap-2 sm:flex-nowrap">
            <input
              type="text"
              value={signalInput}
              onChange={(e) => setSignalInput(e.target.value)}
              onPaste={(e) => {
                // Suporta colar print direto com Ctrl+V!
                const items = Array.from(e.clipboardData.items);
                const imageItem = items.find((it) => it.type.startsWith('image/'));
                if (imageItem) {
                  const blob = imageItem.getAsFile();
                  if (blob) {
                    e.preventDefault();
                    void handleProcessImageFile(blob);
                    return;
                  }
                }
                const pasted = e.clipboardData.getData('text');
                if (pasted && /odd-0=|prongs=/i.test(pasted)) {
                  e.preventDefault();
                  handleImportSignal(pasted);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleImportSignal(signalInput);
              }}
              placeholder="Cole o link da calculadora, a mensagem ou dê Ctrl+V na foto do sinal"
              className="w-full rounded-full border border-[#2A303B] bg-[#0B0E11] px-3.5 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:border-amber-500/60 focus:outline-none"
            />

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => handleImportSignal(signalInput)}
                disabled={!signalInput.trim()}
                className="rounded-full border border-amber-500/40 bg-amber-500/15 px-3.5 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/25 disabled:opacity-40 transition-colors"
              >
                Importar
              </button>

              <button
                type="button"
                onClick={() => imageInputRef.current?.click()}
                disabled={Boolean(ocrStatus)}
                title="Anexar print/foto da calculadora do sinal"
                className="inline-flex items-center gap-1.5 rounded-full border border-[#2A303B] bg-[#0B0E11] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-amber-500/50 hover:text-amber-300 disabled:opacity-60 transition-colors"
              >
                {ocrStatus ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
                ) : (
                  <ImagePlus className="h-3.5 w-3.5 text-amber-400" />
                )}
                <span>{ocrStatus ?? 'Anexar foto'}</span>
              </button>

              <input
                ref={imageInputRef}
                type="file"
                accept="image/*"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    void handleProcessImageFile(file);
                  }
                  e.target.value = '';
                }}
                className="hidden"
              />
            </div>
          </div>
        </div>

        {/* Miniatura da foto anexada para conferência rápida */}
        {previewImageUrl && (
          <div className="mt-2.5 flex items-start justify-between gap-3 rounded-xl border border-[#222834] bg-[#0B0E11] p-2.5">
            <div className="flex items-center gap-3 overflow-hidden">
              <img
                src={previewImageUrl}
                alt="Sinal anexado"
                className="max-h-28 w-auto rounded-lg border border-[#222834] object-contain"
              />
              <div className="text-xs text-slate-400">
                <p className="font-medium text-slate-200">
                  {ocrStatus ? ocrStatus : 'Foto anexada para conferência'}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Você pode conferir os valores ao lado ou ajustar sua stake na Linha 1.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={clearPreviewImage}
              title="Fechar prévia da foto"
              className="rounded-lg p-1 text-slate-500 hover:bg-[#151921] hover:text-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      {/* Card Principal da Calculadora */}
      <div className="rounded-2xl border border-[#222834] bg-[#151921] p-4 sm:p-6 shadow-xl">
        {/* Cabeçalho unificado estilo BetTracker */}
        <div className="flex flex-col gap-2.5 rounded-2xl border border-[#2A303B] bg-[#0B0E11] px-4 py-2 lg:flex-row lg:items-center lg:justify-between lg:rounded-full">
          <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
            <input
              type="text"
              value={event}
              onChange={(e) => setEvent(e.target.value)}
              placeholder="Jogo / Evento (ex: Real Ávila CF vs. Real Madrid)"
              className="w-full bg-transparent py-1 text-sm font-medium text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />
            <div className="relative flex items-center shrink-0">
              <Calendar className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="date"
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                aria-label="Data do evento"
                className="w-full sm:w-auto rounded-full border border-[#222834] bg-[#12151A] py-1 pl-8 pr-2.5 text-xs text-slate-300 focus:border-amber-500/60 focus:outline-none"
              />
            </div>
            <div
              className="relative flex items-center shrink-0"
              title="Horário de início do jogo (gera lembrete automático 30 min antes)"
            >
              <Clock className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-amber-400/80" />
              <input
                type="time"
                value={eventTime}
                onChange={(e) => {
                  const val = e.target.value;
                  manualTimeClearedRef.current = val === '';
                  setEventTime(val);
                }}
                aria-label="Horário do evento"
                className="rounded-full border border-[#222834] bg-[#12151A] py-1 pl-7 pr-2 text-xs text-slate-300 focus:border-amber-500/60 focus:outline-none"
              />
            </div>
          </div>

          {/* Total Investido + ROI + Ações */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[#222834] pt-2 lg:border-t-0 lg:border-l lg:pl-3 lg:pt-0">
            <div className="flex items-center gap-2 text-sm font-semibold tabular-nums">
              {legs.some((l) => l.currency && l.currency !== 'BRL') && (
                <button
                  type="button"
                  onClick={() => void fetchFxRatesToBRL().then(setFxRates)}
                  title="Atualizar cotação USD/EUR para BRL"
                  className="hidden sm:inline-flex items-center gap-1 rounded-full border border-[#222834] bg-[#12151A] px-2 py-0.5 text-[11px] font-normal text-slate-400 hover:text-amber-300"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>US$ 1 = R$ {formatDecimalBR(fxRates.USD, 4)}</span>
                </button>
              )}
              <span className="text-amber-300">
                {formatBRL(evaluation.totalInvested)}
              </span>
              <span className="text-slate-600">|</span>
              <span className={headerProfitColor}>
                {formatPercent(evaluation.roiPercent)}
              </span>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleEqualizeNow}
                title="Equalizar stakes automaticamente"
                className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium text-slate-400 hover:bg-[#151921] hover:text-amber-300 transition-colors"
              >
                <Scale className="h-3.5 w-3.5" />
                <span className="hidden xl:inline">Equalizar</span>
              </button>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowRoundingMenu((v) => !v)}
                  title="Arredondamento das stakes"
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium transition-colors ${
                    rounding > 0
                      ? 'bg-amber-500/15 text-amber-300'
                      : 'text-slate-400 hover:bg-[#151921] hover:text-slate-100'
                  }`}
                >
                  <Settings2 className="h-3.5 w-3.5" />
                  <span>{rounding === 0 ? 'Exato' : `R$ ${rounding}`}</span>
                </button>

                {showRoundingMenu && (
                  <div className="absolute right-0 z-30 mt-2 w-44 rounded-xl border border-[#222834] bg-[#12151A] p-1.5 shadow-2xl">
                    <p className="px-2.5 py-1 text-[11px] font-medium uppercase tracking-wider text-slate-500">
                      Arredondar stake
                    </p>
                    {([0, 1, 5, 10] as RoundingStep[]).map((step) => (
                      <button
                        key={step}
                        type="button"
                        onClick={() => handleRoundingChange(step)}
                        className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs ${
                          rounding === step
                            ? 'bg-amber-500/15 text-amber-300 font-medium'
                            : 'text-slate-300 hover:bg-[#1c222d]'
                        }`}
                      >
                        <span>{step === 0 ? 'Exato (centavos)' : `Múltiplo de R$ ${step}`}</span>
                        {rounding === step && <Check className="h-3.5 w-3.5" />}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={handleSaveOpen}
                title="Registrar Surebet"
                className="rounded-full p-1.5 text-slate-400 hover:bg-[#151921] hover:text-emerald-400 transition-colors"
              >
                <Save className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={handleClear}
                title="Limpar todos os valores da calculadora"
                className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/40 bg-rose-500/15 px-3 py-1 text-xs font-semibold text-rose-300 hover:bg-rose-500/25 transition-colors"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Limpar</span>
              </button>
            </div>
          </div>
        </div>

        {/* Sugestões rápidas de Casas de Aposta */}
        <datalist id="oddsync-houses">
          <option value="Bet365" />
          <option value="Betano" />
          <option value="Superbet" />
          <option value="SX.bet" />
          <option value="Chutesorte" />
          <option value="99PLAY" />
          <option value="Superscore" />
          <option value="VelvetSpin" />
          <option value="Betarobet" />
          <option value="Jogada7" />
          <option value="AmazoniaSports" />
          <option value="Betfair" />
          <option value="Pinnacle" />
          <option value="KTO" />
        </datalist>

        {/* Cabeçalho das colunas (Desktop - encaixe estilo BetTracker + Casa separada) */}
        <div className="mt-5 hidden gap-2 px-1 text-xs font-medium text-slate-400 lg:grid lg:grid-cols-[135px_minmax(160px,1.8fr)_140px_82px_68px_118px_74px_minmax(115px,1fr)]">
          <div>Casa</div>
          <div>Mercado</div>
          <div className="text-center">Valor / Moeda</div>
          <div className="text-center">ODD</div>
          <div />
          <div className="text-center">Comissão</div>
          <div className="text-center">Aumento</div>
          <div className="text-right pr-2">Resultado</div>
        </div>

        {/* Linhas das Pernas */}
        <div className="mt-2.5">
          {evaluation.legs.map((evLeg, idx) => {
            const { leg, effectiveOdd, liability, profitIfWin } = evLeg;
            const isProfitPositive = profitIfWin >= -0.005;
            const legCurr = leg.currency ?? 'BRL';
            const currRate = getCurrencyRateToBRL(legCurr, fxRates);
            const hasSubEntries = Boolean(leg.subEntries && leg.subEntries.length > 0);

            return (
              <div key={leg.id}>
                <div className="grid grid-cols-1 gap-2 lg:grid-cols-[135px_minmax(160px,1.8fr)_140px_82px_68px_118px_74px_minmax(115px,1fr)] lg:items-start">
                  {/* Casa de Aposta */}
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-500 lg:hidden">
                      Casa de Aposta #{idx + 1}
                    </label>
                    <input
                      type="text"
                      list="oddsync-houses"
                      value={leg.house ?? ''}
                      onChange={(e) =>
                        handleLegParamChange(leg.id, { house: e.target.value }, false)
                      }
                      placeholder={idx === 0 ? 'Ex: 99PLAY' : 'Ex: SX.bet'}
                      className="w-full rounded-full border border-[#2A303B] bg-[#0B0E11] px-3 py-2 text-sm text-amber-200 placeholder:text-slate-600 focus:border-amber-500/60 focus:outline-none"
                    />
                  </div>

                  {/* Mercado / Seleção */}
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-500 lg:hidden">
                      Mercado #{idx + 1}
                    </label>
                    <div className="relative flex items-center">
                      <input
                        type="text"
                        value={leg.bookmaker}
                        onChange={(e) =>
                          handleLegParamChange(leg.id, { bookmaker: e.target.value }, false)
                        }
                        placeholder={
                          idx === 0
                            ? 'Ex: Mais de 2,5 gols'
                            : 'Ex: Menos de 2,5 gols'
                        }
                        className="w-full rounded-full border border-[#2A303B] bg-[#0B0E11] py-2 pl-3.5 pr-8 text-sm text-slate-100 placeholder:text-slate-600 focus:border-amber-500/60 focus:outline-none"
                      />
                      <Link2 className="pointer-events-none absolute right-3 h-3.5 w-3.5 text-slate-500" />
                    </div>
                  </div>

                  {/* Valor (Stake) + Seletor de Moeda */}
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-500 lg:hidden">
                      Valor / Moeda
                    </label>
                    <div
                      className={`relative flex items-center rounded-full border bg-[#0B0E11] focus-within:border-amber-500/60 ${
                        evaluation.hasImbalance && !leg.isLocked
                          ? 'border-amber-500/70'
                          : 'border-[#2A303B]'
                      }`}
                    >
                      <DecimalInput
                        value={leg.stake}
                        onChange={(val) => handleStakeChange(leg.id, val)}
                        decimals={2}
                        ariaLabel={`Valor da perna ${idx + 1}`}
                        className="w-full bg-transparent py-2 pl-3 pr-1 text-center text-sm font-medium tabular-nums text-slate-100 focus:outline-none"
                      />
                      {evaluation.hasImbalance && !leg.isLocked && (
                        <span
                          title="Lucros diferentes entre as pernas (ajuste manual ou arredondamento)"
                          className="mr-1 text-amber-400 shrink-0"
                        >
                          <AlertTriangle className="h-3.5 w-3.5" />
                        </span>
                      )}
                      <select
                        value={legCurr}
                        onChange={(e) =>
                          handleLegParamChange(leg.id, {
                            currency: e.target.value as LegCurrency,
                          })
                        }
                        aria-label={`Moeda da perna ${idx + 1}`}
                        className="mr-2 rounded-full bg-[#151921] px-1.5 py-0.5 text-[11px] font-semibold text-amber-300 focus:outline-none cursor-pointer"
                      >
                        <option value="BRL">BRL</option>
                        <option value="USDT">USDT</option>
                        <option value="USD">USD</option>
                        <option value="EUR">EUR</option>
                      </select>
                    </div>
                    {legCurr !== 'BRL' && leg.stake > 0 && (
                      <p className="mt-1 text-center text-[10px] text-slate-400 tabular-nums">
                        ≈ {formatBRL(leg.stake * currRate)}
                      </p>
                    )}
                    {leg.type === 'lay' && (
                      <p className="mt-1 text-center text-[10px] text-amber-400/90 tabular-nums">
                        Resp.: {getCurrencySymbol(legCurr)} {formatDecimalBR(liability, 2)}
                      </p>
                    )}
                    {leg.isFreebet && (
                      <p className="mt-1 text-center text-[10px] text-emerald-400/90">
                        Freebet SNR
                      </p>
                    )}
                  </div>

                  {/* ODD */}
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-500 lg:hidden">
                      ODD
                    </label>
                    <DecimalInput
                      value={leg.odd}
                      onChange={(val) => handleLegParamChange(leg.id, { odd: val })}
                      decimals={3}
                      placeholder="0,000"
                      ariaLabel={`Odd da perna ${idx + 1}`}
                      className="w-full rounded-full border border-[#2A303B] bg-[#0B0E11] px-2.5 py-2 text-center text-sm font-medium tabular-nums text-slate-100 focus:border-amber-500/60 focus:outline-none"
                    />
                    <p className="mt-1 text-center text-[11px] text-slate-500 tabular-nums">
                      {leg.odd > 1 ? formatDecimalBR(effectiveOdd, 3) : '—'}
                    </p>
                  </div>

                  {/* Tipo Back / Lay */}
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-500 lg:hidden">
                      Tipo
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        const nextType: BetType = leg.type === 'back' ? 'lay' : 'back';
                        handleLegParamChange(leg.id, {
                          type: nextType,
                          isFreebet: nextType === 'lay' ? false : leg.isFreebet,
                        });
                      }}
                      className={`w-full rounded-full border px-2 py-2 text-sm font-medium transition-colors ${
                        leg.type === 'back'
                          ? 'border-[#2A303B] bg-[#0B0E11] text-slate-200 hover:border-sky-500/50'
                          : 'border-rose-500/40 bg-rose-500/10 text-rose-300 hover:border-rose-400'
                      }`}
                    >
                      {leg.type === 'back' ? 'Back' : 'Lay'}
                    </button>
                  </div>

                  {/* Comissão (com popup preset SX.bet / Betfair / Betbra) e Aumento */}
                  <div className="grid grid-cols-2 gap-2 lg:contents">
                    <div>
                      <label className="mb-1 block text-[11px] text-slate-500 lg:hidden">
                        Comissão %
                      </label>
                      <div className="relative flex items-center rounded-full border border-[#2A303B] bg-[#0B0E11] focus-within:border-amber-500/60">
                        <DecimalInput
                          value={leg.commission}
                          onChange={(val) =>
                            handleLegParamChange(leg.id, { commission: val })
                          }
                          decimals={1}
                          placeholder="0"
                          ariaLabel={`Comissão da perna ${idx + 1}`}
                          className="w-full bg-transparent py-2 pl-2.5 pr-0.5 text-center text-sm tabular-nums text-slate-200 focus:outline-none"
                        />
                        <span className="text-xs text-slate-500 mr-1">%</span>
                        <select
                          value={
                            leg.commission === 1
                              ? '1'
                              : leg.commission === 0
                                ? '0'
                                : ''
                          }
                          onChange={(e) => {
                            const valStr = e.target.value;
                            if (valStr === '') return;
                            const comm = Number(valStr);
                            handleLegParamChange(leg.id, {
                              commission: comm,
                              ...(comm === 1 ? { currency: 'USDT' as LegCurrency } : {}),
                            });
                          }}
                          title="Selecionar comissão da SX.bet (1% e altera moeda para USDT)"
                          aria-label={`Preset de comissão da perna ${idx + 1}`}
                          className="mr-1.5 max-w-[52px] rounded-full bg-[#151921] px-1.5 py-0.5 text-[10px] font-semibold text-amber-300 focus:outline-none cursor-pointer"
                        >
                          <option value="0">0%</option>
                          <option value="1">SX (1%)</option>
                          {leg.commission !== 0 && leg.commission !== 1 && (
                            <option value="">{formatDecimalBR(leg.commission, 1)}%</option>
                          )}
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-[11px] text-slate-500 lg:hidden">
                        Aumento %
                      </label>
                      <div className="relative">
                        <DecimalInput
                          value={leg.boost}
                          onChange={(val) => handleLegParamChange(leg.id, { boost: val })}
                          decimals={1}
                          placeholder=""
                          disabled={leg.type === 'lay'}
                          ariaLabel={`Aumento da perna ${idx + 1}`}
                          className="w-full rounded-full border border-[#2A303B] bg-[#0B0E11] py-2 pl-2.5 pr-6 text-center text-sm tabular-nums text-slate-200 disabled:opacity-40 focus:border-amber-500/60 focus:outline-none"
                        />
                        <span className="pointer-events-none absolute right-2.5 top-2 text-xs text-slate-500">
                          %
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Resultado líquido da perna (pill à direita) */}
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-500 lg:hidden">
                      Resultado
                    </label>
                    <div className="flex items-center justify-end rounded-full border border-[#2A303B] bg-[#0B0E11] px-4 py-2 tabular-nums">
                      <span
                        className={`text-sm font-semibold ${
                          Math.abs(profitIfWin) < 0.05
                            ? 'text-emerald-400'
                            : isProfitPositive
                              ? 'text-emerald-400'
                              : 'text-rose-400'
                        }`}
                      >
                        {formatDecimalBR(profitIfWin, 2)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Ícones rápidos abaixo da linha */}
                <div className="mt-2 flex flex-wrap items-center gap-2 pl-1">
                  <button
                    type="button"
                    onClick={() => handleToggleLock(leg.id)}
                    title="Fixar valor desta perna e recalcular as outras"
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs transition-colors ${
                      leg.isLocked
                        ? 'text-amber-400'
                        : 'text-slate-500 hover:text-slate-300'
                    }`}
                  >
                    {leg.isLocked ? (
                      <Lock className="h-3.5 w-3.5" />
                    ) : (
                      <Unlock className="h-3.5 w-3.5" />
                    )}
                    <span className="text-[11px]">{leg.isLocked ? 'Fixado' : 'Fixar'}</span>
                  </button>

                  {leg.type === 'back' && (
                    <button
                      type="button"
                      onClick={() =>
                        handleLegParamChange(leg.id, {
                          isFreebet: !leg.isFreebet,
                          cashback: !leg.isFreebet ? 0 : leg.cashback,
                        })
                      }
                      title="Alternar aposta grátis (Freebet SNR)"
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs transition-colors ${
                        leg.isFreebet
                          ? 'text-emerald-400'
                          : 'text-slate-500 hover:text-slate-300'
                      }`}
                    >
                      <Gift className="h-3.5 w-3.5" />
                      <span className="text-[11px]">Freebet</span>
                    </button>
                  )}

                  {leg.stake > 0 && (
                    <button
                      type="button"
                      onClick={() => handleCopyStake(leg.id, leg.stake)}
                      title="Copiar valor para colar na casa de aposta"
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs transition-colors ${
                        copiedLegId === leg.id
                          ? 'text-emerald-400'
                          : 'text-slate-500 hover:text-amber-300'
                      }`}
                    >
                      {copiedLegId === leg.id ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      <span className="text-[11px]">
                        {copiedLegId === leg.id
                          ? 'Copiado!'
                          : `Copiar ${leg.stake.toFixed(2)} ${legCurr !== 'BRL' ? legCurr : ''}`}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleToggleSplitLeg(leg.id)}
                    title="Dividir esta mesma odd em 2+ casas (ex: limite R$ 30 + R$ 30)"
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs transition-colors ${
                      hasSubEntries
                        ? 'text-sky-400'
                        : 'text-slate-500 hover:text-sky-300'
                    }`}
                  >
                    <Layers className="h-3.5 w-3.5" />
                    <span className="text-[11px]">
                      {hasSubEntries ? 'Agrupar casas' : '+ Casa (30+30)'}
                    </span>
                  </button>

                  {legs.length > 2 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveLeg(leg.id)}
                      title="Remover perna"
                      className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs text-slate-500 hover:text-rose-400 transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span className="text-[11px]">Remover</span>
                    </button>
                  )}
                </div>

                {/* Sub-casas na mesma perna (ex: limite R$ 30 + R$ 30) */}
                {hasSubEntries && leg.subEntries && (
                  <div className="mt-2.5 ml-2 sm:ml-4 space-y-2 rounded-xl border border-sky-500/25 bg-[#0B0E11]/80 p-3">
                    <div className="flex items-center justify-between text-[11px] text-sky-300/90">
                      <span>Casas somadas nesta mesma perna (mesma odd {formatDecimalBR(leg.odd, 2)}):</span>
                      <button
                        type="button"
                        onClick={() => handleAddSubEntry(leg.id)}
                        className="inline-flex items-center gap-1 rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[11px] font-medium text-sky-300 hover:bg-sky-500/20"
                      >
                        <Plus className="h-3 w-3" />
                        Outra casa
                      </button>
                    </div>
                    <div className="space-y-1.5">
                      {leg.subEntries.map((sub, sIdx) => (
                        <div key={sub.id} className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={sub.bookmaker}
                            onChange={(e) =>
                              handleSubEntryChange(leg.id, sub.id, {
                                bookmaker: e.target.value,
                              })
                            }
                            placeholder={`Casa ${sIdx + 1} (ex: VelvetSpin)`}
                            className="flex-1 min-w-[140px] rounded-full border border-[#2A303B] bg-[#12151A] px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-600 focus:border-sky-500/50 focus:outline-none"
                          />
                          <div className="w-28">
                            <DecimalInput
                              value={sub.stake}
                              onChange={(val) =>
                                handleSubEntryChange(leg.id, sub.id, { stake: val })
                              }
                              decimals={2}
                              ariaLabel={`Limite da casa ${sIdx + 1}`}
                              className="w-full rounded-full border border-[#2A303B] bg-[#12151A] px-3 py-1.5 text-center text-xs font-medium tabular-nums text-slate-100 focus:border-sky-500/50 focus:outline-none"
                            />
                          </div>
                          {sub.stake > 0 && (
                            <button
                              type="button"
                              onClick={() => handleCopyStake(sub.id, sub.stake)}
                              className="rounded-full border border-[#2A303B] bg-[#12151A] px-2 py-1 text-[11px] text-slate-400 hover:text-amber-300"
                            >
                              {copiedLegId === sub.id ? 'Copiado!' : `Copiar ${sub.stake.toFixed(2)}`}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRemoveSubEntry(leg.id, sub.id)}
                            title="Remover sub-casa"
                            className="rounded-full p-1 text-slate-500 hover:text-rose-400"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Linha dourada separadora entre as pernas */}
                <div className="my-3.5 h-px w-full bg-gradient-to-r from-amber-500/10 via-amber-500/55 to-amber-500/10" />
              </div>
            );
          })}
        </div>

        {/* Botão adicionar perna (+) e atalho Super-Odd 3 vias */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={handleAddLeg}
            title="Adicionar perna (3+ vias)"
            className="inline-flex items-center gap-1.5 rounded-full border border-[#2A303B] bg-[#0B0E11] px-3 py-1.5 text-xs font-medium text-slate-400 hover:border-amber-500/50 hover:text-amber-300 transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Adicionar perna</span>
          </button>

          <button
            type="button"
            onClick={handleSetupSuperOdd3}
            title="Preparar 3 pernas com a primeira fixada para Super-Odd"
            className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-300 hover:bg-amber-500/20 transition-colors"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Super-Odd (3 vias)</span>
          </button>
        </div>
      </div>

      {/* Linha inferior: Resumo (esquerda) + Conversor Rápido (direita) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Card de Resumo (formato BetTracker) */}
        <div className="lg:col-span-8 rounded-2xl border border-[#222834] bg-[#151921] p-5 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <CalculatorIcon className="h-5 w-5 text-amber-400" />
            <h3 className="text-base font-semibold text-amber-400">Resumo</h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopySummary}
              title="Copiar resumo"
              className="rounded-full border border-[#222834] bg-[#0B0E11] p-2 text-slate-400 hover:border-amber-500/40 hover:text-amber-300 transition-colors"
            >
              <Share2 className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setShowSettleChoice((v) => !v)}
              disabled={!evaluation.isValid}
              className="rounded-full border border-[#222834] bg-[#0B0E11] px-3.5 py-1.5 text-xs font-medium text-slate-300 hover:border-emerald-500/40 hover:text-emerald-300 disabled:opacity-40 transition-colors"
            >
              Salvar como Finalizada
            </button>

            <button
              type="button"
              onClick={handleSaveOpen}
              disabled={!evaluation.isValid}
              className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/50 bg-amber-500 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-40 transition-colors"
            >
              <Save className="h-3.5 w-3.5" />
              {initialRecord ? 'Atualizar Surebet' : 'Registrar Surebet'}
            </button>
          </div>
        </div>

        {/* Escolha rápida da perna vencedora ao salvar já finalizada */}
        {showSettleChoice && (
          <div className="mt-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3">
            <p className="mb-2 text-xs font-medium text-emerald-300">
              Qual perna venceu neste evento? Clique para finalizar e lançar no calendário:
            </p>
            <div className="flex flex-wrap gap-2">
              {evaluation.legs
                .filter((e) => e.leg.odd > 1 && (e.leg.stake > 0 || e.leg.isFreebet))
                .map((evLeg, i) => (
                  <button
                    key={evLeg.leg.id}
                    type="button"
                    onClick={() => handleSaveSettled(evLeg.leg.id)}
                    className="inline-flex items-center gap-2 rounded-lg border border-[#222834] bg-[#0B0E11] px-3 py-1.5 text-xs text-slate-200 hover:border-emerald-500/60 hover:text-emerald-300"
                  >
                    <span>
                      {evLeg.leg.house ? `${evLeg.leg.house} — ` : ''}
                      {evLeg.leg.bookmaker || `Perna ${i + 1}`}
                    </span>
                    <span
                      className={`font-semibold tabular-nums ${
                        evLeg.profitIfWin >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      ({formatBRL(evLeg.profitIfWin, true)})
                    </span>
                  </button>
                ))}
              {evaluation.legs.filter(
                (e) => e.leg.odd > 1 && (e.leg.stake > 0 || e.leg.isFreebet)
              ).length === 1 && (
                <button
                  type="button"
                  onClick={() => handleSaveSettled('lost')}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#222834] bg-[#0B0E11] px-3 py-1.5 text-xs text-slate-200 hover:border-rose-500/60 hover:text-rose-300"
                >
                  <span>Red / Perdeu</span>
                  <span className="font-semibold tabular-nums text-rose-400">
                    ({formatBRL(-evaluation.totalInvested)})
                  </span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Tabela Resumida */}
        <div className="mt-5 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-slate-400">
                <th className="pb-3 text-left font-medium">Casa de Aposta</th>
                <th className="pb-3 text-center font-medium">Valor</th>
                <th className="pb-3 text-center font-medium">ODD</th>
                <th className="pb-3 text-center font-medium">Tipo</th>
                <th className="pb-3 text-right font-medium">Resultado</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {evaluation.legs
                .filter(
                  (e) =>
                    e.leg.odd > 1 ||
                    e.leg.stake > 0 ||
                    e.leg.bookmaker.trim() !== '' ||
                    e.leg.isFreebet
                )
                .map((evLeg, i) => (
                <tr key={evLeg.leg.id} className="text-slate-200">
                  <td className="py-2 pr-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#2A3140] bg-[#0B0E11] text-slate-400">
                        <Home className="h-3 w-3" />
                      </span>
                      {evLeg.leg.house?.trim() && (
                        <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[11px] font-semibold text-amber-300">
                          {evLeg.leg.house.trim()}
                        </span>
                      )}
                      <span className="font-medium text-slate-200">
                        {evLeg.leg.subEntries && evLeg.leg.subEntries.length > 0
                          ? evLeg.leg.subEntries
                              .map(
                                (s, idxSub) =>
                                  `${s.bookmaker || `Casa ${idxSub + 1}`} (${formatDecimalBR(s.stake, 2)})`
                              )
                              .join(' + ')
                          : evLeg.leg.bookmaker || `Mercado ${i + 1}`}
                      </span>
                      {evLeg.leg.isFreebet && (
                        <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                          Freebet
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="py-2 px-2 text-center font-medium">
                    {evLeg.leg.currency && evLeg.leg.currency !== 'BRL'
                      ? `${getCurrencySymbol(evLeg.leg.currency)} ${formatDecimalBR(evLeg.leg.stake, 2)}`
                      : formatDecimalBR(evLeg.leg.stake, 2)}
                  </td>
                  <td className="py-2 px-2 text-center font-medium">
                    {formatDecimalBR(evLeg.leg.odd, 2)}
                  </td>
                  <td className="py-2 px-2 text-center lowercase text-slate-300">
                    {evLeg.leg.type}
                  </td>
                  <td
                    className={`py-2 pl-2 text-right font-semibold ${
                      Math.abs(evLeg.profitIfWin) < 0.05
                        ? 'text-slate-300'
                        : evLeg.profitIfWin >= 0
                          ? 'text-emerald-400'
                          : 'text-rose-400'
                    }`}
                  >
                    {formatDecimalBR(evLeg.profitIfWin, 2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Linha dourada separadora + Totais finais */}
        <div className="mt-4 border-t border-amber-500/60 pt-3.5 space-y-2 text-xs sm:text-sm tabular-nums">
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Valor Investido:</span>
            <span className="font-medium text-slate-200">
              {formatBRL(evaluation.totalInvested)}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-400">ROI:</span>
            <span className={`font-semibold ${headerProfitColor}`}>
              {formatPercent(evaluation.roiPercent)}
            </span>
          </div>
        </div>

        {/* Verificador de Cobertura e Segurança da Surebet */}
        <div
          className={`mt-4 rounded-xl border p-3.5 transition-colors ${
            verification.status === 'safe'
              ? 'border-emerald-500/35 bg-emerald-500/[0.06]'
              : verification.status === 'warning'
                ? 'border-amber-500/40 bg-amber-500/[0.06]'
                : verification.status === 'danger'
                  ? 'border-rose-500/50 bg-rose-500/[0.08]'
                  : 'border-[#222834] bg-[#0B0E11]/70'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {verification.status === 'safe' && (
                <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />
              )}
              {verification.status === 'warning' && (
                <ShieldAlert className="h-4 w-4 shrink-0 text-amber-400" />
              )}
              {verification.status === 'danger' && (
                <ShieldX className="h-4 w-4 shrink-0 text-rose-400" />
              )}
              {verification.status === 'idle' && (
                <ShieldCheck className="h-4 w-4 shrink-0 text-slate-500" />
              )}
              <span
                className={`text-xs font-semibold ${
                  verification.status === 'safe'
                    ? 'text-emerald-300'
                    : verification.status === 'warning'
                      ? 'text-amber-300'
                      : verification.status === 'danger'
                        ? 'text-rose-300'
                        : 'text-slate-400'
                }`}
              >
                {verification.headline}
              </span>
            </div>
            {verification.status !== 'idle' && (
              <span className="shrink-0 rounded-full border border-[#222834] bg-[#0B0E11] px-2 py-0.5 text-[10px] font-semibold tabular-nums text-slate-300">
                Σ {formatPercent(verification.impliedProbSum)}
              </span>
            )}
          </div>

          {verification.checks.length > 0 && (
            <ul className="mt-2.5 space-y-1.5 border-t border-white/5 pt-2.5 text-xs">
              {verification.checks.map((chk, idxChk) => (
                <li key={idxChk} className="flex items-start gap-2">
                  <span
                    className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${
                      chk.level === 'ok'
                        ? 'bg-emerald-400'
                        : chk.level === 'warn'
                          ? 'bg-amber-400'
                          : 'bg-rose-400'
                    }`}
                  />
                  <span className="text-slate-300">
                    <strong
                      className={
                        chk.level === 'ok'
                          ? 'text-emerald-300'
                          : chk.level === 'warn'
                            ? 'text-amber-300'
                            : 'text-rose-300'
                      }
                    >
                      {chk.label}:
                    </strong>{' '}
                    <span className="text-slate-400">{chk.detail}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}

          {/* Conferência online de confronto + atalhos SofaScore / Flashscore */}
          {parseEventTeams(event) && (
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-white/5 pt-2.5 text-[11px]">
              <div className="flex flex-wrap items-center gap-1.5 text-slate-400">
                <Globe className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                {onlineEvent?.status === 'loading' ? (
                  <span className="inline-flex items-center gap-1 text-sky-300">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    Verificando jogo online...
                  </span>
                ) : onlineEvent?.status === 'confirmed' && onlineEvent.matchedEvent ? (
                  <span className="text-emerald-300">
                    <strong>{onlineEvent.source}:</strong>{' '}
                    {onlineEvent.matchedEvent.homeTeam} vs. {onlineEvent.matchedEvent.awayTeam}
                    {onlineEvent.matchedEvent.sport ? ` · ${onlineEvent.matchedEvent.sport}` : ''}
                    {onlineEvent.matchedEvent.league ? ` (${onlineEvent.matchedEvent.league})` : ''}
                    {onlineEvent.matchedEvent.isTwoWay === true
                      ? ' · 2 vias'
                      : onlineEvent.matchedEvent.isTwoWay === false
                        ? ' · 3 vias'
                        : ''}
                    {onlineEvent.matchedEvent.timeLabel
                      ? ` · ${onlineEvent.matchedEvent.timeLabel}`
                      : ''}
                  </span>
                ) : onlineEvent?.status === 'opponent_mismatch' ? (
                  <span className="text-rose-300">
                    {onlineEvent.mismatchDetail}
                  </span>
                ) : (
                  <span className="text-slate-400">
                    Jogo não confirmado na busca automática — confira ao lado:
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleRefreshOnlineEvent}
                  title="Reconsultar jogo online (ESPN / SofaScore / TheSportsDB)"
                  className="inline-flex items-center gap-1 rounded-full border border-[#222834] bg-[#0B0E11] px-2 py-0.5 text-[10px] font-medium text-slate-300 hover:border-sky-500/40 hover:text-sky-300 transition-colors"
                >
                  <RefreshCw className={`h-2.5 w-2.5 ${onlineEvent?.status === 'loading' ? 'animate-spin' : ''}`} />
                  Verificar
                </button>
                <a
                  href={
                    onlineEvent?.status === 'confirmed' && onlineEvent.matchedEvent?.eventUrl?.includes('sofascore.com')
                      ? externalLinks.sofascoreUrl
                      : externalLinks.sofaSearchUrl
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-full border border-[#222834] bg-[#0B0E11] px-2 py-0.5 text-[10px] font-medium text-sky-300 hover:border-sky-500/40 hover:bg-sky-500/10 transition-colors"
                >
                  SofaScore
                  <ExternalLink className="h-2.5 w-2.5" />
                </a>
                <a
                  href={externalLinks.flashSearchUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-full border border-[#222834] bg-[#0B0E11] px-2 py-0.5 text-[10px] font-medium text-amber-300 hover:border-amber-500/40 hover:bg-amber-500/10 transition-colors"
                >
                  Flashscore
                  <ExternalLink className="h-2.5 w-2.5" />
                </a>
              </div>
            </div>
          )}
        </div>
        </div>

        {/* Calculadora Básica (lado direito) */}
        <div className="lg:col-span-4">
          <BasicCalculator
            variant="compact"
            onOpenFull={onOpenBasicCalc}
            onOpenConverter={onOpenConverter}
          />
        </div>
      </div>
    </div>
  );
};
