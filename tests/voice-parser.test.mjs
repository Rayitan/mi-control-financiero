import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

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
