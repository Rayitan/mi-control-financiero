import { DEFAULT_ACCOUNTS, DEFAULT_CATEGORIES, TRANSFER_CATEGORY_ID } from './constants.js';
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

const BUILTIN_ACCOUNT_ALIASES = Object.freeze({
  efectivo: ['efectivo', 'cash', 'plata en mano', 'en mano', 'billete', 'billetes', 'monedas'],
  nequi: ['nequi', 'neki', 'nekui'],
  daviplata: ['daviplata', 'davi plata'],
  banco: ['banco', 'tarjeta', 'tarjeta de debito', 'tarjeta de credito', 'debito', 'credito', 'pse'],
});

const KNOWN_FINANCIAL_PROVIDERS = Object.freeze([
  { label: 'Bancolombia', aliases: ['bancolombia'] },
  { label: 'Davivienda', aliases: ['davivienda'] },
  { label: 'Banco de Bogotá', aliases: ['banco de bogota'] },
  { label: 'BBVA', aliases: ['bbva'] },
  { label: 'Scotiabank', aliases: ['scotiabank', 'colpatria'] },
  { label: 'Itaú', aliases: ['itau'] },
  { label: 'Banco de Occidente', aliases: ['occidente'] },
  { label: 'AV Villas', aliases: ['av villas'] },
  { label: 'Caja Social', aliases: ['caja social'] },
  { label: 'Nu', aliases: ['nubank', 'nu'] },
  { label: 'Lulo', aliases: ['lulo bank', 'lulo'] },
  { label: 'RappiPay', aliases: ['rappipay'] },
  { label: 'Ualá', aliases: ['uala'] },
  { label: 'Movii', aliases: ['movii'] },
  { label: 'Dale', aliases: ['dale'] },
  { label: 'PayPal', aliases: ['paypal'] },
  { label: 'Mercado Pago', aliases: ['mercado pago'] },
  { label: 'Falabella', aliases: ['falabella'] },
  { label: 'Pibank', aliases: ['pibank'] },
  { label: 'Bold', aliases: ['bold'] },
  { label: 'Wise', aliases: ['wise'] },
  { label: 'Revolut', aliases: ['revolut'] },
  { label: 'Global66', aliases: ['global66'] },
  { label: 'Binance', aliases: ['binance'] },
  { label: 'Daviplata', aliases: ['daviplata', 'davi plata'] },
  { label: 'Nequi', aliases: ['nequi', 'neki', 'nekui'] },
]);

const NOT_ACCOUNT_WORDS = new Set([
  'queso', 'pollo', 'carne', 'jugo', 'leche', 'papa', 'papas', 'arroz', 'huevo', 'huevos',
  'aguacate', 'aji', 'salsa', 'gaseosa', 'agua', 'cafe', 'tinto', 'pan', 'chocolate', 'arepa',
  'arepas', 'empanada', 'empanadas', 'ensalada', 'sopa', 'postre', 'helado', 'amigos', 'amigo',
  'familia', 'novia', 'novio', 'esposa', 'esposo', 'mama', 'hijos', 'hijo', 'hija', 'descuento',
  'propina', 'domicilio', 'envio', 'iva', 'todo', 'toda', 'todos', 'hielo', 'limon', 'azucar',
  'sal', 'chicharron', 'tocineta', 'jamon', 'suero', 'hogao', 'miel', 'mantequilla', 'fresa',
  'banano', 'mora', 'lulo', 'mango', 'guaro', 'cerveza', 'pola', 'vino', 'mi', 'tu', 'su',
  'un', 'una', 'el', 'la', 'los', 'las', 'ese', 'esa', 'esto', 'eso', 'mucho', 'poco',
]);

const EXPENSE_KEYWORDS = [
  {
    categoryId: 'alimentacion',
    words: [
      'almuerzo', 'almuerzos', 'almorce', 'desayuno', 'desayunos', 'desayune', 'cena', 'cenas',
      'cene', 'comida', 'comidas', 'once', 'onces', 'corrientazo', 'ejecutivo', 'restaurante',
      'cafe', 'cafes', 'tinto', 'tintos', 'tintico', 'capuchino', 'pan', 'panes', 'panaderia',
      'arepa', 'arepas', 'arepa de huevo', 'arepa rellena', 'empanada', 'empanadas',
      'bunuelo', 'bunuelos', 'pandebono', 'pandebonos', 'pan de bono', 'almojabana', 'almojabanas',
      'pandeyuca', 'pan de yuca', 'achira', 'achiras', 'tamal', 'tamales', 'lechona',
      'bandeja paisa', 'sancocho', 'ajiaco', 'mondongo', 'caldo', 'changua', 'patacon', 'patacones',
      'papa rellena', 'carimanola', 'aborrajado', 'pastel', 'pasteles', 'pastel de pollo',
      'dedito', 'deditos', 'palito de queso', 'envuelto', 'oblea', 'obleas', 'cholado', 'salpicon',
      'mazamorra', 'aguapanela', 'aromatica', 'limonada', 'malteada', 'granizado',
      'hamburguesa', 'hamburguesas', 'pizza', 'pizzas', 'pollo', 'sushi', 'helado', 'helados',
      'postre', 'postres', 'jugo', 'jugos', 'gaseosa', 'gaseosas', 'cerveza', 'cervezas',
      'pola', 'polas', 'domicilio', 'rappi', 'didi food', 'uber eats', 'cafeteria',
      'salchipapa', 'salchipapas', 'perro', 'perros', 'perro caliente', 'perros calientes',
      'chuzo', 'chuzos', 'picada', 'asado', 'parrilla', 'broaster', 'alitas',
      'sandwich', 'sanduche', 'burrito', 'burritos', 'taco', 'tacos', 'ramen', 'pasta',
      'lasana', 'arroz chino', 'torta', 'ponque', 'brownie', 'galleta', 'galletas',
      'bocadillo', 'snack', 'mecato', 'refrigerio', 'pasabocas', 'merienda', 'dulce',
      'chocolate', 'bebida', 'agua', 'botella de agua',
      'frisby', 'tostao', 'juan valdez', 'crepes', 'corral', 'el corral',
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
      'luz', 'energia', 'enel', 'epm', 'agua', 'acueducto', 'recibo agua', 'recibo del agua',
      'recibo de agua', 'factura agua', 'factura del agua', 'servicio de agua',
      'gas', 'vanti', 'internet', 'wifi',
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

  // 1. "millón y medio" / "mil y medio" / "una luca y media" / "dos mil y medio" / "N palo(s) y medio"
  const numWordPart = `(?:(?:${NUMBER_WORD_RE})(?:\\s+y\\s+(?:${NUMBER_WORD_RE}))?|\\d+(?:[.,]\\d+)?)`;
  const subThousandPart = `(?:\\d{1,3}|(?:${NUMBER_WORD_RE})(?:\\s+(?:y\\s+)?(?:${NUMBER_WORD_RE})){0,2})`;
  let res = tryMatch(
    new RegExp(`\\b(?:(${numWordPart})\\s+)?(mill[oó]n(?:es)?|palo(?:s)?|mil|luca(?:s)?)\\s+y\\s+medi[oa]\\b`, 'i'),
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

  // 2. "media luca" -> 500, "medio palo" / "medio millón" -> 500000
  res = tryMatch(/\bmedi[oa]\s+(luca|palo|mill[oó]n)\b/i, (m) => {
    const unit = stripAccents(m[1]).toLowerCase();
    return unit === 'luca' ? 500 : 500_000;
  });
  if (res) return res;

  // 3. Compound millions + thousands: "dos millones quinientos mil", "millón quinientos", "millón 500"
  res = tryMatch(
    new RegExp(`\\b(?:(${numWordPart})\\s+)?(?:mill[oó]n(?:es)?|palo(?:s)?)\\s+(?:(?:con|y)\\s+)?(${numWordPart})(?:\\s+(?:mil|lucas?|lks?))?\\b`, 'i'),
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

  // 4. Compound thousands + hundreds: "mil quinientos", "mil doscientos", "mil 500", "mil ciento cincuenta", "tres mil quinientos", "3 mil 500"
  res = tryMatch(
    new RegExp(`\\b(?:(${numWordPart})\\s+)?(?:mil|lucas?|lks?)\\s+(?:(?:con|y)\\s+)?(${subThousandPart})\\b`, 'i'),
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

function escapeRegExp(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildPhraseRegex(phrase) {
  const norm = normalizeText(phrase);
  if (!norm) return null;
  const pattern = norm.split(' ').map(escapeRegExp).join('\\s+');
  return new RegExp(`(?:^|[^a-z0-9])(${pattern})(?=$|[^a-z0-9])`, 'gi');
}

function buildAccountAliasEntries(accounts = DEFAULT_ACCOUNTS) {
  const entries = [];
  for (const acc of accounts) {
    if (!acc || !acc.id) continue;
    const names = new Set();
    const normName = normalizeText(acc.name);
    if (normName) names.add(normName);
    const aliases = BUILTIN_ACCOUNT_ALIASES[acc.id] || [];
    for (const al of aliases) names.add(normalizeText(al));
    for (const alias of names) {
      if (!alias) continue;
      entries.push({
        account: acc,
        id: acc.id,
        name: acc.name,
        hidden: Boolean(acc.hidden),
        alias,
        len: alias.length,
      });
    }
  }
  // Prefer longer aliases first (e.g. "tarjeta de credito" before "credito", "banco ahorro" before "banco")
  entries.sort((a, b) => b.len - a.len);
  return entries;
}

function normalizeForSpanMatch(text) {
  // Replace accented precomposed chars 1:1 to preserve match indices on original text
  return String(text || '')
    .toLowerCase()
    .replace(/[áàäâ]/g, 'a')
    .replace(/[éèëê]/g, 'e')
    .replace(/[íìïî]/g, 'i')
    .replace(/[óòöô]/g, 'o')
    .replace(/[úùüû]/g, 'u')
    .replace(/ñ/g, 'n');
}

function detectAccountMentions(text, accounts = DEFAULT_ACCOUNTS) {
  const normText = normalizeForSpanMatch(text);
  const occupied = [];
  const isOverlapping = (start, end) => occupied.some(([s, e]) => start < e && end > s);

  const visibleAccounts = accounts.filter((a) => !a.hidden);
  const hiddenAccounts = accounts.filter((a) => a.hidden);

  const hits = [];

  const scanEntries = (entries, kind) => {
    for (const entry of entries) {
      const re = buildPhraseRegex(entry.alias);
      if (!re) continue;
      let match;
      while ((match = re.exec(normText)) !== null) {
        const leadingOffset = match[0].indexOf(match[1]);
        const start = match.index + leadingOffset;
        const end = start + match[1].length;
        if (isOverlapping(start, end)) continue;
        occupied.push([start, end]);
        hits.push({
          kind, // 'visible' | 'hidden'
          id: entry.id,
          name: entry.name,
          index: start,
          end,
          text: String(text).slice(start, end),
        });
      }
    }
  };

  scanEntries(buildAccountAliasEntries(visibleAccounts), 'visible');
  scanEntries(buildAccountAliasEntries(hiddenAccounts), 'hidden');

  // Detect unknown known financial providers (e.g. PayPal, Nu, Bancolombia when not created)
  const providerEntries = [];
  for (const prov of KNOWN_FINANCIAL_PROVIDERS) {
    for (const al of prov.aliases) {
      providerEntries.push({ label: prov.label, alias: normalizeText(al), len: al.length });
    }
  }
  providerEntries.sort((a, b) => b.len - a.len);

  const unknownHits = [];
  for (const prov of providerEntries) {
    const re = buildPhraseRegex(prov.alias);
    if (!re) continue;
    let match;
    while ((match = re.exec(normText)) !== null) {
      const leadingOffset = match[0].indexOf(match[1]);
      const start = match.index + leadingOffset;
      const end = start + match[1].length;
      if (isOverlapping(start, end)) continue;
      occupied.push([start, end]);
      unknownHits.push({
        reason: 'missing',
        name: prov.label,
        index: start,
        end,
        stripPhrase: String(text).slice(start, end),
      });
    }
  }

  // Detect explicit account/wallet/card phrase: "con cuenta Viajes", "desde billetera Crypto", "en mi tarjeta Gold"
  const explicitAcctRe = /(?:^|[\s,.;:!?])(?:(?:con|desde|por|usando|en|de|del|a|al)\s+)?(?:mi\s+|la\s+|el\s+)?(?:cuenta(?:\s+de)?|billetera(?:\s+de)?|tarjeta(?:\s+de)?)\s+([a-z0-9]+(?:\s+[a-z0-9]+)?)/gi;
  let em;
  while ((em = explicitAcctRe.exec(normText)) !== null) {
    const fullStart = em.index;
    const rawCandidate = em[1].trim();
    const stopTail = rawCandidate.replace(/\s+(?:y|e|o|de|del|en|por|para|con|el|la|los|las|ayer|hoy|antier|anoche|me|pagu?e|gaste|compre)$/i, '').trim();
    const candidateWords = stopTail.split(/\s+/).filter(Boolean);
    const cleanedWords = [];
    for (const w of candidateWords) {
      if (NOT_ACCOUNT_WORDS.has(w) || ['de', 'del', 'en', 'por', 'para', 'con', 'y', 'o', 'e'].includes(w)) break;
      cleanedWords.push(w);
    }
    if (cleanedWords.length === 0) continue;
    const phrase = cleanedWords.join(' ');
    const relIdx = em[0].lastIndexOf(phrase);
    const start = relIdx >= 0 ? fullStart + relIdx : -1;
    const end = start + phrase.length;
    if (start < 0 || isOverlapping(start, end)) continue;
    // Skip generic bank terms already meant for nonexistent "banco" or date/number tokens
    if (/^\d+$/.test(phrase)) continue;
    occupied.push([start, end]);
    const origSlice = String(text).slice(start, end).trim();
    unknownHits.push({
      reason: 'missing',
      name: capitalizeFirst(origSlice),
      index: start,
      end,
      stripPhrase: String(text).slice(em.index, end).trim(),
    });
  }

  // Detect strong payment preposition "pagando con X", "pagado con X", "usando X", "desde X"
  const strongPrepRe = /(?:^|[\s,.;:!?])(?:pagando\s+con|pagado\s+con|usando|desde)\s+(?:mi\s+|la\s+|el\s+)?([a-z][a-z0-9]{1,24})(?=$|[\s,.;:!?])/gi;
  let sm;
  while ((sm = strongPrepRe.exec(normText)) !== null) {
    const word = sm[1];
    if (NOT_ACCOUNT_WORDS.has(word) || /^\d+$/.test(word)) continue;
    const relIdx = sm[0].lastIndexOf(word);
    const start = relIdx >= 0 ? sm.index + relIdx : -1;
    const end = start + word.length;
    if (start < 0 || isOverlapping(start, end)) continue;
    occupied.push([start, end]);
    const origWord = String(text).slice(start, end).trim();
    unknownHits.push({
      reason: 'missing',
      name: capitalizeFirst(origWord),
      index: start,
      end,
      stripPhrase: String(text).slice(sm.index, end).trim(),
    });
  }

  hits.sort((a, b) => a.index - b.index);
  unknownHits.sort((a, b) => a.index - b.index);

  const visibleHits = hits.filter((h) => h.kind === 'visible');
  const hiddenHits = hits.filter((h) => h.kind === 'hidden');

  return { visibleHits, hiddenHits, unknownHits };
}

function stripAccountMentions(text, accounts = DEFAULT_ACCOUNTS, extraPhrasesToStrip = []) {
  let out = String(text || '');
  const phrases = new Set();

  for (const acc of accounts) {
    const n = normalizeText(acc?.name);
    if (n) phrases.add(n);
    const aliases = BUILTIN_ACCOUNT_ALIASES[acc?.id] || [];
    for (const al of aliases) phrases.add(normalizeText(al));
  }
  for (const prov of KNOWN_FINANCIAL_PROVIDERS) {
    for (const al of prov.aliases) phrases.add(normalizeText(al));
  }
  for (const extra of extraPhrasesToStrip) {
    if (extra) phrases.add(normalizeText(extra));
  }

  const sorted = [...phrases].filter(Boolean).sort((a, b) => b.length - a.length);
  if (sorted.length > 0) {
    const acctWords = sorted.map((p) => p.split(' ').map(escapeRegExp).join('\\s+')).join('|');
    const normStrip = (str) => {
      const n = normalizeForSpanMatch(str);
      const prepRe = new RegExp(
        `(?:^|[\\s,.;:!?])((?:con|desde|por|usando|pagando\\s+con|pagado\\s+con|en\\s+la\\s+cuenta\\s+de|de\\s+la\\s+cuenta\\s+de|de\\s+mi|del|de|a\\s+mi|al|a|en)\\s+(?:mi\\s+|la\\s+|el\\s+)?(?:cuenta\\s+(?:de\\s+)?|billetera\\s+(?:de\\s+)?|tarjeta\\s+(?:de\\s+)?)?(?:${acctWords}))(?=$|[\\s,.;:!?])`,
        'gi'
      );
      const spans = [];
      let m;
      while ((m = prepRe.exec(n)) !== null) {
        const start = m.index + m[0].indexOf(m[1]);
        spans.push([start, start + m[1].length]);
      }
      let result = str;
      for (const [s, e] of spans.sort((a, b) => b[0] - a[0])) {
        result = result.slice(0, s) + ' ' + result.slice(e);
      }
      const bareN = normalizeForSpanMatch(result);
      const bareRe = new RegExp(`(?:^|[\\s,.;:!?])(${acctWords})(?=$|[\\s,.;:!?])`, 'gi');
      const bareSpans = [];
      while ((m = bareRe.exec(bareN)) !== null) {
        const start = m.index + m[0].indexOf(m[1]);
        bareSpans.push([start, start + m[1].length]);
      }
      for (const [s, e] of bareSpans.sort((a, b) => b[0] - a[0])) {
        result = result.slice(0, s) + ' ' + result.slice(e);
      }
      return result;
    };
    out = normStrip(out);
  }

  // Strip lingering "cuenta de X" / "billetera X" labels already reported as unknown
  out = out.replace(/(?:^|[\s,.;:!?])(?:con|desde|por|usando|en)\s+(?:mi\s+|la\s+|el\s+)?(?:cuenta|billetera)(?=$|[\s,.;:!?])/gi, ' ');
  return out.replace(/\s+/g, ' ').trim();
}

function detectCategory(text, type, learnedRules, categories = DEFAULT_CATEGORIES) {
  if (type === 'transfer') {
    return { categoryId: TRANSFER_CATEGORY_ID, learned: false, matchedKeyword: null };
  }

  const visibleOfType = categories.filter((c) => !c.hidden && (!c.type || c.type === type));
  const visibleIds = new Set(visibleOfType.map((c) => c.id));

  // 1. Learned rules always take top priority (if target category is visible)
  const learned = matchLearnedRule(text, type, learnedRules);
  if (learned && visibleIds.has(learned.categoryId)) {
    return { categoryId: learned.categoryId, learned: true, matchedKeyword: learned.keyword };
  }

  const norm = ` ${normalizeText(text)} `;

  // 2. Direct match against custom or renamed visible category names
  let bestCustom = null;
  for (const cat of visibleOfType) {
    if (cat.id === 'otros_gastos' || cat.id === 'otros_ingresos') continue;
    const kw = normalizeText(cat.name);
    if (kw && kw.length >= 3 && norm.includes(` ${kw} `)) {
      if (!bestCustom || kw.length > bestCustom.len) {
        bestCustom = { categoryId: cat.id, len: kw.length, word: cat.name };
      }
    }
  }
  if (bestCustom) {
    return { categoryId: bestCustom.categoryId, learned: false, matchedKeyword: bestCustom.word };
  }

  // 3. Built-in Colombian keyword dictionaries (only matching visible categories)
  const dict = type === 'income' ? INCOME_KEYWORDS : EXPENSE_KEYWORDS;
  let best = null;

  for (const group of dict) {
    if (!visibleIds.has(group.categoryId)) continue;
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

  // 4. Fallback to "Otros" if visible, otherwise first visible category of this type
  const defaultFallback = type === 'income' ? 'otros_ingresos' : 'otros_gastos';
  return {
    categoryId: visibleIds.has(defaultFallback)
      ? defaultFallback
      : (visibleOfType[0]?.id || defaultFallback),
    learned: false,
    matchedKeyword: null,
  };
}

function cleanNoteText(text, type, accounts = DEFAULT_ACCOUNTS, extraPhrasesToStrip = []) {
  let out = String(text || '');
  out = stripAccountMentions(out, accounts, extraPhrasesToStrip);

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
    accounts = DEFAULT_ACCOUNTS,
  } = {}
) {
  const input = String(rawText || '').trim();
  if (!input) {
    return { items: [], warnings: ['Escribe o dicta al menos un movimiento.'] };
  }

  const allAccounts = Array.isArray(accounts) && accounts.length > 0 ? accounts : DEFAULT_ACCOUNTS;
  const visibleAccounts = allAccounts.filter((a) => !a.hidden);
  const safeDefaultAccount = visibleAccounts.find((a) => a.id === defaultAccountId)
    || visibleAccounts[0]
    || allAccounts[0];
  const safeDefaultAccountId = safeDefaultAccount?.id || 'efectivo';
  const accountsById = new Map(allAccounts.map((a) => [a.id, a]));
  const today = getTodayColombia(now);

  // Detect global "todo con <cuenta>" hint
  let globalAccountId = null;
  const todoAcctMatch = /\btodo\s+(?:con|por|en|desde)\s+(?:mi\s+|la\s+|el\s+)?([a-záéíóúñ0-9]+(?:\s+[a-záéíóúñ0-9]+)?)/i.exec(input);
  if (todoAcctMatch) {
    const detected = detectAccountMentions(todoAcctMatch[1], allAccounts);
    if (detected.visibleHits.length > 0) globalAccountId = detected.visibleHits[0].id;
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
    const { visibleHits, hiddenHits, unknownHits } = detectAccountMentions(withoutDate, allAccounts);
    const allKnownMentions = [...visibleHits, ...hiddenHits].sort((a, b) => a.index - b.index);
    const isIncomingTransferVerb = /\bme\s+(?:consignaron|transfirieron)\b/i.test(normClause);
    const isCashOut = /\b(?:saque|retire)\b/i.test(normClause) && visibleHits.some((a) => a.id !== 'efectivo');
    const isCashIn = /\bmeti\b/i.test(normClause) && visibleHits.some((a) => a.id !== 'efectivo');
    const isExplicitTransfer = !isIncomingTransferVerb && (
      (isTransferVerb && (visibleHits.length + hiddenHits.length + unknownHits.length) >= 2)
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
      const probeCat = detectCategory(withoutDate, 'income', learnedRules, categories);
      const hasStrongIncomeWord = probeCat.categoryId !== 'otros_ingresos' && !probeCat.learned;
      type = hasStrongIncomeWord ? 'income' : 'expense';
    }

    // Parse amount
    const money = parseMoneyAmount(withoutDate);

    // Resolve accounts
    let accountId = globalAccountId || inheritedAccountId || safeDefaultAccountId;
    let toAccountId = null;
    let unknownAccountName = null;
    let unknownAccountReason = null;
    let unknownAccountId = null;
    let accountWarning = null;
    const extraPhrasesToStrip = [];

    if (type === 'transfer') {
      const fallbackSrc = visibleAccounts[0]?.id || safeDefaultAccountId;
      const fallbackDst = visibleAccounts.find((a) => a.id !== fallbackSrc)?.id || fallbackSrc;
      if (visibleHits.length >= 2) {
        accountId = visibleHits[0].id;
        toAccountId = visibleHits[1].id;
        if (accountId === toAccountId) toAccountId = fallbackDst;
      } else if (isCashOut && visibleHits.length === 1) {
        accountId = visibleHits[0].id;
        toAccountId = visibleAccounts.some((a) => a.id === 'efectivo') ? 'efectivo' : fallbackDst;
      } else if (isCashIn && visibleHits.length === 1) {
        accountId = visibleAccounts.some((a) => a.id === 'efectivo') ? 'efectivo' : fallbackSrc;
        toAccountId = visibleHits[0].id;
      } else if (visibleHits.length === 1) {
        toAccountId = visibleHits[0].id;
        accountId = visibleAccounts.find((a) => a.id !== toAccountId)?.id || fallbackSrc;
      } else {
        accountId = fallbackSrc;
        toAccountId = fallbackDst;
      }
    } else if (visibleHits.length >= 1) {
      accountId = visibleHits[0].id;
      if (i === 0 && rawClauses.length > 1 && !globalAccountId) {
        if (visibleHits[0].index < Math.max(20, withoutDate.length * 0.45)) {
          inheritedAccountId = accountId;
        }
      }
    }

    // Report hidden or missing account mentions clearly in the preview
    if (unknownHits.length > 0 && !(type !== 'transfer' && visibleHits.length > 0 && allKnownMentions[0]?.index < unknownHits[0].index)) {
      const uh = unknownHits[0];
      unknownAccountName = uh.name;
      unknownAccountReason = 'missing';
      extraPhrasesToStrip.push(uh.stripPhrase);
      const fallbackName = accountsById.get(accountId)?.name || safeDefaultAccount?.name || 'Efectivo';
      accountWarning = `No existe la cuenta "${uh.name}". Se seleccionó ${fallbackName}; cámbiala o créala.`;
    } else if (hiddenHits.length > 0 && (type === 'transfer' || visibleHits.length === 0)) {
      const hh = hiddenHits[0];
      unknownAccountName = hh.name;
      unknownAccountReason = 'hidden';
      unknownAccountId = hh.id;
      extraPhrasesToStrip.push(hh.text);
      const fallbackName = accountsById.get(accountId)?.name || safeDefaultAccount?.name || 'Efectivo';
      accountWarning = `La cuenta "${hh.name}" está oculta. Se seleccionó ${fallbackName}.`;
    }

    // Resolve category & note
    const textWithoutAmount = money.cleanedText;
    const catInfo = detectCategory(textWithoutAmount, type, learnedRules, categories);
    const note = cleanNoteText(textWithoutAmount, type, allAccounts, extraPhrasesToStrip);

    // Skip empty orphan clauses with no amount and no meaningful words
    if (money.amount === null && rawClauses.length > 1 && note === 'Gasto rápido') {
      continue;
    }

    const confidence = money.amount !== null && !accountWarning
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
      unknownAccountName,
      unknownAccountReason,
      unknownAccountId,
      accountWarning,
    });
  }

  if (items.length === 0) {
    warnings.push('No se pudo identificar ningún movimiento. Intenta incluir el monto y el concepto.');
  } else {
    if (items.some((item) => !item.amount)) {
      warnings.push('Revisa los montos faltantes antes de guardar.');
    }
    if (items.some((item) => Boolean(item.accountWarning))) {
      warnings.push('Una o más cuentas mencionadas no existen o están ocultas. Revísalas antes de guardar.');
    }
  }

  return { items, warnings };
}
