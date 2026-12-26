import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { DEFAULT_ACCOUNTS, DEFAULT_CATEGORIES } from '../src/core/constants.js';
import { getCurrentMonthColombia, getTodayColombia, isValidISODate } from '../src/core/colombia-time.js';
import { formatCOP, formatCompactCOP, formatSignedCOP, parseCOPInput, parseSignedCOPInput } from '../src/core/currency.js';
import { exportTransactionsToCSV, parseTransactionsFromCSV } from '../src/core/csv.js';
import {
  findPotentialDuplicate,
  validateBackupPayload,
  validateBudget,
  validateGoal,
  validateRecurring,
  validateTransaction,
} from '../src/core/validation.js';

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
    assert.equal(validateBackupPayload({ app: 'Otro', transactions: [] }).valid, false);
    assert.equal(validateBackupPayload({ app: 'Mis Finanzas', transactions: [] }).valid, true);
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
  it('exports UTF-8 BOM CSV with RFC 4180 escaping and imports back identically', () => {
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
    ];

    const csv = exportTransactionsToCSV(txs, { categoriesMap, accountsMap });
    assert.ok(csv.startsWith('\uFEFFFecha,Tipo,Monto_COP,Categoria,Cuenta,Cuenta_Destino,Nota'));

    const parsed = parseTransactionsFromCSV(csv, { categories: DEFAULT_CATEGORIES, accounts: DEFAULT_ACCOUNTS });
    assert.equal(parsed.errors.length, 0);
    assert.equal(parsed.transactions.length, 2);
    assert.equal(parsed.transactions[0].note, 'Almuerzo "ejecutivo", con jugo');
    assert.equal(parsed.transactions[0].amount, 18500);
    assert.equal(parsed.transactions[1].type, 'transfer');
    assert.equal(parsed.transactions[1].accountId, 'banco');
    assert.equal(parsed.transactions[1].toAccountId, 'nequi');
  });
});

describe('Static offline & GitHub Pages integrity', () => {
  it('verifies every PRECACHE_ASSETS entry in sw.js exists on disk', () => {
    const swText = fs.readFileSync(path.join(REPO_ROOT, 'sw.js'), 'utf8');
    const match = /PRECACHE_ASSETS\s*=\s*\[([\s\S]*?)\];/.exec(swText);
    assert.ok(match, 'PRECACHE_ASSETS array missing in sw.js');
    const entries = [...match[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
    assert.ok(entries.length >= 25);
    for (const rel of entries) {
      const target = rel === './' ? 'index.html' : rel.replace(/^\.\//, '');
      const fullPath = path.join(REPO_ROOT, target);
      assert.ok(fs.existsSync(fullPath), `Missing precache asset on disk: ${rel}`);
    }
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
});
