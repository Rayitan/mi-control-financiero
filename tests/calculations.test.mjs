import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_ACCOUNTS, DEFAULT_CATEGORIES } from '../src/core/constants.js';
import {
  calculateAccountBalances,
  calculateBudgetStatuses,
  calculateCategoryBreakdown,
  calculateGoalProgress,
  calculateMonthlySummary,
  calculatePaymentMethodBreakdown,
  calculateSixMonthEvolution,
  compareWithPreviousMonth,
  filterExpensesForDashboard,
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
      { id: 'daviplata', name: 'Daviplata', kind: 'asset', initialBalance: 25000, hidden: false },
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
    assert.equal(res.totalAvailable, 3152000);
    assert.equal(res.totalBalance, 3152000);
    assert.equal(res.totalCreditDebt, 0);

    // Without transfers total must be identical
    const withoutTransfers = calculateAccountBalances(accounts, transactions.slice(0, 3));
    assert.equal(withoutTransfers.totalBalance, res.totalBalance);

    // Hidden accounts still count toward totalBalance
    const withHidden = accounts.map((a) => (a.id === 'daviplata' ? { ...a, hidden: true } : a));
    assert.equal(calculateAccountBalances(withHidden, transactions).totalBalance, res.totalBalance);
  });

  it('tracks credit card debt separately from available balance and keeps netWorth invariant on bill payments', () => {
    const accounts = DEFAULT_ACCOUNTS.map((a) => {
      if (a.id === 'nequi') return { ...a, initialBalance: 500000 };
      if (a.id === 'banco') return { ...a, initialBalance: 1000000 };
      if (a.id === 'tc_bancolombia') return { ...a, initialBalance: -250000 }; // initial debt $250.000
      return { ...a, initialBalance: 0 };
    });

    const txs = [
      // Purchase on TC Bancolombia: expense + rises debt, does NOT touch totalAvailable
      { id: 'p1', type: 'expense', amount: 120000, accountId: 'tc_bancolombia', categoryId: 'mercado', date: '2026-12-10' },
      // Purchase on TC Nu: expense + rises debt
      { id: 'p2', type: 'expense', amount: 200000, accountId: 'tc_nu', categoryId: 'ropa', date: '2026-12-11' },
      // Pay TC Nu from Nequi: transfer -> drops available by 200k AND drops debt by 200k (NOT an expense!)
      { id: 'pay1', type: 'transfer', amount: 200000, accountId: 'nequi', toAccountId: 'tc_nu', date: '2026-12-12' },
      // Cash refund to TC Bancolombia: reduces debt
      { id: 'ref1', type: 'income', amount: 50000, accountId: 'tc_bancolombia', categoryId: 'otros_ingresos', date: '2026-12-13' },
    ];

    const res = calculateAccountBalances(accounts, txs);
    assert.equal(res.byAccount.nequi, 300000);
    assert.equal(res.byAccount.banco, 1000000);
    assert.equal(res.totalAvailable, 1300000);
    assert.equal(res.totalBalance, 1300000); // never sums debt into available cash!
    assert.equal(res.creditDebtByAccount.tc_bancolombia, 320000); // 250k + 120k - 50k
    assert.equal(res.creditDebtByAccount.tc_nu, 0); // 200k - 200k
    assert.equal(res.totalCreditDebt, 320000);
    assert.equal(res.netWorth, 980000); // 1.300.000 - 320.000

    // Compare netWorth before and after bill payment: invariant!
    const beforePay = calculateAccountBalances(accounts, [txs[0], txs[1], txs[3]]);
    assert.equal(beforePay.netWorth, res.netWorth);
    assert.equal(beforePay.totalAvailable, 1500000);
    assert.equal(beforePay.totalCreditDebt, 520000);

    // Monthly expenses strictly exclude card payment transfer
    const summary = calculateMonthlySummary(txs, '2026-12');
    assert.equal(summary.expense, 320000);
    assert.equal(summary.income, 50000);

    // Overpayment handling
    const over = calculateAccountBalances(
      [{ id: 'tc_nu', name: 'Tarjeta Nu', kind: 'credit', initialBalance: 0 }],
      [{ id: 'o1', type: 'transfer', amount: 100000, accountId: 'nequi', toAccountId: 'tc_nu', date: '2026-12-14' }]
    );
    assert.equal(over.creditDebtByAccount.tc_nu, 0);
    assert.equal(over.creditOverpaymentByAccount.tc_nu, 100000);
    assert.equal(over.totalCreditOverpayment, 100000);
  });

  it('computes Dashboard payment method breakdown and filtered category breakdown excluding transfers', () => {
    const txs = [
      { id: '1', type: 'expense', amount: 120000, accountId: 'tc_bancolombia', categoryId: 'mercado', date: '2026-12-05' },
      { id: '2', type: 'expense', amount: 30000, accountId: 'tc_nu', categoryId: 'alimentacion', date: '2026-12-06' },
      { id: '3', type: 'expense', amount: 50000, accountId: 'nequi', categoryId: 'alimentacion', date: '2026-12-07' },
      { id: '4', type: 'transfer', amount: 200000, accountId: 'nequi', toAccountId: 'tc_nu', date: '2026-12-08' },
    ];

    assert.equal(filterExpensesForDashboard(txs, DEFAULT_ACCOUNTS, { monthKey: '2026-12', accountId: 'credit' }).length, 2);
    assert.equal(filterExpensesForDashboard(txs, DEFAULT_ACCOUNTS, { monthKey: '2026-12', accountId: 'assets' }).length, 1);

    const pmAll = calculatePaymentMethodBreakdown(txs, DEFAULT_ACCOUNTS, '2026-12');
    assert.equal(pmAll.grandTotal, 200000);
    assert.equal(pmAll.items[0].accountId, 'tc_bancolombia');
    assert.equal(pmAll.items[0].percent, 60);
    assert.equal(pmAll.items[1].accountId, 'nequi');
    assert.equal(pmAll.items[2].accountId, 'tc_nu');

    const catCredit = calculateCategoryBreakdown(txs, DEFAULT_CATEGORIES, '2026-12', 'expense', {
      accountId: 'credit',
      accounts: DEFAULT_ACCOUNTS,
    });
    assert.equal(catCredit.grandTotal, 150000);
    assert.deepEqual(catCredit.items.map((i) => i.categoryId), ['mercado', 'alimentacion']);

    const pmAlim = calculatePaymentMethodBreakdown(txs, DEFAULT_ACCOUNTS, '2026-12', { categoryId: 'alimentacion' });
    assert.equal(pmAlim.grandTotal, 80000);
    assert.deepEqual(pmAlim.items.map((i) => i.accountId), ['nequi', 'tc_nu']);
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

  it('compares current incomplete month fairly using MTD (days 1..today) and handles paid recurring rollover across year boundary', () => {
    const mtdTxs = [
      { id: 'p1', type: 'expense', amount: 100000, accountId: 'nequi', categoryId: 'mercado', date: '2026-11-03' },
      { id: 'p2', type: 'expense', amount: 500000, accountId: 'nequi', categoryId: 'vivienda', date: '2026-11-25' },
      { id: 'c1', type: 'expense', amount: 120000, accountId: 'nequi', categoryId: 'mercado', date: '2026-12-04' },
    ];
    // Today is 2026-12-05 -> compares 1..5 Dec (120k) vs 1..5 Nov (100k), NOT 600k!
    const mtdCmp = compareWithPreviousMonth(mtdTxs, '2026-12', { todayColombia: '2026-12-05' });
    assert.equal(mtdCmp.isMTD, true);
    assert.equal(mtdCmp.mtdDay, 5);
    assert.equal(mtdCmp.expenseDelta, 20000);
    assert.equal(mtdCmp.expensePercent, 20);
    assert.equal(mtdCmp.previous.expense, 600000); // full month preserved

    // Viewing past month uses full-month comparison
    const fullCmp = compareWithPreviousMonth(mtdTxs, '2026-11', { todayColombia: '2026-12-05' });
    assert.equal(fullCmp.isMTD, false);
    assert.equal(fullCmp.mtdDay, null);

    // Recurring paid on Dec 2026 with dueDay=1 and notifyDaysBefore=3 must alert upcoming on Dec 30
    const nextAlert = getRecurringDueInfo(
      { frequency: 'mensual', dueDay: 1, notifyDaysBefore: 3, paidPeriods: ['2026-12'] },
      '2026-12-30'
    );
    assert.equal(nextAlert.periodKey, '2027-01');
    assert.equal(nextAlert.dueDate, '2027-01-01');
    assert.equal(nextAlert.daysUntil, 2);
    assert.equal(nextAlert.isPaid, false);
    assert.equal(nextAlert.status, 'upcoming');

    // Paid on Dec 2026 with dueDay=15 stays paid on Dec 20 (outside notify window)
    const staysPaid = getRecurringDueInfo(
      { frequency: 'mensual', dueDay: 15, notifyDaysBefore: 3, paidPeriods: [{ periodKey: '2026-12', amount: 100000 }] },
      '2026-12-20'
    );
    assert.equal(staysPaid.status, 'paid');
    assert.equal(staysPaid.isPaid, true);
  });
});

import { calculateMonthlyPace, getCreditCardDueAlerts } from '../src/core/calculations.js';

describe('Wave B: monthly pace, credit card due alerts, and history sortBy', () => {
  it('computes dailyAverage, projection, and dailyBudgetAvailable', () => {
    const txs = [
      { type: 'expense', amount: 100000, date: '2026-12-01' },
      { type: 'expense', amount: 200000, date: '2026-12-05' },
      { type: 'transfer', amount: 500000, date: '2026-12-05' },
    ];
    const pace = calculateMonthlyPace(txs, '2026-12', {
      todayColombia: '2026-12-10',
      totalBudgetLimit: 1000000,
    });
    assert.equal(pace.daysElapsed, 10);
    assert.equal(pace.daysTotal, 31);
    assert.equal(pace.daysRemaining, 21);
    assert.equal(pace.dailyAverage, 30000);
    assert.equal(pace.projectedTotal, 930000);
    assert.equal(pace.dailyBudgetAvailable, Math.round(700000 / 21));
  });

  it('returns credit card payment due alerts within 5 days when card has debt', () => {
    const accounts = [
      { id: 'tc_a', name: 'TC A', kind: 'credit', paymentDueDay: 30, hidden: false },
      { id: 'tc_b', name: 'TC B', kind: 'credit', paymentDueDay: 28, hidden: false },
      { id: 'tc_c', name: 'TC C', kind: 'credit', paymentDueDay: 15, hidden: false },
    ];
    const alerts = getCreditCardDueAlerts(
      accounts,
      { creditDebtByAccount: { tc_a: 250000, tc_b: 0, tc_c: 50000 } },
      '2026-12-27',
      5
    );
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0].account.id, 'tc_a');
    assert.equal(alerts[0].daysUntil, 3);
    assert.equal(alerts[0].debt, 250000);
  });

  it('sorts filtered transactions by amount_desc and amount_asc', () => {
    const accountsMap = Object.fromEntries(DEFAULT_ACCOUNTS.map((a) => [a.id, a]));
    const categoriesMap = Object.fromEntries(DEFAULT_CATEGORIES.map((c) => [c.id, c]));
    const list = [
      { id: 'a', type: 'expense', amount: 25000, categoryId: 'alimentacion', accountId: 'nequi', date: '2026-12-20' },
      { id: 'b', type: 'expense', amount: 5000, categoryId: 'transporte', accountId: 'efectivo', date: '2026-12-22' },
      { id: 'c', type: 'expense', amount: 120000, categoryId: 'mercado', accountId: 'nequi', date: '2026-12-21' },
    ];
    assert.deepEqual(
      filterTransactions(list, { sortBy: 'amount_desc' }, { accountsMap, categoriesMap }).map((x) => x.id),
      ['c', 'a', 'b']
    );
    assert.deepEqual(
      filterTransactions(list, { sortBy: 'amount_asc' }, { accountsMap, categoriesMap }).map((x) => x.id),
      ['b', 'a', 'c']
    );
  });
});
