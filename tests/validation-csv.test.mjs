import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { DEFAULT_ACCOUNTS, DEFAULT_CATEGORIES } from '../src/core/constants.js';
import { getCurrentMonthColombia, getTodayColombia, isValidISODate } from '../src/core/colombia-time.js';
import { formatCOP, formatCompactCOP, formatInputDigitsCOP, formatSignedCOP, parseCOPInput, parseSignedCOPInput, sanitizeDigitsOnly } from '../src/core/currency.js';
import { exportTransactionsToCSV, parseTransactionsFromCSV } from '../src/core/csv.js';
import { extractKeywords } from '../src/core/learning.js';
import {
  findPotentialDuplicate,
  validateAccount,
  validateBackupPayload,
  validateBudget,
  validateCategory,
  validateGoal,
  validateRecurring,
  validateTransaction,
} from '../src/core/validation.js';
import {
  checkAndRequestStoragePersistence,
  formatStorageStatus,
} from '../src/services/storage-persistence.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

describe('Colombia timezone & currency helpers', () => {
  it('computes Bogota date strictly in UTC-5 even when UTC is already next day', () => {
    // 2026-12-27 02:30 UTC == 2026-12-26 21:30 America/Bogota
    const eveningUTC = new Date('2026-12-27T02:30:00Z');
    assert.equal(getTodayColombia(eveningUTC), '2026-12-26');
    assert.equal(getCurrentMonthColombia(eveningUTC), '2026-12');
    assert.equal(isValidISODate('2026-02-30'), false);
    assert.equal(isValidISODate('2024-02-29'), true);
    assert.equal(isValidISODate('2026-02-29'), false);
  });

  it('parses and formats COP integers without decimals', () => {
    assert.equal(parseCOPInput('15.000'), 15000);
    assert.equal(parseCOPInput('$ 2.500.000'), 2500000);
    assert.equal(parseCOPInput('0'), 0);
    assert.ok(Number.isNaN(parseCOPInput('-5000')));
    assert.ok(Number.isNaN(parseCOPInput('12.50')));
    assert.ok(Number.isNaN(parseCOPInput('abc')));
    assert.equal(parseSignedCOPInput('-50.000'), -50000);

    assert.equal(formatCOP(15000), '$15.000');
    assert.equal(formatCOP(-15000), '-$15.000');
    assert.equal(formatCOP(0), '$0');
    assert.equal(formatCOP(15000, { masked: true }), '$ ••••');
    assert.equal(formatSignedCOP(15000, 'expense'), '-$15.000');
    assert.equal(formatSignedCOP(15000, 'income'), '+$15.000');
    assert.equal(formatCompactCOP(1500000), '$1,5M');
    assert.equal(formatCompactCOP(450000), '$450 mil');
  });

  it('sanitizes digits strictly without letters, symbols, or scientific notation', () => {
    assert.equal(sanitizeDigitsOnly('abc-$12,345.67!'), '1234567');
    assert.equal(sanitizeDigitsOnly('000450'), '450');
    assert.equal(sanitizeDigitsOnly('000'), '0');
    assert.equal(sanitizeDigitsOnly('abc'), '');
    assert.equal(sanitizeDigitsOnly('12345678901234567890', { maxDigits: 12 }), '123456789012');
    assert.equal(sanitizeDigitsOnly('9a8b7', { maxDigits: 2 }), '98');

    assert.equal(formatInputDigitsCOP('abc-$250.000'), '250.000');
    assert.equal(formatInputDigitsCOP('0001500'), '1.500');
    assert.equal(formatInputDigitsCOP('1234567890123456789012345'), '123.456.789.012');
    assert.equal(formatInputDigitsCOP('999999999999999999999', { maxDigits: 20 }), '99.999.999.999.999.999.999');
  });
});

describe('validation & duplicate detection', () => {
  it('validates transactions, budgets, goals, recurring, and backups', () => {
    assert.equal(
      validateTransaction(
        { type: 'expense', amount: 15000, date: '2026-12-26', accountId: 'nequi', categoryId: 'alimentacion', note: 'Almuerzo' },
        { accounts: DEFAULT_ACCOUNTS, categories: DEFAULT_CATEGORIES }
      ).valid,
      true
    );
    assert.equal(
      validateTransaction(
        { type: 'expense', amount: 0, date: '2026-12-26', accountId: 'nequi', categoryId: 'alimentacion' },
        { accounts: DEFAULT_ACCOUNTS, categories: DEFAULT_CATEGORIES }
      ).valid,
      false
    );
    assert.equal(
      validateTransaction(
        { type: 'expense', amount: 15000.5, date: '2026-12-26', accountId: 'nequi', categoryId: 'alimentacion' },
        { accounts: DEFAULT_ACCOUNTS, categories: DEFAULT_CATEGORIES }
      ).valid,
      false
    );
    assert.equal(
      validateTransaction(
        { type: 'transfer', amount: 50000, date: '2026-12-26', accountId: 'nequi', toAccountId: 'nequi' },
        { accounts: DEFAULT_ACCOUNTS, categories: DEFAULT_CATEGORIES }
      ).valid,
      false
    );
    assert.equal(
      validateTransaction(
        { type: 'expense', amount: 5000, date: '2026-02-30', accountId: 'efectivo', categoryId: 'alimentacion' },
        { accounts: DEFAULT_ACCOUNTS, categories: DEFAULT_CATEGORIES }
      ).valid,
      false
    );

    assert.equal(validateBudget({ categoryId: 'alimentacion', monthlyLimit: 300000 }).valid, true);
    assert.equal(validateBudget({ categoryId: 'alimentacion', monthlyLimit: -1 }).valid, false);
    assert.equal(validateGoal({ name: 'Viaje', targetAmount: 1000000, savedAmount: 0 }).valid, true);
    assert.equal(validateRecurring({ name: 'Internet', amount: 90000, frequency: 'mensual', dueDay: 15, categoryId: 'servicios', accountId: 'banco' }).valid, true);
    assert.equal(validateRecurring({ name: 'Quincena', amount: 90000, frequency: 'quincenal', dueDay: 16, categoryId: 'servicios', accountId: 'banco' }).valid, false);
    assert.equal(validateRecurring({ name: 'Quincena', amount: 90000, frequency: 'quincenal', dueDay: 15, categoryId: 'servicios', accountId: 'banco' }).valid, true);
    assert.equal(validateBackupPayload({ app: 'Otro', transactions: [] }).valid, false);
    assert.equal(validateBackupPayload({ app: 'Mis Finanzas', transactions: [] }).valid, true);
    assert.equal(validateBackupPayload({ app: 'Mis Finanzas', transactions: [{ date: '2026-02-30', type: 'expense', amount: 1000 }] }).valid, false);
    assert.equal(validateBackupPayload({ app: 'Mis Finanzas', transactions: [], accounts: [{ name: 'Sin id' }] }).valid, false);
    assert.equal(validateBackupPayload({ app: 'Mis Finanzas', transactions: [], budgets: [{ monthlyLimit: 1000 }] }).valid, false);

    // Stopwords skipped by learning
    assert.deepEqual(extractKeywords('pague recibo factura cuota cuotas daviplata luquitas milloncito'), []);
  });

  it('detects potential duplicate within 60 seconds window', () => {
    const nowMs = Date.parse('2026-12-26T15:00:30Z');
    const existing = [
      {
        id: 'tx1',
        type: 'expense',
        amount: 15000,
        categoryId: 'alimentacion',
        accountId: 'nequi',
        date: '2026-12-26',
        note: 'Almuerzo',
        createdAt: '2026-12-26T15:00:00Z',
      },
    ];
    assert.ok(findPotentialDuplicate(existing[0], existing, { windowMs: 60_000, nowMs }));
    assert.equal(findPotentialDuplicate(existing[0], existing, { windowMs: 60_000, nowMs: nowMs + 90_000 }), null);
  });
});

describe('CSV export & round-trip import', () => {
  it('exports UTF-8 BOM CSV with RFC 4180 escaping, formula neutralization, and imports back identically', () => {
    const accountsMap = Object.fromEntries(DEFAULT_ACCOUNTS.map((a) => [a.id, a]));
    const categoriesMap = Object.fromEntries(DEFAULT_CATEGORIES.map((c) => [c.id, c]));
    const txs = [
      {
        id: '1',
        type: 'expense',
        amount: 18500,
        categoryId: 'alimentacion',
        accountId: 'nequi',
        toAccountId: null,
        date: '2026-12-26',
        note: 'Almuerzo "ejecutivo", con jugo',
      },
      {
        id: '2',
        type: 'transfer',
        amount: 100000,
        categoryId: 'transferencia',
        accountId: 'banco',
        toAccountId: 'nequi',
        date: '2026-12-25',
        note: 'Recarga Nequi',
      },
      {
        id: '3',
        type: 'expense',
        amount: 5000,
        categoryId: 'otros_gastos',
        accountId: 'efectivo',
        toAccountId: null,
        date: '2026-12-24',
        note: '=SUM(A1:A2)',
      },
    ];

    const csv = exportTransactionsToCSV(txs, { categoriesMap, accountsMap });
    assert.ok(csv.startsWith('\uFEFFFecha,Tipo,Monto_COP,Categoria,Cuenta,Cuenta_Destino,Nota'));
    assert.ok(csv.includes("'=SUM(A1:A2)"), 'Formula injection must be prefixed with single quote');

    const parsed = parseTransactionsFromCSV(csv, { categories: DEFAULT_CATEGORIES, accounts: DEFAULT_ACCOUNTS });
    assert.equal(parsed.errors.length, 0);
    assert.equal(parsed.warnings.length, 0);
    assert.equal(parsed.transactions.length, 3);
    assert.equal(parsed.transactions[0].note, 'Almuerzo "ejecutivo", con jugo');
    assert.equal(parsed.transactions[0].amount, 18500);
    assert.equal(parsed.transactions[1].type, 'transfer');
    assert.equal(parsed.transactions[1].accountId, 'banco');
    assert.equal(parsed.transactions[1].toAccountId, 'nequi');
    assert.equal(parsed.transactions[2].note, '=SUM(A1:A2)');

    // Re-importing against existingTransactions skips duplicates
    const dupRes = parseTransactionsFromCSV(csv, {
      categories: DEFAULT_CATEGORIES,
      accounts: DEFAULT_ACCOUNTS,
      existingTransactions: txs,
    });
    assert.equal(dupRes.transactions.length, 0);
    assert.equal(dupRes.skippedDuplicates, 3);

    // Semicolon-delimited Colombian Excel CSV + unknown account warning
    const semiCsv = '\uFEFFFecha;Tipo;Monto_COP;Categoria;Cuenta;Cuenta_Destino;Nota\r\n2026-12-20;Gasto;12000;Mercado;Cuenta Rara;;Huevos';
    const semiParsed = parseTransactionsFromCSV(semiCsv, { categories: DEFAULT_CATEGORIES, accounts: DEFAULT_ACCOUNTS });
    assert.equal(semiParsed.errors.length, 0);
    assert.equal(semiParsed.transactions.length, 1);
    assert.equal(semiParsed.transactions[0].amount, 12000);
    assert.equal(semiParsed.warnings.length, 1);
  });
});

describe('Static offline & GitHub Pages integrity', () => {
  it('verifies every PRECACHE_ASSETS entry in sw.js exists on disk and covers all src/ and styles/ files', () => {
    const swText = fs.readFileSync(path.join(REPO_ROOT, 'sw.js'), 'utf8');
    const match = /PRECACHE_ASSETS\s*=\s*\[([\s\S]*?)\];/.exec(swText);
    assert.ok(match, 'PRECACHE_ASSETS array missing in sw.js');
    const entries = [...match[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
    assert.ok(entries.length >= 25);
    const entrySet = new Set(entries);
    for (const rel of entries) {
      const target = rel === './' ? 'index.html' : rel.replace(/^\.\//, '');
      const fullPath = path.join(REPO_ROOT, target);
      assert.ok(fs.existsSync(fullPath), `Missing precache asset on disk: ${rel}`);
    }
    const walkAssets = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walkAssets(full);
        else if (/\.(js|css)$/.test(entry.name)) {
          const relPath = `./${path.relative(REPO_ROOT, full).replace(/\\/g, '/')}`;
          assert.ok(entrySet.has(relPath), `Runtime file missing from sw.js PRECACHE_ASSETS: ${relPath}`);
        }
      }
    };
    walkAssets(path.join(REPO_ROOT, 'src'));
    walkAssets(path.join(REPO_ROOT, 'styles'));
  });

  it('verifies zero external CDN URLs and zero root-absolute asset paths in runtime files', () => {
    const runtimeFiles = [];
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === '.git' || entry.name === 'tests' || entry.name === 'node_modules') continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(html|css|js|webmanifest)$/.test(entry.name)) runtimeFiles.push(full);
      }
    };
    walk(REPO_ROOT);

    for (const file of runtimeFiles) {
      const content = fs.readFileSync(file, 'utf8');
      const rel = path.relative(REPO_ROOT, file);
      // Allow W3C SVG namespace URI in JS/SVG markup only
      const stripped = content.replace(/http:\/\/www\.w3\.org\/2000\/svg/g, '');
      assert.ok(
        !/https?:\/\//i.test(stripped),
        `Found unexpected external URL in ${rel}`
      );
      if (file.endsWith('.html')) {
        assert.ok(!/(?:href|src)="\/(?!\/)/.test(content), `Found root-absolute path in ${rel}`);
      }
    }
  });

  it('verifies sw.js uses versioned >= v6 cache, cache:reload install, SKIP_WAITING, cache-first assets, and never touches IndexedDB', () => {
    const swText = fs.readFileSync(path.join(REPO_ROOT, 'sw.js'), 'utf8');
    const verMatch = /CACHE_VERSION\s*=\s*'v(\d+)'/.exec(swText);
    assert.ok(verMatch && Number(verMatch[1]) >= 6, 'CACHE_VERSION must be >= v6');
    assert.match(swText, /SKIP_WAITING/);
    assert.match(swText, /cache:\s*'reload'/);
    assert.match(swText, /cache:\s*'no-cache'/);
    assert.match(swText, /ignoreSearch:\s*true/);
    const withoutPrecachePath = swText.replace(/\.\/src\/db\/indexeddb\.js/g, '');
    assert.ok(!/indexedDB/i.test(withoutPrecachePath), 'sw.js must never touch or delete IndexedDB');
    assert.ok(swText.includes('./src/services/storage-persistence.js'));
    assert.ok(swText.includes('./src/db/migrations.js'));
    assert.ok(swText.includes('./src/ui/numeric-input.js'));
  });
});

describe('account and category validation', () => {
  it('validates account names (up to 40 chars), kind, uniqueness, and initial balances', () => {
    assert.equal(validateAccount({ name: 'Bancolombia', initialBalance: 0 }, DEFAULT_ACCOUNTS).valid, true);
    assert.equal(validateAccount({ name: 'Tarjeta de crédito Davivienda', kind: 'credit', initialBalance: -150000 }, DEFAULT_ACCOUNTS).valid, true);
    assert.equal(validateAccount({ name: 'Inválida', kind: 'loan', initialBalance: 0 }, DEFAULT_ACCOUNTS).valid, false);
    assert.equal(validateAccount({ name: '   ', initialBalance: 0 }, DEFAULT_ACCOUNTS).valid, false);
    assert.equal(validateAccount({ name: 'nequí', initialBalance: 0 }, DEFAULT_ACCOUNTS).valid, false); // accent-normalized duplicate
    assert.equal(validateAccount({ name: 'Nequi', initialBalance: 1000 }, DEFAULT_ACCOUNTS, { editingId: 'nequi' }).valid, true);
    assert.equal(validateAccount({ name: 'Nu', initialBalance: 12.5 }, DEFAULT_ACCOUNTS).valid, false);
    assert.equal(validateAccount({ name: 'Tarjeta de crédito Bancolombia', kind: 'credit', initialBalance: 0 }, DEFAULT_ACCOUNTS, { editingId: 'tc_bancolombia' }).valid, true);
  });

  it('validates category uniqueness per type while allowing same name across expense and income', () => {
    assert.equal(validateCategory({ name: 'Mascotas', type: 'expense' }, DEFAULT_CATEGORIES).valid, true);
    assert.equal(validateCategory({ name: 'alimentacion', type: 'expense' }, DEFAULT_CATEGORIES).valid, false);
    assert.equal(validateCategory({ name: 'Negocio', type: 'expense' }, DEFAULT_CATEGORIES).valid, true);
    assert.equal(validateCategory({ name: 'Salario', type: 'income' }, DEFAULT_CATEGORIES, { editingId: 'salario' }).valid, true);
  });
});

describe('storage persistence service', () => {
  it('handles persisted, newly granted, denied, unsupported, and error states', async () => {
    const already = await checkAndRequestStoragePersistence({
      storage: {
        persisted: async () => true,
        persist: async () => { throw new Error('should not be called'); },
        estimate: async () => ({ usage: 2048, quota: 100000 }),
      },
    });
    assert.equal(already.status, 'persisted');
    assert.equal(already.persisted, true);
    assert.equal(formatStorageStatus(already).badgeText, 'Protegido');

    const granted = await checkAndRequestStoragePersistence({
      storage: {
        persisted: async () => false,
        persist: async () => true,
      },
    });
    assert.equal(granted.status, 'persisted');

    const denied = await checkAndRequestStoragePersistence({
      storage: {
        persisted: async () => false,
        persist: async () => false,
      },
    });
    assert.equal(denied.status, 'not_persisted');
    assert.equal(formatStorageStatus(denied).badgeText, 'Estándar');

    const unsupported = await checkAndRequestStoragePersistence({});
    assert.equal(unsupported.status, 'unsupported');
    assert.equal(formatStorageStatus(unsupported).badgeText, 'No soportado');

    const errored = await checkAndRequestStoragePersistence({
      storage: {
        persisted: async () => { throw new Error('blocked'); },
        persist: async () => { throw new Error('blocked'); },
      },
    });
    assert.equal(errored.status, 'not_persisted');
  });
});

import {
  createPinCredentials,
  isValidPinFormat,
  verifyPin,
} from '../src/services/pin-lock.js';

describe('Wave B: credit card metadata validation and local PIN crypto', () => {
  it('validates optional creditLimit, cutoffDay, and paymentDueDay on credit accounts', () => {
    assert.equal(
      validateAccount({ name: 'Visa Oro', kind: 'credit', initialBalance: -100000, creditLimit: 5000000, cutoffDay: 15, paymentDueDay: 5 }, DEFAULT_ACCOUNTS).valid,
      true
    );
    assert.equal(
      validateAccount({ name: 'Visa Oro', kind: 'credit', initialBalance: 0, creditLimit: 0 }, DEFAULT_ACCOUNTS).valid,
      false
    );
    assert.equal(
      validateAccount({ name: 'Visa Oro', kind: 'credit', initialBalance: 0, cutoffDay: 32 }, DEFAULT_ACCOUNTS).valid,
      false
    );
    assert.equal(
      validateAccount({ name: 'Visa Oro', kind: 'credit', initialBalance: 0, paymentDueDay: 0 }, DEFAULT_ACCOUNTS).valid,
      false
    );
  });

  it('hashes and verifies local 4-6 digit PINs using salted SHA-256', async () => {
    assert.equal(isValidPinFormat('123'), false);
    assert.equal(isValidPinFormat('1234'), true);
    assert.equal(isValidPinFormat('123456'), true);
    assert.equal(isValidPinFormat('1234567'), false);
    assert.equal(isValidPinFormat('12ab'), false);

    const creds = await createPinCredentials('2468');
    assert.ok(creds.pinSalt.length === 32);
    assert.ok(creds.pinHash.length === 64);
    assert.equal(await verifyPin('2468', creds.pinSalt, creds.pinHash), true);
    assert.equal(await verifyPin('2469', creds.pinSalt, creds.pinHash), false);
    assert.equal(await verifyPin('', creds.pinSalt, creds.pinHash), false);
  });
});
