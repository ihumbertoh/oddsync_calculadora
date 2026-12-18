import { AppData, SurebetRecord } from '../types/surebet';
import { getYearMonthKey } from './format';

function makeLeg(
  id: string,
  bookmaker: string,
  stake: number,
  odd: number,
  type: 'back' | 'lay' = 'back'
) {
  return {
    id,
    bookmaker,
    stake,
    odd,
    type,
    commission: 0,
    cashback: 0,
    boost: 0,
    isLocked: false,
    isFreebet: false,
  };
}

function makeRecord(
  idx: number,
  event: string,
  eventDate: string,
  stakeA: number,
  oddA: number,
  bookA: string,
  stakeB: number,
  oddB: number,
  bookB: string,
  status: 'open' | 'settled',
  realizedProfit?: number
): SurebetRecord {
  const legAId = `demo-leg-${idx}-a`;
  const legBId = `demo-leg-${idx}-b`;
  const totalInvested = stakeA + stakeB;
  const profitA = stakeA * oddA - totalInvested;
  const profitB = stakeB * oddB - totalInvested;
  const est = (profitA + profitB) / 2;
  const roi = totalInvested > 0 ? (est / totalInvested) * 100 : 0;

  return {
    id: `demo-rec-${idx}`,
    event,
    eventDate,
    mode: 'arbitragem',
    legs: [
      { ...makeLeg(legAId, bookA, stakeA, oddA), isLocked: true },
      makeLeg(legBId, bookB, stakeB, oddB),
    ],
    totalInvested,
    estimatedProfit: Math.round(est * 100) / 100,
    roiPercent: Math.round(roi * 100) / 100,
    status,
    winningLegId: status === 'settled' ? legAId : undefined,
    realizedProfit: status === 'settled' ? realizedProfit ?? Math.round(profitA * 100) / 100 : undefined,
    createdAt: `${eventDate}T12:00:00.000Z`,
    settledAt: status === 'settled' ? `${eventDate}T21:00:00.000Z` : undefined,
  };
}

/**
 * Gera dados realistas de demonstração ancorados no mês atual (com dias verdes,
 * um dia levemente negativo, hoje misto realizado + em aberto, e dias futuros em aberto).
 */
export function generateDemoData(): AppData {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const todayDay = now.getDate();
  const ym = getYearMonthKey(year, month);
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const dateForDay = (d: number) =>
    `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

  const sampleEvents = [
    ['Real Ávila CF vs. Real Madrid', 'Bet365 — Mais de 1,5 1º tempo', 'Betano — 1º tempo Menos de 1,5'],
    ['Flamengo vs. Palmeiras', 'Superbet — Ambos Marcam Sim', 'Betfair — Ambos Marcam Não'],
    ['Arsenal vs. Liverpool', 'Betano — Over 2.5 Gols', 'Novibet — Under 2.5 Gols'],
    ['Lakers vs. Celtics', 'Bet365 — Lakers +4.5', 'Pinnacle — Celtics -4.5'],
    ['Alcaraz vs. Sinner', 'Betfair — Alcaraz Vence', 'Sportingbet — Sinner Vence'],
    ['Barcelona vs. Atlético', 'KTO — Mais de 9.5 Escanteios', 'Betano — Menos de 9.5 Escanteios'],
    ['Botafogo vs. São Paulo', 'Bet365 — Dupla Chance 1X', 'Superbet — Vitória Fora'],
    ['Bayern vs. Dortmund', 'Pinnacle — Over 3.0 AH', 'Bet365 — Under 3.0 AH'],
  ];

  // Lucros diários inspirados no calendário de referência
  const dailyTargets = [
    72, 164, 60, 73, 30, 122, 116, 86, 320.03, 171, 46, -2.6, 78, 103, 52, 41,
    55, 84, 68, 95, 42, 110, 63, 74, 88, 51, 92, 66, 79, 104, 85,
  ];

  const records: SurebetRecord[] = [];
  let idx = 1;

  for (let d = 1; d <= Math.min(todayDay, daysInMonth); d++) {
    const target = dailyTargets[(d - 1) % dailyTargets.length];
    const [ev, b1, b2] = sampleEvents[(d - 1) % sampleEvents.length];
    const iso = dateForDay(d);

    if (target < 0) {
      records.push(
        makeRecord(idx++, ev, iso, 250, 2.0, b1, 255, 1.94, b2, 'settled', target)
      );
    } else if (d === todayDay) {
      // Dia atual: uma realizada + uma ou duas em aberto
      records.push(
        makeRecord(idx++, ev, iso, 400, 2.05, b1, 379, 2.16, b2, 'settled', 41)
      );
      const [evOpen, o1, o2] = sampleEvents[(d + 2) % sampleEvents.length];
      records.push(
        makeRecord(idx++, evOpen, iso, 650, 2.12, o1, 648, 2.13, o2, 'open')
      );
    } else {
      // Divide em 2 lançamentos para ficar mais realista
      const part1 = Math.round((target * 0.58) * 100) / 100;
      const part2 = Math.round((target - part1) * 100) / 100;
      records.push(
        makeRecord(idx++, ev, iso, 500, 2.08, b1, 490, 2.12, b2, 'settled', part1)
      );
      const [ev2, b3, b4] = sampleEvents[(d + 3) % sampleEvents.length];
      records.push(
        makeRecord(idx++, ev2, iso, 350, 2.04, b3, 336, 2.13, b4, 'settled', part2)
      );
    }
  }

  // Até 3 dias futuros em aberto
  const openAmounts = [
    { offset: 1, s1: 220, o1: 2.05, s2: 220, o2: 2.05 },
    { offset: 2, s1: 250, o1: 2.04, s2: 248, o2: 2.06 },
    { offset: 3, s1: 480, o1: 2.10, s2: 478, o2: 2.11 },
  ];

  for (const item of openAmounts) {
    const fd = todayDay + item.offset;
    if (fd <= daysInMonth) {
      const [ev, b1, b2] = sampleEvents[(fd + 1) % sampleEvents.length];
      records.push(
        makeRecord(idx++, ev, dateForDay(fd), item.s1, item.o1, b1, item.s2, item.o2, b2, 'open')
      );
    }
  }

  return {
    version: 1,
    records,
    goals: {
      [ym]: 2000,
    },
    settings: {
      defaultRounding: 0,
      defaultGoal: 2000,
    },
  };
}
