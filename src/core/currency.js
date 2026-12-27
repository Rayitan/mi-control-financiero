const MASKED_COP = '$ ••••';
const MASKED_COMPACT = '•••';

function groupThousandsDot(absInt) {
  return String(absInt).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/**
 * Parse a Colombian peso user input string into a non-negative integer COP amount.
 * Handles "$15.000", "15.000", "15 000", "15000", "0".
 * Rejects negatives, decimals with fractional cents, letters, or empty strings.
 */
export function parseCOPInput(raw) {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0 || !Number.isInteger(raw)) return NaN;
    return raw;
  }
  if (typeof raw !== 'string') return NaN;
  const trimmed = raw.trim().replace(/\$/g, '').replace(/\s+/g, '').replace(/cop$/i, '');
  if (!trimmed) return NaN;
  if (trimmed.startsWith('-')) return NaN;

  // Allow pure digits
  if (/^\d+$/.test(trimmed)) {
    const val = Number(trimmed);
    return Number.isSafeInteger(val) ? val : NaN;
  }

  // Allow Colombian thousands grouping: 15.000 or 2.500.000 (or comma grouping 15,000)
  if (/^\d{1,3}(\.\d{3})+$/.test(trimmed)) {
    const val = Number(trimmed.replace(/\./g, ''));
    return Number.isSafeInteger(val) ? val : NaN;
  }
  if (/^\d{1,3}(,\d{3})+$/.test(trimmed)) {
    const val = Number(trimmed.replace(/,/g, ''));
    return Number.isSafeInteger(val) ? val : NaN;
  }

  return NaN;
}

/**
 * Parse a signed integer COP input (used for initial account balances, allowing negatives).
 */
export function parseSignedCOPInput(raw) {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || !Number.isInteger(raw)) return NaN;
    return raw;
  }
  if (typeof raw !== 'string') return NaN;
  const trimmed = raw.trim();
  if (!trimmed) return NaN;
  const negative = trimmed.startsWith('-');
  const unsigned = negative ? trimmed.slice(1) : trimmed;
  const parsed = parseCOPInput(unsigned);
  if (Number.isNaN(parsed)) return NaN;
  return negative ? (parsed === 0 ? 0 : -parsed) : parsed;
}

/**
 * Deterministic COP formatter with zero decimals and dot thousands separator.
 */
export function formatCOP(amount, { masked = false } = {}) {
  if (masked) return MASKED_COP;
  const num = Number(amount);
  const rounded = Number.isFinite(num) ? Math.round(num) : 0;
  if (rounded === 0) return '$0';
  const sign = rounded < 0 ? '-' : '';
  return `${sign}$${groupThousandsDot(Math.abs(rounded))}`;
}

export function formatSignedCOP(amount, type, { masked = false } = {}) {
  if (masked) return MASKED_COP;
  const abs = Math.round(Math.abs(Number(amount) || 0));
  if (type === 'expense') return `-$${groupThousandsDot(abs)}`;
  if (type === 'income') return `+$${groupThousandsDot(abs)}`;
  return `$${groupThousandsDot(abs)}`;
}

export function formatCompactCOP(amount, { masked = false } = {}) {
  if (masked) return MASKED_COMPACT;
  const num = Number(amount);
  if (!Number.isFinite(num) || num === 0) return '$0';
  const sign = num < 0 ? '-' : '';
  const abs = Math.abs(Math.round(num));

  if (abs >= 1_000_000) {
    const millions = abs / 1_000_000;
    const formatted = millions >= 10
      ? String(Math.round(millions * 10) / 10)
      : (Math.round(millions * 10) / 10).toString();
    return `${sign}$${formatted.replace('.', ',').replace(/,0$/, '')}M`;
  }
  if (abs >= 1_000) {
    const thousands = Math.round(abs / 1_000);
    return `${sign}$${thousands} mil`;
  }
  return `${sign}$${abs}`;
}

/**
 * Strip all non-digit characters, optionally remove leading zeros before digits, and clamp length.
 */
export function sanitizeDigitsOnly(raw, { maxDigits = 12, stripLeadingZeros = true } = {}) {
  let digits = String(raw ?? '').replace(/\D+/g, '');
  if (!digits) return '';
  if (stripLeadingZeros) {
    digits = digits.replace(/^0+(?=\d)/, '');
  }
  if (Number.isInteger(maxDigits) && maxDigits > 0 && digits.length > maxDigits) {
    digits = digits.slice(0, maxDigits);
  }
  return digits;
}

/**
 * Format raw input string cleanly with Colombian dot grouping as the user types.
 * Uses pure string grouping so long inputs never turn into scientific notation.
 */
export function formatInputDigitsCOP(raw, { maxDigits = 12 } = {}) {
  const cleaned = sanitizeDigitsOnly(raw, { maxDigits, stripLeadingZeros: true });
  if (!cleaned) return '';
  return cleaned.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}
