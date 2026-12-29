import {
  APP_NAME,
  MAX_AMOUNT_COP,
  MAX_NOTE_LENGTH,
  TRANSFER_CATEGORY_ID,
} from './constants.js';
import { isValidISODate } from './colombia-time.js';
import { normalizeText } from './learning.js';

export function validateTransaction(tx, { accounts = [], categories = [] } = {}) {
  const errors = [];
  const fieldErrors = {};

  if (!tx || typeof tx !== 'object') {
    return { valid: false, errors: ['Movimiento inválido.'], fieldErrors };
  }

  const validTypes = new Set(['expense', 'income', 'transfer']);
  if (!validTypes.has(tx.type)) {
    errors.push('Tipo de movimiento inválido.');
    fieldErrors.type = 'Selecciona gasto, ingreso o transferencia.';
  }

  const amount = Number(tx.amount);
  if (!Number.isFinite(amount) || !Number.isInteger(amount) || amount <= 0 || amount > MAX_AMOUNT_COP) {
    errors.push('El monto debe ser un número entero mayor a $0.');
    fieldErrors.amount = 'Ingresa un monto entero válido mayor a $0.';
  }

  if (!isValidISODate(tx.date)) {
    errors.push('La fecha no es válida.');
    fieldErrors.date = 'Selecciona una fecha válida.';
  }

  const accountIds = new Set(accounts.map((a) => a.id));
  if (!tx.accountId || (accountIds.size > 0 && !accountIds.has(tx.accountId))) {
    errors.push('Selecciona una cuenta válida.');
    fieldErrors.accountId = 'Selecciona una cuenta válida.';
  }

  if (tx.type === 'transfer') {
    if (!tx.toAccountId || (accountIds.size > 0 && !accountIds.has(tx.toAccountId))) {
      errors.push('Selecciona la cuenta destino.');
      fieldErrors.toAccountId = 'Selecciona la cuenta destino.';
    } else if (tx.toAccountId === tx.accountId) {
      errors.push('La cuenta de origen y destino deben ser diferentes.');
      fieldErrors.toAccountId = 'Elige una cuenta diferente a la de origen.';
    }
  } else if (categories.length > 0) {
    const cat = categories.find((c) => c.id === tx.categoryId);
    if (!cat || (cat.type && cat.type !== tx.type)) {
      errors.push('Selecciona una categoría válida.');
      fieldErrors.categoryId = 'Selecciona una categoría acorde al tipo.';
    }
  } else if (!tx.categoryId || tx.categoryId === TRANSFER_CATEGORY_ID) {
    errors.push('Selecciona una categoría válida.');
    fieldErrors.categoryId = 'Selecciona una categoría.';
  }

  if (tx.note !== undefined && tx.note !== null && String(tx.note).length > MAX_NOTE_LENGTH) {
    errors.push(`La nota no puede superar ${MAX_NOTE_LENGTH} caracteres.`);
    fieldErrors.note = `Máximo ${MAX_NOTE_LENGTH} caracteres.`;
  }

  return { valid: errors.length === 0, errors, fieldErrors };
}

/**
 * Detect accidental duplicate submission within a short window (default 60 seconds).
 */
export function findPotentialDuplicate(
  candidate,
  existingTransactions = [],
  { windowMs = 60_000, nowMs = Date.now(), excludeId = null } = {}
) {
  if (!candidate) return null;
  const candAmount = Math.round(Number(candidate.amount) || 0);
  const candNote = String(candidate.note || '').trim().toLowerCase();

  for (const tx of existingTransactions) {
    if (excludeId && tx.id === excludeId) continue;
    if (tx.type !== candidate.type) continue;
    if (Math.round(Number(tx.amount) || 0) !== candAmount) continue;
    if (tx.date !== candidate.date) continue;
    if (tx.accountId !== candidate.accountId) continue;
    if (candidate.type === 'transfer') {
      if (tx.toAccountId !== candidate.toAccountId) continue;
    } else if (tx.categoryId !== candidate.categoryId) {
      continue;
    }
    if (String(tx.note || '').trim().toLowerCase() !== candNote) continue;

    const createdMs = Date.parse(tx.createdAt || '');
    if (!Number.isNaN(createdMs) && Math.abs(nowMs - createdMs) <= windowMs) {
      return tx;
    }
  }

  return null;
}

export function validateBudget(budget) {
  const errors = [];
  if (!budget || !budget.categoryId) errors.push('Selecciona una categoría.');
  const limit = Number(budget?.monthlyLimit);
  if (!Number.isFinite(limit) || !Number.isInteger(limit) || limit <= 0 || limit > MAX_AMOUNT_COP) {
    errors.push('El límite mensual debe ser un entero mayor a $0.');
  }
  return { valid: errors.length === 0, errors };
}

export function validateGoal(goal) {
  const errors = [];
  const name = String(goal?.name || '').trim();
  if (!name || name.length > 60) errors.push('Ingresa un nombre válido (máximo 60 caracteres).');
  const target = Number(goal?.targetAmount);
  if (!Number.isFinite(target) || !Number.isInteger(target) || target <= 0 || target > MAX_AMOUNT_COP) {
    errors.push('El monto meta debe ser un entero mayor a $0.');
  }
  const saved = Number(goal?.savedAmount ?? 0);
  if (!Number.isFinite(saved) || !Number.isInteger(saved) || saved < 0 || saved > MAX_AMOUNT_COP) {
    errors.push('El monto ahorrado debe ser un entero mayor o igual a $0.');
  }
  if (goal?.targetDate && !isValidISODate(goal.targetDate)) {
    errors.push('La fecha objetivo no es válida.');
  }
  return { valid: errors.length === 0, errors };
}

export function validateRecurring(item) {
  const errors = [];
  const name = String(item?.name || '').trim();
  if (!name || name.length > 60) errors.push('Ingresa un nombre válido (máximo 60 caracteres).');
  const amount = Number(item?.amount);
  if (!Number.isFinite(amount) || !Number.isInteger(amount) || amount <= 0 || amount > MAX_AMOUNT_COP) {
    errors.push('El monto debe ser un entero mayor a $0.');
  }
  const validFreqs = new Set(['mensual', 'quincenal', 'semanal', 'anual']);
  if (!validFreqs.has(item?.frequency)) {
    errors.push('Selecciona una frecuencia válida.');
  }
  const dueDay = Number(item?.dueDay);
  const maxDay = item?.frequency === 'semanal' ? 7 : item?.frequency === 'quincenal' ? 15 : 31;
  if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > maxDay) {
    errors.push(`El día debe estar entre 1 y ${maxDay}.`);
  }
  if (item?.frequency === 'anual') {
    const dueMonth = Number(item?.dueMonth);
    if (!Number.isInteger(dueMonth) || dueMonth < 1 || dueMonth > 12) {
      errors.push('Selecciona un mes válido (1 a 12).');
    }
  }
  if (!item?.categoryId) errors.push('Selecciona una categoría.');
  if (!item?.accountId) errors.push('Selecciona una cuenta.');
  return { valid: errors.length === 0, errors };
}

function hasValidStringKey(list, keyField = 'id') {
  for (let i = 0; i < list.length; i += 1) {
    const item = list[i];
    if (!item || typeof item !== 'object' || typeof item[keyField] !== 'string' || !item[keyField].trim()) {
      return i + 1;
    }
  }
  return 0;
}

export function validateBackupPayload(payload) {
  const errors = [];
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { valid: false, errors: ['El archivo no es un respaldo JSON válido.'], summary: null };
  }
  if (payload.app && payload.app !== APP_NAME) {
    errors.push('Este archivo no pertenece a Mis Finanzas.');
  }
  const transactions = Array.isArray(payload.transactions) ? payload.transactions : null;
  if (!transactions) {
    errors.push('El respaldo no contiene la lista de movimientos.');
  }
  const accounts = Array.isArray(payload.accounts) ? payload.accounts : [];
  const categories = Array.isArray(payload.categories) ? payload.categories : [];
  const budgets = Array.isArray(payload.budgets) ? payload.budgets : [];
  const goals = Array.isArray(payload.goals) ? payload.goals : [];
  const recurring = Array.isArray(payload.recurring) ? payload.recurring : [];
  const learnedRules = Array.isArray(payload.learnedRules) ? payload.learnedRules : [];

  const validTypes = new Set(['expense', 'income', 'transfer']);
  if (transactions) {
    for (let i = 0; i < transactions.length; i += 1) {
      const tx = transactions[i];
      const amount = Number(tx?.amount);
      if (
        !tx
        || typeof tx !== 'object'
        || !isValidISODate(tx.date)
        || !validTypes.has(tx.type)
        || !Number.isFinite(amount)
        || !Number.isInteger(amount)
        || amount <= 0
      ) {
        errors.push(`Movimiento inválido en la posición ${i + 1}.`);
        break;
      }
    }
  }

  const badChecks = [
    [accounts, 'id', 'cuenta'],
    [categories, 'id', 'categoría'],
    [budgets, 'categoryId', 'presupuesto'],
    [goals, 'id', 'meta'],
    [recurring, 'id', 'pago fijo'],
    [learnedRules, 'id', 'regla aprendida'],
  ];
  for (const [list, keyField, label] of badChecks) {
    const badPos = hasValidStringKey(list, keyField);
    if (badPos > 0) {
      errors.push(`Registro de ${label} inválido en la posición ${badPos} (falta identificador).`);
      break;
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    summary: {
      exportedAt: payload.exportedAt || null,
      transactionsCount: transactions ? transactions.length : 0,
      budgetsCount: budgets.length,
      goalsCount: goals.length,
      recurringCount: recurring.length,
      learnedRulesCount: learnedRules.length,
      accountsCount: accounts.length,
      categoriesCount: categories.length,
    },
  };
}

export function validateAccount(account, existingAccounts = [], { editingId = null } = {}) {
  const errors = [];
  const name = String(account?.name || '').trim();
  if (!name || name.length > 40) {
    errors.push('Ingresa un nombre válido (entre 1 y 40 caracteres).');
  } else {
    const norm = normalizeText(name);
    if (!norm) {
      errors.push('El nombre debe incluir letras o números.');
    } else if (existingAccounts.some((a) => a.id !== editingId && normalizeText(a.name) === norm)) {
      errors.push(`Ya existe una cuenta llamada "${name}".`);
    }
  }
  if (account?.kind !== undefined && account.kind !== 'asset' && account.kind !== 'credit') {
    errors.push('Tipo de cuenta inválido.');
  }
  const initialBalance = Number(account?.initialBalance ?? 0);
  if (!Number.isFinite(initialBalance) || !Number.isInteger(initialBalance)) {
    errors.push('El saldo inicial debe ser un número entero en COP.');
  }
  if (account?.kind === 'credit') {
    if (account.creditLimit !== null && account.creditLimit !== undefined) {
      const limit = Number(account.creditLimit);
      if (!Number.isFinite(limit) || !Number.isInteger(limit) || limit <= 0 || limit > MAX_AMOUNT_COP) {
        errors.push('El cupo de la tarjeta debe ser un entero mayor a $0.');
      }
    }
    if (account.cutoffDay !== null && account.cutoffDay !== undefined) {
      const cd = Number(account.cutoffDay);
      if (!Number.isInteger(cd) || cd < 1 || cd > 31) {
        errors.push('El día de corte debe estar entre 1 y 31.');
      }
    }
    if (account.paymentDueDay !== null && account.paymentDueDay !== undefined) {
      const dd = Number(account.paymentDueDay);
      if (!Number.isInteger(dd) || dd < 1 || dd > 31) {
        errors.push('El día límite de pago debe estar entre 1 y 31.');
      }
    }
  }
  return { valid: errors.length === 0, errors };
}

export function validateCategory(category, existingCategories = [], { editingId = null } = {}) {
  const errors = [];
  const name = String(category?.name || '').trim();
  const type = category?.type;
  if (type !== 'expense' && type !== 'income') {
    errors.push('Selecciona tipo gasto o ingreso.');
  }
  if (!name || name.length > 32) {
    errors.push('Ingresa un nombre válido (entre 1 y 32 caracteres).');
  } else if (type === 'expense' || type === 'income') {
    const norm = normalizeText(name);
    if (!norm) {
      errors.push('El nombre debe incluir letras o números.');
    } else if (
      existingCategories.some(
        (c) => c.id !== editingId && c.type === type && normalizeText(c.name) === norm
      )
    ) {
      errors.push(`Ya existe una categoría llamada "${name}" en ${type === 'income' ? 'ingresos' : 'gastos'}.`);
    }
  }
  return { valid: errors.length === 0, errors };
}
