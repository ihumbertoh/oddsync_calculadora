import { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  Calculator,
  CalendarDays,
  Equal,
  ListChecks,
  Settings,
} from 'lucide-react';
import { AppData, SurebetRecord } from './types/surebet';
import {
  createEmptyAppData,
  loadAppData,
  saveAppData,
} from './utils/storage';
import { generateDemoData } from './utils/demoData';
import { getTodayISO } from './utils/format';
import { BasicCalculator } from './components/BasicCalculator';
import { BrandLogo } from './components/BrandLogo';
import { CalendarDashboard } from './components/CalendarDashboard';
import { CalculatorView } from './components/CalculatorView';
import { CurrencyConverter } from './components/CurrencyConverter';
import { HistoryView } from './components/HistoryView';
import { MatchReminderManager } from './components/MatchReminderManager';
import { SettingsModal } from './components/SettingsModal';

type ActiveTab = 'calendario' | 'calculadora' | 'lancamentos' | 'basica';

export function App() {
  const [data, setData] = useState<AppData>(() => loadAppData());
  const [activeTab, setActiveTab] = useState<ActiveTab>('calendario');
  const [utilityMode, setUtilityMode] = useState<'basica' | 'conversor'>('basica');
  const [showSettings, setShowSettings] = useState(false);

  // Estado opcional ao abrir calculadora para editar um registro ou preencher uma data específica
  const [editingRecord, setEditingRecord] = useState<SurebetRecord | null>(null);
  const [prefillDate, setPrefillDate] = useState<string | null>(null);
  const [apostasDate, setApostasDate] = useState<string>(() => getTodayISO());
  const [highlightRecordId, setHighlightRecordId] = useState<string | null>(null);

  useEffect(() => {
    saveAppData(data);
  }, [data]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return;

      const key = e.key;
      const code = e.code;

      if (key === '1' || code === 'Digit1' || code === 'Numpad1') {
        e.preventDefault();
        setShowSettings(false);
        setEditingRecord(null);
        setActiveTab('calendario');
      } else if (key === '2' || code === 'Digit2' || code === 'Numpad2') {
        e.preventDefault();
        setShowSettings(false);
        setActiveTab('calculadora');
      } else if (key === '3' || code === 'Digit3' || code === 'Numpad3') {
        e.preventDefault();
        setShowSettings(false);
        setEditingRecord(null);
        setActiveTab('lancamentos');
      } else if (key === '4' || code === 'Digit4' || code === 'Numpad4') {
        e.preventDefault();
        setShowSettings(false);
        setEditingRecord(null);
        setUtilityMode('basica');
        setActiveTab('basica');
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, []);

  const openCount = data.records.filter((r) => r.status === 'open').length;

  const handleSaveRecord = (record: SurebetRecord) => {
    setData((prev) => {
      const exists = prev.records.some((r) => r.id === record.id);
      const nextRecords = exists
        ? prev.records.map((r) => (r.id === record.id ? record : r))
        : [record, ...prev.records];
      return { ...prev, records: nextRecords };
    });
    if (editingRecord) {
      setEditingRecord(null);
      setApostasDate(record.eventDate);
      setActiveTab('lancamentos');
    }
    setPrefillDate(null);
  };

  const handleSettleLeg = (
    recordId: string,
    winningLegId: string,
    realizedProfit: number
  ) => {
    setData((prev) => ({
      ...prev,
      records: prev.records.map((r) =>
        r.id === recordId
          ? {
              ...r,
              status: 'settled',
              winningLegId,
              winningLegIds: undefined,
              realizedProfit,
              settledAt: new Date().toISOString(),
            }
          : r
      ),
    }));
  };

  const handleSettleDuplo = (
    recordId: string,
    winningLegIds: string[],
    realizedProfit: number
  ) => {
    setData((prev) => ({
      ...prev,
      records: prev.records.map((r) =>
        r.id === recordId
          ? {
              ...r,
              status: 'settled',
              winningLegId: 'duplo',
              winningLegIds,
              realizedProfit,
              settledAt: new Date().toISOString(),
            }
          : r
      ),
    }));
  };

  const handleSettleManual = (
    recordId: string,
    realizedProfit: number,
    isVoid: boolean
  ) => {
    setData((prev) => ({
      ...prev,
      records: prev.records.map((r) =>
        r.id === recordId
          ? {
              ...r,
              status: 'settled',
              winningLegId: isVoid ? 'void' : 'manual',
              winningLegIds: undefined,
              realizedProfit,
              settledAt: new Date().toISOString(),
            }
          : r
      ),
    }));
  };

  const handleDeleteRecord = (recordId: string) => {
    setData((prev) => ({
      ...prev,
      records: prev.records.filter((r) => r.id !== recordId),
    }));
  };

  const handleDismissReminder = (recordId: string) => {
    setData((prev) => ({
      ...prev,
      records: prev.records.map((r) =>
        r.id === recordId ? { ...r, reminderDismissed: true } : r
      ),
    }));
  };

  const handleUpdateGoal = (yearMonth: string, goal: number) => {
    setData((prev) => ({
      ...prev,
      goals: {
        ...prev.goals,
        [yearMonth]: goal,
      },
    }));
  };

  const handleEditInCalculator = (record: SurebetRecord) => {
    setEditingRecord(record);
    setPrefillDate(null);
    setActiveTab('calculadora');
  };

  const handleNewBetOnDate = (dateISO: string) => {
    setEditingRecord(null);
    setPrefillDate(dateISO);
    setActiveTab('calculadora');
  };

  return (
    <div className="min-h-screen bg-[#0B0E11] text-slate-100">
      {/* Navbar */}
      <header className="sticky top-0 z-30 border-b border-[#222834] bg-[#0B0E11]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          {/* Brand */}
          <BrandLogo size="md" subtitleLayout="stacked" />

          {/* Navigation Tabs */}
          <nav className="flex items-center gap-1 rounded-full border border-[#222834] bg-[#12151A] p-1">
            <button
              type="button"
              onClick={() => {
                setEditingRecord(null);
                setActiveTab('calendario');
              }}
              title="Calendário (Ctrl+1)"
              className={`inline-flex items-center gap-1.5 rounded-full px-3 sm:px-4 py-1.5 text-xs sm:text-sm font-medium transition-all ${
                activeTab === 'calendario'
                  ? 'bg-[#1D2330] text-slate-100 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <CalendarDays className="h-4 w-4" />
              <span>Calendário</span>
              <kbd className="hidden lg:inline rounded bg-[#0B0E11]/80 px-1.5 py-0.5 text-[10px] font-normal text-slate-500 border border-[#222834]">
                Ctrl+1
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('calculadora')}
              title="Calculadora (Ctrl+2)"
              className={`inline-flex items-center gap-1.5 rounded-full px-3 sm:px-4 py-1.5 text-xs sm:text-sm font-medium transition-all ${
                activeTab === 'calculadora'
                  ? 'bg-amber-500/15 text-amber-300 border border-amber-500/40'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <Calculator className="h-4 w-4" />
              <span>Calculadora</span>
              <kbd className="hidden lg:inline rounded bg-[#0B0E11]/80 px-1.5 py-0.5 text-[10px] font-normal text-slate-500 border border-[#222834]">
                Ctrl+2
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => {
                setEditingRecord(null);
                setActiveTab('lancamentos');
              }}
              title="Apostas (Ctrl+3)"
              className={`inline-flex items-center gap-1.5 rounded-full px-3 sm:px-4 py-1.5 text-xs sm:text-sm font-medium transition-all ${
                activeTab === 'lancamentos'
                  ? 'bg-[#1D2330] text-slate-100 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <ListChecks className="h-4 w-4" />
              <span>Apostas</span>
              {openCount > 0 && (
                <span className="rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300 tabular-nums">
                  {openCount}
                </span>
              )}
              <kbd className="hidden lg:inline rounded bg-[#0B0E11]/80 px-1.5 py-0.5 text-[10px] font-normal text-slate-500 border border-[#222834]">
                Ctrl+3
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => {
                setEditingRecord(null);
                setUtilityMode('basica');
                setActiveTab('basica');
              }}
              title="Calc. Básica (Ctrl+4)"
              className={`inline-flex items-center gap-1.5 rounded-full px-3 sm:px-4 py-1.5 text-xs sm:text-sm font-medium transition-all ${
                activeTab === 'basica'
                  ? 'bg-[#1D2330] text-slate-100 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Equal className="h-4 w-4" />
              <span>Calc. Básica</span>
              <kbd className="hidden lg:inline rounded bg-[#0B0E11]/80 px-1.5 py-0.5 text-[10px] font-normal text-slate-500 border border-[#222834]">
                Ctrl+4
              </kbd>
            </button>
          </nav>

          {/* Lembretes + Configurações */}
          <div className="flex items-center gap-2">
            <MatchReminderManager
              records={data.records}
              onDismissReminder={handleDismissReminder}
              onOpenRecordInApostas={(dateISO, recordId) => {
                setEditingRecord(null);
                setApostasDate(dateISO);
                setHighlightRecordId(recordId);
                setActiveTab('lancamentos');
              }}
            />

            <button
              type="button"
              onClick={() => setShowSettings(true)}
              title="Configurações e Backup"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#222834] bg-[#151921] px-3 py-2 text-xs font-medium text-slate-300 hover:border-slate-500 hover:text-white transition-colors"
            >
              <Settings className="h-4 w-4" />
              <span className="hidden md:inline">Configurações</span>
            </button>
          </div>
        </div>
      </header>

      {/* Conteúdo Principal */}
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        {activeTab === 'calendario' && (
          <CalendarDashboard
            records={data.records}
            goals={data.goals}
            defaultGoal={data.settings.defaultGoal}
            onUpdateGoal={handleUpdateGoal}
            onSettleLeg={handleSettleLeg}
            onSettleDuplo={handleSettleDuplo}
            onSettleManual={handleSettleManual}
            onEditInCalculator={handleEditInCalculator}
            onDeleteRecord={handleDeleteRecord}
            onNewBetOnDate={handleNewBetOnDate}
            onOpenDayInApostas={(dateISO) => {
              setApostasDate(dateISO);
              setActiveTab('lancamentos');
            }}
          />
        )}

        <div className={activeTab === 'calculadora' ? 'block' : 'hidden'}>
          <CalculatorView
            key={`${editingRecord?.id ?? 'new'}-${prefillDate ?? 'today'}`}
            defaultRounding={data.settings.defaultRounding}
            initialRecord={editingRecord}
            initialDate={prefillDate}
            onSaveRecord={handleSaveRecord}
            onCancelEdit={() => {
              setEditingRecord(null);
              setActiveTab('lancamentos');
            }}
            onOpenBasicCalc={() => {
              setUtilityMode('basica');
              setActiveTab('basica');
            }}
            onOpenConverter={() => {
              setUtilityMode('conversor');
              setActiveTab('basica');
            }}
          />
        </div>

        {activeTab === 'lancamentos' && (
          <HistoryView
            records={data.records}
            selectedDate={apostasDate}
            onChangeSelectedDate={setApostasDate}
            highlightRecordId={highlightRecordId}
            onClearHighlight={() => setHighlightRecordId(null)}
            onSettleLeg={handleSettleLeg}
            onSettleDuplo={handleSettleDuplo}
            onSettleManual={handleSettleManual}
            onEditInCalculator={handleEditInCalculator}
            onDeleteRecord={handleDeleteRecord}
          />
        )}

        <div className={activeTab === 'basica' ? 'block' : 'hidden'}>
          <div className="space-y-4">
            <div className="flex justify-center">
              <div className="inline-flex rounded-full border border-[#222834] bg-[#12151A] p-1">
                <button
                  type="button"
                  onClick={() => setUtilityMode('basica')}
                  className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-medium transition-colors ${
                    utilityMode === 'basica'
                      ? 'bg-[#1D2330] text-slate-100 shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Equal className="h-3.5 w-3.5" />
                  <span>Calculadora Básica</span>
                </button>
                <button
                  type="button"
                  onClick={() => setUtilityMode('conversor')}
                  className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-medium transition-colors ${
                    utilityMode === 'conversor'
                      ? 'bg-[#1D2330] text-slate-100 shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                  <span>Conversor de Moedas</span>
                </button>
              </div>
            </div>

            {utilityMode === 'basica' ? (
              <BasicCalculator variant="full" />
            ) : (
              <CurrencyConverter variant="full" />
            )}
          </div>
        </div>
      </main>

      {showSettings && (
        <SettingsModal
          data={data}
          onClose={() => setShowSettings(false)}
          onUpdateSettings={(patch) =>
            setData((prev) => ({
              ...prev,
              settings: { ...prev.settings, ...patch },
            }))
          }
          onImportData={(nextData) => setData(nextData)}
          onLoadDemo={() => setData(generateDemoData())}
          onClearAll={() => setData(createEmptyAppData())}
        />
      )}
    </div>
  );
}

export default App;
