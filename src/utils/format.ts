const MONTH_NAMES_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

const MONTH_SHORT_PT = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez',
];

export function formatBRL(value: number, showPlus = false): string {
  const safe = Number.isFinite(value) ? value : 0;
  const absFormatted = Math.abs(safe).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (safe < -0.005) {
    return `-R$ ${absFormatted}`;
  }
  const prefix = showPlus && safe > 0.005 ? '+' : '';
  return `${prefix}R$ ${absFormatted}`;
}

export function formatDecimalBR(value: number, decimals = 2): string {
  const safe = Number.isFinite(value) ? value : 0;
  return safe.toLocaleString('pt-BR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

/**
 * Formata valor compacto para células do calendário (+72, +320, -2,6).
 */
export function formatCalendarValue(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  if (Math.abs(safe) < 0.05) return '0';
  const sign = safe > 0 ? '+' : '-';
  const abs = Math.abs(safe);
  // Se tiver centavos significativos e valor menor que 100, mostra 1 casa decimal se não for inteiro
  const roundedInt = Math.round(abs);
  if (Math.abs(abs - roundedInt) < 0.05 || abs >= 100) {
    return `${sign}${roundedInt.toLocaleString('pt-BR')}`;
  }
  return `${sign}${abs.toLocaleString('pt-BR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })}`;
}

export function formatPercent(value: number, decimals = 2): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `${safe.toLocaleString('pt-BR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}%`;
}

/**
 * Aceita vírgula ou ponto ao digitar números (ex: "1.250,50" ou "250.00" ou "250,5").
 */
export function parseFlexibleNumber(raw: string): number {
  const cleaned = raw.trim().replace(/\s+/g, '');
  if (!cleaned) return 0;
  // Se tiver vírgula e ponto, assume ponto como milhar e vírgula como decimal
  let normalized = cleaned;
  if (cleaned.includes(',') && cleaned.includes('.')) {
    normalized = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (cleaned.includes(',')) {
    normalized = cleaned.replace(',', '.');
  }
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function formatDateBR(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function toISODateLocal(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTodayISO(): string {
  return toISODateLocal(new Date());
}

export function getMonthLabel(year: number, monthIndex: number): string {
  return `${MONTH_NAMES_PT[monthIndex]} ${year}`;
}

export function getMonthShortLabel(year: number, monthIndex: number): string {
  return `${MONTH_SHORT_PT[monthIndex]}/${String(year).slice(-2)}`;
}

export function getYearMonthKey(year: number, monthIndex: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
}
