import { ACCOUNT_KINDS, DEFAULT_ACCOUNTS, DEFAULT_SETTINGS } from '../core/constants.js';
import { normalizeText } from '../core/learning.js';

/**
 * Infer whether an account record represents a credit card ('credit') or liquid asset ('asset').
 */
export function inferAccountKind(account) {
  if (account?.kind === ACCOUNT_KINDS.CREDIT) return ACCOUNT_KINDS.CREDIT;
  if (account?.kind === ACCOUNT_KINDS.ASSET) return ACCOUNT_KINDS.ASSET;

  const norm = normalizeText(`${account?.name || ''} ${account?.id || ''}`);
  if (/\bdebito\b/.test(norm)) return ACCOUNT_KINDS.ASSET;
  if (/\b(?:tarjeta|credito|tc)\b/.test(norm)) return ACCOUNT_KINDS.CREDIT;
  return ACCOUNT_KINDS.ASSET;
}

/**
 * Pure, idempotent, zero-data-loss migration from v1 (1.0/1.1) data to v2 schema:
 * - Ensures every account has `kind: 'asset' | 'credit'` and boolean `hidden`.
 * - Preserves all existing accounts (including Daviplata and custom accounts) and all transactions.
 * - Renames default `banco` ("Banco") in-place to "Bancolombia (ahorros)" without changing its ID.
 * - Adds missing required v2 accounts (Efectivo, Nequi, Bancolombia (ahorros), Nu cuenta,
 *   Tarjeta de crédito Bancolombia, Tarjeta Nu) without creating duplicates.
 */
export function migrateDataToV2({ accounts = [], categories = [], settings = {} } = {}) {
  const changedAccounts = [];
  const changedCategories = [];

  const normalizedAccounts = accounts.map((acc) => {
    const kind = inferAccountKind(acc);
    const hidden = Boolean(acc.hidden);
    const needsNorm = acc.kind !== kind || typeof acc.hidden !== 'boolean';
    const nextAcc = { ...acc, kind, hidden };
    if (needsNorm) {
      changedAccounts.push(nextAcc);
    }
    return nextAcc;
  });

  const normalizedCategories = categories.map((cat) => {
    const hidden = Boolean(cat.hidden);
    const nextCat = { ...cat, hidden };
    if (typeof cat.hidden !== 'boolean') {
      changedCategories.push(nextCat);
    }
    return nextCat;
  });

  const currentVersion = Number(settings?.schemaMigratedVersion || 1);
  if (currentVersion >= 2 && normalizedAccounts.length > 0) {
    return {
      accounts: normalizedAccounts,
      categories: normalizedCategories,
      settings: {
        ...DEFAULT_SETTINGS,
        ...settings,
        schemaMigratedVersion: 2,
      },
      changedAccounts,
      changedCategories,
      settingsChanged: false,
    };
  }

  let nextAccounts = [...normalizedAccounts];
  const markAccountChanged = (updated) => {
    const idx = changedAccounts.findIndex((a) => a.id === updated.id);
    if (idx >= 0) changedAccounts[idx] = updated;
    else changedAccounts.push(updated);
  };

  // Upgrade default `banco` ("Banco") in-place so all historical transactions keep referencing it
  const bancoIdx = nextAccounts.findIndex(
    (a) => a.id === 'banco' && normalizeText(a.name) === 'banco'
  );
  if (bancoIdx >= 0) {
    const upgradedBanco = {
      ...nextAccounts[bancoIdx],
      name: 'Bancolombia (ahorros)',
      kind: ACCOUNT_KINDS.ASSET,
    };
    nextAccounts[bancoIdx] = upgradedBanco;
    markAccountChanged(upgradedBanco);
  }

  const getTemplate = (id) => DEFAULT_ACCOUNTS.find((a) => a.id === id);
  const nextOrder = () => Math.max(0, ...nextAccounts.map((a) => Number(a.order) || 0)) + 1;

  const ensureAccount = (existsFn, templateId, idOverride = null) => {
    if (nextAccounts.some(existsFn)) return;
    const template = getTemplate(templateId);
    if (!template) return;
    const targetId = idOverride || template.id;
    const created = {
      ...template,
      id: targetId,
      order: nextOrder(),
      hidden: false,
    };
    nextAccounts = [...nextAccounts, created];
    markAccountChanged(created);
  };

  // 1. Efectivo
  ensureAccount(
    (a) => a.id === 'efectivo' || normalizeText(a.name) === 'efectivo',
    'efectivo'
  );

  // 2. Nequi
  ensureAccount(
    (a) => a.id === 'nequi' || normalizeText(a.name) === 'nequi',
    'nequi'
  );

  // 3. Bancolombia (ahorros) — reuse `banco` ID if free, else `bancolombia_ahorros`
  const hasBancoId = nextAccounts.some((a) => a.id === 'banco');
  ensureAccount(
    (a) => a.kind !== ACCOUNT_KINDS.CREDIT && normalizeText(a.name).includes('bancolombia'),
    'banco',
    hasBancoId ? 'bancolombia_ahorros' : 'banco'
  );

  // 4. Nu cuenta (asset)
  const nuAssetNames = new Set(['nu', 'nu cuenta', 'cuenta nu', 'nubank', 'nu ahorros']);
  ensureAccount(
    (a) => a.id === 'nu_cuenta'
      || (a.kind !== ACCOUNT_KINDS.CREDIT && nuAssetNames.has(normalizeText(a.name))),
    'nu_cuenta'
  );

  // 5. Tarjeta de crédito Bancolombia (credit)
  ensureAccount(
    (a) => a.id === 'tc_bancolombia'
      || (a.kind === ACCOUNT_KINDS.CREDIT && normalizeText(a.name).includes('bancolombia')),
    'tc_bancolombia'
  );

  // 6. Tarjeta Nu (credit)
  ensureAccount(
    (a) => a.id === 'tc_nu'
      || (a.kind === ACCOUNT_KINDS.CREDIT && /\b(?:nu|nubank)\b/.test(normalizeText(a.name))),
    'tc_nu'
  );

  const nextSettings = {
    ...DEFAULT_SETTINGS,
    ...settings,
    daviplataMigrated: true,
    schemaMigratedVersion: 2,
  };

  return {
    accounts: nextAccounts,
    categories: normalizedCategories,
    settings: nextSettings,
    changedAccounts,
    changedCategories,
    settingsChanged: true,
  };
}

/**
 * Pure, idempotent, zero-data-loss migration from v2 to v3 schema:
 * - Adds optional creditLimit, cutoffDay, paymentDueDay (null) to credit card accounts.
 * - Adds default kind: 'expense' to recurring items missing kind.
 * - Adds autoPrivacyOnHide, pinEnabled, pinHash, pinSalt defaults to settings.
 */
export function migrateDataToV3({
  accounts = [],
  categories = [],
  recurring = [],
  settings = {},
} = {}) {
  const changedAccounts = [];
  const changedRecurring = [];

  const nextAccounts = accounts.map((acc) => {
    if (acc.kind !== ACCOUNT_KINDS.CREDIT) return acc;
    const needsLimit = acc.creditLimit === undefined;
    const needsCutoff = acc.cutoffDay === undefined;
    const needsDue = acc.paymentDueDay === undefined;
    if (!needsLimit && !needsCutoff && !needsDue) return acc;
    const updated = {
      ...acc,
      creditLimit: acc.creditLimit ?? null,
      cutoffDay: acc.cutoffDay ?? null,
      paymentDueDay: acc.paymentDueDay ?? null,
    };
    changedAccounts.push(updated);
    return updated;
  });

  const nextRecurring = recurring.map((item) => {
    if (item.kind === 'income' || item.kind === 'expense') return item;
    const updated = { ...item, kind: 'expense' };
    changedRecurring.push(updated);
    return updated;
  });

  const currentVersion = Number(settings?.schemaMigratedVersion || 2);
  const needsSettingsUpgrade = currentVersion < 3
    || typeof settings?.autoPrivacyOnHide !== 'boolean'
    || typeof settings?.pinEnabled !== 'boolean'
    || settings?.pinHash === undefined
    || settings?.pinSalt === undefined;

  const nextSettings = needsSettingsUpgrade
    ? {
      ...DEFAULT_SETTINGS,
      ...settings,
      autoPrivacyOnHide: Boolean(settings?.autoPrivacyOnHide),
      pinEnabled: Boolean(settings?.pinEnabled),
      pinHash: settings?.pinHash || null,
      pinSalt: settings?.pinSalt || null,
      schemaMigratedVersion: 3,
    }
    : settings;

  return {
    accounts: nextAccounts,
    categories,
    recurring: nextRecurring,
    settings: nextSettings,
    changedAccounts,
    changedRecurring,
    settingsChanged: needsSettingsUpgrade,
  };
}
