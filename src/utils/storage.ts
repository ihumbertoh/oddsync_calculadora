import { AppData, AppSettings, SurebetRecord } from '../types/surebet';

const STORAGE_KEY = 'arbo_surebet_tracker_v1';

export const DEFAULT_SETTINGS: AppSettings = {
  defaultRounding: 0,
  defaultGoal: 2000,
};

export function createEmptyAppData(): AppData {
  return {
    version: 1,
    records: [],
    goals: {},
    settings: { ...DEFAULT_SETTINGS },
  };
}

export function loadAppData(): AppData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createEmptyAppData();
    const parsed = JSON.parse(raw) as Partial<AppData>;
    return normalizeAppData(parsed);
  } catch {
    return createEmptyAppData();
  }
}

export function saveAppData(data: AppData): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota issues gracefully
  }
}

export function normalizeAppData(parsed: Partial<AppData>): AppData {
  const records: SurebetRecord[] = Array.isArray(parsed.records)
    ? parsed.records.filter(
        (r): r is SurebetRecord =>
          Boolean(r && typeof r.id === 'string' && typeof r.event === 'string' && Array.isArray(r.legs))
      )
    : [];

  const goals: Record<string, number> = {};
  if (parsed.goals && typeof parsed.goals === 'object') {
    for (const [k, v] of Object.entries(parsed.goals)) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
        goals[k] = v;
      }
    }
  }

  const settings: AppSettings = {
    defaultRounding:
      parsed.settings?.defaultRounding === 1 ||
      parsed.settings?.defaultRounding === 5 ||
      parsed.settings?.defaultRounding === 10
        ? parsed.settings.defaultRounding
        : 0,
    defaultGoal:
      typeof parsed.settings?.defaultGoal === 'number' && parsed.settings.defaultGoal > 0
        ? parsed.settings.defaultGoal
        : 2000,
  };

  return {
    version: 1,
    records,
    goals,
    settings,
  };
}

export function exportAppDataJSON(data: AppData): void {
  const json = JSON.stringify(data, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const today = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `100calculator-backup-${today}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
