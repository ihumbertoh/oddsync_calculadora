export type CalcMode = 'arbitragem' | 'duplo';
export type BetType = 'back' | 'lay';
export type RoundingStep = 0 | 1 | 5 | 10;
export type SurebetStatus = 'open' | 'settled';
export type LegCurrency = 'BRL' | 'USD' | 'USDT' | 'EUR';

export interface SubBookmakerEntry {
  id: string;
  bookmaker: string;
  stake: number;
}

export interface SurebetLeg {
  id: string;
  house?: string; // Casa de Aposta (ex: Bet365, SX.bet, 99PLAY, Chutesorte)
  bookmaker: string; // Mercado / Seleção (ex: Mais de 2,5)
  stake: number; // na moeda da perna (BRL, USD ou EUR)
  odd: number;
  type: BetType;
  currency?: LegCurrency; // padrão 'BRL'
  subEntries?: SubBookmakerEntry[]; // ex: VelvetSpin R$ 30 + Betarobet R$ 30
  commission: number; // % (0 - 100)
  cashback: number; // % (0 - 100)
  boost: number; // % (0 - 100)
  isLocked: boolean;
  isFreebet: boolean;
}

export interface EvaluatedLeg {
  leg: SurebetLeg;
  effectiveOdd: number;
  cashOutlay: number; // valor realmente desembolsado (0 se freebet, liability se lay)
  liability: number; // apenas para lay: stake * (odd - 1)
  profitIfWin: number; // lucro líquido da operação se esta perna vencer
}

export interface SurebetEvaluation {
  legs: EvaluatedLeg[];
  totalInvested: number;
  minProfit: number;
  maxProfit: number;
  avgProfit: number;
  roiPercent: number;
  hasImbalance: boolean;
  isValid: boolean;
}

export interface SurebetRecord {
  id: string;
  event: string;
  eventDate: string; // YYYY-MM-DD
  eventTime?: string; // HH:MM (horário local de início para lembrete -30min)
  reminderDismissed?: boolean;
  mode: CalcMode;
  targetLegId?: string;
  legs: SurebetLeg[];
  totalInvested: number;
  estimatedProfit: number;
  roiPercent: number;
  status: SurebetStatus;
  winningLegId?: string | 'manual' | 'void' | 'duplo' | 'lost';
  winningLegIds?: string[];
  realizedProfit?: number;
  notes?: string;
  createdAt: string;
  settledAt?: string;
}

export interface MonthlyGoals {
  [yearMonth: string]: number; // "2026-12": 2000
}

export interface AppSettings {
  defaultRounding: RoundingStep;
  defaultGoal: number;
}

export interface AppData {
  version: number;
  records: SurebetRecord[];
  goals: MonthlyGoals;
  settings: AppSettings;
}
