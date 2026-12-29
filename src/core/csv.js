import { TRANSFER_CATEGORY_ID } from './constants.js';
import { isValidISODate } from './colombia-time.js';
import { parseCOPInput } from './currency.js';
import { normalizeText } from './learning.js';

const CSV_HEADERS = ['Fecha', 'Tipo', 'Monto_COP', 'Categoria', 'Cuenta', 'Cuenta_Destino', 'Nota'];

const TYPE_TO_LABEL = {
  expense: 'Gasto',
  income: 'Ingreso',
  transfer: 'Transferencia',
};

const LABEL_TO_TYPE = {
  gasto: 'expense',
  expense: 'expense',
  ingreso: 'income',
  income: 'income',
  transferencia: 'transfer',
  transfer: 'transfer',
};

function sanitizeFormulaValue(str) {
  return /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
}

function escapeCSVField(value) {
  const str = sanitizeFormulaValue(String(value ?? ''));
  if (/[",;\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Detect ',' vs ';' delimiter (Excel in Spanish CO commonly exports semicolon-delimited CSV).
 */
export function detectCSVDelimiter(rawText) {
  const text = String(rawText || '').replace(/^\uFEFF/, '');
  const firstLine = text.split(/\r\n|\n|\r/).find((line) => line.trim() !== '') || '';
  let inQuotes = false;
  let commas = 0;
  let semis = 0;
  for (let i = 0; i < firstLine.length; i += 1) {
    const ch = firstLine[i];
    if (ch === '"') {
      if (inQuotes && firstLine[i + 1] === '"') i += 1;
      else inQuotes = !inQuotes;
    } else if (!inQuotes) {
      if (ch === ',') commas += 1;
      else if (ch === ';') semis += 1;
    }
  }
  return semis > commas ? ';' : ',';
}

function txFingerprint(tx) {
  return [
    tx.date || '',
    tx.type || '',
    String(Math.round(Number(tx.amount) || 0)),
    tx.accountId || '',
    tx.type === 'transfer' ? (tx.toAccountId || '') : '',
    tx.type === 'transfer' ? TRANSFER_CATEGORY_ID : (tx.categoryId || ''),
    normalizeText(tx.note || ''),
  ].join('|');
}

/**
 * Export transactions to RFC 4180 CSV with UTF-8 BOM and formula-injection neutralization.
 */
export function exportTransactionsToCSV(transactions = [], { categoriesMap = {}, accountsMap = {} } = {}) {
  const sorted = [...transactions].sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  });

  const lines = [CSV_HEADERS.join(',')];
  for (const tx of sorted) {
    const typeLabel = TYPE_TO_LABEL[tx.type] || 'Gasto';
    const catLabel = tx.type === 'transfer'
      ? 'Transferencia'
      : (categoriesMap[tx.categoryId]?.name || tx.categoryId || '');
    const srcLabel = accountsMap[tx.accountId]?.name || tx.accountId || '';
    const dstLabel = tx.type === 'transfer'
      ? (accountsMap[tx.toAccountId]?.name || tx.toAccountId || '')
      : '';
    const row = [
      tx.date || '',
      typeLabel,
      String(Math.round(Number(tx.amount) || 0)),
      catLabel,
      srcLabel,
      dstLabel,
      tx.note || '',
    ].map(escapeCSVField);
    lines.push(row.join(','));
  }

  return `\uFEFF${lines.join('\r\n')}`;
}

/**
 * Parse RFC 4180 CSV string (auto-detecting ',' or ';') into array of row arrays.
 */
export function parseCSVRows(rawText, delimiter = null) {
  const text = String(rawText || '').replace(/^\uFEFF/, '');
  const sep = delimiter === ';' || delimiter === ',' ? delimiter : detectCSVDelimiter(text);
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === sep) {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => String(cell).trim() !== ''));
}

function findAccountId(label, accounts) {
  const norm = normalizeText(label);
  if (!norm) return null;
  const match = accounts.find((a) => normalizeText(a.id) === norm || normalizeText(a.name) === norm);
  return match ? match.id : null;
}

function findCategoryId(label, type, categories) {
  const norm = normalizeText(label);
  if (!norm) return type === 'income' ? 'otros_ingresos' : 'otros_gastos';
  const match = categories.find(
    (c) => (!c.type || c.type === type) && (normalizeText(c.id) === norm || normalizeText(c.name) === norm)
  );
  if (match) return match.id;
  return type === 'income' ? 'otros_ingresos' : 'otros_gastos';
}

/**
 * Parse CSV exported by Mis Finanzas (',' or ';') back into transaction objects
 * with row-level error reporting, unknown account warnings, and duplicate skipping.
 */
export function parseTransactionsFromCSV(
  csvText,
  { categories = [], accounts = [], existingTransactions = [] } = {}
) {
  const rows = parseCSVRows(csvText);
  if (rows.length === 0) {
    return { transactions: [], errors: ['El archivo CSV está vacío.'], warnings: [], skippedDuplicates: 0 };
  }

  const headerNorm = rows[0].map((h) => normalizeText(h));
  const hasHeader = headerNorm.includes('fecha') && (headerNorm.includes('monto cop') || headerNorm.includes('monto'));
  const startIndex = hasHeader ? 1 : 0;

  const colIdx = {
    date: hasHeader ? headerNorm.indexOf('fecha') : 0,
    type: hasHeader ? headerNorm.indexOf('tipo') : 1,
    amount: hasHeader ? (headerNorm.indexOf('monto cop') >= 0 ? headerNorm.indexOf('monto cop') : headerNorm.indexOf('monto')) : 2,
    category: hasHeader ? headerNorm.indexOf('categoria') : 3,
    account: hasHeader ? headerNorm.indexOf('cuenta') : 4,
    toAccount: hasHeader ? headerNorm.indexOf('cuenta destino') : 5,
    note: hasHeader ? headerNorm.indexOf('nota') : 6,
  };

  const transactions = [];
  const errors = [];
  const warnings = [];
  let skippedDuplicates = 0;
  const seenFingerprints = new Set(existingTransactions.map(txFingerprint));
  const nowISO = new Date().toISOString();

  for (let i = startIndex; i < rows.length; i += 1) {
    const r = rows[i];
    const rowNumber = i + 1;
    const date = String(r[colIdx.date] ?? '').trim();
    const rawType = normalizeText(r[colIdx.type] ?? '');
    const rawAmount = String(r[colIdx.amount] ?? '').trim();
    const rawCategory = colIdx.category >= 0 ? String(r[colIdx.category] ?? '').trim() : '';
    const rawAccount = colIdx.account >= 0 ? String(r[colIdx.account] ?? '').trim() : '';
    const rawToAccount = colIdx.toAccount >= 0 ? String(r[colIdx.toAccount] ?? '').trim() : '';
    const rawNote = colIdx.note >= 0 ? String(r[colIdx.note] ?? '').trim() : '';
    const note = rawNote.replace(/^'(?=[=+\-@\t\r])/, '');

    if (!isValidISODate(date)) {
      errors.push(`Fila ${rowNumber}: fecha inválida ("${date}"). Usa formato AAAA-MM-DD.`);
      continue;
    }

    const type = LABEL_TO_TYPE[rawType];
    if (!type) {
      errors.push(`Fila ${rowNumber}: tipo inválido ("${r[colIdx.type] ?? ''}").`);
      continue;
    }

    const amount = parseCOPInput(rawAmount);
    if (Number.isNaN(amount) || amount <= 0) {
      errors.push(`Fila ${rowNumber}: monto inválido ("${rawAmount}").`);
      continue;
    }

    const matchedAccount = findAccountId(rawAccount, accounts);
    const fallbackAccount = accounts[0]?.id || 'efectivo';
    const accountId = matchedAccount || fallbackAccount;
    if (rawAccount && !matchedAccount) {
      warnings.push(
        `Fila ${rowNumber}: cuenta "${rawAccount}" no reconocida; se asignó "${accounts[0]?.name || fallbackAccount}".`
      );
    }

    let toAccountId = null;
    let categoryId = TRANSFER_CATEGORY_ID;

    if (type === 'transfer') {
      toAccountId = findAccountId(rawToAccount, accounts);
      if (!toAccountId || toAccountId === accountId) {
        errors.push(`Fila ${rowNumber}: cuenta destino inválida para transferencia.`);
        continue;
      }
    } else {
      categoryId = findCategoryId(rawCategory, type, categories);
    }

    const candidate = {
      type,
      amount,
      categoryId,
      accountId,
      toAccountId,
      date,
      note: note.slice(0, 200),
    };
    const fp = txFingerprint(candidate);
    if (seenFingerprints.has(fp)) {
      skippedDuplicates += 1;
      continue;
    }
    seenFingerprints.add(fp);

    transactions.push({
      id: `tx_csv_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
      ...candidate,
      createdAt: nowISO,
      updatedAt: nowISO,
    });
  }

  return { transactions, errors, warnings, skippedDuplicates };
}
