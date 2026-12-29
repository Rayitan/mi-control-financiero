import { DEFAULT_SETTINGS, TRANSFER_CATEGORY_ID } from '../core/constants.js';
import { addDays, getColombiaISO, getCurrentMonthColombia, getTodayColombia } from '../core/colombia-time.js';
import { buildLearnedRules } from '../core/learning.js';
import { getRecurringDueInfo } from '../core/calculations.js';
import {
  findPotentialDuplicate,
  validateAccount,
  validateBudget,
  validateCategory,
  validateGoal,
  validateRecurring,
  validateTransaction,
} from '../core/validation.js';
import {
  clearAllUserData,
  deleteBudgetRecord,
  deleteGoalRecord,
  deleteLearnedRuleRecord,
  deleteRecurringRecord,
  deleteTransactionRecord,
  buildBackupPayload,
  exportFullBackup,
  importFullBackup,
  markBackupCompleted,
  importTransactionsMerge,
  initRepository,
  saveAccountRecord,
  saveBudgetRecord,
  saveCategoryRecord,
  saveGoalRecord,
  saveLearnedRulesBatch,
  saveRecurringRecord,
  saveSettingsRecord,
  saveTransactionRecord,
  saveTransactionsBatchRecords,
} from '../db/repository.js';

function createId(prefix) {
  const rand = typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID().slice(0, 8)
    : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`;
}

export function createSubmissionToken() {
  return createId('sub');
}

const listeners = new Set();
const inFlightTokens = new Set();
const completedTokens = new Set();
const undoStack = new Map();
const recurringUndoStack = new Map();
const TAB_ID = createId('tab');
const syncChannel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('mis-finanzas-sync') : null;
let syncingFromRemote = false;

if (syncChannel) {
  syncChannel.addEventListener('message', async (event) => {
    const msg = event?.data;
    if (!msg || msg.type !== 'state-changed' || msg.tabId === TAB_ID) return;
    if (syncingFromRemote) return;
    syncingFromRemote = true;
    try {
      const data = await initRepository();
      state = { ...state, ...data, ready: true };
      notify('sync', { fromRemote: true });
    } catch (err) {
      console.warn('Multi-tab sync reload failed:', err);
    } finally {
      syncingFromRemote = false;
    }
  });
}

const PERSISTED_REASONS = new Set([
  'transactions',
  'accounts',
  'categories',
  'budgets',
  'goals',
  'recurring',
  'learnedRules',
  'settings',
  'import',
  'reset',
]);

let state = {
  ready: false,
  activeTab: 'inicio',
  selectedMonth: getCurrentMonthColombia(),
  budgetSection: 'presupuestos', // 'presupuestos' | 'metas' | 'pagos'
  historyFilters: {
    query: '',
    type: 'all',
    accountId: 'all',
    categoryId: 'all',
    datePreset: 'all',
    dateFrom: '',
    dateTo: '',
    sortBy: 'date_desc',
  },
  dashboardFilters: {
    accountId: 'all', // 'all' | 'assets' | 'credit' | <accountId>
    categoryId: 'all',
  },
  accounts: [],
  categories: [],
  transactions: [],
  budgets: [],
  goals: [],
  recurring: [],
  learnedRules: [],
  settings: { ...DEFAULT_SETTINGS },
  storagePersistence: {
    supported: false,
    persisted: false,
    status: 'checking',
    usageBytes: null,
    quotaBytes: null,
  },
  swUpdateWaiting: false,
};

function notify(reason = 'update', { fromRemote = false } = {}) {
  for (const listener of listeners) {
    try {
      listener(state, reason);
    } catch (err) {
      console.error('State listener error:', err);
    }
  }
  if (!fromRemote && syncChannel && PERSISTED_REASONS.has(reason)) {
    try {
      syncChannel.postMessage({ type: 'state-changed', tabId: TAB_ID, reason });
    } catch {
      // Ignore closed channel
    }
  }
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getState() {
  return state;
}

export function getMaps() {
  return {
    accountsMap: Object.fromEntries(state.accounts.map((a) => [a.id, a])),
    categoriesMap: Object.fromEntries(state.categories.map((c) => [c.id, c])),
  };
}

export function getVisibleAccounts(accounts = state.accounts) {
  return accounts.filter((a) => !a.hidden);
}

export function getVisibleCategories(type = null, categories = state.categories) {
  return categories.filter((c) => !c.hidden && (!type || c.type === type));
}

export function setStoragePersistence(info) {
  state = { ...state, storagePersistence: { ...state.storagePersistence, ...info } };
  notify('storagePersistence');
}

export function setSwUpdateWaiting(flag) {
  if (state.swUpdateWaiting === Boolean(flag)) return;
  state = { ...state, swUpdateWaiting: Boolean(flag) };
  notify('swUpdate');
}

export async function initializeAppState() {
  const data = await initRepository();
  state = {
    ...state,
    ...data,
    ready: true,
    selectedMonth: getCurrentMonthColombia(),
  };
  notify('init');
  return state;
}

export function setActiveTab(tab) {
  if (state.activeTab === tab) return;
  state = { ...state, activeTab: tab };
  notify('tab');
}

export function setSelectedMonth(monthKey) {
  if (state.selectedMonth === monthKey) return;
  state = { ...state, selectedMonth: monthKey };
  notify('month');
}

export function setBudgetSection(section) {
  if (state.budgetSection === section) return;
  state = { ...state, budgetSection: section };
  notify('budgetSection');
}

export function updateHistoryFilters(patch, { replace = false } = {}) {
  const defaults = {
    query: '',
    type: 'all',
    accountId: 'all',
    categoryId: 'all',
    datePreset: 'all',
    dateFrom: '',
    dateTo: '',
    sortBy: 'date_desc',
  };
  state = {
    ...state,
    historyFilters: replace ? { ...defaults, ...patch } : { ...state.historyFilters, ...patch },
  };
  notify('filters');
}

export function updateDashboardFilters(patch, { replace = false } = {}) {
  const defaults = {
    accountId: 'all',
    categoryId: 'all',
  };
  state = {
    ...state,
    dashboardFilters: replace ? { ...defaults, ...patch } : { ...state.dashboardFilters, ...patch },
  };
  notify('dashboardFilters');
}

export async function updateSettings(patch) {
  const nextSettings = { ...state.settings, ...patch, id: DEFAULT_SETTINGS.id };
  await saveSettingsRecord(nextSettings);
  state = { ...state, settings: nextSettings };
  notify('settings');
  return nextSettings;
}

export async function togglePrivacyMode() {
  return updateSettings({ privacyMode: !state.settings.privacyMode });
}

export async function snoozeBackupReminder(days = 7) {
  const until = addDays(getTodayColombia(), days);
  return updateSettings({ backupReminderSnoozedUntil: until });
}

export async function updateAccountInitialBalance(accountId, initialBalance) {
  const account = state.accounts.find((a) => a.id === accountId);
  if (!account) throw new Error('Cuenta no encontrada.');
  const cleanBalance = Math.round(Number(initialBalance) || 0);
  const updated = { ...account, initialBalance: cleanBalance };
  await saveAccountRecord(updated);
  state = {
    ...state,
    accounts: state.accounts.map((a) => (a.id === accountId ? updated : a)),
  };
  notify('accounts');
  return updated;
}

function normalizeCreditMeta(kind, { creditLimit = null, cutoffDay = null, paymentDueDay = null } = {}) {
  if (kind !== 'credit') return { creditLimit: null, cutoffDay: null, paymentDueDay: null };
  const parseOptInt = (v) => {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? Math.round(n) : null;
  };
  return {
    creditLimit: parseOptInt(creditLimit),
    cutoffDay: parseOptInt(cutoffDay),
    paymentDueDay: parseOptInt(paymentDueDay),
  };
}

export async function createAccount({
  name,
  kind = 'asset',
  color = '#0F8A5F',
  icon = 'wallet',
  initialBalance = 0,
  creditLimit = null,
  cutoffDay = null,
  paymentDueDay = null,
} = {}) {
  const safeKind = kind === 'credit' ? 'credit' : 'asset';
  const clean = {
    name: String(name || '').trim(),
    kind: safeKind,
    color: String(color || '#0F8A5F'),
    icon: String(icon || (safeKind === 'credit' ? 'credit-card' : 'wallet')),
    initialBalance: Math.round(Number(initialBalance ?? 0)),
    ...normalizeCreditMeta(safeKind, { creditLimit, cutoffDay, paymentDueDay }),
  };
  const v = validateAccount(clean, state.accounts);
  if (!v.valid) return { status: 'invalid', errors: v.errors };

  const maxOrder = Math.max(0, ...state.accounts.map((a) => Number(a.order) || 0));
  const record = {
    ...clean,
    id: createId('acc'),
    order: maxOrder + 1,
    hidden: false,
  };
  await saveAccountRecord(record);
  state = { ...state, accounts: [...state.accounts, record] };
  notify('accounts');
  return { status: 'saved', account: record };
}

export async function updateAccount(accountId, {
  name,
  kind,
  color,
  icon,
  initialBalance,
  creditLimit,
  cutoffDay,
  paymentDueDay,
} = {}) {
  const existing = state.accounts.find((a) => a.id === accountId);
  if (!existing) return { status: 'invalid', errors: ['Cuenta no encontrada.'] };
  const nextKind = kind !== undefined
    ? (kind === 'credit' ? 'credit' : 'asset')
    : (existing.kind === 'credit' ? 'credit' : 'asset');
  const clean = {
    name: name !== undefined ? String(name).trim() : existing.name,
    kind: nextKind,
    color: color !== undefined ? String(color) : existing.color,
    icon: icon !== undefined ? String(icon) : existing.icon,
    initialBalance: initialBalance !== undefined ? Math.round(Number(initialBalance)) : (existing.initialBalance || 0),
    ...normalizeCreditMeta(nextKind, {
      creditLimit: creditLimit !== undefined ? creditLimit : existing.creditLimit,
      cutoffDay: cutoffDay !== undefined ? cutoffDay : existing.cutoffDay,
      paymentDueDay: paymentDueDay !== undefined ? paymentDueDay : existing.paymentDueDay,
    }),
  };
  const v = validateAccount(clean, state.accounts, { editingId: accountId });
  if (!v.valid) return { status: 'invalid', errors: v.errors };

  const updated = { ...existing, ...clean };
  await saveAccountRecord(updated);
  state = {
    ...state,
    accounts: state.accounts.map((a) => (a.id === accountId ? updated : a)),
  };
  notify('accounts');
  return { status: 'saved', account: updated };
}

export async function toggleAccountHidden(accountId) {
  const existing = state.accounts.find((a) => a.id === accountId);
  if (!existing) return { status: 'invalid', errors: ['Cuenta no encontrada.'] };

  const nextHidden = !existing.hidden;
  if (nextHidden) {
    const remainingVisible = state.accounts.filter((a) => a.id !== accountId && !a.hidden);
    if (remainingVisible.length === 0) {
      return { status: 'invalid', errors: ['Debes mantener al menos una cuenta visible.'] };
    }
  }

  const updated = { ...existing, hidden: nextHidden };
  await saveAccountRecord(updated);
  const nextAccounts = state.accounts.map((a) => (a.id === accountId ? updated : a));

  let nextSettings = state.settings;
  if (nextHidden) {
    const fallbackAcc = nextAccounts.find((a) => !a.hidden && a.kind !== 'credit')
      || nextAccounts.find((a) => !a.hidden);
    const patch = {};
    if (state.settings.defaultAccountId === accountId && fallbackAcc) patch.defaultAccountId = fallbackAcc.id;
    if (state.settings.lastUsedAccountId === accountId && fallbackAcc) patch.lastUsedAccountId = fallbackAcc.id;
    if (Object.keys(patch).length > 0) {
      nextSettings = { ...state.settings, ...patch, id: DEFAULT_SETTINGS.id };
      await saveSettingsRecord(nextSettings);
    }
  }

  state = { ...state, accounts: nextAccounts, settings: nextSettings };
  notify('accounts');
  return { status: 'saved', account: updated };
}

export async function createCategory({ name, type = 'expense', color = '#64748B', icon = 'tag' } = {}) {
  const clean = {
    name: String(name || '').trim(),
    type,
    color: String(color || '#64748B'),
    icon: String(icon || 'tag'),
  };
  const v = validateCategory(clean, state.categories);
  if (!v.valid) return { status: 'invalid', errors: v.errors };

  const sameType = state.categories.filter((c) => c.type === type);
  const maxOrder = Math.max(0, ...sameType.map((c) => Number(c.order) || 0));
  const record = {
    ...clean,
    id: createId('cat'),
    order: maxOrder + 1,
    hidden: false,
  };
  await saveCategoryRecord(record);
  state = { ...state, categories: [...state.categories, record] };
  notify('categories');
  return { status: 'saved', category: record };
}

export async function updateCategory(categoryId, { name, color, icon } = {}) {
  const existing = state.categories.find((c) => c.id === categoryId);
  if (!existing) return { status: 'invalid', errors: ['Categoría no encontrada.'] };
  const clean = {
    name: name !== undefined ? String(name).trim() : existing.name,
    type: existing.type,
    color: color !== undefined ? String(color) : existing.color,
    icon: icon !== undefined ? String(icon) : existing.icon,
  };
  const v = validateCategory(clean, state.categories, { editingId: categoryId });
  if (!v.valid) return { status: 'invalid', errors: v.errors };

  const updated = { ...existing, ...clean };
  await saveCategoryRecord(updated);
  state = {
    ...state,
    categories: state.categories.map((c) => (c.id === categoryId ? updated : c)),
  };
  notify('categories');
  return { status: 'saved', category: updated };
}

export async function toggleCategoryHidden(categoryId) {
  const existing = state.categories.find((c) => c.id === categoryId);
  if (!existing) return { status: 'invalid', errors: ['Categoría no encontrada.'] };

  const nextHidden = !existing.hidden;
  if (nextHidden) {
    const remainingVisible = state.categories.filter(
      (c) => c.id !== categoryId && c.type === existing.type && !c.hidden
    );
    if (remainingVisible.length === 0) {
      return { status: 'invalid', errors: ['Debes mantener al menos una categoría visible de este tipo.'] };
    }
  }

  const updated = { ...existing, hidden: nextHidden };
  await saveCategoryRecord(updated);
  const nextCategories = state.categories.map((c) => (c.id === categoryId ? updated : c));

  let nextSettings = state.settings;
  if (nextHidden) {
    const fallbackCat = nextCategories.find((c) => c.type === existing.type && !c.hidden);
    const patch = {};
    if (existing.type === 'expense' && state.settings.lastUsedExpenseCategoryId === categoryId && fallbackCat) {
      patch.lastUsedExpenseCategoryId = fallbackCat.id;
    }
    if (existing.type === 'income' && state.settings.lastUsedIncomeCategoryId === categoryId && fallbackCat) {
      patch.lastUsedIncomeCategoryId = fallbackCat.id;
    }
    if (Object.keys(patch).length > 0) {
      nextSettings = { ...state.settings, ...patch, id: DEFAULT_SETTINGS.id };
      await saveSettingsRecord(nextSettings);
    }
  }

  state = { ...state, categories: nextCategories, settings: nextSettings };
  notify('categories');
  return { status: 'saved', category: updated };
}

/**
 * Save a single transaction (create or edit) with double-save token lock and optional duplicate check.
 */
export async function saveTransaction(
  draft,
  {
    editingId = null,
    submissionToken = null,
    allowDuplicate = false,
  } = {}
) {
  if (submissionToken) {
    if (inFlightTokens.has(submissionToken) || completedTokens.has(submissionToken)) {
      return { status: 'ignored_double_submit' };
    }
    inFlightTokens.add(submissionToken);
  }

  try {
    const clean = {
      type: draft.type,
      amount: Math.round(Number(draft.amount)),
      categoryId: draft.type === 'transfer' ? TRANSFER_CATEGORY_ID : draft.categoryId,
      accountId: draft.accountId,
      toAccountId: draft.type === 'transfer' ? draft.toAccountId : null,
      date: draft.date || getTodayColombia(),
      note: String(draft.note || '').trim(),
    };

    const validation = validateTransaction(clean, {
      accounts: state.accounts,
      categories: state.categories,
    });
    if (!validation.valid) {
      return { status: 'invalid', errors: validation.errors, fieldErrors: validation.fieldErrors };
    }

    if (!editingId && !allowDuplicate) {
      const dup = findPotentialDuplicate(clean, state.transactions, {
        windowMs: 60_000,
        nowMs: Date.now(),
      });
      if (dup) {
        return { status: 'duplicate_warning', duplicate: dup };
      }
    }

    const nowISO = getColombiaISO();
    const existing = editingId ? state.transactions.find((t) => t.id === editingId) : null;
    const record = {
      ...clean,
      id: existing ? existing.id : createId('tx'),
      createdAt: existing ? existing.createdAt : nowISO,
      updatedAt: nowISO,
    };

    await saveTransactionRecord(record);

    const nextTxs = existing
      ? state.transactions.map((t) => (t.id === existing.id ? record : t))
      : [record, ...state.transactions];

    const settingsPatch = { lastUsedAccountId: record.accountId };
    if (record.type === 'expense') settingsPatch.lastUsedExpenseCategoryId = record.categoryId;
    if (record.type === 'income') settingsPatch.lastUsedIncomeCategoryId = record.categoryId;
    const nextSettings = { ...state.settings, ...settingsPatch, id: DEFAULT_SETTINGS.id };
    await saveSettingsRecord(nextSettings);

    state = { ...state, transactions: nextTxs, settings: nextSettings };
    if (submissionToken) completedTokens.add(submissionToken);
    notify('transactions');
    return { status: 'saved', transaction: record };
  } finally {
    if (submissionToken) inFlightTokens.delete(submissionToken);
  }
}

/**
 * Save multiple transactions from voice/smart-text confirmation and persist learned category corrections.
 */
export async function saveTransactionsBatch(items, { submissionToken = null, learnedCorrections = [] } = {}) {
  if (submissionToken) {
    if (inFlightTokens.has(submissionToken) || completedTokens.has(submissionToken)) {
      return { status: 'ignored_double_submit' };
    }
    inFlightTokens.add(submissionToken);
  }

  try {
    if (!Array.isArray(items) || items.length === 0) {
      return { status: 'invalid', errors: ['No hay movimientos para guardar.'] };
    }

    const nowISO = getColombiaISO();
    const records = [];
    const errors = [];

    for (let i = 0; i < items.length; i += 1) {
      const draft = items[i];
      const clean = {
        type: draft.type,
        amount: Math.round(Number(draft.amount)),
        categoryId: draft.type === 'transfer' ? TRANSFER_CATEGORY_ID : draft.categoryId,
        accountId: draft.accountId,
        toAccountId: draft.type === 'transfer' ? draft.toAccountId : null,
        date: draft.date || getTodayColombia(),
        note: String(draft.note || '').trim(),
      };
      const v = validateTransaction(clean, { accounts: state.accounts, categories: state.categories });
      if (!v.valid) {
        errors.push(`Movimiento ${i + 1}: ${v.errors[0]}`);
      } else {
        records.push({
          ...clean,
          id: createId('tx'),
          createdAt: nowISO,
          updatedAt: nowISO,
        });
      }
    }

    if (errors.length > 0) {
      return { status: 'invalid', errors };
    }

    await saveTransactionsBatchRecords(records);

    // Apply category learning corrections
    let nextRules = state.learnedRules;
    let learnedCount = 0;
    if (Array.isArray(learnedCorrections) && learnedCorrections.length > 0) {
      for (const corr of learnedCorrections) {
        const beforeLen = JSON.stringify(nextRules);
        nextRules = buildLearnedRules(corr.text, corr.categoryId, corr.type, nextRules, nowISO);
        if (JSON.stringify(nextRules) !== beforeLen) learnedCount += 1;
      }
      await saveLearnedRulesBatch(nextRules);
    }

    const last = records[records.length - 1];
    const settingsPatch = { lastUsedAccountId: last.accountId };
    if (last.type === 'expense') settingsPatch.lastUsedExpenseCategoryId = last.categoryId;
    if (last.type === 'income') settingsPatch.lastUsedIncomeCategoryId = last.categoryId;
    const nextSettings = { ...state.settings, ...settingsPatch, id: DEFAULT_SETTINGS.id };
    await saveSettingsRecord(nextSettings);

    state = {
      ...state,
      transactions: [...records, ...state.transactions],
      learnedRules: nextRules,
      settings: nextSettings,
    };
    if (submissionToken) completedTokens.add(submissionToken);
    notify('transactions');
    return { status: 'saved', transactions: records, learnedCount };
  } finally {
    if (submissionToken) inFlightTokens.delete(submissionToken);
  }
}

export async function deleteTransaction(id) {
  const existing = state.transactions.find((t) => t.id === id);
  if (!existing) return null;
  await deleteTransactionRecord(id);
  undoStack.set(id, { ...existing });
  state = {
    ...state,
    transactions: state.transactions.filter((t) => t.id !== id),
  };
  notify('transactions');
  return existing;
}

export async function undoDeleteTransaction(id) {
  const snapshot = undoStack.get(id);
  if (!snapshot) return false;
  await saveTransactionRecord(snapshot);
  undoStack.delete(id);
  state = {
    ...state,
    transactions: [snapshot, ...state.transactions],
  };
  notify('transactions');
  return true;
}

export async function saveBudget(categoryId, monthlyLimit) {
  const clean = { categoryId, monthlyLimit: Math.round(Number(monthlyLimit)) };
  const v = validateBudget(clean);
  if (!v.valid) return { status: 'invalid', errors: v.errors };
  await saveBudgetRecord(clean);
  const exists = state.budgets.some((b) => b.categoryId === categoryId);
  state = {
    ...state,
    budgets: exists
      ? state.budgets.map((b) => (b.categoryId === categoryId ? clean : b))
      : [...state.budgets, clean],
  };
  notify('budgets');
  return { status: 'saved', budget: clean };
}

export async function deleteBudget(categoryId) {
  await deleteBudgetRecord(categoryId);
  state = {
    ...state,
    budgets: state.budgets.filter((b) => b.categoryId !== categoryId),
  };
  notify('budgets');
}

export async function saveGoal(draft, editingId = null) {
  const clean = {
    name: String(draft.name || '').trim(),
    targetAmount: Math.round(Number(draft.targetAmount)),
    savedAmount: Math.round(Number(draft.savedAmount || 0)),
    targetDate: draft.targetDate || '',
  };
  const v = validateGoal(clean);
  if (!v.valid) return { status: 'invalid', errors: v.errors };
  const existing = editingId ? state.goals.find((g) => g.id === editingId) : null;
  const record = {
    ...clean,
    id: existing ? existing.id : createId('goal'),
    createdAt: existing ? existing.createdAt : getColombiaISO(),
  };
  await saveGoalRecord(record);
  state = {
    ...state,
    goals: existing
      ? state.goals.map((g) => (g.id === existing.id ? record : g))
      : [...state.goals, record],
  };
  notify('goals');
  return { status: 'saved', goal: record };
}

export async function contributeToGoal(
  goalId,
  amount,
  {
    recordMode = null,
    recordExpense = false,
    accountId = null,
    toAccountId = null,
    categoryId = null,
  } = {}
) {
  const goal = state.goals.find((g) => g.id === goalId);
  if (!goal) return { status: 'invalid', errors: ['Meta no encontrada.'] };
  const cleanAmt = Math.round(Number(amount));
  if (!Number.isFinite(cleanAmt) || cleanAmt <= 0) {
    return { status: 'invalid', errors: ['Ingresa un monto entero mayor a $0.'] };
  }

  const mode = recordMode || (recordExpense ? 'expense' : 'none');
  if (mode === 'transfer') {
    if (!accountId || !toAccountId || accountId === toAccountId) {
      return { status: 'invalid', errors: ['Selecciona cuentas de origen y destino distintas para transferir el ahorro.'] };
    }
  } else if (mode === 'expense' && !accountId) {
    return { status: 'invalid', errors: ['Selecciona la cuenta de origen del abono.'] };
  }

  const updated = { ...goal, savedAmount: Math.max(0, Math.round(Number(goal.savedAmount) || 0) + cleanAmt) };
  await saveGoalRecord(updated);
  state = {
    ...state,
    goals: state.goals.map((g) => (g.id === goalId ? updated : g)),
  };

  if (mode === 'transfer') {
    await saveTransaction(
      {
        type: 'transfer',
        amount: cleanAmt,
        accountId,
        toAccountId,
        date: getTodayColombia(),
        note: `Ahorro: ${goal.name}`,
      },
      { allowDuplicate: true }
    );
  } else if (mode === 'expense') {
    await saveTransaction(
      {
        type: 'expense',
        amount: cleanAmt,
        categoryId: categoryId || 'otros_gastos',
        accountId,
        date: getTodayColombia(),
        note: `Ahorro: ${goal.name}`,
      },
      { allowDuplicate: true }
    );
  } else {
    notify('goals');
  }

  return { status: 'saved', goal: updated };
}

export async function deleteGoal(id) {
  await deleteGoalRecord(id);
  state = { ...state, goals: state.goals.filter((g) => g.id !== id) };
  notify('goals');
}

export async function saveRecurring(draft, editingId = null) {
  const clean = {
    name: String(draft.name || '').trim(),
    kind: draft.kind === 'income' ? 'income' : 'expense',
    amount: Math.round(Number(draft.amount)),
    categoryId: draft.categoryId,
    accountId: draft.accountId,
    frequency: draft.frequency || 'mensual',
    dueDay: Math.round(Number(draft.dueDay || 1)),
    dueMonth: draft.frequency === 'anual' ? Math.round(Number(draft.dueMonth || 1)) : null,
    notifyDaysBefore: Math.max(0, Math.min(30, Math.round(Number(draft.notifyDaysBefore ?? 3)))),
    active: draft.active !== false,
  };
  const v = validateRecurring(clean);
  if (!v.valid) return { status: 'invalid', errors: v.errors };
  const existing = editingId ? state.recurring.find((r) => r.id === editingId) : null;
  const record = {
    ...clean,
    id: existing ? existing.id : createId('rec'),
    paidPeriods: existing?.paidPeriods || [],
    createdAt: existing ? existing.createdAt : getColombiaISO(),
  };
  await saveRecurringRecord(record);
  state = {
    ...state,
    recurring: existing
      ? state.recurring.map((r) => (r.id === existing.id ? record : r))
      : [...state.recurring, record],
  };
  notify('recurring');
  return { status: 'saved', recurring: record };
}

export async function toggleRecurringActive(id) {
  const item = state.recurring.find((r) => r.id === id);
  if (!item) return;
  const updated = { ...item, active: item.active === false };
  await saveRecurringRecord(updated);
  state = {
    ...state,
    recurring: state.recurring.map((r) => (r.id === id ? updated : r)),
  };
  notify('recurring');
}

export async function markRecurringPaid(
  recurringId,
  { recordTransaction = true, amount = null, date = null, accountId = null } = {}
) {
  const item = state.recurring.find((r) => r.id === recurringId);
  if (!item) return { status: 'invalid', errors: ['Pago fijo no encontrado.'] };

  const today = getTodayColombia();
  const dueInfo = getRecurringDueInfo(item, today);
  if (dueInfo.isPaid) {
    return { status: 'already_paid', dueInfo };
  }

  const finalAmount = amount !== null && amount !== undefined ? Math.round(Number(amount)) : Math.round(Number(item.amount));
  if (!Number.isFinite(finalAmount) || finalAmount <= 0) {
    return { status: 'invalid', errors: ['Ingresa un monto entero mayor a $0.'] };
  }
  const finalDate = date || today;
  const finalAccountId = accountId || item.accountId;
  const txType = item.kind === 'income' ? 'income' : 'expense';
  let createdTxId = null;

  const prevItemSnapshot = { ...item, paidPeriods: Array.isArray(item.paidPeriods) ? [...item.paidPeriods] : [] };

  if (recordTransaction) {
    const txRes = await saveTransaction(
      {
        type: txType,
        amount: finalAmount,
        categoryId: item.categoryId,
        accountId: finalAccountId,
        date: finalDate,
        note: `${txType === 'income' ? 'Ingreso fijo' : 'Pago fijo'}: ${item.name}`,
      },
      { allowDuplicate: true }
    );
    if (txRes.status !== 'saved') {
      return { status: 'invalid', errors: txRes.errors || ['No se pudo registrar el movimiento.'] };
    }
    createdTxId = txRes.transaction.id;
  }

  const periodEntry = {
    periodKey: dueInfo.periodKey,
    txId: createdTxId,
    amount: finalAmount,
    paidAt: getColombiaISO(),
  };
  const paidPeriods = [...(Array.isArray(item.paidPeriods) ? item.paidPeriods : []), periodEntry];
  const updatedItem = { ...item, paidPeriods };
  await saveRecurringRecord(updatedItem);

  recurringUndoStack.set(recurringId, { item: prevItemSnapshot, txId: createdTxId });
  state = {
    ...state,
    recurring: state.recurring.map((r) => (r.id === recurringId ? updatedItem : r)),
  };
  notify('recurring');

  return { status: 'paid', recurring: updatedItem, periodKey: dueInfo.periodKey, txId: createdTxId };
}

export async function undoMarkRecurringPaid(recurringId) {
  const snap = recurringUndoStack.get(recurringId);
  if (!snap) return false;
  recurringUndoStack.delete(recurringId);
  await saveRecurringRecord(snap.item);
  let nextTxs = state.transactions;
  if (snap.txId) {
    await deleteTransactionRecord(snap.txId);
    nextTxs = state.transactions.filter((t) => t.id !== snap.txId);
  }
  state = {
    ...state,
    recurring: state.recurring.map((r) => (r.id === recurringId ? snap.item : r)),
    transactions: nextTxs,
  };
  notify('transactions');
  notify('recurring');
  return true;
}

export async function deleteRecurring(id) {
  await deleteRecurringRecord(id);
  state = { ...state, recurring: state.recurring.filter((r) => r.id !== id) };
  notify('recurring');
}

export async function deleteLearnedRule(id) {
  await deleteLearnedRuleRecord(id);
  state = { ...state, learnedRules: state.learnedRules.filter((r) => r.id !== id) };
  notify('learnedRules');
}

export async function performBackupExport({ commitTimestamp = true } = {}) {
  if (!commitTimestamp) {
    return buildBackupPayload();
  }
  const { payload, updatedSettings } = await exportFullBackup();
  state = { ...state, settings: updatedSettings };
  notify('settings');
  return payload;
}

export async function confirmBackupExported(exportedAt) {
  const updatedSettings = await markBackupCompleted(exportedAt);
  state = { ...state, settings: updatedSettings };
  notify('settings');
  return updatedSettings;
}

export async function performBackupImport(payload, mode = 'replace') {
  const data = await importFullBackup(payload, mode);
  state = { ...state, ...data };
  notify('import');
  return state;
}

export async function performCSVImport(transactions) {
  const merged = await importTransactionsMerge(transactions);
  state = { ...state, transactions: merged };
  notify('transactions');
  return merged.length;
}

export async function resetAllData() {
  const data = await clearAllUserData();
  undoStack.clear();
  recurringUndoStack.clear();
  state = {
    ...state,
    ...data,
    selectedMonth: getCurrentMonthColombia(),
    dashboardFilters: { accountId: 'all', categoryId: 'all' },
  };
  notify('reset');
  return state;
}
