import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Bell,
  BellOff,
  BellRing,
  Check,
  Clock,
  ExternalLink,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { SurebetRecord } from '../types/surebet';
import { formatDateBR } from '../utils/format';

interface MatchReminderManagerProps {
  records: SurebetRecord[];
  onDismissReminder: (recordId: string) => void;
  onOpenRecordInApostas: (dateISO: string, recordId: string) => void;
}

interface ReminderCandidate {
  record: SurebetRecord;
  kickoffMs: number;
  minutesToStart: number; // positivo = falta para começar; negativo = já começou
  houses: string[];
}

const REMINDER_PREFS_KEY = '100calculator_reminder_prefs_v1';

interface ReminderPrefs {
  soundEnabled: boolean;
}

function loadPrefs(): ReminderPrefs {
  try {
    const raw = localStorage.getItem(REMINDER_PREFS_KEY);
    if (!raw) return { soundEnabled: true };
    const parsed = JSON.parse(raw) as Partial<ReminderPrefs>;
    return {
      soundEnabled: parsed.soundEnabled !== false,
    };
  } catch {
    return { soundEnabled: true };
  }
}

function playReminderChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const notes = [587.33, 880]; // D5 -> A5 suave
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.16);
      gain.gain.setValueAtTime(0.001, now + i * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.14, now + i * 0.16 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.16 + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.16);
      osc.stop(now + i * 0.16 + 0.3);
    });
  } catch {
    // Bloqueado pelo navegador antes de interação
  }
}

function parseKickoffMs(dateISO: string, timeHHMM: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateISO) || !/^\d{2}:\d{2}$/.test(timeHHMM)) {
    return null;
  }
  const [y, m, d] = dateISO.split('-').map(Number);
  const [hh, mm] = timeHHMM.split(':').map(Number);
  const dt = new Date(y, m - 1, d, hh, mm, 0, 0);
  const ms = dt.getTime();
  return Number.isFinite(ms) ? ms : null;
}

function formatCountdown(minutes: number): string {
  const rounded = Math.ceil(minutes);
  if (rounded <= 0) {
    const startedAgo = Math.abs(Math.floor(minutes));
    return startedAgo === 0 ? 'Começando agora!' : `Começou há ${startedAgo} min`;
  }
  if (rounded < 60) {
    return `Faltam ${rounded} min`;
  }
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return m > 0 ? `Em ${h}h ${m}m` : `Em ${h}h`;
}

export const MatchReminderManager: React.FC<MatchReminderManagerProps> = ({
  records,
  onDismissReminder,
  onOpenRecordInApostas,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [prefs, setPrefs] = useState<ReminderPrefs>(() => loadPrefs());
  const [menuOpen, setMenuOpen] = useState(false);
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(
    () => (typeof Notification !== 'undefined' ? Notification.permission : 'unsupported')
  );
  const [testBannerOpen, setTestBannerOpen] = useState(false);

  const alertedIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const id = setInterval(() => {
      setNowMs(Date.now());
    }, 15000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(REMINDER_PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // ignore
    }
  }, [prefs]);

  const upcomingList = useMemo<ReminderCandidate[]>(() => {
    const list: ReminderCandidate[] = [];
    for (const r of records) {
      if (r.status !== 'open' || !r.eventTime) continue;
      const kickoffMs = parseKickoffMs(r.eventDate, r.eventTime);
      if (kickoffMs === null) continue;
      const minutesToStart = (kickoffMs - nowMs) / 60000;
      if (minutesToStart < -15) continue; // já passou da janela de conferência
      const houses = Array.from(
        new Set(
          r.legs
            .map((l) => l.house?.trim() || '')
            .filter(Boolean)
        )
      );
      list.push({ record: r, kickoffMs, minutesToStart, houses });
    }
    list.sort((a, b) => a.kickoffMs - b.kickoffMs);
    return list;
  }, [records, nowMs]);

  const activeAlerts = useMemo(
    () =>
      upcomingList.filter(
        (item) =>
          !item.record.reminderDismissed &&
          item.minutesToStart <= 30 &&
          item.minutesToStart >= -15
      ),
    [upcomingList]
  );

  // Dispara som + notificação nativa do navegador ao entrar na janela de 30 min
  useEffect(() => {
    let shouldChime = false;

    for (const item of activeAlerts) {
      if (alertedIdsRef.current.has(item.record.id)) continue;
      alertedIdsRef.current.add(item.record.id);
      shouldChime = true;

      if (notifPermission === 'granted' && typeof Notification !== 'undefined') {
        try {
          const housesText =
            item.houses.length > 0
              ? item.houses.join(' · ')
              : `${item.record.legs.length} casas`;
          new Notification(
            `100Calculator — ${formatCountdown(item.minutesToStart)}!`,
            {
              body: `${item.record.event} (${item.record.eventTime})\nVerifique se estão todas online: ${housesText}`,
              icon: './icons/icon-192.png',
              tag: `reminder-${item.record.id}`,
            }
          );
        } catch {
          // Alguns navegadores móveis bloqueiam new Notification direto sem SW
        }
      }
    }

    if (shouldChime && prefs.soundEnabled) {
      playReminderChime();
    }
  }, [activeAlerts, notifPermission, prefs.soundEnabled]);

  const handleRequestPermission = async () => {
    if (typeof Notification === 'undefined') {
      setNotifPermission('unsupported');
      return;
    }
    try {
      const res = await Notification.requestPermission();
      setNotifPermission(res);
      if (res === 'granted') {
        new Notification('100Calculator — Lembretes ativados!', {
          body: 'Você será avisado 30 min antes dos jogos em aberto para conferir se as apostas estão online.',
          icon: './icons/icon-192.png',
        });
      }
    } catch {
      // ignore
    }
  };

  const handleTriggerTestAlert = () => {
    if (prefs.soundEnabled) playReminderChime();
    setTestBannerOpen(true);
    if (notifPermission === 'granted' && typeof Notification !== 'undefined') {
      try {
        new Notification('100Calculator — Teste de lembrete (30 min)', {
          body: 'Exemplo: Verifique se todas as pernas da sua surebet estão online!',
          icon: './icons/icon-192.png',
        });
      } catch {
        // ignore
      }
    }
  };

  const hasUrgent = activeAlerts.length > 0 || testBannerOpen;

  return (
    <>
      {/* Botão do sino na Navbar */}
      <div className="relative">
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          title="Lembretes de jogos (30 min antes)"
          className={`relative inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-medium transition-colors ${
            hasUrgent
              ? 'border-amber-400/70 bg-amber-500/15 text-amber-300 shadow-[0_0_12px_rgba(245,158,11,0.2)]'
              : 'border-[#222834] bg-[#151921] text-slate-300 hover:border-slate-500 hover:text-white'
          }`}
        >
          {hasUrgent ? (
            <BellRing className="h-4 w-4 animate-pulse text-amber-300" />
          ) : (
            <Bell className="h-4 w-4" />
          )}
          {upcomingList.length > 0 && (
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                hasUrgent
                  ? 'bg-amber-400 text-slate-950'
                  : 'bg-[#0B0E11] text-sky-300 border border-[#222834]'
              }`}
            >
              {upcomingList.length}
            </span>
          )}
        </button>

        {menuOpen && (
          <div className="absolute right-0 z-40 mt-2 w-80 sm:w-96 rounded-2xl border border-[#222834] bg-[#151921] p-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#222834] pb-2.5">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-amber-400" />
                <h4 className="text-xs font-semibold text-slate-100">
                  Lembretes Pré-Jogo (30 min antes)
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-[#222834] hover:text-slate-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Controles de som e permissão de notificação */}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#222834] bg-[#0B0E11] p-2.5">
              <button
                type="button"
                onClick={() =>
                  setPrefs((p) => ({ ...p, soundEnabled: !p.soundEnabled }))
                }
                className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-300 hover:text-amber-300"
              >
                {prefs.soundEnabled ? (
                  <>
                    <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Som ativado</span>
                  </>
                ) : (
                  <>
                    <VolumeX className="h-3.5 w-3.5 text-slate-500" />
                    <span>Som silenciado</span>
                  </>
                )}
              </button>

              <div className="flex items-center gap-1.5">
                {notifPermission !== 'granted' && notifPermission !== 'unsupported' && (
                  <button
                    type="button"
                    onClick={() => void handleRequestPermission()}
                    className="rounded-lg border border-sky-500/40 bg-sky-500/15 px-2 py-1 text-[10px] font-semibold text-sky-300 hover:bg-sky-500/25"
                  >
                    Ativar notificação PC
                  </button>
                )}
                {notifPermission === 'granted' && (
                  <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                    <Check className="h-3 w-3" />
                    Notificação ativa
                  </span>
                )}
                <button
                  type="button"
                  onClick={handleTriggerTestAlert}
                  className="rounded-lg border border-[#222834] bg-[#151921] px-2 py-1 text-[10px] text-slate-300 hover:border-amber-500/40 hover:text-amber-300"
                >
                  Testar
                </button>
              </div>
            </div>

            {/* Lista de jogos em aberto agendados */}
            <div className="mt-3 max-h-64 space-y-2 overflow-y-auto">
              {upcomingList.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#222834] p-4 text-center">
                  <BellOff className="mx-auto h-5 w-5 text-slate-600" />
                  <p className="mt-1.5 text-xs text-slate-400">
                    Nenhum lembrete agendado.
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Preencha o <strong>Horário</strong> do jogo na Calculadora ao registrar uma aposta em aberto.
                  </p>
                </div>
              ) : (
                upcomingList.map((item) => {
                  const isSoon = item.minutesToStart <= 30;
                  return (
                    <div
                      key={item.record.id}
                      className={`rounded-xl border p-2.5 text-xs ${
                        isSoon && !item.record.reminderDismissed
                          ? 'border-amber-500/50 bg-amber-500/10'
                          : 'border-[#222834] bg-[#0B0E11]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-slate-100">
                            {item.record.event}
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                            {formatDateBR(item.record.eventDate)} ·{' '}
                            <span className="text-slate-200 font-medium">
                              {item.record.eventTime}
                            </span>{' '}
                            ·{' '}
                            <span
                              className={
                                isSoon ? 'font-semibold text-amber-300' : 'text-sky-300'
                              }
                            >
                              {formatCountdown(item.minutesToStart)}
                            </span>
                          </p>
                          {item.houses.length > 0 && (
                            <p className="mt-1 truncate text-[10px] text-slate-500">
                              Casas: {item.houses.join(' · ')}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            onOpenRecordInApostas(item.record.eventDate, item.record.id);
                          }}
                          className="shrink-0 rounded-lg border border-[#222834] bg-[#151921] px-2 py-1 text-[10px] font-medium text-slate-300 hover:border-amber-500/40 hover:text-amber-300"
                        >
                          Abrir
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>

      {/* Banners flutuantes de alerta (-30 min antes do jogo) renderizados no body para não cortar no header */}
      {(activeAlerts.length > 0 || testBannerOpen) &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed bottom-4 right-4 z-[70] flex max-h-[calc(100vh-5rem)] w-[calc(100vw-2rem)] max-w-md flex-col gap-2.5 overflow-y-auto pr-0.5">
          {testBannerOpen && (
            <div className="rounded-2xl border border-amber-400/60 bg-[#151921]/95 p-4 shadow-2xl backdrop-blur-md">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 text-amber-300">
                  <BellRing className="h-4 w-4 shrink-0 animate-bounce" />
                  <span className="text-xs font-bold uppercase tracking-wide">
                    Teste de Lembrete (30 min antes)
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setTestBannerOpen(false)}
                  className="rounded-lg p-1 text-slate-400 hover:text-slate-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <p className="mt-1.5 text-xs text-slate-200">
                Quando faltar 30 minutos para qualquer aposta em aberto começar, este aviso tocará para você conferir se todas as pernas estão online nas casas.
              </p>
              <div className="mt-2.5 flex justify-end">
                <button
                  type="button"
                  onClick={() => setTestBannerOpen(false)}
                  className="rounded-lg bg-amber-500 px-3 py-1 text-xs font-semibold text-slate-950 hover:bg-amber-400"
                >
                  Entendi
                </button>
              </div>
            </div>
          )}

          {activeAlerts.map((item) => (
            <div
              key={item.record.id}
              className="rounded-2xl border border-amber-400/70 bg-[#151921]/95 p-4 shadow-2xl backdrop-blur-md"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 text-amber-300">
                  <BellRing className="h-4 w-4 shrink-0 animate-pulse" />
                  <span className="text-xs font-bold uppercase tracking-wide tabular-nums">
                    {formatCountdown(item.minutesToStart)} · Início às {item.record.eventTime}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onDismissReminder(item.record.id)}
                  title="Dispensar lembrete"
                  className="rounded-lg p-1 text-slate-400 hover:text-slate-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              <p className="mt-1.5 text-sm font-bold text-slate-100">
                {item.record.event}
              </p>
              <p className="mt-1 text-xs text-slate-300">
                Confira se todas as apostas estão confirmadas e ativas online:
              </p>

              {item.houses.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {item.houses.map((h) => (
                    <span
                      key={h}
                      className="rounded-md border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[11px] font-semibold text-amber-300"
                    >
                      {h}
                    </span>
                  ))}
                </div>
              )}

              <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => onOpenRecordInApostas(item.record.eventDate, item.record.id)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#222834] bg-[#0B0E11] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-sky-500/40 hover:text-sky-300"
                >
                  <ExternalLink className="h-3 w-3" />
                  Ver em Apostas
                </button>
                <button
                  type="button"
                  onClick={() => onDismissReminder(item.record.id)}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                >
                  <Check className="h-3.5 w-3.5" />
                  Tudo online
                </button>
              </div>
            </div>
          ))}
          </div>,
          document.body
        )}
    </>
  );
};
