import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_ACCOUNTS, DEFAULT_CATEGORIES } from '../src/core/constants.js';
import { buildLearnedRules } from '../src/core/learning.js';
import { parseMoneyAmount, parseUtterance } from '../src/core/voice-parser.js';

// Fixed Colombia moment: Saturday 2026-12-26 21:30:00 COT == 2026-12-27T02:30:00Z!
// Crucially, UTC is already Sunday Dec 27, while Colombia is still Saturday Dec 26.
const FIXED_NOW = new Date('2026-12-27T02:30:00Z');

describe('voice-parser user examples', () => {
  it('parses "gasté 15 mil en almuerzo con Nequi"', () => {
    const res = parseUtterance('gasté 15 mil en almuerzo con Nequi', { now: FIXED_NOW });
    assert.equal(res.items.length, 1);
    const tx = res.items[0];
    assert.equal(tx.type, 'expense');
    assert.equal(tx.amount, 15000);
    assert.equal(tx.categoryId, 'alimentacion');
    assert.equal(tx.accountId, 'nequi');
    assert.equal(tx.note, 'Almuerzo');
    assert.equal(tx.date, '2026-12-26'); // Colombia date, NOT UTC Dec 27
  });

  it('parses "ayer pagué 8 lucas de bus"', () => {
    const res = parseUtterance('ayer pagué 8 lucas de bus', { now: FIXED_NOW });
    assert.equal(res.items.length, 1);
    const tx = res.items[0];
    assert.equal(tx.type, 'expense');
    assert.equal(tx.amount, 8000);
    assert.equal(tx.categoryId, 'transporte');
    assert.equal(tx.note, 'Bus');
    assert.equal(tx.date, '2026-12-25');
  });

  it('parses "me entraron 2 millones"', () => {
    const res = parseUtterance('me entraron 2 millones', { now: FIXED_NOW });
    assert.equal(res.items.length, 1);
    const tx = res.items[0];
    assert.equal(tx.type, 'income');
    assert.equal(tx.amount, 2000000);
    assert.equal(tx.date, '2026-12-26');
  });
});

describe('voice-parser multi-expense phrases & propagation', () => {
  it('splits "gasté 15 mil en almuerzo y 8 lucas de bus con Nequi"', () => {
    const res = parseUtterance('gasté 15 mil en almuerzo y 8 lucas de bus con Nequi', { now: FIXED_NOW });
    assert.equal(res.items.length, 2);
    assert.equal(res.items[0].amount, 15000);
    assert.equal(res.items[0].categoryId, 'alimentacion');
    assert.equal(res.items[1].amount, 8000);
    assert.equal(res.items[1].categoryId, 'transporte');
    assert.equal(res.items[1].accountId, 'nequi');
  });

  it('splits comma + y list and propagates antier date', () => {
    const res = parseUtterance('antier compré café 6000, pasaje 3200 y almuerzo 18 mil en efectivo', { now: FIXED_NOW });
    assert.equal(res.items.length, 3);
    assert.deepEqual(res.items.map((x) => x.amount), [6000, 3200, 18000]);
    assert.deepEqual(res.items.map((x) => x.date), ['2026-12-24', '2026-12-24', '2026-12-24']);
    assert.equal(res.items[0].categoryId, 'alimentacion');
    assert.equal(res.items[1].categoryId, 'transporte');
    assert.equal(res.items[2].accountId, 'efectivo');
  });

  it('does NOT split compound Spanish number "treinta y cinco mil"', () => {
    const res = parseUtterance('treinta y cinco mil en rappi y quince mil en taxi', { now: FIXED_NOW });
    assert.equal(res.items.length, 2);
    assert.equal(res.items[0].amount, 35000);
    assert.equal(res.items[0].categoryId, 'alimentacion');
    assert.equal(res.items[1].amount, 15000);
    assert.equal(res.items[1].categoryId, 'transporte');
  });

  it('handles mixed expenses and income in one sentence', () => {
    const res = parseUtterance(
      'ayer pagué 50 mil de mercado con banco, luego 12 mil en Uber con Nequi y me entraron 200 mil de freelance',
      { now: FIXED_NOW }
    );
    assert.equal(res.items.length, 3);
    assert.equal(res.items[0].type, 'expense');
    assert.equal(res.items[0].amount, 50000);
    assert.equal(res.items[0].categoryId, 'mercado');
    assert.equal(res.items[0].accountId, 'banco');
    assert.equal(res.items[0].date, '2026-12-25');

    assert.equal(res.items[1].type, 'expense');
    assert.equal(res.items[1].amount, 12000);
    assert.equal(res.items[1].categoryId, 'transporte');
    assert.equal(res.items[1].accountId, 'nequi');
    assert.equal(res.items[1].date, '2026-12-25');

    assert.equal(res.items[2].type, 'income');
    assert.equal(res.items[2].amount, 200000);
    assert.equal(res.items[2].categoryId, 'freelance');
  });
});

describe('Colombian slang & money formats', () => {
  const cases = [
    ['8 lucas', 8000],
    ['media luca', 500],
    ['2 palos', 2000000],
    ['medio palo', 500000],
    ['millón y medio', 1500000],
    ['1.5 millones', 1500000],
    ['12,5 mil', 12500],
    ['15k', 15000],
    ['$18.500', 18500],
    ['2.500.000', 2500000],
    ['dos millones quinientos mil', 2500000],
    ['tres mil quinientos', 3500],
    ['3 mil 500', 3500],
  ];

  for (const [input, expected] of cases) {
    it(`parses "${input}" -> ${expected}`, () => {
      assert.equal(parseMoneyAmount(input).amount, expected);
    });
  }
});

describe('dates, transfers, and learned rules', () => {
  it('extracts "hace 3 días" without confusing 3 with amount', () => {
    const res = parseUtterance('hace 3 días gasté 12 mil en farmacia', { now: FIXED_NOW });
    assert.equal(res.items.length, 1);
    assert.equal(res.items[0].date, '2026-12-23');
    assert.equal(res.items[0].amount, 12000);
    assert.equal(res.items[0].categoryId, 'salud');
  });

  it('parses "el lunes" and "15/03" relative to Colombia date', () => {
    const mon = parseUtterance('el lunes pagué 20 mil de gasolina', { now: FIXED_NOW });
    assert.equal(mon.items[0].date, '2026-12-21'); // Monday prior to Sat Dec 26
    const md = parseUtterance('el 15/03 compré libro 45 mil', { now: FIXED_NOW });
    assert.equal(md.items[0].date, '2026-03-15');
    assert.equal(md.items[0].categoryId, 'educacion');
  });

  it('detects transfers between accounts, withdrawals, and deposits', () => {
    const t1 = parseUtterance('transferí 300 mil del banco a Nequi', { now: FIXED_NOW });
    assert.equal(t1.items[0].type, 'transfer');
    assert.equal(t1.items[0].amount, 300000);
    assert.equal(t1.items[0].accountId, 'banco');
    assert.equal(t1.items[0].toAccountId, 'nequi');

    const t2 = parseUtterance('saqué 100 lucas del banco', { now: FIXED_NOW });
    assert.equal(t2.items[0].type, 'transfer');
    assert.equal(t2.items[0].amount, 100000);
    assert.equal(t2.items[0].accountId, 'banco');
    assert.equal(t2.items[0].toAccountId, 'efectivo');

    const t3 = parseUtterance('metí 50 mil a Nequi', { now: FIXED_NOW });
    assert.equal(t3.items[0].type, 'transfer');
    assert.equal(t3.items[0].amount, 50000);
    assert.equal(t3.items[0].accountId, 'efectivo');
    assert.equal(t3.items[0].toAccountId, 'nequi');
  });

  it('prioritizes user-learned category corrections over defaults and built-in keywords', () => {
    const initial = parseUtterance('gasté 25 mil en don pepe', { now: FIXED_NOW });
    assert.equal(initial.items[0].categoryId, 'otros_gastos');
    assert.equal(initial.items[0].learnedMatch, false);

    const rules = buildLearnedRules('don pepe', 'alimentacion', 'expense', [], '2026-12-26T15:00:00-05:00');
    const learned = parseUtterance('gasté 14 mil en don pepe', { now: FIXED_NOW, learnedRules: rules });
    assert.equal(learned.items[0].categoryId, 'alimentacion');
    assert.equal(learned.items[0].learnedMatch, true);
  });
});

describe('implicit-1 compound thousands and millions', () => {
  it('parses "mil quinientos" -> 1500 and "mil doscientos en bus" -> 1200', () => {
    assert.equal(parseMoneyAmount('mil quinientos').amount, 1500);
    const bus = parseUtterance('mil doscientos en bus', { now: FIXED_NOW });
    assert.equal(bus.items.length, 1);
    assert.equal(bus.items[0].amount, 1200);
    assert.equal(bus.items[0].categoryId, 'transporte');
    assert.equal(bus.items[0].note, 'Bus');

    const emp = parseUtterance('mil 500 en empanada', { now: FIXED_NOW });
    assert.equal(emp.items[0].amount, 1500);
    assert.equal(emp.items[0].categoryId, 'alimentacion');

    assert.equal(parseMoneyAmount('mil ciento cincuenta').amount, 1150);
    assert.equal(parseMoneyAmount('mil y medio').amount, 1500);
    assert.equal(parseMoneyAmount('una luca y media').amount, 1500);
    assert.equal(parseMoneyAmount('millón quinientos').amount, 1500000);
    assert.equal(parseMoneyAmount('millón doscientos mil').amount, 1200000);
  });

  it('does NOT merge small item counts like "gasté 10 mil dos empanadas"', () => {
    const res = parseUtterance('gasté 10 mil dos empanadas', { now: FIXED_NOW });
    assert.equal(res.items.length, 1);
    assert.equal(res.items[0].amount, 10000);
    assert.equal(res.items[0].categoryId, 'alimentacion');
  });
});

describe('Colombian common foods -> alimentacion', () => {
  const foods = [
    'empanada', 'empanadas', 'arepa', 'arepas', 'buñuelo', 'pandebono',
    'tamal', 'almojábana', 'bandeja paisa', 'salchipapa', 'tinto',
  ];

  for (const food of foods) {
    it(`classifies "${food}" as alimentacion`, () => {
      const res = parseUtterance(`compré 5 mil de ${food}`, { now: FIXED_NOW });
      assert.equal(res.items[0].categoryId, 'alimentacion');
      assert.equal(res.items[0].accountWarning, null);
    });
  }

  it('classifies water bill as servicios', () => {
    const res = parseUtterance('pagué 60 mil del recibo del agua', { now: FIXED_NOW });
    assert.equal(res.items[0].categoryId, 'servicios');
  });
});

describe('Daviplata, custom/renamed accounts & categories, and unknown account warnings', () => {
  it('recognizes Daviplata out of the box', () => {
    const res = parseUtterance('gasté 15 mil en arepa con Daviplata', { now: FIXED_NOW, accounts: DEFAULT_ACCOUNTS });
    assert.equal(res.items[0].accountId, 'daviplata');
    assert.equal(res.items[0].categoryId, 'alimentacion');
    assert.equal(res.items[0].accountWarning, null);
  });

  it('matches custom/renamed accounts and categories dynamically', () => {
    const customAccounts = [
      ...DEFAULT_ACCOUNTS,
      { id: 'acc_ahorros', name: 'Ahorros', hidden: false },
    ];
    const customCategories = [
      ...DEFAULT_CATEGORIES,
      { id: 'cat_mascotas', name: 'Mascotas', type: 'expense', hidden: false },
    ];
    const res = parseUtterance('gasté 40 mil en mascotas con ahorros', {
      now: FIXED_NOW,
      accounts: customAccounts,
      categories: customCategories,
    });
    assert.equal(res.items[0].accountId, 'acc_ahorros');
    assert.equal(res.items[0].categoryId, 'cat_mascotas');
    assert.equal(res.items[0].accountWarning, null);
  });

  it('warns when user mentions an account that does not exist', () => {
    const r1 = parseUtterance('gasté 15 mil en almuerzo con PayPal', { now: FIXED_NOW, accounts: DEFAULT_ACCOUNTS });
    assert.equal(r1.items[0].unknownAccountReason, 'missing');
    assert.equal(r1.items[0].unknownAccountName, 'PayPal');
    assert.match(r1.items[0].accountWarning, /PayPal/);
    assert.equal(r1.items[0].accountId, 'efectivo');
    assert.equal(r1.items[0].note, 'Almuerzo');
    assert.ok(r1.warnings.length > 0);

    const r2 = parseUtterance('gasté 20 mil con Nu', { now: FIXED_NOW, accounts: DEFAULT_ACCOUNTS });
    assert.equal(r2.items[0].unknownAccountName, 'Nu');
    assert.match(r2.items[0].accountWarning, /Nu/);

    const r3 = parseUtterance('pagué 30 mil con cuenta Viajes', { now: FIXED_NOW, accounts: DEFAULT_ACCOUNTS });
    assert.equal(r3.items[0].unknownAccountName, 'Viajes');
    assert.match(r3.items[0].accountWarning, /Viajes/);
  });

  it('warns when user mentions a hidden account', () => {
    const accountsWithHidden = DEFAULT_ACCOUNTS.map((a) => (a.id === 'daviplata' ? { ...a, hidden: true } : a));
    const res = parseUtterance('gasté 10 mil con Daviplata', { now: FIXED_NOW, accounts: accountsWithHidden });
    assert.equal(res.items[0].unknownAccountReason, 'hidden');
    assert.equal(res.items[0].unknownAccountId, 'daviplata');
    assert.match(res.items[0].accountWarning, /oculta/i);
    assert.equal(res.items[0].accountId, 'efectivo');
  });

  it('does NOT trigger false account warnings for "con <comida>" or "con amigos"', () => {
    const r1 = parseUtterance('compré arepa con queso 5 mil', { now: FIXED_NOW, accounts: DEFAULT_ACCOUNTS });
    assert.equal(r1.items[0].accountWarning, null);
    assert.equal(r1.items[0].categoryId, 'alimentacion');

    const r2 = parseUtterance('gasté 20 mil en almuerzo con amigos', { now: FIXED_NOW, accounts: DEFAULT_ACCOUNTS });
    assert.equal(r2.items[0].accountWarning, null);
    assert.equal(r2.items[0].categoryId, 'alimentacion');
  });
});
