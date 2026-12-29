import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_ACCOUNTS, DEFAULT_CATEGORIES } from '../src/core/constants.js';
import { buildLearnedRules } from '../src/core/learning.js';
import { parseMoneyAmount, parseUtterance } from '../src/core/voice-parser.js';

// Fixed Colombia moment: Saturday 2026-12-26 21:30:00 COT == 2026-12-27T02:30:00Z
const FIXED_NOW = new Date('2026-12-27T02:30:00Z');

describe('voice-parser v1.2 required user examples', () => {
  it('parses "pagué 30 mil con la Nu" as credit card expense on Tarjeta Nu', () => {
    const res = parseUtterance('pagué 30 mil con la Nu', { now: FIXED_NOW, accounts: DEFAULT_ACCOUNTS });
    assert.equal(res.items.length, 1);
    const tx = res.items[0];
    assert.equal(tx.type, 'expense');
    assert.equal(tx.amount, 30000);
    assert.equal(tx.accountId, 'tc_nu');
    assert.equal(tx.needsAccount, false);
    assert.equal(tx.accountPromptReason, null);
  });

  it('parses "compré mercado por 120 mil con la tarjeta Bancolombia"', () => {
    const res = parseUtterance('compré mercado por 120 mil con la tarjeta Bancolombia', { now: FIXED_NOW, accounts: DEFAULT_ACCOUNTS });
    assert.equal(res.items.length, 1);
    const tx = res.items[0];
    assert.equal(tx.type, 'expense');
    assert.equal(tx.amount, 120000);
    assert.equal(tx.categoryId, 'mercado');
    assert.equal(tx.accountId, 'tc_bancolombia');
    assert.equal(tx.note, 'Mercado');
    assert.equal(tx.accountPromptReason, null);
  });

  it('parses "pagué la tarjeta Nu con 200 mil desde Nequi" as card payment transfer', () => {
    const res = parseUtterance('pagué la tarjeta Nu con 200 mil desde Nequi', { now: FIXED_NOW, accounts: DEFAULT_ACCOUNTS });
    assert.equal(res.items.length, 1);
    const tx = res.items[0];
    assert.equal(tx.type, 'transfer');
    assert.equal(tx.amount, 200000);
    assert.equal(tx.accountId, 'nequi');
    assert.equal(tx.toAccountId, 'tc_nu');
    assert.equal(tx.needsAccount, false);
    assert.equal(tx.needsToAccount, false);
    assert.equal(tx.note, 'Pago Tarjeta Nu');
  });

  it('parses "me transfirieron 500 mil a Bancolombia" as income to Bancolombia (ahorros)', () => {
    const res = parseUtterance('me transfirieron 500 mil a Bancolombia', { now: FIXED_NOW, accounts: DEFAULT_ACCOUNTS });
    assert.equal(res.items.length, 1);
    const tx = res.items[0];
    assert.equal(tx.type, 'income');
    assert.equal(tx.amount, 500000);
    assert.equal(tx.accountId, 'banco');
    assert.equal(tx.needsAccount, false);
    assert.equal(tx.accountPromptReason, null);
  });

  it('parses "mil quinientos" -> 1500 and "mil doscientos en bus" -> 1200 WITHOUT assuming Efectivo', () => {
    const r1 = parseUtterance('mil quinientos', { now: FIXED_NOW, accounts: DEFAULT_ACCOUNTS });
    assert.equal(r1.items[0].amount, 1500);
    assert.equal(r1.items[0].accountId, null);
    assert.equal(r1.items[0].needsAccount, true);
    assert.equal(r1.items[0].accountPromptReason, 'missing_account');

    const r2 = parseUtterance('mil doscientos en bus', { now: FIXED_NOW, accounts: DEFAULT_ACCOUNTS });
    assert.equal(r2.items[0].amount, 1200);
    assert.equal(r2.items[0].categoryId, 'transporte');
    assert.equal(r2.items[0].accountId, null);
    assert.equal(r2.items[0].note, 'Bus');
  });
});

describe('60 Colombian test phrases suite (slang, credit cards, transfers, ambiguities, dates)', () => {
  const cases = [
    // Credit cards: purchases & payments
    { q: 'pagué 30 mil con la Nu', type: 'expense', amount: 30000, accountId: 'tc_nu' },
    { q: 'compré mercado por 120 mil con la tarjeta Bancolombia', type: 'expense', amount: 120000, categoryId: 'mercado', accountId: 'tc_bancolombia' },
    { q: 'pagué la tarjeta Nu con 200 mil desde Nequi', type: 'transfer', amount: 200000, accountId: 'nequi', toAccountId: 'tc_nu' },
    { q: 'me transfirieron 500 mil a Bancolombia', type: 'income', amount: 500000, accountId: 'banco' },
    { q: 'compré tenis por 250 mil con mi tarjeta de crédito Bancolombia', type: 'expense', amount: 250000, categoryId: 'ropa', accountId: 'tc_bancolombia' },
    { q: 'pagué 45 mil de Netflix con la morada', type: 'expense', amount: 45000, categoryId: 'servicios', accountId: 'tc_nu' },
    { q: 'pagué la tarjeta Bancolombia con 350 mil desde Bancolombia', type: 'transfer', amount: 350000, accountId: 'banco', toAccountId: 'tc_bancolombia' },
    { q: 'aboné 150 mil a la tarjeta Nu desde Bancolombia', type: 'transfer', amount: 150000, accountId: 'banco', toAccountId: 'tc_nu' },
    { q: 'pagué 200 mil de la tarjeta Nu desde Nequi', type: 'transfer', amount: 200000, accountId: 'nequi', toAccountId: 'tc_nu' },
    { q: 'pagué la tarjeta Bancolombia por 300 mil', type: 'transfer', amount: 300000, accountId: null, toAccountId: 'tc_bancolombia', prompt: 'missing_source_account' },
    { q: 'pagué la cuota de la tarjeta Nu desde mi cuenta Nu', type: 'transfer', amount: null, accountId: 'nu_cuenta', toAccountId: 'tc_nu', needsAmount: true },
    { q: 'saldé 80 mil de la tarjeta Bancolombia desde Nequi', type: 'transfer', amount: 80000, accountId: 'nequi', toAccountId: 'tc_bancolombia' },
    { q: 'pagué 50 mil de almuerzo con tarjeta', type: 'expense', amount: 50000, categoryId: 'alimentacion', accountId: null, prompt: 'ambiguous_card' },
    { q: 'compré chaqueta de 180 mil con la tarjeta de crédito', type: 'expense', amount: 180000, categoryId: 'ropa', accountId: null, prompt: 'ambiguous_card' },
    { q: 'pagué la tarjeta con 200 mil desde Nequi', type: 'transfer', amount: 200000, accountId: 'nequi', toAccountId: null, prompt: 'ambiguous_card' },
    { q: 'compré mercado a cuotas por 300 mil', type: 'expense', amount: 300000, categoryId: 'mercado', accountId: null, prompt: 'ambiguous_card' },
    { q: 'pagué 45 mil con débito Bancolombia', type: 'expense', amount: 45000, accountId: 'banco' },
    { q: 'compré café 7 mil con la tarjeta débito de Bancolombia', type: 'expense', amount: 7000, categoryId: 'alimentacion', accountId: 'banco' },
    { q: 'pagué 30 mil con Nu', type: 'expense', amount: 30000, accountId: null, prompt: 'ambiguous_account' },
    { q: 'compré empanadas 6 mil con cuenta Nu', type: 'expense', amount: 6000, categoryId: 'alimentacion', accountId: 'nu_cuenta' },
    { q: 'pagué 50 mil de mercado con la tarjeta Nu', type: 'expense', amount: 50000, categoryId: 'mercado', accountId: 'tc_nu' },

    // Transfers & withdrawals & deposits
    { q: 'transferí 300 mil de Bancolombia a Nequi', type: 'transfer', amount: 300000, accountId: 'banco', toAccountId: 'nequi' },
    { q: 'pasé 80 mil a Nequi desde Bancolombia', type: 'transfer', amount: 80000, accountId: 'banco', toAccountId: 'nequi' },
    { q: 'transferí 100 mil de Bancolombia a mi cuenta Nu', type: 'transfer', amount: 100000, accountId: 'banco', toAccountId: 'nu_cuenta' },
    { q: 'transferí 75 mil de Nu cuenta a Nequi', type: 'transfer', amount: 75000, accountId: 'nu_cuenta', toAccountId: 'nequi' },
    { q: 'saqué 100 lucas de Bancolombia', type: 'transfer', amount: 100000, accountId: 'banco', toAccountId: 'efectivo' },
    { q: 'retiré 200 mil de Nequi', type: 'transfer', amount: 200000, accountId: 'nequi', toAccountId: 'efectivo' },
    { q: 'metí 50 mil a Nequi', type: 'transfer', amount: 50000, accountId: 'efectivo', toAccountId: 'nequi' },
    { q: 'transferí 90 mil desde Nequi', type: 'transfer', amount: 90000, accountId: 'nequi', toAccountId: null, prompt: 'missing_destination_account' },
    { q: 'consigné 400 mil a Bancolombia', type: 'transfer', amount: 400000, accountId: null, toAccountId: 'banco', prompt: 'missing_source_account' },

    // Incomes
    { q: 'me entraron 2 millones a Bancolombia', type: 'income', amount: 2000000, accountId: 'banco' },
    { q: 'me pagaron la quincena de millón quinientos en Bancolombia', type: 'income', amount: 1500000, categoryId: 'salario', accountId: 'banco' },
    { q: 'recibí 350 mil de freelance en Nequi', type: 'income', amount: 350000, categoryId: 'freelance', accountId: 'nequi' },
    { q: 'vendí unas cosas por 120 mil en efectivo', type: 'income', amount: 120000, categoryId: 'negocio', accountId: 'efectivo' },
    { q: 'me consignaron 800 mil del bono', type: 'income', amount: 800000, categoryId: 'salario', accountId: null, prompt: 'missing_account' },
    { q: 'me transfirieron 200 mil a Nu', type: 'income', amount: 200000, accountId: 'nu_cuenta' },
    { q: 'cobre 250 mil de un cliente en Nequi', type: 'income', amount: 250000, categoryId: 'freelance', accountId: 'nequi' },

    // Compound amounts & Colombian slang
    { q: 'mil quinientos', type: 'expense', amount: 1500, accountId: null, prompt: 'missing_account' },
    { q: 'mil doscientos en bus', type: 'expense', amount: 1200, categoryId: 'transporte', accountId: null, prompt: 'missing_account' },
    { q: 'mil 500 en empanada con efectivo', type: 'expense', amount: 1500, categoryId: 'alimentacion', accountId: 'efectivo' },
    { q: 'gasté 15 mil en almuerzo con Nequi', type: 'expense', amount: 15000, categoryId: 'alimentacion', accountId: 'nequi', date: '2026-12-26' },
    { q: 'ayer pagué 8 lucas de bus', type: 'expense', amount: 8000, categoryId: 'transporte', accountId: null, prompt: 'missing_account', date: '2026-12-25' },
    { q: 'compré una arepa con queso por 4500 en efectivo', type: 'expense', amount: 4500, categoryId: 'alimentacion', accountId: 'efectivo' },
    { q: 'compré dos empanadas en tres mil quinientos con Nequi', type: 'expense', amount: 3500, categoryId: 'alimentacion', accountId: 'nequi' },
    { q: 'pagué media luca de tinto en efectivo', type: 'expense', amount: 500, categoryId: 'alimentacion', accountId: 'efectivo' },
    { q: 'quinientos pesos de pan en efectivo', type: 'expense', amount: null, needsAmount: true, amountPromptReason: 'ambiguous_amount', amountCandidates: [500, 500000], categoryId: 'alimentacion', accountId: 'efectivo' },
    { q: 'gasté ciento veinte mil en el D1 con Nequi', type: 'expense', amount: 120000, categoryId: 'mercado', accountId: 'nequi' },
    { q: 'pagué doscientos treinta y cinco mil de arriendo con Bancolombia', type: 'expense', amount: 235000, categoryId: 'vivienda', accountId: 'banco' },
    { q: 'pagué un palo y medio de arriendo con Bancolombia', type: 'expense', amount: 1500000, categoryId: 'vivienda', accountId: 'banco' },
    { q: 'compré buñuelo y pandebono 5 mil con efectivo', type: 'expense', amount: 5000, categoryId: 'alimentacion', accountId: 'efectivo' },
    { q: 'almorcé bandeja paisa 28k con la Nu', type: 'expense', amount: 28000, categoryId: 'alimentacion', accountId: 'tc_nu' },
    { q: 'pagué 2.950 de Transmilenio en efectivo', type: 'expense', amount: 2950, categoryId: 'transporte', accountId: 'efectivo' },
    { q: 'pedí Frisby por 42 mil con la tarjeta Bancolombia', type: 'expense', amount: 42000, categoryId: 'alimentacion', accountId: 'tc_bancolombia' },
    { q: 'tomé tinto en Juan Valdez 9 mil con Nequi', type: 'expense', amount: 9000, categoryId: 'alimentacion', accountId: 'nequi' },
    { q: 'compré tamal y almojábana por 12 mil en efectivo', type: 'expense', amount: 12000, categoryId: 'alimentacion', accountId: 'efectivo' },
    { q: 'antier tanqueé 60 mil de gasolina con la Nu', type: 'expense', amount: 60000, categoryId: 'transporte', accountId: 'tc_nu', date: '2026-12-24' },
    { q: 'pagué 65 mil del recibo del agua con Bancolombia', type: 'expense', amount: 65000, categoryId: 'servicios', accountId: 'banco' },
    { q: 'compré medicinas en Farmatodo por 38 mil con Nequi', type: 'expense', amount: 38000, categoryId: 'salud', accountId: 'nequi' },
    { q: 'fui a cine por 32 mil con la tarjeta Bancolombia', type: 'expense', amount: 32000, categoryId: 'entretenimiento', accountId: 'tc_bancolombia' },
    { q: 'compré salchipapa 22 mil con efectivo', type: 'expense', amount: 22000, categoryId: 'alimentacion', accountId: 'efectivo' },
    { q: 'pagué parqueadero 10 mil en efectivo', type: 'expense', amount: 10000, categoryId: 'transporte', accountId: 'efectivo' },

    // Missing amount / unknown account / no false positives
    { q: 'compré café con Nequi', type: 'expense', amount: null, categoryId: 'alimentacion', accountId: 'nequi', needsAmount: true },
    { q: 'gasté en almuerzo', type: 'expense', amount: null, categoryId: 'alimentacion', accountId: null, needsAmount: true, prompt: 'missing_account' },
    { q: 'gasté 15 mil en almuerzo con PayPal', type: 'expense', amount: 15000, categoryId: 'alimentacion', accountId: null, prompt: 'unknown_account', unknownName: 'PayPal' },
  ];

  assert.ok(cases.length >= 55, `Expected at least 55 Colombian phrases, got ${cases.length}`);

  for (const tc of cases) {
    it(`phrase: "${tc.q}"`, () => {
      const res = parseUtterance(tc.q, { now: FIXED_NOW, accounts: DEFAULT_ACCOUNTS });
      assert.equal(res.items.length, 1, `Expected 1 item for "${tc.q}", got ${res.items.length}`);
      const item = res.items[0];
      assert.equal(item.type, tc.type, `type mismatch for "${tc.q}"`);
      assert.equal(item.amount, tc.amount, `amount mismatch for "${tc.q}"`);
      if (tc.categoryId !== undefined) assert.equal(item.categoryId, tc.categoryId, `category mismatch for "${tc.q}"`);
      assert.equal(item.accountId, tc.accountId, `accountId mismatch for "${tc.q}"`);
      if (tc.toAccountId !== undefined) assert.equal(item.toAccountId, tc.toAccountId, `toAccountId mismatch for "${tc.q}"`);
      if (tc.date !== undefined) assert.equal(item.date, tc.date, `date mismatch for "${tc.q}"`);
      if (tc.needsAmount) assert.equal(item.needsAmount, true);
      if (tc.amountPromptReason !== undefined) {
        assert.equal(item.amountPromptReason, tc.amountPromptReason, `amountPromptReason mismatch for "${tc.q}"`);
      }
      if (tc.amountCandidates !== undefined) {
        assert.deepEqual(item.amountCandidates, tc.amountCandidates, `amountCandidates mismatch for "${tc.q}"`);
      }
      if (tc.prompt) {
        assert.equal(item.accountPromptReason, tc.prompt, `prompt mismatch for "${tc.q}"`);
        assert.ok(item.accountCandidates.length >= 1, `expected candidates for "${tc.q}"`);
      } else {
        assert.equal(item.accountPromptReason, null, `unexpected prompt ${item.accountPromptReason} for "${tc.q}"`);
      }
      if (tc.unknownName) {
        assert.equal(item.unknownAccountName, tc.unknownName);
        assert.equal(item.unknownAccountReason, 'missing');
      }
    });
  }
});

describe('multi-expense phrases, compound money formats, dates, learning, and hidden accounts', () => {
  it('splits comma + y list, propagates date, and never assumes Efectivo', () => {
    const res = parseUtterance('antier compré café 6000, pasaje 3200 y almuerzo 18 mil en efectivo', {
      now: FIXED_NOW,
      accounts: DEFAULT_ACCOUNTS,
    });
    assert.equal(res.items.length, 3);
    assert.deepEqual(res.items.map((x) => x.amount), [6000, 3200, 18000]);
    assert.deepEqual(res.items.map((x) => x.date), ['2026-12-24', '2026-12-24', '2026-12-24']);
    assert.equal(res.items[0].accountId, null);
    assert.equal(res.items[0].accountPromptReason, 'missing_account');
    assert.equal(res.items[2].accountId, 'efectivo');
  });

  it('propagates explicit "todo con Nequi" across multiple items', () => {
    const res = parseUtterance('gasté 15 mil en almuerzo y 8 lucas de bus todo con Nequi', {
      now: FIXED_NOW,
      accounts: DEFAULT_ACCOUNTS,
    });
    assert.equal(res.items.length, 2);
    assert.equal(res.items[0].accountId, 'nequi');
    assert.equal(res.items[1].accountId, 'nequi');
  });

  it('does NOT split compound Spanish number "treinta y cinco mil"', () => {
    const res = parseUtterance('treinta y cinco mil en rappi y quince mil en taxi', {
      now: FIXED_NOW,
      accounts: DEFAULT_ACCOUNTS,
    });
    assert.equal(res.items.length, 2);
    assert.equal(res.items[0].amount, 35000);
    assert.equal(res.items[1].amount, 15000);
  });

  it('handles mixed expenses and income in one sentence', () => {
    const res = parseUtterance(
      'ayer pagué 50 mil de mercado con Bancolombia, luego 12 mil en Uber con Nequi y me entraron 200 mil de freelance en Nu cuenta',
      { now: FIXED_NOW, accounts: DEFAULT_ACCOUNTS }
    );
    assert.equal(res.items.length, 3);
    assert.equal(res.items[0].accountId, 'banco');
    assert.equal(res.items[1].accountId, 'nequi');
    assert.equal(res.items[2].type, 'income');
    assert.equal(res.items[2].accountId, 'nu_cuenta');
  });

  it('handles compound money formats and coin guard', () => {
    assert.equal(parseMoneyAmount('mil quinientos').amount, 1500);
    assert.equal(parseMoneyAmount('mil ciento cincuenta').amount, 1150);
    assert.equal(parseMoneyAmount('mil y medio').amount, 1500);
    assert.equal(parseMoneyAmount('una luca y media').amount, 1500);
    assert.equal(parseMoneyAmount('millón quinientos').amount, 1500000);
    assert.equal(parseMoneyAmount('millón doscientos mil').amount, 1200000);
    assert.equal(parseMoneyAmount('1.5 millones').amount, 1500000);
    assert.equal(parseMoneyAmount('12,5 mil').amount, 12500);
    assert.equal(parseMoneyAmount('15k').amount, 15000);
    assert.equal(parseMoneyAmount('$18.500').amount, 18500);
    assert.equal(parseMoneyAmount('2.500.000').amount, 2500000);
    assert.equal(parseMoneyAmount('dos millones quinientos mil').amount, 2500000);
    assert.equal(parseMoneyAmount('tres mil quinientos').amount, 3500);
    assert.equal(parseMoneyAmount('3 mil 500').amount, 3500);

    const guard = parseUtterance('gasté 10 mil dos empanadas en efectivo', { now: FIXED_NOW, accounts: DEFAULT_ACCOUNTS });
    assert.equal(guard.items[0].amount, 10000);
    assert.equal(guard.items[0].categoryId, 'alimentacion');
  });

  it('extracts relative dates and warns on hidden accounts without assuming Efectivo', () => {
    const rDate = parseUtterance('hace 3 días gasté 12 mil en farmacia con Nequi', { now: FIXED_NOW, accounts: DEFAULT_ACCOUNTS });
    assert.equal(rDate.items[0].date, '2026-12-23');
    assert.equal(rDate.items[0].categoryId, 'salud');

    const withHidden = DEFAULT_ACCOUNTS.map((a) => (a.id === 'tc_nu' ? { ...a, hidden: true } : a));
    const rHidden = parseUtterance('gasté 10 mil con la Nu', { now: FIXED_NOW, accounts: withHidden });
    assert.equal(rHidden.items[0].unknownAccountReason, 'hidden');
    assert.equal(rHidden.items[0].unknownAccountId, 'tc_nu');
    assert.equal(rHidden.items[0].accountId, null);
    assert.equal(rHidden.items[0].accountPromptReason, 'hidden_account');
  });

  it('matches custom/renamed accounts, categories, and learned rules without false warnings', () => {
    const customAccounts = [
      ...DEFAULT_ACCOUNTS,
      { id: 'daviplata', name: 'Daviplata', kind: 'asset', hidden: false },
      { id: 'acc_ahorros', name: 'Alcancia', kind: 'asset', hidden: false },
    ];
    const customCategories = [
      ...DEFAULT_CATEGORIES,
      { id: 'cat_mascotas', name: 'Mascotas', type: 'expense', hidden: false },
    ];
    const rCustom = parseUtterance('gasté 40 mil en mascotas con alcancia', {
      now: FIXED_NOW,
      accounts: customAccounts,
      categories: customCategories,
    });
    assert.equal(rCustom.items[0].accountId, 'acc_ahorros');
    assert.equal(rCustom.items[0].categoryId, 'cat_mascotas');

    const rDavi = parseUtterance('compré jugo de lulo 5 mil con Daviplata', {
      now: FIXED_NOW,
      accounts: customAccounts,
    });
    assert.equal(rDavi.items[0].accountId, 'daviplata');
    assert.equal(rDavi.items[0].accountPromptReason, null);
    assert.equal(rDavi.items[0].categoryId, 'alimentacion');

    const rAmigos = parseUtterance('gasté 20 mil en almuerzo con amigos en efectivo', {
      now: FIXED_NOW,
      accounts: DEFAULT_ACCOUNTS,
    });
    assert.equal(rAmigos.items[0].accountId, 'efectivo');
    assert.equal(rAmigos.items[0].accountWarning, null);

    const rules = buildLearnedRules('don pepe', 'alimentacion', 'expense', [], '2026-12-26T15:00:00-05:00');
    const learned = parseUtterance('gasté 14 mil en don pepe con Nequi', { now: FIXED_NOW, learnedRules: rules, accounts: DEFAULT_ACCOUNTS });
    assert.equal(learned.items[0].categoryId, 'alimentacion');
    assert.equal(learned.items[0].learnedMatch, true);
  });
});

describe('sub-1000 pesos shorthand, 500-999 ambiguity, luquitas/barras slang, quantities, and dates', () => {
  it('resolves 1-499 as thousands and asks with buttons for 500-999 without mil/lucas', () => {
    assert.equal(parseMoneyAmount('3 pesos').amount, 3000);
    assert.equal(parseMoneyAmount('tres pesos').amount, 3000);
    assert.equal(parseMoneyAmount('$250').amount, 250000);
    assert.equal(parseMoneyAmount('$3').amount, 3000);
    assert.equal(parseMoneyAmount('gasté 499 en pan con efectivo').amount, 499000);
    assert.equal(parseMoneyAmount('gasté 1000 pesos en efectivo').amount, 1000);
    assert.equal(parseMoneyAmount('pagué media luca').amount, 500);
    assert.equal(parseMoneyAmount('500 mil').amount, 500000);
    assert.equal(parseMoneyAmount('900 mil').amount, 900000);
    assert.equal(parseMoneyAmount('900 lucas').amount, 900000);
    assert.equal(parseMoneyAmount('900 luquitas').amount, 900000);
    assert.equal(parseMoneyAmount('900 barras').amount, 900000);

    const ambiguousCases = [
      { q: 'gasté 999 pesos en efectivo', raw: 999, options: [999, 999000] },
      { q: 'gasté 500 en pan con efectivo', raw: 500, options: [500, 500000] },
      { q: 'gasté 900 en pan con efectivo', raw: 900, options: [900, 900000] },
      { q: '$900', raw: 900, options: [900, 900000] },
      { q: '900 pesos', raw: 900, options: [900, 900000] },
      { q: 'pagué novecientos en pan con efectivo', raw: 900, options: [900, 900000] },
    ];
    for (const tc of ambiguousCases) {
      const money = parseMoneyAmount(tc.q);
      assert.equal(money.amount, null, `Expected null amount for ambiguous "${tc.q}"`);
      assert.deepEqual(money.ambiguousAmount, { rawValue: tc.raw, options: tc.options }, `ambiguousAmount mismatch for "${tc.q}"`);

      const parsed = parseUtterance(tc.q, { now: FIXED_NOW, accounts: DEFAULT_ACCOUNTS });
      assert.equal(parsed.items.length, 1);
      assert.equal(parsed.items[0].amount, null);
      assert.equal(parsed.items[0].needsAmount, true);
      assert.equal(parsed.items[0].amountPromptReason, 'ambiguous_amount');
      assert.deepEqual(parsed.items[0].amountCandidates, tc.options);
    }

    const multi = parseUtterance('gasté 900 en pan y 3 en bus', { now: FIXED_NOW, accounts: DEFAULT_ACCOUNTS });
    assert.equal(multi.items.length, 2);
    assert.equal(multi.items[0].amount, null);
    assert.equal(multi.items[0].amountPromptReason, 'ambiguous_amount');
    assert.deepEqual(multi.items[0].amountCandidates, [900, 900000]);
    assert.equal(multi.items[1].amount, 3000);

    const bus = parseUtterance('gasté 3 en bus', { now: FIXED_NOW, accounts: DEFAULT_ACCOUNTS });
    assert.equal(bus.items[0].amount, 3000);
    assert.equal(bus.items[0].categoryId, 'transporte');
    assert.equal(bus.items[0].accountId, null);

    const almuerzo = parseUtterance('pagué 15 de almuerzo con Nequi', { now: FIXED_NOW, accounts: DEFAULT_ACCOUNTS });
    assert.equal(almuerzo.items[0].amount, 15000);
    assert.equal(almuerzo.items[0].accountId, 'nequi');

    const ingreso = parseUtterance('me transfirieron 250 a Bancolombia', { now: FIXED_NOW, accounts: DEFAULT_ACCOUNTS });
    assert.equal(ingreso.items[0].type, 'income');
    assert.equal(ingreso.items[0].amount, 250000);
    assert.equal(ingreso.items[0].accountId, 'banco');
  });

  it('parses luquitas and barras slang accurately', () => {
    assert.equal(parseMoneyAmount('250 luquitas').amount, 250000);
    assert.equal(parseMoneyAmount('250 barras').amount, 250000);
    assert.equal(parseMoneyAmount('una luquita y media').amount, 1500);
    assert.equal(parseMoneyAmount('media luquita').amount, 500);
    assert.equal(parseMoneyAmount('doscientas cincuenta barras').amount, 250000);

    const r1 = parseUtterance('15 luquitas en almuerzo con Nequi', { now: FIXED_NOW, accounts: DEFAULT_ACCOUNTS });
    assert.equal(r1.items[0].amount, 15000);
    assert.equal(r1.items[0].categoryId, 'alimentacion');
    assert.equal(r1.items[0].accountId, 'nequi');

    const r2 = parseUtterance('50 barras de mercado con la Nu', { now: FIXED_NOW, accounts: DEFAULT_ACCOUNTS });
    assert.equal(r2.items[0].amount, 50000);
    assert.equal(r2.items[0].categoryId, 'mercado');
    assert.equal(r2.items[0].accountId, 'tc_nu');

    const r3 = parseUtterance('pagué la tarjeta Nu con 250 barras desde Nequi', { now: FIXED_NOW, accounts: DEFAULT_ACCOUNTS });
    assert.equal(r3.items[0].type, 'transfer');
    assert.equal(r3.items[0].amount, 250000);
    assert.equal(r3.items[0].accountId, 'nequi');
    assert.equal(r3.items[0].toAccountId, 'tc_nu');
  });

  it('never turns quantities or installment counts into amounts', () => {
    const nulls = [
      'compré 3 empanadas con Nequi',
      'compré 2 panes en efectivo',
      'compré dos cafés con Nequi',
      'compré 500 gramos de queso con Nequi',
      'compré ropa a 3 cuotas con la Nu',
      'compré 2 barras de chocolate con Nequi',
    ];
    for (const phrase of nulls) {
      const res = parseUtterance(phrase, { now: FIXED_NOW, accounts: DEFAULT_ACCOUNTS });
      assert.equal(res.items.length, 1, `Expected 1 item for "${phrase}"`);
      assert.equal(res.items[0].amount, null, `Expected null amount for "${phrase}", got ${res.items[0].amount}`);
    }

    const rQtyPrice = parseUtterance('compré 2 empanadas por 5 con efectivo', { now: FIXED_NOW, accounts: DEFAULT_ACCOUNTS });
    assert.equal(rQtyPrice.items.length, 1);
    assert.equal(rQtyPrice.items[0].amount, 5000);

    const rMultiQty = parseUtterance('compré 2 empanadas y 1 jugo por 8 mil con Nequi', { now: FIXED_NOW, accounts: DEFAULT_ACCOUNTS });
    assert.equal(rMultiQty.items.length, 1);
    assert.equal(rMultiQty.items[0].amount, 8000);
  });

  it('never turns dates or bill days ("del 15" / "el 15") into amounts', () => {
    const dateCases = [
      { q: 'hace 3 días compré café con Nequi', amount: null, date: '2026-12-23' },
      { q: 'el 5 de marzo compré café con Nequi', amount: null, date: '2026-03-05' },
      { q: 'el 15/03 compré café con Nequi', amount: null, date: '2026-03-15' },
      { q: 'hace 2 semanas compré café con Nequi', amount: null, date: '2026-12-12' },
      { q: 'el 3 de marzo gasté 3 en bus con Nequi', amount: 3000, date: '2026-03-03' },
      { q: 'pagué el recibo del agua del 15 con Bancolombia', amount: null, needsAmount: true, amountPromptReason: 'missing_amount', date: '2026-12-15', categoryId: 'servicios', accountId: 'banco' },
      { q: 'pagué la factura el 15 con Nequi', amount: null, needsAmount: true, date: '2026-12-15', categoryId: 'servicios', accountId: 'nequi' },
      { q: 'pagué la cuota del 15 con Bancolombia', amount: null, needsAmount: true, date: '2026-12-15', accountId: 'banco' },
      { q: 'pagué la cuota de la tarjeta Nu el 15 desde Nequi', type: 'transfer', amount: null, needsAmount: true, date: '2026-12-15', accountId: 'nequi', toAccountId: 'tc_nu' },
      { q: 'ayer pagué el recibo del 15 con Bancolombia', amount: null, needsAmount: true, date: '2026-12-25', accountId: 'banco' },
      { q: 'pagué la factura el 15 por 80 con Nequi', amount: 80000, date: '2026-12-15', accountId: 'nequi' },
      { q: 'pagué el recibo del agua del 15 por 65 mil con Bancolombia', amount: 65000, date: '2026-12-15', accountId: 'banco' },
    ];
    for (const tc of dateCases) {
      const res = parseUtterance(tc.q, { now: FIXED_NOW, accounts: DEFAULT_ACCOUNTS });
      assert.equal(res.items.length, 1, `Expected 1 item for "${tc.q}"`);
      const item = res.items[0];
      assert.equal(item.amount, tc.amount, `amount mismatch for "${tc.q}"`);
      assert.equal(item.date, tc.date, `date mismatch for "${tc.q}"`);
      if (tc.type) assert.equal(item.type, tc.type, `type mismatch for "${tc.q}"`);
      if (tc.needsAmount) assert.equal(item.needsAmount, true, `needsAmount mismatch for "${tc.q}"`);
      if (tc.amountPromptReason) assert.equal(item.amountPromptReason, tc.amountPromptReason, `amountPromptReason mismatch for "${tc.q}"`);
      if (tc.categoryId) assert.equal(item.categoryId, tc.categoryId, `categoryId mismatch for "${tc.q}"`);
      if (tc.accountId) assert.equal(item.accountId, tc.accountId, `accountId mismatch for "${tc.q}"`);
      if (tc.toAccountId) assert.equal(item.toAccountId, tc.toAccountId, `toAccountId mismatch for "${tc.q}"`);
    }
  });
});
