import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { inferAccountKind, migrateDataToV2 } from '../src/db/migrations.js';

describe('inferAccountKind', () => {
  it('respects explicit kind and infers credit vs asset accurately', () => {
    assert.equal(inferAccountKind({ id: 'x', name: 'Ahorros', kind: 'credit' }), 'credit');
    assert.equal(inferAccountKind({ id: 'x', name: 'Tarjeta X', kind: 'asset' }), 'asset');
    assert.equal(inferAccountKind({ id: 'tc_visa', name: 'Visa' }), 'credit');
    assert.equal(inferAccountKind({ id: 'custom', name: 'Tarjeta de crédito Bancolombia' }), 'credit');
    assert.equal(inferAccountKind({ id: 'debito', name: 'Tarjeta débito Bancolombia' }), 'asset');
    assert.equal(inferAccountKind({ id: 'nequi', name: 'Nequi' }), 'asset');
  });
});

describe('migrateDataToV2', () => {
  it('migrates v1.0 accounts cleanly without losing data or balances', () => {
    const legacyAccounts = [
      { id: 'efectivo', name: 'Efectivo', color: '#0F8A5F', icon: 'wallet', initialBalance: 50000, order: 1 },
      { id: 'nequi', name: 'Nequi', color: '#C02673', icon: 'smartphone', initialBalance: 200000, order: 2 },
      { id: 'banco', name: 'Banco', color: '#2563EB', icon: 'landmark', initialBalance: 1500000, order: 3 },
    ];
    const res = migrateDataToV2({
      accounts: legacyAccounts,
      categories: [{ id: 'alimentacion', name: 'Alimentación', type: 'expense' }],
      settings: { id: 'app_settings', theme: 'dark' },
    });

    assert.equal(res.settingsChanged, true);
    assert.equal(res.settings.schemaMigratedVersion, 2);
    assert.equal(res.settings.theme, 'dark');

    const byId = Object.fromEntries(res.accounts.map((a) => [a.id, a]));
    assert.equal(byId.efectivo.initialBalance, 50000);
    assert.equal(byId.nequi.initialBalance, 200000);
    assert.equal(byId.banco.name, 'Bancolombia (ahorros)');
    assert.equal(byId.banco.initialBalance, 1500000);
    assert.equal(byId.banco.kind, 'asset');
    assert.equal(byId.nu_cuenta.name, 'Nu cuenta');
    assert.equal(byId.nu_cuenta.kind, 'asset');
    assert.equal(byId.tc_bancolombia.name, 'Tarjeta de crédito Bancolombia');
    assert.equal(byId.tc_bancolombia.kind, 'credit');
    assert.equal(byId.tc_nu.name, 'Tarjeta Nu');
    assert.equal(byId.tc_nu.kind, 'credit');
    assert.equal(res.categories[0].hidden, false);
  });

  it('migrates v1.1 accounts preserving Daviplata and custom accounts without duplicates', () => {
    const v11Accounts = [
      { id: 'efectivo', name: 'Efectivo', initialBalance: 0, order: 1, hidden: false },
      { id: 'nequi', name: 'Nequi', initialBalance: 10000, order: 2, hidden: false },
      { id: 'daviplata', name: 'Daviplata', initialBalance: 80000, order: 2.5, hidden: false },
      { id: 'banco', name: 'Banco', initialBalance: 500000, order: 4, hidden: false },
      { id: 'acc_custom', name: 'Alcancia', initialBalance: 300000, order: 5, hidden: false },
    ];
    const res = migrateDataToV2({
      accounts: v11Accounts,
      settings: { id: 'app_settings', daviplataMigrated: true },
    });

    const names = res.accounts.map((a) => a.name);
    assert.ok(names.includes('Daviplata'));
    assert.ok(names.includes('Alcancia'));
    assert.ok(names.includes('Bancolombia (ahorros)'));
    assert.ok(names.includes('Nu cuenta'));
    assert.ok(names.includes('Tarjeta de crédito Bancolombia'));
    assert.ok(names.includes('Tarjeta Nu'));
    assert.equal(res.accounts.length, 8);
    assert.equal(res.accounts.find((a) => a.id === 'daviplata').initialBalance, 80000);
  });

  it('preserves user-renamed banco account ("Davivienda") and adds Bancolombia (ahorros) separately', () => {
    const renamedAccounts = [
      { id: 'efectivo', name: 'Efectivo', initialBalance: 0, order: 1, hidden: false },
      { id: 'nequi', name: 'Nequi', initialBalance: 0, order: 2, hidden: false },
      { id: 'banco', name: 'Davivienda', initialBalance: 900000, order: 3, hidden: false },
    ];
    const res = migrateDataToV2({
      accounts: renamedAccounts,
      settings: { id: 'app_settings' },
    });

    assert.equal(res.accounts.find((a) => a.id === 'banco').name, 'Davivienda');
    assert.equal(res.accounts.find((a) => a.id === 'banco').initialBalance, 900000);
    const addedBancolombia = res.accounts.find((a) => a.id === 'bancolombia_ahorros');
    assert.ok(addedBancolombia);
    assert.equal(addedBancolombia.name, 'Bancolombia (ahorros)');
    assert.equal(addedBancolombia.kind, 'asset');
  });

  it('is strictly idempotent when run twice', () => {
    const first = migrateDataToV2({
      accounts: [
        { id: 'efectivo', name: 'Efectivo', initialBalance: 1000, order: 1 },
        { id: 'nequi', name: 'Nequi', initialBalance: 2000, order: 2 },
        { id: 'banco', name: 'Banco', initialBalance: 3000, order: 3 },
      ],
      settings: { id: 'app_settings' },
    });
    const second = migrateDataToV2({
      accounts: first.accounts,
      categories: first.categories,
      settings: first.settings,
    });

    assert.equal(second.settingsChanged, false);
    assert.equal(second.changedAccounts.length, 0);
    assert.equal(second.accounts.length, first.accounts.length);
  });
});

import { migrateDataToV3 } from '../src/db/migrations.js';

describe('migrateDataToV3', () => {
  it('adds credit card optional fields, recurring kind, and privacy/PIN defaults without overwriting user values', () => {
    const res = migrateDataToV3({
      accounts: [
        { id: 'nequi', name: 'Nequi', kind: 'asset', initialBalance: 100000 },
        { id: 'tc_nu', name: 'Tarjeta Nu', kind: 'credit', initialBalance: -50000 },
        { id: 'tc_custom', name: 'Visa', kind: 'credit', initialBalance: 0, creditLimit: 3000000, cutoffDay: 12, paymentDueDay: 2 },
      ],
      categories: [{ id: 'alimentacion', name: 'Alimentación', type: 'expense' }],
      recurring: [
        { id: 'r1', name: 'Arriendo', amount: 1200000 },
        { id: 'r2', name: 'Salario', amount: 3000000, kind: 'income' },
      ],
      settings: { id: 'app_settings', theme: 'dark', autoPrivacyOnHide: true },
    });

    assert.equal(res.settingsChanged, true);
    assert.equal(res.settings.schemaMigratedVersion, 3);
    assert.equal(res.settings.theme, 'dark');
    assert.equal(res.settings.autoPrivacyOnHide, true);
    assert.equal(res.settings.pinEnabled, false);
    assert.equal(res.settings.pinHash, null);
    assert.equal(res.settings.pinSalt, null);

    const byId = Object.fromEntries(res.accounts.map((a) => [a.id, a]));
    assert.equal(byId.tc_nu.creditLimit, null);
    assert.equal(byId.tc_nu.cutoffDay, null);
    assert.equal(byId.tc_nu.paymentDueDay, null);
    assert.equal(byId.tc_custom.creditLimit, 3000000);
    assert.equal(byId.tc_custom.cutoffDay, 12);
    assert.equal(byId.tc_custom.paymentDueDay, 2);

    assert.equal(res.recurring[0].kind, 'expense');
    assert.equal(res.recurring[1].kind, 'income');

    const second = migrateDataToV3({
      accounts: res.accounts,
      categories: res.categories,
      recurring: res.recurring,
      settings: res.settings,
    });
    assert.equal(second.settingsChanged, false);
    assert.equal(second.changedAccounts.length, 0);
    assert.equal(second.changedRecurring.length, 0);
  });

  it('chains v1 -> v2 -> v3 preserving all balances and accounts', () => {
    const v2 = migrateDataToV2({
      accounts: [
        { id: 'efectivo', name: 'Efectivo', initialBalance: 25000, order: 1 },
        { id: 'daviplata', name: 'Daviplata', initialBalance: 50000, order: 2 },
        { id: 'banco', name: 'Banco', initialBalance: 400000, order: 3 },
      ],
      settings: { id: 'app_settings', theme: 'light' },
    });
    const v3 = migrateDataToV3({
      accounts: v2.accounts,
      categories: v2.categories,
      recurring: [],
      settings: v2.settings,
    });
    assert.equal(v3.settings.schemaMigratedVersion, 3);
    assert.equal(v3.accounts.find((a) => a.id === 'daviplata').initialBalance, 50000);
    assert.equal(v3.accounts.find((a) => a.id === 'banco').name, 'Bancolombia (ahorros)');
    assert.ok('creditLimit' in v3.accounts.find((a) => a.id === 'tc_bancolombia'));
  });
});
