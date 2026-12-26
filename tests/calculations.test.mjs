import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_ACCOUNTS, DEFAULT_CATEGORIES } from '../src/core/constants.js';
import {
  calculateAccountBalances,
  calculateBudgetStatuses,
  calculateCategoryBreakdown,
  calculateGoalProgress,
  calculateMonthlySummary,
  calculateSixMonthEvolution,
  compareWithPreviousMonth,
  filterTransactions,
  getRecurringAlerts,
  getRecurringDueInfo,
  shouldShowBackupReminder,
} from '../src/core/calculations.js';

describe('calculateAccountBalances', () => {
  it('computes initial balances, income, expense, and keeps total invariant under transfers', () => {
    const byId = Object.fromEntries(DEFAULT_ACCOUNTS.map((a) => [a.id, a]));
    const accounts = [
      { ...byId.efectivo, initialBalance: 50000 },
      { ...byId.nequi, initialBalance: 100000 },
      { ...byId.daviplata, initialBalance: 25000 },
      { ...byId.banco, initialBalance: 1000000 },
    ];
    const transactions = [
      { id: '1', type: 'income', amount: 2000000, accountId: 'banco', categoryId: 'salario', date: '2026-12-01' },
      { id: '2', type: 'expense', amount: 15000, accountId: 'nequi', categoryId: 'alimentacion', date: '2026-12-02' },
      { id: '3', type: 'expense', amount: 8000, accountId: 'efectivo', categoryId: 'transporte', date: '2026-12-02' },
      { id: '4', type: 'transfer', amount: 300000, accountId: 'banco', toAccountId: 'nequi', date: '2026-12-03' },
      { id: '5', type: 'transfer', amount: 50000, accountId: 'nequi', toAccountId: 'daviplata', date: '2026-12-04' },
    ];

    const res = calculateAccountBalances(accounts, transactions);
    assert.equal(res.byAccount.efectivo, 42000);
    assert.equal(res.byAccount.nequi, 335000);
    assert.equal(res.byAccount.daviplata, 75000);
    assert.equal(res.byAccount.banco, 2700000);
    assert.equal(res.totalBalance, 3152000);

    // Without transfers total must be identical
    const withoutTransfers = calculateAccountBalances(accounts, transactions.slice(0, 3));
    assert.equal(withoutTransfers.totalBalance, res.totalBalance);

    // Hidden accounts still count toward totalBalance
    const withHidden = accounts.map((a) => (a.id === 'daviplata' ? { ...a, hidden: true } : a));
    assert.equal(calculateAccountBalances(withHidden, transactions).totalBalance, res.totalBalance);
  });
});

describe('monthly summary, MoM comparison, category breakdown, 6-month evolution', () => {
  const txs = [
    { id: 'a', type: 'income', amount: 3000000, accountId: 'banco', categoryId: 'salario', date: '2025-12-10' },
    { id: 'b', type: 'expense', amount: 500000, accountId: 'banco', categoryId: 'vivienda', date: '2025-12-15' },
    { id: 'c', type: 'income', amount: 3300000, accountId: 'banco', categoryId: 'salario', date: '2026-01-05' },
    { id: 'd', type: 'expense', amount: 400000, accountId: 'banco', categoryId: 'vivienda', date: '2026-01-10' },
    { id: 'e', type: 'expense', amount: 200000, accountId: 'nequi', categoryId: 'alimentacion', date: '2026-01-12' },
    { id: 'f', type: 'transfer', amount: 900000, accountId: 'banco', toAccountId: 'nequi', date: '2026-01-14' },
  ];

  it('excludes transfers from monthly summary', () => {
    const s = calculateMonthlySummary(txs, '2026-01');
    assert.equal(s.income, 3300000);
    assert.equal(s.expense, 600000);
    assert.equal(s.net, 2700000);
    assert.equal(s.count, 3);
  });

  it('handles January -> December year rollover in MoM comparison', () => {
    const cmp = compareWithPreviousMonth(txs, '2026-01');
    assert.equal(cmp.previousMonthKey, '2025-12');
    assert.equal(cmp.incomeDelta, 300000);
    assert.equal(cmp.incomePercent, 10);
    assert.equal(cmp.expenseDelta, 100000);
    assert.equal(cmp.expensePercent, 20);
  });

  it('returns null percentage when previous month has zero base', () => {
    const cmp = compareWithPreviousMonth(txs, '2025-12');
    assert.equal(cmp.previous.expense, 0);
    assert.equal(cmp.expensePercent, null);
    assert.equal(cmp.expenseDelta, 500000);
  });

  it('sorts category breakdown descending with accurate percentages', () => {
    const b = calculateCategoryBreakdown(txs, DEFAULT_CATEGORIES, '2026-01', 'expense');
    assert.equal(b.grandTotal, 600000);
    assert.equal(b.items.length, 2);
    assert.equal(b.items[0].categoryId, 'vivienda');
    assert.equal(b.items[0].percent, 66.7);
    assert.equal(b.items[1].categoryId, 'alimentacion');
    assert.equal(b.items[1].percent, 33.3);
  });

  it('computes 6 consecutive months across year boundary', () => {
    const evo = calculateSixMonthEvolution(txs, '2026-01');
    assert.equal(evo.length, 6);
    assert.deepEqual(
      evo.map((m) => m.monthKey),
      ['2025-08', '2025-09', '2025-10', '2025-11', '2025-12', '2026-01']
    );
    assert.equal(evo[4].income, 3000000);
    assert.equal(evo[5].expense, 600000);
  });
});

describe('calculateBudgetStatuses', () => {
  it('flags ok (<80%), warning (>=80%), and exceeded (>=100%) accurately', () => {
    const budgets = [
      { categoryId: 'alimentacion', monthlyLimit: 100000 }, // 79% -> ok
      { categoryId: 'transporte', monthlyLimit: 100000 },   // 80% -> warning
      { categoryId: 'mercado', monthlyLimit: 100000 },      // 99% -> warning
      { categoryId: 'servicios', monthlyLimit: 100000 },    // 100% -> exceeded
      { categoryId: 'entretenimiento', monthlyLimit: 100000 }, // 125% -> exceeded
    ];
    const txs = [
      { type: 'expense', categoryId: 'alimentacion', amount: 79000, date: '2026-12-05' },
      { type: 'expense', categoryId: 'transporte', amount: 80000, date: '2026-12-06' },
      { type: 'expense', categoryId: 'mercado', amount: 99000, date: '2026-12-07' },
      { type: 'expense', categoryId: 'servicios', amount: 100000, date: '2026-12-08' },
      { type: 'expense', categoryId: 'entretenimiento', amount: 125000, date: '2026-12-09' },
      { type: 'transfer', categoryId: 'alimentacion', amount: 500000, date: '2026-12-09' }, // ignored
    ];
    const res = calculateBudgetStatuses(budgets, txs, DEFAULT_CATEGORIES, '2026-12');
    const byId = Object.fromEntries(res.items.map((i) => [i.categoryId, i]));
    assert.equal(byId.alimentacion.status, 'ok');
    assert.equal(byId.transporte.status, 'warning');
    assert.equal(byId.mercado.status, 'warning');
    assert.equal(byId.servicios.status, 'exceeded');
    assert.equal(byId.entretenimiento.status, 'exceeded');
    assert.equal(res.alerts.length, 4);
  });
});

describe('goals, recurring payments, backup reminder, and filtering', () => {
  it('computes goal progress and suggested monthly pace', () => {
    const p = calculateGoalProgress(
      { targetAmount: 1000000, savedAmount: 400000, targetDate: '2027-03-26' },
      '2026-12-26'
    );
    assert.equal(p.percent, 40);
    assert.equal(p.remaining, 600000);
    assert.equal(p.isCompleted, false);
    assert.equal(p.monthsRemaining, 3);
    assert.equal(p.monthlyNeeded, 200000);

    const done = calculateGoalProgress({ targetAmount: 500000, savedAmount: 600000 }, '2026-12-26');
    assert.equal(done.isCompleted, true);
    assert.equal(done.percent, 100);
    assert.equal(done.remaining, 0);
  });

  it('clamps monthly day 31 in February and handles paid/overdue/due_today/upcoming/quincenal/semanal/anual', () => {
    const febInfo = getRecurringDueInfo(
      { frequency: 'mensual', dueDay: 31, notifyDaysBefore: 3, paidPeriods: [] },
      '2026-02-26'
    );
    assert.equal(febInfo.dueDate, '2026-02-28');
    assert.equal(febInfo.daysUntil, 2);
    assert.equal(febInfo.status, 'upcoming');

    const paid = getRecurringDueInfo(
      { frequency: 'mensual', dueDay: 26, notifyDaysBefore: 3, paidPeriods: ['2026-12'] },
      '2026-12-26'
    );
    assert.equal(paid.status, 'paid');
    assert.equal(paid.isPaid, true);

    const dueToday = getRecurringDueInfo(
      { frequency: 'mensual', dueDay: 26, notifyDaysBefore: 3, paidPeriods: [] },
      '2026-12-26'
    );
    assert.equal(dueToday.status, 'due_today');

    const overdue = getRecurringDueInfo(
      { frequency: 'mensual', dueDay: 20, notifyDaysBefore: 3, paidPeriods: [] },
      '2026-12-26'
    );
    assert.equal(overdue.status, 'overdue');

    const quin = getRecurringDueInfo(
      { frequency: 'quincenal', dueDay: 15, notifyDaysBefore: 5, paidPeriods: [] },
      '2026-12-26'
    );
    assert.equal(quin.periodKey, '2026-12-Q2');
    assert.equal(quin.dueDate, '2026-12-30');
    assert.equal(quin.status, 'upcoming');

    const sem = getRecurringDueInfo(
      { frequency: 'semanal', dueDay: 7, notifyDaysBefore: 3, paidPeriods: [] },
      '2026-12-26' // Saturday
    );
    assert.equal(sem.dueDate, '2026-12-27');
    assert.equal(sem.status, 'upcoming');

    const anual = getRecurringDueInfo(
      { frequency: 'anual', dueMonth: 12, dueDay: 28, notifyDaysBefore: 5, paidPeriods: [] },
      '2026-12-26'
    );
    assert.equal(anual.periodKey, '2026');
    assert.equal(anual.dueDate, '2026-12-28');
    assert.equal(anual.status, 'upcoming');

    const alerts = getRecurringAlerts([
      { id: '1', name: 'A', frequency: 'mensual', dueDay: 28, notifyDaysBefore: 3, active: true, paidPeriods: [] },
      { id: '2', name: 'B', frequency: 'mensual', dueDay: 20, notifyDaysBefore: 3, active: true, paidPeriods: [] },
      { id: '3', name: 'C', frequency: 'mensual', dueDay: 20, notifyDaysBefore: 3, active: false, paidPeriods: [] },
    ], '2026-12-26');
    assert.deepEqual(alerts.map((a) => a.item.id), ['2', '1']);
  });

  it('evaluates backup reminders correctly', () => {
    assert.equal(shouldShowBackupReminder({ backupReminderDays: 0 }, 20, '2026-12-26').show, false);
    assert.equal(shouldShowBackupReminder({ backupReminderDays: 14 }, 0, '2026-12-26').show, false);
    assert.equal(shouldShowBackupReminder({ backupReminderDays: 14, lastBackupAt: null }, 5, '2026-12-26').show, true);
    assert.equal(
      shouldShowBackupReminder(
        { backupReminderDays: 14, lastBackupAt: null, backupReminderSnoozedUntil: '2026-12-30' },
        10,
        '2026-12-26'
      ).show,
      false
    );
    assert.equal(
      shouldShowBackupReminder({ backupReminderDays: 14, lastBackupAt: '2026-12-10T10:00:00-05:00' }, 3, '2026-12-26').show,
      true
    );
    assert.equal(
      shouldShowBackupReminder({ backupReminderDays: 14, lastBackupAt: '2026-12-20T10:00:00-05:00' }, 10, '2026-12-26').show,
      false
    );
  });

  it('filters transactions by query, type, category, account (including transfer destination), and dates', () => {
    const accountsMap = Object.fromEntries(DEFAULT_ACCOUNTS.map((a) => [a.id, a]));
    const categoriesMap = Object.fromEntries(DEFAULT_CATEGORIES.map((c) => [c.id, c]));
    const list = [
      { id: '1', type: 'expense', amount: 15000, categoryId: 'alimentacion', accountId: 'nequi', date: '2026-12-25', note: 'Almuerzo corrientazo', createdAt: '2026-12-25T12:00:00-05:00' },
      { id: '2', type: 'transfer', amount: 100000, categoryId: 'transferencia', accountId: 'banco', toAccountId: 'nequi', date: '2026-12-26', note: 'Recarga Nequi', createdAt: '2026-12-26T09:00:00-05:00' },
      { id: '3', type: 'expense', amount: 8000, categoryId: 'transporte', accountId: 'efectivo', date: '2026-12-24', note: 'Bus al trabajo', createdAt: '2026-12-24T08:00:00-05:00' },
    ];

    assert.equal(filterTransactions(list, { accountId: 'nequi' }, { accountsMap, categoriesMap }).length, 2);
    assert.deepEqual(
      filterTransactions(list, { query: 'bus' }, { accountsMap, categoriesMap }).map((x) => x.id),
      ['3']
    );
    assert.deepEqual(
      filterTransactions(list, { dateFrom: '2026-12-25', dateTo: '2026-12-26' }, { accountsMap, categoriesMap }).map((x) => x.id),
      ['2', '1']
    );
    assert.deepEqual(
      filterTransactions(list, { categoryId: 'alimentacion' }, { accountsMap, categoriesMap }).map((x) => x.id),
      ['1']
    );
  });
});
