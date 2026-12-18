import { describe, expect, it } from 'vitest';
import { amountInWords, balanceOf, csvCell, fmtMoney, overdueInfo, percentAmount, signed, toCsv } from '../src/lib/money.js';

describe('montants', () => {
  it('formate en FCFA avec espaces simples', () => {
    expect(fmtMoney(1250000)).toBe('1 250 000 FCFA'); expect(fmtMoney(0)).toBe('0 FCFA'); expect(fmtMoney(999)).toBe('999 FCFA');
  });
  it('écrit les montants en lettres', () => {
    const c: [number, string][] = [[0, 'zéro'], [1, 'un'], [16, 'seize'], [17, 'dix-sept'], [21, 'vingt et un'], [71, 'soixante et onze'], [80, 'quatre-vingts'],
      [81, 'quatre-vingt-un'], [91, 'quatre-vingt-onze'], [100, 'cent'], [101, 'cent un'], [200, 'deux cents'], [280, 'deux cent quatre-vingts'], [1000, 'mille'], [1500, 'mille cinq cents'],
      [80000, 'quatre-vingt mille'], [200000, 'deux cents mille'.replace('deux cents mille', 'deux cent mille')], [2000000, 'deux millions'], [1250000, 'un million deux cent cinquante mille'],
      [350500, 'trois cent cinquante mille cinq cents']];
    for (const [n, w] of c) expect(amountInWords(n), String(n)).toBe(w);
    expect(() => amountInWords(-1)).toThrow(); expect(() => amountInWords(1.5)).toThrow();
  });
  it('remises en pourcentage arrondies à l\'entier inférieur', () => {
    expect(percentAmount(100000, 10)).toBe(10000); expect(percentAmount(33333, 10)).toBe(3333); expect(percentAmount(5, 50)).toBe(2);
  });
  it('signe des écritures et solde', () => {
    expect(signed('DEBIT', 100)).toBe(100); expect(signed('CREDIT', 40)).toBe(-40); expect(signed('REMISE', 10)).toBe(-10);
    expect(signed('REMBOURSEMENT', 40)).toBe(40); expect(signed('CORRECTION', -5)).toBe(-5); expect(() => signed('X', 1)).toThrow();
    expect(balanceOf([{ kind: 'DEBIT', amount: 100 }, { kind: 'CREDIT', amount: 40 }, { kind: 'REMISE', amount: 10 }, { kind: 'REMBOURSEMENT', amount: 40 }])).toBe(90);
  });
  it('CSV : échappement et protection contre les formules', () => {
    expect(csvCell('=1+1')).toBe("'=1+1"); expect(csvCell('a;b')).toBe('"a;b"'); expect(csvCell('dit "oui"')).toBe('"dit ""oui"""'); expect(csvCell(null)).toBe('');
    expect(toCsv([['a', 1]]).startsWith('\uFEFF')).toBe(true);
  });
});

describe('retards', () => {
  const base = { total: 100000, outstanding: 100000, installments: [], moratoriums: [], today: '2026-10-15' };
  it('sans échéancier : tout le solde est en retard après la date limite', () => {
    expect(overdueInfo({ ...base, dueDate: '2026-10-01' }).overdue).toBe(100000);
    expect(overdueInfo({ ...base, dueDate: '2026-10-15' }).overdue).toBe(0); // le jour même n'est pas en retard
    expect(overdueInfo({ ...base, dueDate: null }).overdue).toBe(0);
    expect(overdueInfo({ ...base, outstanding: 0, dueDate: '2026-10-01' }).overdue).toBe(0);
  });
  it('un moratoire actif repousse la date limite, un moratoire annulé non', () => {
    const m = (status: string) => [{ planId: null, newDueDate: '2026-11-30', status }];
    expect(overdueInfo({ ...base, dueDate: '2026-10-01', moratoriums: m('ACTIF') })).toMatchObject({ overdue: 0, effectiveDueDate: '2026-11-30' });
    expect(overdueInfo({ ...base, dueDate: '2026-10-01', moratoriums: m('ANNULE') }).overdue).toBe(100000);
    expect(overdueInfo({ ...base, today: '2026-12-01', dueDate: '2026-10-01', moratoriums: m('ACTIF') }).overdue).toBe(100000);
  });
  it('avec échéancier : seules les échéances échues non couvertes sont en retard', () => {
    const installments = [{ id: 'a', dueDate: '2026-09-30', amount: 40000 }, { id: 'b', dueDate: '2026-10-10', amount: 30000 }, { id: 'c', dueDate: '2026-12-01', amount: 30000 }];
    expect(overdueInfo({ ...base, installments, dueDate: null }).overdue).toBe(70000);
    expect(overdueInfo({ ...base, installments, dueDate: null, outstanding: 70000 }).overdue).toBe(40000); // 30 000 déjà payés
    expect(overdueInfo({ ...base, installments, dueDate: null, outstanding: 60000 }).overdue).toBe(30000);
    expect(overdueInfo({ ...base, installments, dueDate: null, outstanding: 60000 }).effectiveDueDate).toBe('2026-12-01');
    // moratoire sur l'échéance b uniquement
    const r = overdueInfo({ ...base, installments, dueDate: null, moratoriums: [{ planId: 'b', newDueDate: '2026-11-15', status: 'ACTIF' }] });
    expect(r.overdue).toBe(40000); expect(r.installments.find((p) => p.id === 'b')?.effectiveDate).toBe('2026-11-15');
  });
});
