import React, { useMemo, useRef, useState } from 'react';
import { toPng } from 'html-to-image';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Pencil,
  Target,
  Zap,
} from 'lucide-react';
import { MonthlyGoals, SurebetRecord } from '../types/surebet';
import {
  formatBRL,
  formatCalendarValue,
  formatDateBR,
  getMonthLabel,
  getMonthShortLabel,
  getTodayISO,
  getYearMonthKey,
  parseFlexibleNumber,
} from '../utils/format';
import { DayDetailModal } from './DayDetailModal';

interface CalendarDashboardProps {
  records: SurebetRecord[];
  goals: MonthlyGoals;
  defaultGoal: number;
  onUpdateGoal: (yearMonth: string, goal: number) => void;
  onSettleLeg: (recordId: string, winningLegId: string, realizedProfit: number) => void;
  onSettleDuplo: (recordId: string, winningLegIds: string[], realizedProfit: number) => void;
  onSettleManual: (recordId: string, realizedProfit: number, isVoid: boolean) => void;
  onEditInCalculator: (record: SurebetRecord) => void;
  onDeleteRecord: (recordId: string) => void;
  onNewBetOnDate: (dateISO: string) => void;
  onOpenDayInApostas?: (dateISO: string) => void;
}

interface DaySummary {
  day: number;
  iso: string;
  realized: number;
  open: number;
  settledCount: number;
  openCount: number;
  records: SurebetRecord[];
}

interface CalendarWeek {
  days: (DaySummary | null)[];
  weekRealized: number;
  weekOpen: number;
  hasAnyActivity: boolean;
}

export const CalendarDashboard: React.FC<CalendarDashboardProps> = ({
  records,
  goals,
  defaultGoal,
  onUpdateGoal,
  onSettleLeg,
  onSettleDuplo,
  onSettleManual,
  onEditInCalculator,
  onDeleteRecord,
  onNewBetOnDate,
  onOpenDayInApostas,
}) => {
  const now = new Date();
  const [viewYear, setViewYear] = useState(now.getFullYear());
  const [viewMonth, setViewMonth] = useState(now.getMonth());
  const [selectedDateISO, setSelectedDateISO] = useState<string | null>(null);
  const [editingGoal, setEditingGoal] = useState(false);
  const [goalDraft, setGoalDraft] = useState('');
  const [isExporting, setIsExporting] = useState(false);

  const exportCardRef = useRef<HTMLDivElement>(null);
  const todayISO = getTodayISO();
  const ymKey = getYearMonthKey(viewYear, viewMonth);
  const monthGoal = goals[ymKey] ?? defaultGoal;

  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const firstWeekday = new Date(viewYear, viewMonth, 1).getDay(); // 0 = Dom

  const {
    weeks,
    monthRealized,
    monthOpen,
    greenDays,
    operatedDays,
    bestDay,
    bestDayNumber,
    totalMonthRecords,
    maxPositiveDay,
    recordsByDay,
  } = useMemo(() => {
    const map = new Map<string, DaySummary>();

    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      map.set(iso, {
        day: d,
        iso,
        realized: 0,
        open: 0,
        settledCount: 0,
        openCount: 0,
        records: [],
      });
    }

    let totalMonthRecordsCount = 0;
    for (const rec of records) {
      const entry = map.get(rec.eventDate);
      if (!entry) continue;
      totalMonthRecordsCount++;
      entry.records.push(rec);
      if (rec.status === 'settled') {
        entry.realized += rec.realizedProfit ?? 0;
        entry.settledCount++;
      } else {
        entry.open += rec.estimatedProfit;
        entry.openCount++;
      }
    }

    let realizedSum = 0;
    let openSum = 0;
    let green = 0;
    let operated = 0;
    let bestVal = 0;
    let bestNum: number | null = null;
    let maxPos = 0;

    for (const summary of map.values()) {
      realizedSum += summary.realized;
      openSum += summary.open;
      if (summary.settledCount > 0) {
        operated++;
        if (summary.realized > 0.005) {
          green++;
        }
        if (bestNum === null || summary.realized > bestVal) {
          bestVal = summary.realized;
          bestNum = summary.day;
        }
        if (summary.realized > maxPos) {
          maxPos = summary.realized;
        }
      }
    }

    // Monta semanas (Dom..Sáb)
    const builtWeeks: CalendarWeek[] = [];
    let currentCells: (DaySummary | null)[] = Array(firstWeekday).fill(null);

    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      currentCells.push(map.get(iso)!);
      if (currentCells.length === 7) {
        builtWeeks.push(summarizeWeek(currentCells));
        currentCells = [];
      }
    }
    if (currentCells.length > 0) {
      while (currentCells.length < 7) currentCells.push(null);
      builtWeeks.push(summarizeWeek(currentCells));
    }

    return {
      weeks: builtWeeks,
      monthRealized: realizedSum,
      monthOpen: openSum,
      greenDays: green,
      operatedDays: operated,
      bestDay: bestVal,
      bestDayNumber: bestNum,
      totalMonthRecords: totalMonthRecordsCount,
      maxPositiveDay: maxPos,
      recordsByDay: map,
    };
  }, [records, viewYear, viewMonth, daysInMonth, firstWeekday]);

  const avgPerDay = operatedDays > 0 ? monthRealized / operatedDays : 0;

  // Cálculo da Meta Mensal e valor/dia restante
  const goalProgressPct =
    monthGoal > 0 ? Math.min(100, Math.max(0, Math.round((monthRealized / monthGoal) * 100))) : 0;

  const remainingGoalInfo = useMemo(() => {
    if (monthGoal <= 0) return 'Sem meta definida';
    const remaining = monthGoal - monthRealized;
    if (remaining <= 0) return 'Meta batida!';

    const todayYear = now.getFullYear();
    const todayMonth = now.getMonth();
    const todayDay = now.getDate();

    if (viewYear < todayYear || (viewYear === todayYear && viewMonth < todayMonth)) {
      return `Faltaram ${formatBRL(remaining)}`;
    }
    if (viewYear === todayYear && viewMonth === todayMonth) {
      const remDays = Math.max(1, daysInMonth - todayDay + 1);
      return `${formatBRL(remaining / remDays)}/dia para bater`;
    }
    return `${formatBRL(remaining / daysInMonth)}/dia para bater`;
  }, [monthGoal, monthRealized, viewYear, viewMonth, daysInMonth]);

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleStartEditGoal = () => {
    setGoalDraft(String(monthGoal).replace('.', ','));
    setEditingGoal(true);
  };

  const handleCommitGoal = () => {
    const parsed = parseFlexibleNumber(goalDraft);
    if (parsed >= 0) {
      onUpdateGoal(ymKey, Math.round(parsed * 100) / 100);
    }
    setEditingGoal(false);
  };

  const handleExportPNG = async () => {
    if (!exportCardRef.current) return;
    setIsExporting(true);
    try {
      const dataUrl = await toPng(exportCardRef.current, {
        backgroundColor: '#0B0E11',
        pixelRatio: 2,
        cacheBust: true,
        filter: (node) =>
          !(node instanceof HTMLElement && node.dataset.exportIgnore === 'true'),
      });
      const link = document.createElement('a');
      link.download = `oddsync-resultados-${ymKey}.png`;
      link.href = dataUrl;
      link.click();
    } catch {
      // Fallback silencioso caso o navegador bloqueie
    } finally {
      setIsExporting(false);
    }
  };

  const getHeatmapStyle = (day: DaySummary): React.CSSProperties => {
    if (day.settledCount === 0) return {};
    if (day.realized < -0.005) {
      return {
        backgroundColor: 'rgba(127, 29, 29, 0.35)',
        borderColor: 'rgba(244, 63, 94, 0.25)',
      };
    }
    if (day.realized > 0.005) {
      const ratio = maxPositiveDay > 0 ? day.realized / maxPositiveDay : 0.5;
      // 4 níveis de verde esmeralda sutil estilo heatmap financeiro
      if (ratio >= 0.75) {
        return { backgroundColor: '#145334', borderColor: '#1d6b44' };
      }
      if (ratio >= 0.45) {
        return { backgroundColor: '#12422b', borderColor: '#195739' };
      }
      if (ratio >= 0.2) {
        return { backgroundColor: '#103523', borderColor: '#16462f' };
      }
      return { backgroundColor: '#0e291c', borderColor: '#133726' };
    }
    return {};
  };

  const selectedDayRecords = selectedDateISO
    ? recordsByDay.get(selectedDateISO)?.records ?? []
    : [];

  return (
    <div className="space-y-4">
      {/* Barra superior de ações do calendário */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-slate-400">
          Clique em qualquer dia do calendário para ver ou liquidar suas apostas.
        </p>
        <button
          type="button"
          onClick={handleExportPNG}
          disabled={isExporting}
          className="inline-flex items-center gap-2 rounded-xl border border-[#222834] bg-[#151921] px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-amber-500/50 hover:text-amber-300 disabled:opacity-50 transition-colors"
        >
          <Download className="h-3.5 w-3.5" />
          {isExporting ? 'Gerando imagem...' : 'Exportar PNG'}
        </button>
      </div>

      {/* Área exportável em PNG */}
      <div
        ref={exportCardRef}
        className="mx-auto max-w-4xl rounded-2xl border border-[#222834] bg-[#0B0E11] p-4 sm:p-6 shadow-2xl"
      >
        {/* Cabeçalho interno estilo OddSync */}
        <div className="flex items-center justify-between pb-4">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-amber-400/40 bg-gradient-to-br from-amber-500/25 via-amber-500/10 to-emerald-500/20">
              <Zap className="h-3.5 w-3.5 text-amber-300" />
            </div>
            <div className="leading-tight">
              <span className="bg-gradient-to-r from-amber-300 via-amber-400 to-emerald-400 bg-clip-text text-sm font-extrabold tracking-tight text-transparent">
                OddSync
              </span>
              <span className="ml-1.5 text-[11px] font-medium text-slate-400">
                Calculadora de Surebet
              </span>
            </div>
          </div>
          <span className="text-xs font-medium text-slate-400">
            Calendário de resultados
          </span>
        </div>

        {/* Navegação de Mês e Totais */}
        <div className="mb-5 text-center">
          <div className="inline-flex items-center gap-3">
            <button
              type="button"
              onClick={handlePrevMonth}
              data-export-ignore="true"
              aria-label="Mês anterior"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-[#151921] hover:text-slate-100 transition-colors"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <h2 className="min-w-[165px] text-lg font-bold text-slate-100">
              {getMonthLabel(viewYear, viewMonth)}
            </h2>
            <button
              type="button"
              onClick={handleNextMonth}
              data-export-ignore="true"
              aria-label="Próximo mês"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-[#151921] hover:text-slate-100 transition-colors"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <p className="mt-1 text-sm font-semibold tabular-nums">
            <span className={monthRealized >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
              {formatBRL(monthRealized)}
            </span>
            {monthOpen > 0.05 && (
              <span className="text-amber-400">
                {' '}
                · ≈ {formatCalendarValue(monthOpen)} em aberto
              </span>
            )}
          </p>
        </div>

        {/* Cabeçalho dos dias da semana + Sem. */}
        <div className="grid grid-cols-8 gap-1.5 sm:gap-2 mb-2 text-center text-[11px] sm:text-xs font-medium text-slate-400">
          <div>Dom</div>
          <div>Seg</div>
          <div>Ter</div>
          <div>Qua</div>
          <div>Qui</div>
          <div>Sex</div>
          <div>Sáb</div>
          <div>Sem.</div>
        </div>

        {/* Grade de Semanas */}
        <div className="space-y-1.5 sm:space-y-2">
          {weeks.map((week, wIdx) => (
            <div key={wIdx} className="grid grid-cols-8 gap-1.5 sm:gap-2">
              {week.days.map((day, dIdx) => {
                if (!day) {
                  return <div key={`empty-${wIdx}-${dIdx}`} className="min-h-[60px] sm:min-h-[72px]" />;
                }

                const isToday = day.iso === todayISO;
                const hasSettled = day.settledCount > 0;
                const hasOpen = day.openCount > 0;
                const onlyOpen = !hasSettled && hasOpen;
                const heatStyle = getHeatmapStyle(day);

                return (
                  <button
                    key={day.iso}
                    type="button"
                    onClick={() => setSelectedDateISO(day.iso)}
                    style={heatStyle}
                    className={`group relative flex min-h-[60px] sm:min-h-[72px] flex-col justify-between rounded-xl p-1.5 sm:p-2 text-left transition-all hover:brightness-110 ${
                      isToday
                        ? 'border-2 border-blue-500/80 bg-[#12151A]'
                        : onlyOpen
                          ? 'border border-dashed border-amber-500/45 bg-amber-500/[0.03]'
                          : hasSettled
                            ? 'border'
                            : 'border border-[#1D222C] bg-[#12151A]'
                    }`}
                  >
                    <span
                      className={`text-[11px] sm:text-xs font-medium tabular-nums ${
                        isToday
                          ? 'text-blue-400 font-semibold'
                          : hasSettled || hasOpen
                            ? 'text-slate-300'
                            : 'text-slate-600'
                      }`}
                    >
                      {day.day}
                    </span>

                    <div className="mt-auto text-center tabular-nums leading-tight">
                      {hasSettled && (
                        <div
                          className={`text-xs sm:text-sm font-bold ${
                            day.realized >= 0 ? 'text-emerald-300' : 'text-rose-400'
                          }`}
                        >
                          {formatCalendarValue(day.realized)}
                        </div>
                      )}
                      {hasOpen && (
                        <div className="text-[10px] sm:text-xs font-semibold text-amber-400">
                          ≈{formatCalendarValue(day.open)}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}

              {/* Coluna Sem. */}
              <div className="flex min-h-[60px] sm:min-h-[72px] flex-col items-center justify-center rounded-xl border border-dashed border-[#222834] bg-[#101318] p-1 text-center tabular-nums">
                {week.hasAnyActivity ? (
                  <>
                    {(week.weekRealized !== 0 || week.weekOpen === 0) && (
                      <span
                        className={`text-xs sm:text-sm font-bold ${
                          week.weekRealized >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {formatCalendarValue(week.weekRealized)}
                      </span>
                    )}
                    {week.weekOpen > 0.05 && (
                      <span className="mt-0.5 text-[10px] sm:text-xs font-semibold text-amber-400">
                        ≈{formatCalendarValue(week.weekOpen)}
                      </span>
                    )}
                  </>
                ) : (
                  <span className="text-xs text-slate-700">—</span>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Barra de Meta Mensal */}
        <div className="mt-5 rounded-xl border border-[#222834] bg-[#12151A] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
            <div className="flex items-center gap-2">
              <Target className="h-4 w-4 text-slate-400" />
              <span className="text-slate-300">
                Meta {getMonthShortLabel(viewYear, viewMonth)}:
              </span>
              {editingGoal ? (
                <div className="inline-flex items-center gap-1.5">
                  <input
                    type="text"
                    autoFocus
                    value={goalDraft}
                    onChange={(e) => setGoalDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleCommitGoal();
                      if (e.key === 'Escape') setEditingGoal(false);
                    }}
                    onBlur={handleCommitGoal}
                    className="w-24 rounded-lg border border-blue-500/60 bg-[#0B0E11] px-2 py-0.5 text-xs font-semibold text-slate-100 focus:outline-none"
                  />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleStartEditGoal}
                  title="Clique para editar a meta deste mês"
                  className="inline-flex items-center gap-1 font-bold text-slate-100 hover:text-blue-400 tabular-nums transition-colors"
                >
                  <span>{formatBRL(monthGoal)}</span>
                  <Pencil
                    data-export-ignore="true"
                    className="h-3 w-3 text-slate-500"
                  />
                </button>
              )}
            </div>

            <div className="text-xs text-slate-400 tabular-nums">
              <span className="font-semibold text-slate-200">{goalProgressPct}%</span>
              {' · '}
              <span>{remainingGoalInfo}</span>
            </div>
          </div>

          <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-[#1C212B]">
            <div
              className="h-full rounded-full bg-blue-500 transition-all duration-500"
              style={{ width: `${goalProgressPct}%` }}
            />
          </div>
        </div>

        {/* 4 Cards de KPIs (Grade 2x2) */}
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-[#222834] bg-[#12151A] p-4">
            <p className="text-xs text-slate-400">Lucro do mês</p>
            <p
              className={`mt-1 text-xl font-bold tabular-nums ${
                monthRealized >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {formatBRL(monthRealized)}
            </p>
          </div>

          <div className="rounded-xl border border-[#222834] bg-[#12151A] p-4">
            <p className="text-xs text-slate-400">Dias no verde</p>
            <p className="mt-1 text-xl font-bold text-slate-100 tabular-nums">
              {greenDays} de {operatedDays}
            </p>
          </div>

          <div className="rounded-xl border border-[#222834] bg-[#12151A] p-4">
            <p className="text-xs text-slate-400">Média por dia</p>
            <p
              className={`mt-1 text-xl font-bold tabular-nums ${
                avgPerDay >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {formatBRL(avgPerDay)}
            </p>
          </div>

          <div className="rounded-xl border border-[#222834] bg-[#12151A] p-4">
            <p className="text-xs text-slate-400">Melhor dia</p>
            <p className="mt-1 text-xl font-bold text-slate-100 tabular-nums">
              {bestDayNumber !== null ? formatBRL(bestDay) : 'R$ 0,00'}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
              {bestDayNumber !== null
                ? `dia ${bestDayNumber} · ${totalMonthRecords} apostas no mês`
                : `${totalMonthRecords} apostas no mês`}
            </p>
          </div>
        </div>

        {/* Rodapé gerado em */}
        <div className="mt-3 text-right text-[11px] text-slate-500 tabular-nums">
          gerado em {formatDateBR(todayISO)}
        </div>
      </div>

      {/* Modal de detalhes do dia */}
      {selectedDateISO && (
        <DayDetailModal
          dateISO={selectedDateISO}
          records={selectedDayRecords}
          onClose={() => setSelectedDateISO(null)}
          onSettleLeg={onSettleLeg}
          onSettleDuplo={onSettleDuplo}
          onSettleManual={onSettleManual}
          onEditInCalculator={(rec) => {
            setSelectedDateISO(null);
            onEditInCalculator(rec);
          }}
          onDeleteRecord={onDeleteRecord}
          onNewBetOnDate={(date) => {
            setSelectedDateISO(null);
            onNewBetOnDate(date);
          }}
          onOpenInApostas={
            onOpenDayInApostas
              ? (date) => {
                  setSelectedDateISO(null);
                  onOpenDayInApostas(date);
                }
              : undefined
          }
        />
      )}
    </div>
  );
};

function summarizeWeek(days: (DaySummary | null)[]): CalendarWeek {
  let weekRealized = 0;
  let weekOpen = 0;
  let hasAnyActivity = false;

  for (const d of days) {
    if (!d) continue;
    if (d.settledCount > 0 || d.openCount > 0) {
      hasAnyActivity = true;
    }
    weekRealized += d.realized;
    weekOpen += d.open;
  }

  return {
    days,
    weekRealized,
    weekOpen,
    hasAnyActivity,
  };
}
