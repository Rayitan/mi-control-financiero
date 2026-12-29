import {
  APP_NAME,
  DEFAULT_ACCOUNTS,
  DEFAULT_CATEGORIES,
  DEFAULT_SETTINGS,
  SCHEMA_VERSION,
} from '../core/constants.js';
import { getColombiaISO } from '../core/colombia-time.js';
import {
  STORES,
  deleteByKey,
  getAll,
  getByKey,
  mergeStoresAtomic,
  putMany,
  putOne,
  replaceStoresAtomic,
} from './indexeddb.js';
import { migrateDataToV2, migrateDataToV3 } from './migrations.js';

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
  }

  let categories = await getAll(STORES.CATEGORIES);
  if (categories.length === 0) {
    categories = DEFAULT_CATEGORIES.map((c) => ({ ...c, hidden: Boolean(c.hidden) }));
    await putMany(STORES.CATEGORIES, categories);
  }

  let settings = await getByKey(STORES.SETTINGS, DEFAULT_SETTINGS.id);
  let settingsDirty = false;
  if (!settings) {
    settings = {
      ...DEFAULT_SETTINGS,
      firstUsedAt: nowISO,
      daviplataMigrated: true,
      schemaMigratedVersion: SCHEMA_VERSION,
    };
    settingsDirty = true;
  } else {
    const rawMigratedVersion = settings.schemaMigratedVersion;
    settings = { ...DEFAULT_SETTINGS, ...settings };
    if (!settings.firstUsedAt) {
      settings.firstUsedAt = nowISO;
      settingsDirty = true;
    }
    if (freshAccountsSeed) {
      settings.daviplataMigrated = true;
      settings.schemaMigratedVersion = SCHEMA_VERSION;
      settingsDirty = true;
    } else if (rawMigratedVersion === undefined) {
      // Existing v1 user (1.0 or 1.1) before schemaMigratedVersion existed
      settings.schemaMigratedVersion = 1;
    }
  }

  let recurring = await getAll(STORES.RECURRING);

  if (!freshAccountsSeed) {
    const migratedV2 = migrateDataToV2({ accounts, categories, settings });
    accounts = migratedV2.accounts;
    categories = migratedV2.categories;
    settings = migratedV2.settings;

    if (migratedV2.changedAccounts.length > 0) {
      await putMany(STORES.ACCOUNTS, migratedV2.changedAccounts);
    }
    if (migratedV2.changedCategories.length > 0) {
      await putMany(STORES.CATEGORIES, migratedV2.changedCategories);
    }
    if (migratedV2.settingsChanged) {
      settingsDirty = true;
    }

    const migratedV3 = migrateDataToV3({ accounts, categories, recurring, settings });
    accounts = migratedV3.accounts;
    recurring = migratedV3.recurring;
    settings = migratedV3.settings;

    if (migratedV3.changedAccounts.length > 0) {
      await putMany(STORES.ACCOUNTS, migratedV3.changedAccounts);
    }
    if (migratedV3.changedRecurring.length > 0) {
      await putMany(STORES.RECURRING, migratedV3.changedRecurring);
    }
    if (migratedV3.settingsChanged) {
      settingsDirty = true;
    }
  }

  if (settingsDirty) {
    await putOne(STORES.SETTINGS, settings);
  }

  const [transactions, budgets, goals, learnedRules] = await Promise.all([
    getAll(STORES.TRANSACTIONS),
    getAll(STORES.BUDGETS),
    getAll(STORES.GOALS),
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

export async function buildBackupPayload() {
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
    settings: {
      ...DEFAULT_SETTINGS,
      ...(settings || {}),
    },
  };
  return { payload, exportedAt };
}

export async function markBackupCompleted(exportedAt = getColombiaISO()) {
  const settings = await getByKey(STORES.SETTINGS, DEFAULT_SETTINGS.id);
  const updatedSettings = {
    ...DEFAULT_SETTINGS,
    ...(settings || {}),
    lastBackupAt: exportedAt,
    backupReminderSnoozedUntil: null,
  };
  await putOne(STORES.SETTINGS, updatedSettings);
  return updatedSettings;
}

export async function exportFullBackup() {
  const { payload, exportedAt } = await buildBackupPayload();
  const updatedSettings = await markBackupCompleted(exportedAt);
  payload.settings = updatedSettings;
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
    const incomingSchemaVer = Number(payload.schemaVersion || payload.settings?.schemaMigratedVersion || 1);
    const nextSettings = {
      ...DEFAULT_SETTINGS,
      ...(payload.settings || {}),
      id: DEFAULT_SETTINGS.id,
      firstUsedAt: payload.settings?.firstUsedAt || nowISO,
      lastBackupAt: nowISO,
      backupReminderSnoozedUntil: null,
      schemaMigratedVersion: incomingSchemaVer >= 3 ? SCHEMA_VERSION : incomingSchemaVer >= 2 ? 2 : 1,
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
    const currentSettings = (await getByKey(STORES.SETTINGS, DEFAULT_SETTINGS.id)) || DEFAULT_SETTINGS;
    const mergedSettings = {
      ...DEFAULT_SETTINGS,
      ...currentSettings,
      lastBackupAt: nowISO,
      backupReminderSnoozedUntil: null,
    };
    await mergeStoresAtomic({
      [STORES.ACCOUNTS]: incomingAccounts,
      [STORES.CATEGORIES]: incomingCategories,
      [STORES.TRANSACTIONS]: incomingTransactions,
      [STORES.BUDGETS]: incomingBudgets,
      [STORES.GOALS]: incomingGoals,
      [STORES.RECURRING]: incomingRecurring,
      [STORES.LEARNED_RULES]: incomingRules,
      [STORES.SETTINGS]: [mergedSettings],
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
    schemaMigratedVersion: SCHEMA_VERSION,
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
