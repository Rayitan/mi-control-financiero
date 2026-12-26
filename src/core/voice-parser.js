import { DEFAULT_CATEGORIES, TRANSFER_CATEGORY_ID } from './constants.js';
import {
  SPANISH_MONTH_INDEX,
  addDays,
  daysInMonth,
  getColombiaDateParts,
  getLastWeekdayDate,
  getTodayColombia,
  isValidISODate,
} from './colombia-time.js';
import { matchLearnedRule, normalizeText } from './learning.js';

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

const WEEKDAY_MAP = {
  domingo: 0,
  lunes: 1,
  martes: 2,
  miercoles: 3,
  jueves: 4,
  viernes: 5,
  sabado: 6,
};

const NUMBER_WORD_LIST = [
  ...Object.keys(UNITS),
  ...Object.keys(TENS),
  ...Object.keys(HUNDREDS),
];
const NUMBER_WORD_RE = NUMBER_WORD_LIST.sort((a, b) => b.length - a.length).join('|');

const ACCOUNT_PATTERNS = [
  { id: 'nequi', re: /\b(?:nequi|neki|nekui|nequí)\b/i },
  {
    id: 'efectivo',
    re: /\b(?:efectivo|cash|plata\s+en\s+mano|en\s+mano|billete|billetes|monedas)\b/i,
  },
  {
    id: 'banco',
    re: /\b(?:bancolombia|davivienda|bbva|banco\s+de\s+bogota|bogota|scotiabank|colpatria|itau|occidente|av\s+villas|caja\s+social|banco|nubank|nu\b|lulo|rappipay|tarjeta(?:\s+de\s+(?:debito|credito))?|debito|credito|pse)\b/i,
  },
];

const EXPENSE_KEYWORDS = [
  {
    categoryId: 'alimentacion',
    words: [
      'almuerzo', 'almorce', 'desayuno', 'desayune', 'cena', 'cene', 'comida', 'once', 'onces',
      'corrientazo', 'ejecutivo', 'restaurante', 'cafe', 'tinto', 'capuchino', 'pan', 'panaderia',
      'arepa', 'empanada', 'hamburguesa', 'pizza', 'pollo', 'sushi', 'helado', 'postre', 'jugo',
      'gaseosa', 'cerveza', 'cervezas', 'pola', 'polas', 'domicilio', 'rappi', 'didi food',
      'cafeteria', 'salchipapa', 'perro caliente', 'chuzo', 'taco', 'tacos', 'bocadillo', 'snack',
      'merienda', 'dulce', 'chocolate', 'bebida', 'agua', 'tintico',
    ],
  },
  {
    categoryId: 'mercado',
    words: [
      'mercado', 'supermercado', 'd1', 'ara', 'exito', 'carulla', 'jumbo', 'olimpica', 'alkosto',
      'makro', 'tienda', 'fruver', 'verduras', 'frutas', 'carne', 'huevos', 'leche', 'arroz',
      'viveres', 'despensa', 'aseo', 'panales', 'super', 'minimarket', 'grano', 'legumbres',
    ],
  },
  {
    categoryId: 'transporte',
    words: [
      'bus', 'buseta', 'transmilenio', 'tm', 'sitp', 'metro', 'mio', 'pasaje', 'pasajes', 'taxi',
      'uber', 'didi', 'indriver', 'indrive', 'cabify', 'picap', 'gasolina', 'tanqueada', 'tanquear',
      'parqueadero', 'peaje', 'peajes', 'moto', 'carro', 'taller', 'aceite', 'llanta', 'soat',
      'tecnomecanica', 'transporte', 'colectivo', 'mototaxi', 'bicitaxi', 'lavado carro',
    ],
  },
  {
    categoryId: 'vivienda',
    words: [
      'arriendo', 'alquiler', 'renta', 'administracion', 'admon', 'hipoteca', 'cuota casa',
      'apartamento', 'apto', 'casa', 'habitacion', 'piezas', 'trasteo', 'mudanza', 'ferreteria',
      'reparacion', 'hogar', 'mueble',
    ],
  },
  {
    categoryId: 'servicios',
    words: [
      'luz', 'energia', 'enel', 'epm', 'agua', 'acueducto', 'gas', 'vanti', 'internet', 'wifi',
      'claro', 'movistar', 'tigo', 'wom', 'celular', 'plan', 'recarga', 'minutos', 'telefono',
      'netflix', 'spotify', 'disney', 'hbo', 'max', 'prime', 'youtube', 'icloud', 'suscripcion',
      'servicios', 'recibo', 'factura', 'chatgpt',
    ],
  },
  {
    categoryId: 'salud',
    words: [
      'farmacia', 'drogueria', 'droga', 'medicina', 'medicamento', 'pastillas', 'eps', 'consulta',
      'medico', 'doctor', 'odontologo', 'odontologia', 'examen', 'laboratorio', 'salud',
      'gafas', 'optica', 'clinica', 'hospital', 'cita medica', 'terapia', 'psicologo', 'vitamina',
      'copago', 'cuota moderadora', 'cruz verde', 'farmatodo', 'colsubsidio',
    ],
  },
  {
    categoryId: 'entretenimiento',
    words: [
      'cine', 'concierto', 'fiesta', 'rumba', 'bar', 'discoteca', 'salida', 'paseo', 'viaje',
      'hotel', 'juego', 'videojuego', 'steam', 'playstation', 'xbox', 'nintendo', 'regalo',
      'cumpleanos', 'entretenimiento', 'futbol', 'cancha', 'boleta', 'boletas', 'teatro', 'parque',
      'tragos', 'guaro', 'aguardiente',
    ],
  },
  {
    categoryId: 'educacion',
    words: [
      'curso', 'clases', 'clase', 'universidad', 'colegio', 'matricula', 'pension', 'libro',
      'libros', 'cuaderno', 'papeleria', 'fotocopias', 'taller', 'diplomado', 'seminario',
      'certificacion', 'udemy', 'platzi', 'ingles', 'educacion', 'utiles',
    ],
  },
  {
    categoryId: 'ropa',
    words: [
      'ropa', 'camisa', 'camiseta', 'pantalon', 'jean', 'zapatos', 'tenis', 'chaqueta', 'vestido',
      'peluqueria', 'barberia', 'corte', 'pelo', 'unas', 'belleza', 'maquillaje', 'perfume',
      'crema', 'shampoo', 'cosmeticos', 'cuidado', 'lavanderia', 'gym', 'gimnasio', 'moda',
    ],
  },
];

const INCOME_KEYWORDS = [
  {
    categoryId: 'salario',
    words: ['salario', 'sueldo', 'nomina', 'quincena', 'prima', 'cesantias', 'vacaciones', 'liquidacion', 'pago empresa', 'bono', 'bonificacion'],
  },
  {
    categoryId: 'freelance',
    words: ['freelance', 'proyecto', 'cliente', 'diseno', 'consultoria', 'honorarios', 'comision', 'asesoria', 'desarrollo', 'trabajo extra'],
  },
  {
    categoryId: 'negocio',
    words: ['venta', 'ventas', 'vendi', 'negocio', 'pedido', 'factura cliente', 'local', 'arriendo recibido', 'ganancia'],
  },
];

const INCOME_TRIGGERS_RE = /\b(?:me\s+(?:entraron|entro|pagaron|pago|consignaron|transfirieron|llego|llegaron|depositaron|dieron|regalaron)|recibi|cobre|gane|vendi|ingreso|ingresaron|devolucion|reembolso|nomina|quincena|salario|sueldo|prima|freelance)\b/i;

const TRANSFER_VERBS_RE = /\b(?:transferi|transfiero|pase|movi|consigne|deposite|saque|retire|meti|envie)\b/i;

const EXPENSE_VERBS_RE = /\b(?:gaste|gasto|pague|pago|compre|compro|pedi|tome|abone|di|mande|inverti|me\s+cobraron)\b/i;

function stripAccents(str) {
  return String(str || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function capitalizeFirst(str) {
  const s = String(str || '').trim();
  if (!s) return '';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Parse Spanish integer number phrase up to 999 (e.g. "treinta y cinco" -> 35, "doscientos diez" -> 210).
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
  // "treinta y cinco" -> "treinta\u0001cinco"
  const tensKeys = Object.keys(TENS).join('|');
  const unitsKeys = 'un|uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve';
  const tensRe = new RegExp(`\\b(${tensKeys})\\s+y\\s+(${unitsKeys})\\b`, 'gi');
  out = out.replace(tensRe, '$1\u0001$2');

  // "millón y medio", "un palo y medio", "una luca y media", "mil y pico"
  out = out.replace(/\b(mill[oó]n|millones|palo|palos|luca|lucas|mil)\s+y\s+(medio|media|pico)\b/gi, '$1\u0001$2');
  return out;
}

function restoreCompoundY(text) {
  return text.replace(/\u0001/g, ' y ');
}

function hasAmountOrVerbHint(segment) {
  const s = stripAccents(segment).toLowerCase();
  if (/\d/.test(s)) return true;
  if (/\b(?:mil|miles|luca|lucas|lks?|palo|palos|millon|millones|media\s+luca|medio\s+palo|medio\s+millon)\b/.test(s)) {
    return true;
  }
  if (new RegExp(`\\b(?:${NUMBER_WORD_RE})\\b`).test(s)) return true;
  if (EXPENSE_VERBS_RE.test(s) || INCOME_TRIGGERS_RE.test(s) || TRANSFER_VERBS_RE.test(s)) return true;
  return false;
}

/**
 * Split a single utterance containing multiple expenses/incomes into separate clauses.
 */
export function splitMultiExpenseClauses(rawText) {
  const protectedText = protectCompoundY(String(rawText || '').trim());
  if (!protectedText) return [];

  // First protect comma inside decimals like "12,5 mil" or "1,5 millones" or "15,000"
  const safeText = protectedText.replace(/(\d),(\d)/g, '$1\u0002$2');

  // Split on explicit delimiters: newlines, semicolons, commas, luego/después/también/además
  const hardParts = safeText
    .split(/(?:[\n;]+|,|\b(?:luego|despu[eé]s|tambi[eé]n|adem[aá]s)\b)/i)
    .map((p) => p.replace(/\u0002/g, ',').trim())
    .filter(Boolean);

  const clauses = [];
  for (const part of hardParts) {
    // Now split on standalone " y " / " e " only if the right side looks like another transaction
    const tokens = part.split(/\s+\b(?:y|e)\b\s+/i);
    if (tokens.length === 1) {
      clauses.push(restoreCompoundY(part));
      continue;
    }

    let acc = tokens[0].trim();
    for (let i = 1; i < tokens.length; i += 1) {
      const nextSeg = tokens[i].trim();
      const prevHasAmount = hasAmountOrVerbHint(restoreCompoundY(acc));
      const nextHasAmount = hasAmountOrVerbHint(restoreCompoundY(nextSeg));
      // Don't split "de banco y nequi" or "pan y leche" without an amount in nextSeg
      // Also don't split "3 mil y 500" -> if nextSeg is just bare <= 999 after "mil", handle gracefully
      const isTrailingHundreds = /\bmil\s*$/i.test(acc) && /^\d{1,3}$/.test(nextSeg);
      if (prevHasAmount && nextHasAmount && !isTrailingHundreds) {
        clauses.push(restoreCompoundY(acc));
        acc = nextSeg;
      } else {
        acc = `${acc} y ${nextSeg}`;
      }
    }
    if (acc.trim()) clauses.push(restoreCompoundY(acc.trim()));
  }

  return clauses.filter(Boolean);
}

/**
 * Extract Colombian date from text BEFORE parsing amounts so numbers like "hace 3 días" or "15/03"
 * are never confused with monetary amounts.
 */
export function extractDateFromText(text, now = new Date()) {
  const parts = getColombiaDateParts(now);
  const today = parts.isoDate;
  let cleaned = String(text || '');
  let foundDate = null;
  let explicit = false;

  const consume = (re, resolveFn) => {
    if (foundDate) return;
    const match = re.exec(cleaned);
    if (match) {
      const candidate = resolveFn(match);
      if (candidate && isValidISODate(candidate)) {
        foundDate = candidate;
        explicit = true;
        cleaned = (cleaned.slice(0, match.index) + ' ' + cleaned.slice(match.index + match[0].length))
          .replace(/\s+/g, ' ')
          .trim();
      }
    }
  };

  // Explicit ISO date: 2026-12-20
  consume(/\b(\d{4})-(\d{2})-(\d{2})\b/, (m) => `${m[1]}-${m[2]}-${m[3]}`);

  // DD/MM/YYYY or DD/MM
  consume(/\b(?:el\s+)?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/i, (m) => {
    const day = Number(m[1]);
    const month = Number(m[2]);
    let year = m[3] ? Number(m[3]) : parts.year;
    if (year < 100) year += 2000;
    const iso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (!m[3] && isValidISODate(iso) && iso > today) {
      return `${String(year - 1).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
    return iso;
  });

  // "el 15 de marzo (de 2026)"
  const monthNames = Object.keys(SPANISH_MONTH_INDEX).join('|');
  consume(
    new RegExp(`\\b(?:el\\s+)?(\\d{1,2})\\s+de\\s+(${monthNames})(?:\\s+(?:de|del)\\s+(\\d{4}))?\\b`, 'i'),
    (m) => {
      const day = Number(m[1]);
      const month = SPANISH_MONTH_INDEX[stripAccents(m[2]).toLowerCase()];
      const year = m[3] ? Number(m[3]) : parts.year;
      if (!month || day < 1 || day > daysInMonth(year, month)) return null;
      const iso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      if (!m[3] && iso > today) {
        return `${String(year - 1).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      }
      return iso;
    }
  );

  // "hace una semana"
  consume(/\bhace\s+(?:una|1)\s+semana\b/i, () => addDays(today, -7));

  // "hace N días" / "hace un día"
  consume(/\bhace\s+(\d+|un|uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|quince)\s+d[ií]as?\b/i, (m) => {
    const raw = stripAccents(m[1]).toLowerCase();
    const num = /^\d+$/.test(raw) ? Number(raw) : (UNITS[raw] ?? 0);
    return num > 0 ? addDays(today, -num) : null;
  });

  // "antier" / "anteayer"
  consume(/\b(?:antier|anteayer)\b/i, () => addDays(today, -2));

  // "ayer" / "anoche"
  consume(/\b(?:ayer|anoche)\b/i, () => addDays(today, -1));

  // "hoy" / "ahorita"
  consume(/\b(?:hoy|ahorita)\b/i, () => today);

  // "el lunes", "el pasado viernes", etc.
  consume(
    /\b(?:el\s+(?:pasado\s+)?)?(lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo)\b/i,
    (m) => {
      const wd = WEEKDAY_MAP[stripAccents(m[1]).toLowerCase()];
      return wd !== undefined ? getLastWeekdayDate(wd, now) : null;
    }
  );

  return {
    date: foundDate || today,
    explicit,
    cleanedText: cleaned,
  };
}

function parseNumericToken(token) {
  const clean = String(token || '').replace(/\$/g, '').replace(/\s+/g, '').trim();
  if (!clean) return NaN;
  // Colombian thousands: 15.000 or 2.500.000
  if (/^\d{1,3}(\.\d{3})+$/.test(clean)) return Number(clean.replace(/\./g, ''));
  // Comma thousands: 15,000 or 2,500,000
  if (/^\d{1,3}(,\d{3})+$/.test(clean)) return Number(clean.replace(/,/g, ''));
  // Decimal with dot or comma: 1.5 or 12,5
  if (/^\d+[.,]\d{1,2}$/.test(clean)) return Number(clean.replace(',', '.'));
  if (/^\d+$/.test(clean)) return Number(clean);
  return NaN;
}

/**
 * Extract the monetary amount in COP from a Spanish/Colombian text segment.
 * Returns { amount: number | null, matchedText: string, cleanedText: string }.
 */
export function parseMoneyAmount(text) {
  const original = String(text || '');

  const tryMatch = (re, calcFn) => {
    const match = re.exec(original);
    if (!match) return null;
    const rawAmount = calcFn(match);
    if (!Number.isFinite(rawAmount) || rawAmount <= 0) return null;
    const amount = Math.round(rawAmount);
    const cleaned = (original.slice(0, match.index) + ' ' + original.slice(match.index + match[0].length))
      .replace(/\s+/g, ' ')
      .trim();
    return { amount, matchedText: match[0], cleanedText: cleaned };
  };

  // 1. "millón y medio" / "un millón y medio" / "dos millones y medio" / "N palo(s) y medio"
  const numWordPart = `(?:(?:${NUMBER_WORD_RE})(?:\\s+y\\s+(?:${NUMBER_WORD_RE}))?|\\d+(?:[.,]\\d+)?)`;
  let res = tryMatch(
    new RegExp(`\\b(?:(${numWordPart})\\s+)?(mill[oó]n(?:es)?|palo(?:s)?)\\s+y\\s+medi[oa]\\b`, 'i'),
    (m) => {
      const base = m[1]
        ? (/^\d/.test(m[1]) ? parseNumericToken(m[1]) : parseSpanishUnder1000(m[1]))
        : 1;
      return base ? (base + 0.5) * 1_000_000 : NaN;
    }
  );
  if (res) return res;

  // 2. "media luca" -> 500, "medio palo" / "medio millón" -> 500000
  res = tryMatch(/\bmedi[oa]\s+(luca|palo|mill[oó]n)\b/i, (m) => {
    const unit = stripAccents(m[1]).toLowerCase();
    return unit === 'luca' ? 500 : 500_000;
  });
  if (res) return res;

  // 3. Compound millions + thousands: "dos millones quinientos mil" or "1 millón 200 mil" or "2 millones 500"
  res = tryMatch(
    new RegExp(`\\b(${numWordPart})\\s+(?:mill[oó]n(?:es)?|palo(?:s)?)\\s+(?:con\\s+)?(${numWordPart})(?:\\s+(?:mil|lucas?|lks?))?\\b`, 'i'),
    (m) => {
      const millions = /^\d/.test(m[1]) ? parseNumericToken(m[1]) : parseSpanishUnder1000(m[1]);
      const extra = /^\d/.test(m[2]) ? parseNumericToken(m[2]) : parseSpanishUnder1000(m[2]);
      if (!millions || extra === null || Number.isNaN(extra)) return NaN;
      const extraValue = extra >= 1000 ? extra : extra * 1_000;
      return millions * 1_000_000 + extraValue;
    }
  );
  if (res) return res;

  // 4. Compound thousands + hundreds: "tres mil quinientos" / "3 mil 500" / "15 mil 200" / "2 lucas y 500"
  res = tryMatch(
    new RegExp(`\\b(${numWordPart})\\s+(?:mil|lucas?|lks?)\\s+(?:(?:con|y)\\s+)?(\\d{1,3}|${NUMBER_WORD_RE})\\b`, 'i'),
    (m) => {
      // Only treat trailing word/number as hundreds if it is truly numeric or hundred-word (e.g. quinientos/500),
      // NOT "de" or unrelated nouns.
      const thousands = /^\d/.test(m[1]) ? parseNumericToken(m[1]) : parseSpanishUnder1000(m[1]);
      const rest = /^\d+$/.test(m[2]) ? Number(m[2]) : parseSpanishUnder1000(m[2]);
      if (!thousands || rest === null || Number.isNaN(rest) || rest <= 0 || rest >= 1000) return NaN;
      // Avoid matching "8 lucas un bus" where "un" precedes a noun
      if (stripAccents(m[2]).toLowerCase() === 'un' || stripAccents(m[2]).toLowerCase() === 'una') return NaN;
      return thousands * 1_000 + rest;
    }
  );
  if (res) return res;

  // 5. Numeric with multiplier: "1.5 millones", "2 millones", "2 palos", "12,5 mil", "15 mil", "8 lucas", "20k", "1.5M"
  res = tryMatch(
    /(?:\$\s*)?(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d{1,2})?)\s*(mill[oó]n(?:es)?|palos?|m(?![a-záéíóúñ])|mil(?:es)?|lucas?|lks?|k(?![a-záéíóúñ]))\b/i,
    (m) => {
      const val = parseNumericToken(m[1]);
      const unit = stripAccents(m[2]).toLowerCase();
      if (!Number.isFinite(val)) return NaN;
      if (unit.startsWith('millon') || unit.startsWith('palo') || unit === 'm') return val * 1_000_000;
      return val * 1_000;
    }
  );
  if (res) return res;

  // 6. Number words with multiplier: "dos millones", "un millón", "quince mil", "treinta y cinco mil", "ocho lucas"
  res = tryMatch(
    new RegExp(`\\b(${numWordPart})\\s+(mill[oó]n(?:es)?|palos?|mil(?:es)?|lucas?|lks?)\\b`, 'i'),
    (m) => {
      const val = parseSpanishUnder1000(m[1]);
      if (!val) return NaN;
      const unit = stripAccents(m[2]).toLowerCase();
      if (unit.startsWith('millon') || unit.startsWith('palo')) return val * 1_000_000;
      return val * 1_000;
    }
  );
  if (res) return res;

  // 7. Standalone "millón" / "un palo" / "mil" / "luca"
  res = tryMatch(/\b(mill[oó]n|palo|mil|luca)\b/i, (m) => {
    const unit = stripAccents(m[1]).toLowerCase();
    if (unit === 'millon' || unit === 'palo') return 1_000_000;
    return 1_000;
  });
  if (res) return res;

  // 8. Formatted currency or explicit peso amounts: "$18.500", "2.500.000", "15.000", "6000 pesos", "15000"
  res = tryMatch(
    /(?:\$\s*)?(\d{1,3}(?:\.\d{3})+|\d{1,3}(?:,\d{3})+|\d{3,})(?:\s*(?:pesos?|barras?|cop))?\b/i,
    (m) => parseNumericToken(m[1])
  );
  if (res) return res;

  // 9. Explicit small peso numbers with unit: "$50" or "50 pesos"
  res = tryMatch(/(?:\$\s*(\d+)|(\d+)\s*(?:pesos?|barras?|cop))\b/i, (m) => Number(m[1] || m[2]));
  if (res) return res;

  return { amount: null, matchedText: '', cleanedText: original };
}

function detectAllAccounts(text) {
  const hits = [];
  for (const entry of ACCOUNT_PATTERNS) {
    const match = entry.re.exec(text);
    if (match) {
      hits.push({ id: entry.id, index: match.index, text: match[0] });
    }
  }
  hits.sort((a, b) => a.index - b.index);
  return hits;
}

function stripAccountMentions(text) {
  let out = text;
  // Remove prepositional account phrases like "con Nequi", "desde Bancolombia", "a Nequi", "en efectivo", "del banco"
  const acctWords = '(?:nequi|neki|nekui|efectivo|cash|plata\\s+en\\s+mano|en\\s+mano|bancolombia|davivienda|bbva|banco\\s+de\\s+bogot[aá]|scotiabank|colpatria|ita[uú]|nubank|nu|lulo|rappipay|banco|tarjeta(?:\\s+de\\s+(?:d[eé]bito|cr[eé]dito))?|d[eé]bito|cr[eé]dito|pse)';
  out = out.replace(
    new RegExp(`\\b(?:con|desde|por|usando|pagando\\s+con|pagado\\s+con|en\\s+la\\s+cuenta\\s+de|de\\s+la\\s+cuenta\\s+de|de\\s+mi|del|de|a\\s+mi|al|a|en)\\s+(?:mi\\s+|la\\s+|el\\s+)?${acctWords}\\b`, 'gi'),
    ' '
  );
  out = out.replace(new RegExp(`\\b${acctWords}\\b`, 'gi'), ' ');
  return out.replace(/\s+/g, ' ').trim();
}

function detectCategory(text, type, learnedRules, availableCategoryIds) {
  if (type === 'transfer') {
    return { categoryId: TRANSFER_CATEGORY_ID, learned: false, matchedKeyword: null };
  }

  // 1. Learned rules always take top priority!
  const learned = matchLearnedRule(text, type, learnedRules);
  if (learned && (!availableCategoryIds || availableCategoryIds.has(learned.categoryId))) {
    return { categoryId: learned.categoryId, learned: true, matchedKeyword: learned.keyword };
  }

  // 2. Built-in Colombian keyword dictionaries
  const norm = ` ${normalizeText(text)} `;
  const dict = type === 'income' ? INCOME_KEYWORDS : EXPENSE_KEYWORDS;
  let best = null;

  for (const group of dict) {
    if (availableCategoryIds && !availableCategoryIds.has(group.categoryId)) continue;
    for (const word of group.words) {
      const kw = normalizeText(word);
      if (norm.includes(` ${kw} `)) {
        if (!best || kw.length > best.len) {
          best = { categoryId: group.categoryId, len: kw.length, word };
        }
      }
    }
  }

  if (best) {
    return { categoryId: best.categoryId, learned: false, matchedKeyword: best.word };
  }

  // 3. Fallback
  return {
    categoryId: type === 'income' ? 'otros_ingresos' : 'otros_gastos',
    learned: false,
    matchedKeyword: null,
  };
}

function cleanNoteText(text, type) {
  let out = String(text || '');
  out = stripAccountMentions(out);

  // Strip leading/trailing filler verbs and pronouns (safe with Spanish accents like é/í/ó)
  out = out.replace(
    /(^|[\s,.;:!?])(?:me\s+(?:entraron|entr[oó]|pagaron|pag[oó]|consignaron|transfirieron|lleg[oó]|llegaron|depositaron|cobraron|dieron|regalaron)|gast[eé]|gasto|pagu[eé]|pago|compr[eé]|compro|recib[ií]|cobr[eé]|gan[eé]|vend[ií]|transfer[ií]|pas[eé]|mov[ií]|consign[eé]|saqu[eé]|retir[eé]|met[ií]|envi[eé]|ped[ií]|abon[eé]|todo|todos)(?=$|[\s,.;:!?])/gi,
    '$1 '
  );
  // Strip currency filler words left behind
  out = out.replace(/(^|[\s,.;:!?])(?:pesos?|barras?|cop|plata|dinero)(?=$|[\s,.;:!?])/gi, '$1 ');
  // Strip dangling prepositions & punctuation at edges
  out = out.replace(/[.,;:!?()[\]{}"']+/g, ' ');
  out = out.replace(/\s+/g, ' ').trim();
  for (let pass = 0; pass < 3; pass += 1) {
    out = out.replace(/^(?:de|del|en|por|para|con|un|una|unos|unas|el|la|los|las|al|a|y|o|mi|mis)\s+/i, '');
    out = out.replace(/\s+(?:de|del|en|por|para|con|un|una|el|la|al|a|y|o)$/i, '');
    out = out.trim();
  }

  if (!out) {
    if (type === 'transfer') return 'Transferencia entre cuentas';
    if (type === 'income') return 'Ingreso';
    return 'Gasto rápido';
  }
  return capitalizeFirst(out);
}

/**
 * Parse a Colombian Spanish phrase into one or more editable draft transactions.
 */
export function parseUtterance(
  rawText,
  {
    now = new Date(),
    defaultAccountId = 'efectivo',
    learnedRules = [],
    categories = DEFAULT_CATEGORIES,
  } = {}
) {
  const input = String(rawText || '').trim();
  if (!input) {
    return { items: [], warnings: ['Escribe o dicta al menos un movimiento.'] };
  }

  const availableCategoryIds = new Set(categories.map((c) => c.id));
  const today = getTodayColombia(now);

  // Detect global "todo con <cuenta>" hint
  let globalAccountId = null;
  const todoAcctMatch = /\btodo\s+(?:con|por|en|desde)\s+(?:mi\s+|la\s+|el\s+)?(nequi|neki|efectivo|cash|banco|bancolombia|davivienda|bbva|bogota|nubank|nu|lulo|tarjeta)\b/i.exec(input);
  if (todoAcctMatch) {
    const detected = detectAllAccounts(todoAcctMatch[1]);
    if (detected.length > 0) globalAccountId = detected[0].id;
  }

  const rawClauses = splitMultiExpenseClauses(input);
  const items = [];
  const warnings = [];

  let inheritedDate = today;
  let hasInheritedDate = false;
  let inheritedType = null;
  let inheritedAccountId = globalAccountId;

  for (let i = 0; i < rawClauses.length; i += 1) {
    const clauseOriginal = rawClauses[i];
    const dateInfo = extractDateFromText(clauseOriginal, now);
    const clauseDate = dateInfo.explicit
      ? dateInfo.date
      : (hasInheritedDate ? inheritedDate : today);

    if (dateInfo.explicit) {
      inheritedDate = dateInfo.date;
      hasInheritedDate = true;
    }

    const withoutDate = dateInfo.cleanedText;
    const normClause = stripAccents(withoutDate).toLowerCase();

    // Determine transaction type
    const isTransferVerb = TRANSFER_VERBS_RE.test(normClause);
    const accountHits = detectAllAccounts(withoutDate);
    const isIncomingTransferVerb = /\bme\s+(?:consignaron|transfirieron)\b/i.test(normClause);
    const isCashOut = /\b(?:saque|retire)\b/i.test(normClause) && accountHits.some((a) => a.id !== 'efectivo');
    const isCashIn = /\bmeti\b/i.test(normClause) && accountHits.some((a) => a.id !== 'efectivo');
    const isExplicitTransfer = !isIncomingTransferVerb && (
      (isTransferVerb && accountHits.length >= 2)
      || isCashOut
      || isCashIn
      || /\btransferencia\b/i.test(normClause)
    );

    const isExplicitIncome = !isExplicitTransfer && INCOME_TRIGGERS_RE.test(normClause);
    const isExplicitExpense = !isExplicitTransfer && !isExplicitIncome && EXPENSE_VERBS_RE.test(normClause);

    let type;
    if (isExplicitTransfer) {
      type = 'transfer';
      inheritedType = null;
    } else if (isExplicitIncome) {
      type = 'income';
      inheritedType = 'income';
    } else if (isExplicitExpense) {
      type = 'expense';
      inheritedType = 'expense';
    } else if (inheritedType) {
      type = inheritedType;
    } else {
      // Check if pure income keyword like "2 millones salario"
      const probeCat = detectCategory(withoutDate, 'income', learnedRules, availableCategoryIds);
      const hasStrongIncomeWord = probeCat.categoryId !== 'otros_ingresos' && !probeCat.learned;
      type = hasStrongIncomeWord ? 'income' : 'expense';
    }

    // Parse amount
    const money = parseMoneyAmount(withoutDate);

    // Resolve accounts
    let accountId = globalAccountId || inheritedAccountId || defaultAccountId;
    let toAccountId = null;

    if (type === 'transfer') {
      if (accountHits.length >= 2) {
        accountId = accountHits[0].id;
        toAccountId = accountHits[1].id;
        if (accountId === toAccountId) {
          toAccountId = accountId === 'banco' ? 'nequi' : 'banco';
        }
      } else if (isCashOut && accountHits.length === 1) {
        accountId = accountHits[0].id;
        toAccountId = 'efectivo';
      } else if (isCashIn && accountHits.length === 1) {
        accountId = 'efectivo';
        toAccountId = accountHits[0].id;
      } else if (accountHits.length === 1) {
        // Default transfer destination when only one mentioned
        toAccountId = accountHits[0].id;
        accountId = toAccountId === 'banco' ? 'efectivo' : 'banco';
      } else {
        accountId = 'banco';
        toAccountId = 'nequi';
      }
    } else if (accountHits.length >= 1) {
      accountId = accountHits[0].id;
      // Propagate leading account if the first clause explicitly names an account BEFORE describing multiple items
      if (i === 0 && rawClauses.length > 1 && !globalAccountId) {
        // Check if account appears near the beginning (e.g. "con Nequi pagué ...")
        if (accountHits[0].index < Math.max(20, withoutDate.length * 0.45)) {
          inheritedAccountId = accountId;
        }
      }
    }

    // Resolve category & note
    const textWithoutAmount = money.cleanedText;
    const catInfo = detectCategory(textWithoutAmount, type, learnedRules, availableCategoryIds);
    const note = cleanNoteText(textWithoutAmount, type);

    // Skip empty orphan clauses with no amount and no meaningful words
    if (money.amount === null && rawClauses.length > 1 && note === 'Gasto rápido') {
      continue;
    }

    const confidence = money.amount !== null
      ? (catInfo.learned || catInfo.matchedKeyword || type === 'transfer' ? 'high' : 'medium')
      : 'low';

    items.push({
      id: `draft_${i}_${Date.now()}`,
      type,
      amount: money.amount,
      categoryId: catInfo.categoryId,
      originalCategoryId: catInfo.categoryId,
      accountId,
      toAccountId,
      date: clauseDate,
      note,
      sourceClause: clauseOriginal,
      learnedMatch: catInfo.learned,
      matchedKeyword: catInfo.matchedKeyword,
      confidence,
    });
  }

  if (items.length === 0) {
    warnings.push('No se pudo identificar ningún movimiento. Intenta incluir el monto y el concepto.');
  } else if (items.some((item) => !item.amount)) {
    warnings.push('Revisa los montos faltantes antes de guardar.');
  }

  return { items, warnings };
}
