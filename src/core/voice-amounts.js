import { SPANISH_MONTH_INDEX } from './colombia-time.js';
import { normalizeText } from './learning.js';

const UNITS = {
  cero: 0,
  un: 1, uno: 1, una: 1,
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
  seis: 6,
  siete: 7,
  ocho: 8,
  nueve: 9,
  diez: 10,
  once: 11,
  doce: 12,
  trece: 13,
  catorce: 14,
  quince: 15,
  dieciseis: 16,
  diecisiete: 17,
  dieciocho: 18,
  diecinueve: 19,
  veinte: 20,
  veintiun: 21, veintiuno: 21, veintiuna: 21,
  veintidos: 22,
  veintitres: 23,
  veinticuatro: 24,
  veinticinco: 25,
  veintiseis: 26,
  veintisiete: 27,
  veintiocho: 28,
  veintinueve: 29,
};

const TENS = {
  treinta: 30,
  cuarenta: 40,
  cincuenta: 50,
  sesenta: 60,
  setenta: 70,
  ochenta: 80,
  noventa: 90,
};

const HUNDREDS = {
  cien: 100, ciento: 100,
  doscientos: 200, doscientas: 200,
  trescientos: 300, trescientas: 300,
  cuatrocientos: 400, cuatrocientas: 400,
  quinientos: 500, quinientas: 500,
  seiscientos: 600, seiscientas: 600,
  setecientos: 700, setecientas: 700,
  ochocientos: 800, ochocientas: 800,
  novecientos: 900, novecientas: 900,
};

const NUMBER_WORD_LIST = [
  ...Object.keys(UNITS),
  ...Object.keys(TENS),
  ...Object.keys(HUNDREDS),
];
const NUMBER_WORD_RE = NUMBER_WORD_LIST.sort((a, b) => b.length - a.length).join('|');
const SPANISH_NUM_PHRASE = `(?:${NUMBER_WORD_RE})(?:\\s+(?:y\\s+)?(?:${NUMBER_WORD_RE})){0,3}`;

function stripAccents(str) {
  return String(str || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function capitalizeFirst(str) {
  const s = String(str || '').trim();
  if (!s) return '';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Parse Spanish integer number phrase up to 999 (e.g. "treinta y cinco" -> 35, "ciento veinte" -> 120).
 */
function parseSpanishUnder1000(phrase) {
  const tokens = normalizeText(phrase).split(' ').filter((t) => t && t !== 'y');
  if (tokens.length === 0) return null;
  let total = 0;
  let matched = false;
  for (const t of tokens) {
    if (t in HUNDREDS) {
      total += HUNDREDS[t];
      matched = true;
    } else if (t in TENS) {
      total += TENS[t];
      matched = true;
    } else if (t in UNITS) {
      total += UNITS[t];
      matched = true;
    } else {
      return null;
    }
  }
  return matched ? total : null;
}

/**
 * Replace compound " y " inside Spanish numbers or "millón y medio" before splitting multi-expense clauses.
 */
function protectCompoundY(text) {
  let out = text;
  const tensKeys = Object.keys(TENS).join('|');
  const unitsKeys = 'un|uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve';
  const tensRe = new RegExp(`\\b(${tensKeys})\\s+y\\s+(${unitsKeys})\\b`, 'gi');
  out = out.replace(tensRe, '$1\u0001$2');

  out = out.replace(/\b(mill[oó]n|millones|palo|palos|luca|lucas|luquita|luquitas|barra|barras|mil)\s+y\s+(medio|media|pico)\b/gi, '$1\u0001$2');
  return out;
}

function restoreCompoundY(text) {
  return text.replace(/\u0001/g, ' y ');
}

function parseNumericToken(token) {
  const clean = String(token || '').replace(/\$/g, '').replace(/\s+/g, '').trim();
  if (!clean) return NaN;
  if (/^\d{1,3}(\.\d{3})+$/.test(clean)) return Number(clean.replace(/\./g, ''));
  if (/^\d{1,3}(,\d{3})+$/.test(clean)) return Number(clean.replace(/,/g, ''));
  if (/^\d+[.,]\d{1,2}$/.test(clean)) return Number(clean.replace(',', '.'));
  if (/^\d+$/.test(clean)) return Number(clean);
  return NaN;
}

function normalizePesoAmount(val) {
  if (!Number.isFinite(val) || val <= 0) return NaN;
  return val < 1000 ? val * 1_000 : val;
}

const BARRAS_FOOD_GUARD = '(?!\\s+de\\s+(?:pan|chocolate|cereal|jab[oó]n|mantequilla|prote[ií]na|granola|hielo|queso|energ[eé]tica)\\b)';
const BARE_UNIT_FOLLOW_RE = /^\s*(?:gramos?|gr|kg|kilos?|ml|litros?|cm|mm|metros?|km|cuotas?|d[ií]as?|semanas?|mes(?:es)?|a[nñ]os?|horas?|minutos?|segundos?|%)(?=$|[^a-záéíóúñ])/i;
const BARE_YEAR_PREFIX_RE = /(?:^|\s)a[nñ]o\s+$/i;
const MONTH_NAMES_RE_STR = Object.keys(SPANISH_MONTH_INDEX).join('|');
const BARE_PREFIX_REJECT_RE = /(?:^|\s)(?:a\s+las|las|el\s+dia|dia|hace|cada|cuotas?|calle|carrera|cra|cll|av|avenida|transversal|diagonal|ruta|piso|apto|apartamento|torre|bloque|mesa|sala|numero|nro|no|talla|nivel|grado|zona|sector|local|puesto|mes|ano|para\s+el|del\s+dia)$/;
const BILL_DAY_PREFIX_RE = /\b(?:recibos?|facturas?|cuotas?)\b.*\b(?:del|el)$/;
const STRONG_MONEY_CUE_RE = /(?:^|\s)(?:por|en|gaste|gasto|pague|pago|transferi|transfiero|pase|movi|consigne|deposite|saque|retire|meti|abone|cobre|recibi|gane|vendi|envie|entraron|entro|transfirieron|consignaron|pagaron|cobraron|cuesta|costo|vale|valio|son|fueron)$/;
const CONNECTOR_SUFFIX_RE = /^(?:en|por|para|con|desde|a|al|hacia|de|del|y|o|e|todo|todos)\b/;
const DATE_MONTH_SUFFIX_RE = new RegExp(`^de\\s+(?:${MONTH_NAMES_RE_STR})\\b`);
const TIME_PERIOD_SUFFIX_RE = /^de\s+la\s+(?:manana|tarde|noche)\b/;

function passesBareAmountSuffix(rawAfter) {
  if (rawAfter.trim() === '' || /^\s*[.,;!?]/.test(rawAfter)) return true;
  const normAfter = stripAccents(rawAfter).toLowerCase().trim();
  if (!CONNECTOR_SUFFIX_RE.test(normAfter)) return false;
  if (DATE_MONTH_SUFFIX_RE.test(normAfter)) return false;
  if (TIME_PERIOD_SUFFIX_RE.test(normAfter)) return false;
  if (/^a\s+\d/.test(normAfter)) return false;
  return true;
}

/**
 * Extract the monetary amount in COP from a Spanish/Colombian text segment.
 * Returns { amount: number | null, ambiguousAmount: { rawValue: number, options: number[] } | null, matchedText: string, cleanedText: string }.
 */
export function parseMoneyAmount(text) {
  const original = String(text || '');

  const makeResult = (startIdx, endIdx, rawAmount, { ambiguousRaw = null } = {}) => {
    const cleaned = (original.slice(0, startIdx) + ' ' + original.slice(endIdx))
      .replace(/\s+/g, ' ')
      .trim();
    if (ambiguousRaw !== null) {
      if (!Number.isFinite(ambiguousRaw) || ambiguousRaw <= 0) return null;
      const base = Math.round(ambiguousRaw);
      return {
        amount: null,
        ambiguousAmount: { rawValue: base, options: [base, base * 1_000] },
        matchedText: original.slice(startIdx, endIdx),
        cleanedText: cleaned,
      };
    }
    if (!Number.isFinite(rawAmount) || rawAmount <= 0) return null;
    const amount = Math.round(rawAmount);
    return {
      amount,
      ambiguousAmount: null,
      matchedText: original.slice(startIdx, endIdx),
      cleanedText: cleaned,
    };
  };

  const makeSubThousandResult = (startIdx, endIdx, val) => {
    if (!Number.isFinite(val) || val <= 0) return null;
    if (val < 500) return makeResult(startIdx, endIdx, val * 1_000);
    if (val < 1000) return makeResult(startIdx, endIdx, null, { ambiguousRaw: val });
    return makeResult(startIdx, endIdx, val);
  };

  const tryMatch = (re, calcFn) => {
    const match = re.exec(original);
    if (!match) return null;
    const rawAmount = calcFn(match);
    return makeResult(match.index, match.index + match[0].length, rawAmount);
  };

  const numWordOrDigits = `(?:${SPANISH_NUM_PHRASE}|\\d+(?:[.,]\\d+)?)`;
  const subThousandPart = `(?:\\d{1,3}|(?:${NUMBER_WORD_RE})(?:\\s+(?:y\\s+)?(?:${NUMBER_WORD_RE})){0,2})`;

  // 1. "millón y medio" / "mil y medio" / "una luca y media" / "una luquita y media" / "dos barras y media"
  let res = tryMatch(
    new RegExp(`\\b(?:(${numWordOrDigits})\\s+)?(mill[oó]n(?:es)?|palo(?:s)?|mil|lu(?:ca|quita)(?:s)?|barra(?:s)?)\\s+y\\s+medi[oa]\\b${BARRAS_FOOD_GUARD}`, 'i'),
    (m) => {
      const base = m[1]
        ? (/^\d/.test(m[1]) ? parseNumericToken(m[1]) : parseSpanishUnder1000(m[1]))
        : 1;
      if (!base) return NaN;
      const unit = stripAccents(m[2]).toLowerCase();
      const mult = (unit.startsWith('millon') || unit.startsWith('palo')) ? 1_000_000 : 1_000;
      return (base + 0.5) * mult;
    }
  );
  if (res) return res;

  // 2. "media luca" / "media luquita" -> 500, "medio palo" / "medio millón" -> 500000
  res = tryMatch(/\bmedi[oa]\s+(luca|luquita|palo|mill[oó]n)\b/i, (m) => {
    const unit = stripAccents(m[1]).toLowerCase();
    return unit === 'luca' || unit === 'luquita' ? 500 : 500_000;
  });
  if (res) return res;

  // 3. Compound millions + thousands: "dos millones quinientos mil", "millón quinientos", "millón 500"
  res = tryMatch(
    new RegExp(`\\b(?:(${numWordOrDigits})\\s+)?(?:mill[oó]n(?:es)?|palo(?:s)?)\\s+(?:(?:con|y)\\s+)?(${numWordOrDigits})(?:\\s+(?:mil|lu(?:ca|quita)s?|lks?|barras?${BARRAS_FOOD_GUARD}))?\\b`, 'i'),
    (m) => {
      const millions = m[1]
        ? (/^\d/.test(m[1]) ? parseNumericToken(m[1]) : parseSpanishUnder1000(m[1]))
        : 1;
      const extra = /^\d/.test(m[2]) ? parseNumericToken(m[2]) : parseSpanishUnder1000(m[2]);
      if (!millions || extra === null || Number.isNaN(extra) || extra <= 0) return NaN;
      const firstWord = stripAccents(m[2]).toLowerCase().split(/\s+/)[0];
      if (firstWord === 'un' || firstWord === 'una') return NaN;
      const extraValue = extra >= 1000 ? extra : extra * 1_000;
      return millions * 1_000_000 + extraValue;
    }
  );
  if (res) return res;

  // 4. Compound thousands + hundreds: "mil quinientos", "tres mil quinientos", "3 mil 500", "2 lucas 500"
  res = tryMatch(
    new RegExp(`\\b(?:(${numWordOrDigits})\\s+)?(?:mil|lu(?:ca|quita)s?|lks?|barras?${BARRAS_FOOD_GUARD})\\s+(?:(?:con|y)\\s+)?(${subThousandPart})\\b`, 'i'),
    (m) => {
      const thousands = m[1]
        ? (/^\d/.test(m[1]) ? parseNumericToken(m[1]) : parseSpanishUnder1000(m[1]))
        : 1;
      const restRaw = stripAccents(m[2]).trim();
      const rest = /^\d+$/.test(restRaw) ? Number(restRaw) : parseSpanishUnder1000(restRaw);
      // Reject counts like "10 mil dos empanadas" while preserving all Colombian coin tails ($50, $100, $200, $500...)
      if (!thousands || rest === null || Number.isNaN(rest) || rest < 50 || rest >= 1000) return NaN;
      const firstWord = restRaw.toLowerCase().split(/\s+/)[0];
      if (firstWord === 'un' || firstWord === 'una') return NaN;
      return thousands * 1_000 + rest;
    }
  );
  if (res) return res;

  // 5. Numeric with multiplier: "1.5 millones", "250 luquitas", "250 barras", "15 mil", "8 lucas", "20k", "1.5M"
  res = tryMatch(
    new RegExp(`(?:\\$\\s*)?(\\d{1,3}(?:[.,]\\d{3})+|\\d+(?:[.,]\\d{1,2})?)\\s*(mill[oó]n(?:es)?|palos?|m(?![a-záéíóúñ])|mil(?:es)?|lu(?:ca|quita)s?|lks?|k(?![a-záéíóúñ])|barras?)\\b${BARRAS_FOOD_GUARD}`, 'i'),
    (m) => {
      const val = parseNumericToken(m[1]);
      const unit = stripAccents(m[2]).toLowerCase();
      if (!Number.isFinite(val)) return NaN;
      if (unit.startsWith('millon') || unit.startsWith('palo') || unit === 'm') return val * 1_000_000;
      if (unit.startsWith('barra')) return normalizePesoAmount(val);
      return val * 1_000;
    }
  );
  if (res) return res;

  // 6. Number words with multiplier: "dos millones", "ciento veinte mil", "doscientas cincuenta barras", "ocho lucas"
  res = tryMatch(
    new RegExp(`\\b(${SPANISH_NUM_PHRASE})\\s+(mill[oó]n(?:es)?|palos?|mil(?:es)?|lu(?:ca|quita)s?|lks?|barras?)\\b${BARRAS_FOOD_GUARD}`, 'i'),
    (m) => {
      const val = parseSpanishUnder1000(m[1]);
      if (!val) return NaN;
      const unit = stripAccents(m[2]).toLowerCase();
      if (unit.startsWith('millon') || unit.startsWith('palo')) return val * 1_000_000;
      if (unit.startsWith('barra')) return normalizePesoAmount(val);
      return val * 1_000;
    }
  );
  if (res) return res;

  // 7. Standalone "millón" / "palo" / "mil" / "luca" / "luquita" (NOT "barra")
  res = tryMatch(/\b(mill[oó]n|palo|mil|luca|luquita)\b/i, (m) => {
    const unit = stripAccents(m[1]).toLowerCase();
    if (unit === 'millon' || unit === 'palo') return 1_000_000;
    return 1_000;
  });
  if (res) return res;

  // 8a. Formatted currency or >= 1000 peso amounts: "$18.500", "2.500.000", "15.000", "1000 pesos", "15000"
  {
    const re8a = /(\$\s*)?(\d{1,3}(?:\.\d{3})+|\d{1,3}(?:,\d{3})+|\d{4,})(\s*(?:pesos?|cop))?(?=$|[^a-zA-ZáéíóúñÁÉÍÓÚÑ0-9])/gi;
    let m;
    while ((m = re8a.exec(original)) !== null) {
      const hasDollar = Boolean(m[1]);
      const hasUnit = Boolean(m[3]);
      const before = original.slice(0, m.index);
      const after = original.slice(m.index + m[0].length);
      if (!hasDollar && !hasUnit) {
        if (BARE_UNIT_FOLLOW_RE.test(after)) continue;
        if (BARE_YEAR_PREFIX_RE.test(before)) continue;
      }
      const val = parseNumericToken(m[2]);
      const hit = makeResult(m.index, m.index + m[0].length, val);
      if (hit) return hit;
    }
  }

  // 8b. Explicit "$" or "pesos"/"cop" with sub-1000 (or Spanish words): 1-499 -> thousands; 500-999 -> ambiguous prompt
  {
    const re8b = new RegExp(`(?:\\$\\s*(\\d+(?:[.,]\\d{1,2})?)|(\\d+(?:[.,]\\d{1,2})?|${SPANISH_NUM_PHRASE})\\s*(?:pesos?|cop))\\b`, 'i');
    const m = re8b.exec(original);
    if (m) {
      const val = m[1]
        ? parseNumericToken(m[1])
        : (/^\d/.test(m[2]) ? parseNumericToken(m[2]) : parseSpanishUnder1000(m[2]));
      const hit = makeSubThousandResult(m.index, m.index + m[0].length, val);
      if (hit) return hit;
    }
  }

  // 9. Bare integer 1..999 (1-499 -> thousands; 500-999 -> ambiguous) when not touching symbols/letters/dates/quantities/bill days
  {
    const reBare = /\b(\d{1,3})\b/g;
    let best = null;
    let m;
    while ((m = reBare.exec(original)) !== null) {
      const num = Number(m[1]);
      if (!Number.isInteger(num) || num <= 0 || num >= 1000) continue;
      const start = m.index;
      const end = start + m[0].length;
      const charBefore = start > 0 ? original[start - 1] : '';
      const charAfter = end < original.length ? original[end] : '';
      if (charBefore && /[\/\-\:\.,#%0-9a-zA-ZáéíóúñÁÉÍÓÚÑ]/.test(charBefore)) continue;
      if (charAfter && /[\/\-\:\.,#%0-9a-zA-ZáéíóúñÁÉÍÓÚÑ]/.test(charAfter)) continue;

      const normBefore = stripAccents(original.slice(0, start)).toLowerCase().trim();
      const rawAfter = original.slice(end);
      const normAfter = stripAccents(rawAfter).toLowerCase().trim();
      if (BARE_PREFIX_REJECT_RE.test(normBefore)) continue;
      if (num >= 1 && num <= 31 && BILL_DAY_PREFIX_RE.test(normBefore)) continue;
      if (/(?:^|\s)el$/.test(normBefore) && (!normAfter || DATE_MONTH_SUFFIX_RE.test(normAfter))) continue;
      if (!passesBareAmountSuffix(rawAfter)) continue;

      const score = STRONG_MONEY_CUE_RE.test(normBefore) ? 2 : 1;
      if (!best || score > best.score) {
        best = { score, start, end, raw: num };
      }
    }
    if (best) return makeSubThousandResult(best.start, best.end, best.raw);
  }

  // 9b. Bare Spanish number word (2..999, excluding un/una/uno) after a strong money cue with safe connector suffix
  {
    const reWord = new RegExp(`\\b(${SPANISH_NUM_PHRASE})\\b`, 'gi');
    let m;
    while ((m = reWord.exec(original)) !== null) {
      const phraseRaw = m[1];
      const firstWord = stripAccents(phraseRaw).toLowerCase().split(/\s+/)[0];
      if (firstWord === 'un' || firstWord === 'una' || firstWord === 'uno') continue;
      const val = parseSpanishUnder1000(phraseRaw);
      if (!val || val < 2 || val >= 1000) continue;
      const start = m.index;
      const end = start + m[0].length;
      const normBefore = stripAccents(original.slice(0, start)).toLowerCase().trim();
      if (!STRONG_MONEY_CUE_RE.test(normBefore)) continue;
      if (!passesBareAmountSuffix(original.slice(end))) continue;
      return makeSubThousandResult(start, end, val);
    }
  }

  return { amount: null, ambiguousAmount: null, matchedText: '', cleanedText: original };
}


export {
  UNITS,
  TENS,
  HUNDREDS,
  NUMBER_WORD_LIST,
  NUMBER_WORD_RE,
  SPANISH_NUM_PHRASE,
  stripAccents,
  capitalizeFirst,
  parseSpanishUnder1000,
  protectCompoundY,
  restoreCompoundY,
};
