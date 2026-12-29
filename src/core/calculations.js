import { BACKUP_REMINDER_MIN_TX } from './constants.js';
import {
  addDays,
  addMonths,
  clampDayToMonth,
  daysInMonth,
  diffDays,
  formatMonthLabel,
  getISOWeekKey,
  getMonthKeyFromDate,
  getTodayColombia,
  isValidISODate,
} from './colombia-time.js';
import { normalizeText } from './learning.js';

/**
 * Calculate ledger balance per account, available cash across non-credit accounts,
 * and debt across credit card accounts (never summing card debt into available funds).
 * Transfers move funds between accounts; paying a credit card from an asset account
 * decreases available cash and decreases card debt while keeping netWorth invariant.
 */
export function calculateAccountBalances(accounts = [], transactions = []) {
  const accountsById = new Map(accounts.map((a) => [a.id, a]));
  const byAccount = {};

  for (const acc of accounts) {
    if (acc.kind === 'credit' && acc.initialDebt !== undefined) {
      byAccount[acc.id] = -Math.abs(Math.round(Number(acc.initialDebt) || 0));
    } else {
      byAccount[acc.id] = Math.round(Number(acc.initialBalance) || 0);
    }
  }

  for (const tx of transactions) {
    const amount = Math.round(Number(tx.amount) || 0);
    if (amount <= 0) continue;

    if (tx.type === 'income') {
      if (tx.accountId in byAccount) byAccount[tx.accountId] += amount;
      else byAccount[tx.accountId] = amount;
    } else if (tx.type === 'expense') {
      if (tx.accountId in byAccount) byAccount[tx.accountId] -= amount;
      else byAccount[tx.accountId] = -amount;
    } else if (tx.type === 'transfer') {
      if (tx.accountId in byAccount) byAccount[tx.accountId] -= amount;
      else byAccount[tx.accountId] = -amount;
      if (tx.toAccountId) {
        if (tx.toAccountId in byAccount) byAccount[tx.toAccountId] += amount;
        else byAccount[tx.toAccountId] = amount;
      }
    }
  }

  const creditDebtByAccount = {};
  const creditOverpaymentByAccount = {};
  let totalAvailable = 0;
  let totalCreditDebt = 0;
  let totalCreditOverpayment = 0;

  for (const [accId, bal] of Object.entries(byAccount)) {
    const acc = accountsById.get(accId);
    if (acc?.kind === 'credit') {
      const debt = Math.max(0, -bal);
      const overpayment = Math.max(0, bal);
      creditDebtByAccount[accId] = debt;
      creditOverpaymentByAccount[accId] = overpayment;
      totalCreditDebt += debt;
      totalCreditOverpayment += overpayment;
    } else {
      totalAvailable += bal;
    }
  }

  const netWorth = totalAvailable - totalCreditDebt + totalCreditOverpayment;

  return {
    byAccount,
    creditDebtByAccount,
    creditOverpaymentByAccount,
    totalAvailable,
    totalBalance: totalAvailable,
    totalCreditDebt,
    totalCreditOverpayment,
    netWorth,
  };
}

/**
 * Filter monthly expenses for Dashboard charts (strictly excludes transfers/card payments).
 */
export function filterExpensesForDashboard(
  transactions = [],
  accounts = [],
  { monthKey, accountId = 'all', categoryId = 'all' } = {}
) {
  const accountsById = new Map(accounts.map((a) => [a.id, a]));
  return transactions.filter((tx) => {
    if (tx.type !== 'expense') return false;
    if (monthKey && getMonthKeyFromDate(tx.date) !== monthKey) return false;
    const amount = Math.round(Number(tx.amount) || 0);
    if (amount <= 0) return false;
    if (accountId === 'assets') {
      if (accountsById.get(tx.accountId)?.kind === 'credit') return false;
    } else if (accountId === 'credit') {
      if (accountsById.get(tx.accountId)?.kind !== 'credit') return false;
    } else if (accountId && accountId !== 'all') {
      if (tx.accountId !== accountId) return false;
    }
    if (categoryId && categoryId !== 'all') {
      const key = tx.categoryId || 'otros_gastos';
      if (key !== categoryId) return false;
    }
    return true;
  });
}

/**
 * Monthly summary (strictly excludes transfers).
 */
export function calculateMonthlySummary(transactions = [], monthKey, { maxDay = null } = {}) {
  let income = 0;
  let expense = 0;
  let count = 0;

  for (const tx of transactions) {
    if (getMonthKeyFromDate(tx.date) !== monthKey) continue;
    if (maxDay !== null) {
      const day = Number(String(tx.date || '').slice(8, 10));
      if (day > maxDay) continue;
    }
    if (tx.type === 'transfer') continue;
    const amount = Math.round(Number(tx.amount) || 0);
    if (tx.type === 'income') {
      income += amount;
      count += 1;
    } else if (tx.type === 'expense') {
      expense += amount;
      count += 1;
    }
  }

  return {
    monthKey,
    income,
    expense,
    net: income - expense,
    count,
  };
}

function calcPercentChange(currentVal, prevVal) {
  if (prevVal === 0) return null;
  return Math.round(((currentVal - prevVal) / prevVal) * 100);
}

export function compareWithPreviousMonth(transactions = [], monthKey, { todayColombia = getTodayColombia() } = {}) {
  const previousMonthKey = addMonths(monthKey, -1);
  const current = calculateMonthlySummary(transactions, monthKey);
  const previous = calculateMonthlySummary(transactions, previousMonthKey);

  let isMTD = false;
  let mtdDay = null;
  let cmpCurrent = current;
  let cmpPrevious = previous;

  if (isValidISODate(todayColombia) && todayColombia.slice(0, 7) === monthKey) {
    const [cy, cm, cd] = todayColombia.split('-').map(Number);
    const curMonthDays = daysInMonth(cy, cm);
    if (cd < curMonthDays) {
      const [py, pm] = previousMonthKey.split('-').map(Number);
      const prevMaxDay = Math.min(cd, daysInMonth(py, pm));
      isMTD = true;
      mtdDay = cd;
      cmpCurrent = calculateMonthlySummary(transactions, monthKey, { maxDay: cd });
      cmpPrevious = calculateMonthlySummary(transactions, previousMonthKey, { maxDay: prevMaxDay });
    }
  }

  return {
    current,
    previous,
    previousMonthKey,
    isMTD,
    mtdDay,
    expenseDelta: cmpCurrent.expense - cmpPrevious.expense,
    expensePercent: calcPercentChange(cmpCurrent.expense, cmpPrevious.expense),
    incomeDelta: cmpCurrent.income - cmpPrevious.income,
    incomePercent: calcPercentChange(cmpCurrent.income, cmpPrevious.income),
  };
}

export function calculateCategoryBreakdown(
  transactions = [],
  categories = [],
  monthKey,
  type = 'expense',
  { accountId = 'all', categoryId = 'all', accounts = [] } = {}
) {
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const totals = new Map();
  let grandTotal = 0;

  const sourceTxs = (type === 'expense' && ((accountId && accountId !== 'all') || (categoryId && categoryId !== 'all')))
    ? filterExpensesForDashboard(transactions, accounts, { monthKey, accountId, categoryId })
    : transactions.filter((tx) => tx.type === type && getMonthKeyFromDate(tx.date) === monthKey);

  for (const tx of sourceTxs) {
    const amount = Math.round(Number(tx.amount) || 0);
    if (amount <= 0) continue;
    const key = tx.categoryId || (type === 'income' ? 'otros_ingresos' : 'otros_gastos');
    totals.set(key, (totals.get(key) || 0) + amount);
    grandTotal += amount;
  }

  const items = [];
  for (const [catKey, total] of totals.entries()) {
    const cat = catMap.get(catKey) || {
      id: catKey,
      name: type === 'income' ? 'Otros ingresos' : 'Otros gastos',
      color: '#64748B',
      icon: 'tag',
    };
    items.push({
      categoryId: catKey,
      name: cat.name,
      color: cat.color,
      icon: cat.icon,
      total,
      percent: grandTotal > 0 ? Math.round((total / grandTotal) * 1000) / 10 : 0,
    });
  }

  items.sort((a, b) => b.total - a.total);
  return { items, grandTotal };
}

/**
 * Monthly expense breakdown by payment method (account or credit card).
 * Strictly excludes transfers and credit card bill payments to prevent double counting.
 */
export function calculatePaymentMethodBreakdown(
  transactions = [],
  accounts = [],
  monthKey,
  { accountId = 'all', categoryId = 'all' } = {}
) {
  const accMap = new Map(accounts.map((a) => [a.id, a]));
  const totals = new Map();
  let grandTotal = 0;
  let totalCount = 0;

  const filtered = filterExpensesForDashboard(transactions, accounts, { monthKey, accountId, categoryId });

  for (const tx of filtered) {
    const amount = Math.round(Number(tx.amount) || 0);
    if (amount <= 0) continue;
    const key = tx.accountId || 'efectivo';
    const prev = totals.get(key) || { total: 0, count: 0 };
    totals.set(key, { total: prev.total + amount, count: prev.count + 1 });
    grandTotal += amount;
    totalCount += 1;
  }

  const items = [];
  for (const [accKey, entry] of totals.entries()) {
    const acc = accMap.get(accKey) || {
      id: accKey,
      name: accKey,
      color: '#64748B',
      icon: 'wallet',
      kind: 'asset',
    };
    items.push({
      accountId: accKey,
      name: acc.name,
      color: acc.color || '#64748B',
      icon: acc.icon || (acc.kind === 'credit' ? 'credit-card' : 'wallet'),
      kind: acc.kind === 'credit' ? 'credit' : 'asset',
      total: entry.total,
      count: entry.count,
      percent: grandTotal > 0 ? Math.round((entry.total / grandTotal) * 1000) / 10 : 0,
    });
  }

  items.sort((a, b) => b.total - a.total);
  return { items, grandTotal, totalCount };
}

/**
 * Last 6 consecutive months ending at endMonthKey (oldest -> newest).
 */
export function calculateSixMonthEvolution(transactions = [], endMonthKey) {
  const buckets = new Map();
  const result = [];
  for (let i = 5; i >= 0; i -= 1) {
    const mk = addMonths(endMonthKey, -i);
    const entry = {
      monthKey: mk,
      label: formatMonthLabel(mk, true).split(' ')[0],
      fullLabel: formatMonthLabel(mk, false),
      income: 0,
      expense: 0,
      net: 0,
    };
    buckets.set(mk, entry);
    result.push(entry);
  }

  for (const tx of transactions) {
    if (tx.type === 'transfer') continue;
    const mk = getMonthKeyFromDate(tx.date);
    const bucket = buckets.get(mk);
    if (!bucket) continue;
    const amount = Math.round(Number(tx.amount) || 0);
    if (tx.type === 'income') bucket.income += amount;
    else if (tx.type === 'expense') bucket.expense += amount;
  }

  for (const entry of result) {
    entry.net = entry.income - entry.expense;
  }

  return result;
}

/**
 * Calculate monthly budget progress per category.
 * Status: 'exceeded' (>= 100%), 'warning' (>= 80%), 'ok' (< 80%).
 */
export function calculateBudgetStatuses(budgets = [], transactions = [], categories = [], monthKey) {
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const spentByCat = new Map();

  for (const tx of transactions) {
    if (tx.type !== 'expense') continue;
    if (getMonthKeyFromDate(tx.date) !== monthKey) continue;
    const amount = Math.round(Number(tx.amount) || 0);
    if (amount <= 0) continue;
    spentByCat.set(tx.categoryId, (spentByCat.get(tx.categoryId) || 0) + amount);
  }

  let totalLimit = 0;
  let totalSpent = 0;
  const items = [];

  for (const budget of budgets) {
    const limit = Math.round(Number(budget.monthlyLimit) || 0);
    if (limit <= 0) continue;
    const categoryId = budget.categoryId;
    const cat = catMap.get(categoryId) || {
      id: categoryId,
      name: categoryId,
      color: '#64748B',
      icon: 'tag',
    };
    const spent = spentByCat.get(categoryId) || 0;
    const ratio = spent / limit;
    const percent = Math.round(ratio * 100);
    let status = 'ok';
    if (ratio >= 1) status = 'exceeded';
    else if (ratio >= 0.8) status = 'warning';

    totalLimit += limit;
    totalSpent += spent;

    items.push({
      categoryId,
      name: cat.name,
      color: cat.color,
      icon: cat.icon,
      monthlyLimit: limit,
      spent,
      remaining: limit - spent,
      ratio,
      percent,
      status,
    });
  }

  // Sort exceeded/warning first, then highest ratio
  items.sort((a, b) => b.ratio - a.ratio);
  const alerts = items.filter((item) => item.status === 'warning' || item.status === 'exceeded');

  return {
    items,
    alerts,
    totalLimit,
    totalSpent,
    totalPercent: totalLimit > 0 ? Math.round((totalSpent / totalLimit) * 100) : 0,
  };
}

export function calculateGoalProgress(goal, todayColombia = getTodayColombia()) {
  const target = Math.max(1, Math.round(Number(goal.targetAmount) || 0));
  const saved = Math.max(0, Math.round(Number(goal.savedAmount) || 0));
  const remaining = Math.max(0, target - saved);
  const isCompleted = saved >= target;
  const percent = Math.min(100, Math.round((saved / target) * 100));

  let monthlyNeeded = null;
  let monthsRemaining = null;
  if (!isCompleted && goal.targetDate && isValidISODate(goal.targetDate)) {
    const daysLeft = diffDays(todayColombia, goal.targetDate);
    if (daysLeft <= 0) {
      monthsRemaining = 0;
      monthlyNeeded = remaining;
    } else {
      monthsRemaining = Math.max(1, Math.ceil(daysLeft / 30.4375));
      monthlyNeeded = Math.ceil(remaining / monthsRemaining);
    }
  }

  return {
    targetAmount: target,
    savedAmount: saved,
    remaining,
    percent,
    isCompleted,
    monthlyNeeded,
    monthsRemaining,
  };
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function isPeriodPaid(paidPeriods, periodKey) {
  if (!Array.isArray(paidPeriods)) return false;
  return paidPeriods.some((entry) => (typeof entry === 'string' ? entry === periodKey : entry?.periodKey === periodKey));
}

function computePeriodForRef(freq, dueDay, dueMonth, year, month, day) {
  if (freq === 'semanal') {
    const refIso = `${year}-${pad2(month)}-${pad2(day)}`;
    const periodKey = getISOWeekKey(refIso);
    const targetIsoWeekday = dueDay >= 1 && dueDay <= 7 ? dueDay : 1;
    const utcMid = new Date(Date.UTC(year, month - 1, day));
    const currentIsoWeekday = utcMid.getUTCDay() || 7;
    const dueDate = addDays(refIso, targetIsoWeekday - currentIsoWeekday);
    return { periodKey, dueDate };
  }
  if (freq === 'quincenal') {
    const isFirstHalf = day <= 15;
    const periodKey = `${year}-${pad2(month)}-Q${isFirstHalf ? '1' : '2'}`;
    if (isFirstHalf) {
      const clamped = Math.min(dueDay, 15);
      return { periodKey, dueDate: `${year}-${pad2(month)}-${pad2(clamped)}` };
    }
    const rawSecond = dueDay <= 15 ? dueDay + 15 : dueDay;
    const clamped = clampDayToMonth(year, month, rawSecond);
    return { periodKey, dueDate: `${year}-${pad2(month)}-${pad2(clamped)}` };
  }
  if (freq === 'anual') {
    const safeMonth = Math.max(1, Math.min(12, Number(dueMonth) || 1));
    const periodKey = `${year}`;
    const clamped = clampDayToMonth(year, safeMonth, dueDay);
    return { periodKey, dueDate: `${year}-${pad2(safeMonth)}-${pad2(clamped)}` };
  }
  const periodKey = `${year}-${pad2(month)}`;
  const clamped = clampDayToMonth(year, month, dueDay);
  return { periodKey, dueDate: `${year}-${pad2(month)}-${pad2(clamped)}` };
}

function computeNextPeriodRef(freq, year, month, day) {
  const refIso = `${year}-${pad2(month)}-${pad2(day)}`;
  if (freq === 'semanal') {
    const nextIso = addDays(refIso, 7);
    const [ny, nm, nd] = nextIso.split('-').map(Number);
    return [ny, nm, nd];
  }
  if (freq === 'quincenal') {
    if (day <= 15) return [year, month, 16];
    const nextMk = addMonths(`${year}-${pad2(month)}`, 1);
    const [ny, nm] = nextMk.split('-').map(Number);
    return [ny, nm, 1];
  }
  if (freq === 'anual') {
    return [year + 1, month, day];
  }
  const nextMk = addMonths(`${year}-${pad2(month)}`, 1);
  const [ny, nm] = nextMk.split('-').map(Number);
  return [ny, nm, 1];
}

/**
 * Determine current billing period, due date, and alert status for a recurring fixed payment.
 * Supports: 'mensual', 'quincenal', 'semanal', 'anual'.
 * When the current period is paid, also previews the next period if it falls within notifyDaysBefore.
 */
export function getRecurringDueInfo(item, todayColombia = getTodayColombia()) {
  const today = isValidISODate(todayColombia) ? todayColombia : getTodayColombia();
  const [y, m, d] = today.split('-').map(Number);
  const freq = item.frequency || 'mensual';
  const paidPeriods = Array.isArray(item.paidPeriods) ? item.paidPeriods : [];
  const notifyDays = Math.max(0, Math.min(30, Number(item.notifyDaysBefore ?? 3)));
  const dueDay = Math.max(1, Math.min(31, Number(item.dueDay) || 1));

  const { periodKey, dueDate } = computePeriodForRef(freq, dueDay, item.dueMonth, y, m, d);
  const isPaid = isPeriodPaid(paidPeriods, periodKey);
  const daysUntil = diffDays(today, dueDate);

  if (isPaid) {
    const [ny, nm, nd] = computeNextPeriodRef(freq, y, m, d);
    const next = computePeriodForRef(freq, dueDay, item.dueMonth, ny, nm, nd);
    const nextPaid = isPeriodPaid(paidPeriods, next.periodKey);
    const nextDaysUntil = diffDays(today, next.dueDate);
    if (!nextPaid && nextDaysUntil >= 0 && nextDaysUntil <= notifyDays) {
      return {
        periodKey: next.periodKey,
        dueDate: next.dueDate,
        daysUntil: nextDaysUntil,
        isPaid: false,
        status: nextDaysUntil === 0 ? 'due_today' : 'upcoming',
      };
    }
    return {
      periodKey,
      dueDate,
      daysUntil,
      isPaid: true,
      status: 'paid',
    };
  }

  let status = 'scheduled';
  if (daysUntil < 0) {
    status = 'overdue';
  } else if (daysUntil === 0) {
    status = 'due_today';
  } else if (daysUntil <= notifyDays) {
    status = 'upcoming';
  }

  return {
    periodKey,
    dueDate,
    daysUntil,
    isPaid: false,
    status,
  };
}

export function getRecurringAlerts(recurringList = [], todayColombia = getTodayColombia()) {
  const rank = { overdue: 0, due_today: 1, upcoming: 2 };
  const alerts = [];

  for (const item of recurringList) {
    if (item.active === false) continue;
    const dueInfo = getRecurringDueInfo(item, todayColombia);
    if (dueInfo.status === 'overdue' || dueInfo.status === 'due_today' || dueInfo.status === 'upcoming') {
      alerts.push({ item, dueInfo });
    }
  }

  alerts.sort((a, b) => {
    const rDiff = rank[a.dueInfo.status] - rank[b.dueInfo.status];
    if (rDiff !== 0) return rDiff;
    return a.dueInfo.daysUntil - b.dueInfo.daysUntil;
  });

  return alerts;
}

/**
 * Determine if the in-app backup reminder banner should be displayed.
 */
export function shouldShowBackupReminder(settings = {}, transactionsCount = 0, todayColombia = getTodayColombia()) {
  const intervalDays = Number(settings.backupReminderDays ?? 14);
  if (intervalDays <= 0 || transactionsCount <= 0) {
    return { show: false, reason: 'disabled_or_empty', daysSinceBackup: null };
  }

  if (settings.backupReminderSnoozedUntil && isValidISODate(settings.backupReminderSnoozedUntil)) {
    if (diffDays(todayColombia, settings.backupReminderSnoozedUntil) > 0) {
      return { show: false, reason: 'snoozed', daysSinceBackup: null };
    }
  }

  if (settings.lastBackupAt) {
    const backupDate = String(settings.lastBackupAt).slice(0, 10);
    if (isValidISODate(backupDate)) {
      const daysSince = diffDays(backupDate, todayColombia);
      if (daysSince >= intervalDays) {
        return { show: true, reason: 'interval_elapsed', daysSinceBackup: daysSince };
      }
      return { show: false, reason: 'recent_backup', daysSinceBackup: daysSince };
    }
  }

  // Never backed up
  if (transactionsCount >= BACKUP_REMINDER_MIN_TX) {
    return { show: true, reason: 'never_backed_up_count', daysSinceBackup: null };
  }

  if (settings.firstUsedAt) {
    const firstDate = String(settings.firstUsedAt).slice(0, 10);
    if (isValidISODate(firstDate)) {
      const daysUsed = diffDays(firstDate, todayColombia);
      if (daysUsed >= intervalDays) {
        return { show: true, reason: 'never_backed_up_time', daysSinceBackup: daysUsed };
      }
    }
  }

  return { show: false, reason: 'below_threshold', daysSinceBackup: null };
}

const searchHaystackCache = new WeakMap();

function getSearchHaystack(tx, categoriesMap, accountsMap) {
  const catName = tx.type === 'transfer'
    ? 'transferencia'
    : (categoriesMap[tx.categoryId]?.name || '');
  const srcName = accountsMap[tx.accountId]?.name || '';
  const dstName = tx.toAccountId ? (accountsMap[tx.toAccountId]?.name || '') : '';
  const sig = `${tx.note || ''}|${catName}|${srcName}|${dstName}|${tx.date || ''}`;
  const cached = searchHaystackCache.get(tx);
  if (cached && cached.sig === sig) return cached.haystack;
  const haystack = normalizeText(`${tx.note || ''} ${catName} ${srcName} ${dstName} ${tx.date || ''}`);
  searchHaystackCache.set(tx, { sig, haystack });
  return haystack;
}

/**
 * Filter and sort transactions (newest date first, then latest createdAt).
 */
export function filterTransactions(transactions = [], filters = {}, { categoriesMap = {}, accountsMap = {} } = {}) {
  const queryNorm = normalizeText(filters.query || '');
  const queryDigits = String(filters.query || '').replace(/\D+/g, '');
  const { type, categoryId, accountId, dateFrom, dateTo } = filters;

  const filtered = transactions.filter((tx) => {
    if (type && type !== 'all' && tx.type !== type) return false;

    if (categoryId && categoryId !== 'all') {
      if (categoryId === 'transferencia') {
        if (tx.type !== 'transfer') return false;
      } else if (tx.categoryId !== categoryId) {
        return false;
      }
    }

    if (accountId && accountId !== 'all') {
      const matchesSrc = tx.accountId === accountId;
      const matchesDst = tx.type === 'transfer' && tx.toAccountId === accountId;
      if (!matchesSrc && !matchesDst) return false;
    }

    if (dateFrom && isValidISODate(dateFrom) && tx.date < dateFrom) return false;
    if (dateTo && isValidISODate(dateTo) && tx.date > dateTo) return false;

    if (queryNorm || queryDigits) {
      const haystack = getSearchHaystack(tx, categoriesMap, accountsMap);
      const matchesText = queryNorm ? haystack.includes(queryNorm) : false;
      const matchesAmount = queryDigits.length >= 2 && String(Math.round(tx.amount || 0)).includes(queryDigits);
      if (!matchesText && !matchesAmount) return false;
    }

    return true;
  });

  const sortBy = filters.sortBy || 'date_desc';
  filtered.sort((a, b) => {
    if (sortBy === 'amount_desc') {
      const diff = (Number(b.amount) || 0) - (Number(a.amount) || 0);
      if (diff !== 0) return diff;
    } else if (sortBy === 'amount_asc') {
      const diff = (Number(a.amount) || 0) - (Number(b.amount) || 0);
      if (diff !== 0) return diff;
    }
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  });

  return filtered;
}

/**
 * Compute daily spending pace and projected month-end total.
 */
export function calculateMonthlyPace(
  transactions = [],
  monthKey,
  { totalBudgetLimit = 0, todayColombia = getTodayColombia() } = {}
) {
  const [y, m] = String(monthKey || '').split('-').map(Number);
  const daysTotal = y && m ? daysInMonth(y, m) : 30;
  const isCurrentMonth = isValidISODate(todayColombia) && todayColombia.slice(0, 7) === monthKey;
  const daysElapsed = isCurrentMonth
    ? Math.max(1, Math.min(daysTotal, Number(todayColombia.slice(8, 10))))
    : daysTotal;
  const daysRemaining = Math.max(0, daysTotal - daysElapsed);

  const summary = calculateMonthlySummary(transactions, monthKey);
  const spent = summary.expense;
  const dailyAverage = Math.round(spent / daysElapsed);
  const projectedTotal = isCurrentMonth ? Math.round(dailyAverage * daysTotal) : spent;
  const limit = Math.max(0, Math.round(Number(totalBudgetLimit) || 0));
  const dailyBudgetAvailable = limit > 0 && daysRemaining > 0
    ? Math.max(0, Math.round((limit - spent) / daysRemaining))
    : null;

  return {
    spent,
    daysElapsed,
    daysTotal,
    daysRemaining,
    isCurrentMonth,
    dailyAverage,
    projectedTotal,
    dailyBudgetAvailable,
  };
}

/**
 * Generate upcoming/overdue payment due alerts for visible credit cards with debt > 0 and paymentDueDay configured.
 */
export function getCreditCardDueAlerts(
  accounts = [],
  balances = {},
  todayColombia = getTodayColombia(),
  notifyDays = 5
) {
  const today = isValidISODate(todayColombia) ? todayColombia : getTodayColombia();
  const [y, m] = today.split('-').map(Number);
  const prevMk = addMonths(`${y}-${pad2(m)}`, -1);
  const nextMk = addMonths(`${y}-${pad2(m)}`, 1);
  const [py, pm] = prevMk.split('-').map(Number);
  const [ny, nm] = nextMk.split('-').map(Number);

  const alerts = [];
  for (const acc of accounts) {
    if (acc.hidden || acc.kind !== 'credit') continue;
    const dueDay = Number(acc.paymentDueDay);
    if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31) continue;
    const debt = Math.round(Number(balances?.creditDebtByAccount?.[acc.id]) || 0);
    if (debt <= 0) continue;

    const candidates = [
      `${py}-${pad2(pm)}-${pad2(clampDayToMonth(py, pm, dueDay))}`,
      `${y}-${pad2(m)}-${pad2(clampDayToMonth(y, m, dueDay))}`,
      `${ny}-${pad2(nm)}-${pad2(clampDayToMonth(ny, nm, dueDay))}`,
    ];

    let best = null;
    for (const dueDate of candidates) {
      const daysUntil = diffDays(today, dueDate);
      if (daysUntil >= -5 && daysUntil <= notifyDays) {
        if (!best || Math.abs(daysUntil) < Math.abs(best.daysUntil)) {
          best = { dueDate, daysUntil };
        }
      }
    }
    if (!best) continue;

    const status = best.daysUntil < 0 ? 'overdue' : best.daysUntil === 0 ? 'due_today' : 'upcoming';
    alerts.push({ account: acc, debt, dueDate: best.dueDate, daysUntil: best.daysUntil, status });
  }

  alerts.sort((a, b) => a.daysUntil - b.daysUntil);
  return alerts;
}
