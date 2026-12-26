import {
  APP_NAME,
  DEFAULT_ACCOUNTS,
  DEFAULT_CATEGORIES,
  DEFAULT_SETTINGS,
  SCHEMA_VERSION,
} from '../core/constants.js';
import { getColombiaISO } from '../core/colombia-time.js';
import { normalizeText } from '../core/learning.js';
import {
  STORES,
  deleteByKey,
  getAll,
  getByKey,
  putMany,
  putOne,
  replaceStoresAtomic,
} from './indexeddb.js';

function sortByOrder(list) {
  return [...list].sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
}

export async function initRepository() {
  const nowISO = getColombiaISO();
  let freshAccountsSeed = false;

  let accounts = await getAll(STORES.ACCOUNTS);
  if (accounts.length === 0) {
    accounts = DEFAULT_ACCOUNTS.map((a) => ({ ...a, hidden: Boolean(a.hidden) }));
    await putMany(STORES.ACCOUNTS, accounts);
    freshAccountsSeed = true;
  } else {
    accounts = accounts.map((a) => ({ ...a, hidden: Boolean(a.hidden) }));
  }

  let categories = await getAll(STORES.CATEGORIES);
  if (categories.length === 0) {
    categories = DEFAULT_CATEGORIES.map((c) => ({ ...c, hidden: Boolean(c.hidden) }));
    await putMany(STORES.CATEGORIES, categories);
  } else {
    categories = categories.map((c) => ({ ...c, hidden: Boolean(c.hidden) }));
  }

  let settings = await getByKey(STORES.SETTINGS, DEFAULT_SETTINGS.id);
  let settingsDirty = false;
  if (!settings) {
    settings = { ...DEFAULT_SETTINGS, firstUsedAt: nowISO, daviplataMigrated: true };
    settingsDirty = true;
  } else {
    settings = { ...DEFAULT_SETTINGS, ...settings };
    if (!settings.firstUsedAt) {
      settings.firstUsedAt = nowISO;
      settingsDirty = true;
    }
    if (freshAccountsSeed && !settings.daviplataMigrated) {
      settings.daviplataMigrated = true;
      settingsDirty = true;
    }
  }

  // One-time migration for existing v1 users: add Daviplata without overwriting existing accounts
  if (!settings.daviplataMigrated) {
    const hasDaviplata = accounts.some(
      (a) => a.id === 'daviplata' || normalizeText(a.name) === 'daviplata'
    );
    if (!hasDaviplata) {
      const daviplataTemplate = DEFAULT_ACCOUNTS.find((a) => a.id === 'daviplata');
      if (daviplataTemplate) {
        const nextOrder = Math.max(0, ...accounts.map((a) => Number(a.order) || 0)) + 1;
        const banco = accounts.find((a) => a.id === 'banco');
        const newAcc = {
          ...daviplataTemplate,
          order: banco ? Math.max(1, (Number(banco.order) || 4) - 0.5) : nextOrder,
          hidden: false,
        };
        await putOne(STORES.ACCOUNTS, newAcc);
        accounts = [...accounts, newAcc];
      }
    }
    settings.daviplataMigrated = true;
    settingsDirty = true;
  }

  if (settingsDirty) {
    await putOne(STORES.SETTINGS, settings);
  }

  const [transactions, budgets, goals, recurring, learnedRules] = await Promise.all([
    getAll(STORES.TRANSACTIONS),
    getAll(STORES.BUDGETS),
    getAll(STORES.GOALS),
    getAll(STORES.RECURRING),
    getAll(STORES.LEARNED_RULES),
  ]);

  return {
    accounts: sortByOrder(accounts),
    categories: sortByOrder(categories),
    transactions,
    budgets,
    goals,
    recurring,
    learnedRules,
    settings,
  };
}

export const saveTransactionRecord = (tx) => putOne(STORES.TRANSACTIONS, tx);
export const saveTransactionsBatchRecords = (txs) => putMany(STORES.TRANSACTIONS, txs);
export const deleteTransactionRecord = (id) => deleteByKey(STORES.TRANSACTIONS, id);

export const saveAccountRecord = (acc) => putOne(STORES.ACCOUNTS, acc);
export const saveCategoryRecord = (cat) => putOne(STORES.CATEGORIES, cat);

export const saveBudgetRecord = (budget) => putOne(STORES.BUDGETS, budget);
export const deleteBudgetRecord = (categoryId) => deleteByKey(STORES.BUDGETS, categoryId);

export const saveGoalRecord = (goal) => putOne(STORES.GOALS, goal);
export const deleteGoalRecord = (id) => deleteByKey(STORES.GOALS, id);

export const saveRecurringRecord = (item) => putOne(STORES.RECURRING, item);
export const deleteRecurringRecord = (id) => deleteByKey(STORES.RECURRING, id);

export const saveLearnedRulesBatch = (rules) => putMany(STORES.LEARNED_RULES, rules);
export const deleteLearnedRuleRecord = (id) => deleteByKey(STORES.LEARNED_RULES, id);

export const saveSettingsRecord = (settings) => putOne(STORES.SETTINGS, settings);

export async function exportFullBackup() {
  const [accounts, categories, transactions, budgets, goals, recurring, learnedRules, settings] = await Promise.all([
    getAll(STORES.ACCOUNTS),
    getAll(STORES.CATEGORIES),
    getAll(STORES.TRANSACTIONS),
    getAll(STORES.BUDGETS),
    getAll(STORES.GOALS),
    getAll(STORES.RECURRING),
    getAll(STORES.LEARNED_RULES),
    getByKey(STORES.SETTINGS, DEFAULT_SETTINGS.id),
  ]);

  const exportedAt = getColombiaISO();
  const updatedSettings = {
    ...DEFAULT_SETTINGS,
    ...(settings || {}),
    lastBackupAt: exportedAt,
    backupReminderSnoozedUntil: null,
  };
  await putOne(STORES.SETTINGS, updatedSettings);

  const payload = {
    app: APP_NAME,
    schemaVersion: SCHEMA_VERSION,
    exportedAt,
    accounts,
    categories,
    transactions,
    budgets,
    goals,
    recurring,
    learnedRules,
    settings: updatedSettings,
  };

  return { payload, updatedSettings };
}

export async function importFullBackup(payload, mode = 'replace') {
  const nowISO = getColombiaISO();
  const incomingAccounts = Array.isArray(payload.accounts) && payload.accounts.length > 0
    ? payload.accounts
    : DEFAULT_ACCOUNTS.map((a) => ({ ...a }));
  const incomingCategories = Array.isArray(payload.categories) && payload.categories.length > 0
    ? payload.categories
    : DEFAULT_CATEGORIES.map((c) => ({ ...c }));
  const incomingTransactions = Array.isArray(payload.transactions) ? payload.transactions : [];
  const incomingBudgets = Array.isArray(payload.budgets) ? payload.budgets : [];
  const incomingGoals = Array.isArray(payload.goals) ? payload.goals : [];
  const incomingRecurring = Array.isArray(payload.recurring) ? payload.recurring : [];
  const incomingRules = Array.isArray(payload.learnedRules) ? payload.learnedRules : [];

  if (mode === 'replace') {
    const nextSettings = {
      ...DEFAULT_SETTINGS,
      ...(payload.settings || {}),
      id: DEFAULT_SETTINGS.id,
      firstUsedAt: payload.settings?.firstUsedAt || nowISO,
      lastBackupAt: nowISO,
      backupReminderSnoozedUntil: null,
    };

    await replaceStoresAtomic({
      [STORES.ACCOUNTS]: incomingAccounts,
      [STORES.CATEGORIES]: incomingCategories,
      [STORES.TRANSACTIONS]: incomingTransactions,
      [STORES.BUDGETS]: incomingBudgets,
      [STORES.GOALS]: incomingGoals,
      [STORES.RECURRING]: incomingRecurring,
      [STORES.LEARNED_RULES]: incomingRules,
      [STORES.SETTINGS]: [nextSettings],
    });
  } else {
    // Merge mode: putMany upserts by primary key preserving existing records not in payload
    await Promise.all([
      putMany(STORES.ACCOUNTS, incomingAccounts),
      putMany(STORES.CATEGORIES, incomingCategories),
      putMany(STORES.TRANSACTIONS, incomingTransactions),
      putMany(STORES.BUDGETS, incomingBudgets),
      putMany(STORES.GOALS, incomingGoals),
      putMany(STORES.RECURRING, incomingRecurring),
      putMany(STORES.LEARNED_RULES, incomingRules),
    ]);
    const currentSettings = (await getByKey(STORES.SETTINGS, DEFAULT_SETTINGS.id)) || DEFAULT_SETTINGS;
    await putOne(STORES.SETTINGS, {
      ...DEFAULT_SETTINGS,
      ...currentSettings,
      lastBackupAt: nowISO,
      backupReminderSnoozedUntil: null,
    });
  }

  return initRepository();
}

export async function importTransactionsMerge(transactions) {
  await putMany(STORES.TRANSACTIONS, transactions);
  return getAll(STORES.TRANSACTIONS);
}

export async function clearAllUserData() {
  const nowISO = getColombiaISO();
  const cleanSettings = {
    ...DEFAULT_SETTINGS,
    firstUsedAt: nowISO,
    lastBackupAt: null,
    backupReminderSnoozedUntil: null,
    daviplataMigrated: true,
  };
  await replaceStoresAtomic({
    [STORES.ACCOUNTS]: DEFAULT_ACCOUNTS.map((a) => ({ ...a })),
    [STORES.CATEGORIES]: DEFAULT_CATEGORIES.map((c) => ({ ...c })),
    [STORES.TRANSACTIONS]: [],
    [STORES.BUDGETS]: [],
    [STORES.GOALS]: [],
    [STORES.RECURRING]: [],
    [STORES.LEARNED_RULES]: [],
    [STORES.SETTINGS]: [cleanSettings],
  });
  return initRepository();
}
