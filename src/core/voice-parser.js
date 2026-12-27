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
const SPANISH_NUM_PHRASE = `(?:${NUMBER_WORD_RE})(?:\\s+(?:y\\s+)?(?:${NUMBER_WORD_RE})){0,3}`;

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
  { label: 'Lulo Bank', aliases: ['lulo bank'] },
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

const GENERIC_CREDIT_CARD_PHRASES = Object.freeze([
  'tarjeta de credito',
  'tarjeta credito',
  'la tarjeta',
  'mi tarjeta',
  'con tarjeta',
  'a credito',
  'con credito',
  'a cuotas',
  'en cuotas',
  'tarjeta',
  'tc',
]);

const GENERIC_DEBIT_PHRASES = Object.freeze([
  'tarjeta de debito',
  'tarjeta debito',
  'la debito',
  'con debito',
  'debito',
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
  'credito', 'debito', 'regalo', 'presentacion', 'sim', 'transporte', 'salida', 'ingreso',
  'cuotas', 'interes', 'intereses', 'cuota', 'saldo', 'deuda', 'extracto',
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
      'libros', 'cuaderno', 'papeleria', 'fotocopias', 'diplomado', 'seminario',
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

const ALL_EXPENSE_WORDS_NORM = EXPENSE_KEYWORDS.flatMap((g) => g.words.map((w) => normalizeText(w)));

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

function toCandidateChip(acc) {
  return {
    id: acc.id,
    name: acc.name,
    kind: acc.kind === 'credit' ? 'credit' : 'asset',
    color: acc.color || '#64748B',
  };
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

function hasExplicitAmount(segment) {
  const withoutDate = extractDateFromText(segment).cleanedText;
  return parseMoneyAmount(withoutDate).amount !== null;
}

function hasAmountOrVerbHint(segment) {
  const s = stripAccents(segment).toLowerCase();
  if (hasExplicitAmount(s)) return true;
  if (EXPENSE_VERBS_RE.test(s) || INCOME_TRIGGERS_RE.test(s) || TRANSFER_VERBS_RE.test(s)) return true;
  return false;
}

/**
 * Split a single utterance containing multiple expenses/incomes into separate clauses.
 */
export function splitMultiExpenseClauses(rawText) {
  const protectedText = protectCompoundY(String(rawText || '').trim());
  if (!protectedText) return [];

  const safeText = protectedText.replace(/(\d),(\d)/g, '$1\u0002$2');

  const hardParts = safeText
    .split(/(?:[\n;]+|,|\b(?:luego|despu[eé]s|tambi[eé]n|adem[aá]s)\b)/i)
    .map((p) => p.replace(/\u0002/g, ',').trim())
    .filter(Boolean);

  const clauses = [];
  for (const part of hardParts) {
    const tokens = part.split(/\s+\b(?:y|e)\b\s+/i);
    if (tokens.length === 1) {
      clauses.push(restoreCompoundY(part));
      continue;
    }

    let acc = tokens[0].trim();
    for (let i = 1; i < tokens.length; i += 1) {
      const nextSeg = tokens[i].trim();
      const prevNorm = restoreCompoundY(acc);
      const nextNorm = restoreCompoundY(nextSeg);
      const prevHasAmount = hasExplicitAmount(prevNorm);
      const nextHasAmount = hasExplicitAmount(nextNorm);
      const nextHasVerb = hasAmountOrVerbHint(nextNorm) && !nextHasAmount;
      const isTrailingHundreds = /\bmil\s*$/i.test(acc) && /^\d{1,3}$/.test(nextSeg);
      // Only split when both sides carry an explicit amount, or when the right side introduces its own action verb
      if (((prevHasAmount && nextHasAmount) || (hasAmountOrVerbHint(prevNorm) && nextHasVerb)) && !isTrailingHundreds) {
        clauses.push(prevNorm);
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

  consume(/\b(\d{4})-(\d{2})-(\d{2})\b/, (m) => `${m[1]}-${m[2]}-${m[3]}`);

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

  consume(/\bhace\s+(\d+|un|uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)\s+semanas?\b/i, (m) => {
    const raw = stripAccents(m[1]).toLowerCase();
    const num = /^\d+$/.test(raw) ? Number(raw) : (UNITS[raw] ?? 0);
    return num > 0 && num <= 52 ? addDays(today, -num * 7) : null;
  });

  consume(
    new RegExp(`\\bhace\\s+(\\d+|${SPANISH_NUM_PHRASE})\\s+d[ií]as?\\b`, 'i'),
    (m) => {
      const raw = stripAccents(m[1]).toLowerCase();
      const num = /^\d+$/.test(raw) ? Number(raw) : (parseSpanishUnder1000(raw) ?? 0);
      return num > 0 && num <= 365 ? addDays(today, -num) : null;
    }
  );

  consume(/\b(?:antier|anteayer)\b/i, () => addDays(today, -2));
  consume(/\b(?:ayer|anoche)\b/i, () => addDays(today, -1));
  consume(/\b(?:hoy|ahorita)\b/i, () => today);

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
 * Returns { amount: number | null, matchedText: string, cleanedText: string }.
 */
export function parseMoneyAmount(text) {
  const original = String(text || '');

  const makeResult = (startIdx, endIdx, rawAmount) => {
    if (!Number.isFinite(rawAmount) || rawAmount <= 0) return null;
    const amount = Math.round(rawAmount);
    const cleaned = (original.slice(0, startIdx) + ' ' + original.slice(endIdx))
      .replace(/\s+/g, ' ')
      .trim();
    return { amount, matchedText: original.slice(startIdx, endIdx), cleanedText: cleaned };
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

  // 8b. Explicit "$" or "pesos"/"cop" with sub-1000 (or Spanish words): "$250", "$3", "3 pesos", "tres pesos", "quinientos pesos"
  res = tryMatch(
    new RegExp(`(?:\\$\\s*(\\d+(?:[.,]\\d{1,2})?)|(\\d+(?:[.,]\\d{1,2})?|${SPANISH_NUM_PHRASE})\\s*(?:pesos?|cop))\\b`, 'i'),
    (m) => {
      if (m[1]) return normalizePesoAmount(parseNumericToken(m[1]));
      const raw = m[2];
      const val = /^\d/.test(raw) ? parseNumericToken(raw) : parseSpanishUnder1000(raw);
      return normalizePesoAmount(val);
    }
  );
  if (res) return res;

  // 9. Bare integer 1..999 meaning thousands ONLY when not touching symbols/letters/dates/quantities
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
      if (/(?:^|\s)el$/.test(normBefore) && (!normAfter || DATE_MONTH_SUFFIX_RE.test(normAfter))) continue;
      if (!passesBareAmountSuffix(rawAfter)) continue;

      const score = STRONG_MONEY_CUE_RE.test(normBefore) ? 2 : 1;
      if (!best || score > best.score) {
        best = { score, start, end, amount: num * 1_000 };
      }
    }
    if (best) return makeResult(best.start, best.end, best.amount);
  }

  // 9b. Bare Spanish number word (>= 2, excluding un/una/uno) after a strong money cue with safe connector suffix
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
      return makeResult(start, end, val * 1_000);
    }
  }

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

function buildAliasesForAccount(acc) {
  const names = new Set();
  const normName = normalizeText(acc?.name);
  const id = acc?.id || '';
  const isCredit = acc?.kind === 'credit';
  const hasNu = /\b(?:nu|nubank)\b/.test(normName);
  const hasBancolombia = normName.includes('bancolombia');

  if (normName) names.add(normName);

  if (id === 'efectivo' || normName === 'efectivo') {
    ['efectivo', 'cash', 'plata en mano', 'en mano', 'billete', 'billetes', 'monedas'].forEach((a) => names.add(a));
  }
  if (id === 'nequi' || normName === 'nequi') {
    ['nequi', 'neki', 'nekui'].forEach((a) => names.add(a));
  }
  if (id === 'daviplata' || normName === 'daviplata') {
    ['daviplata', 'davi plata'].forEach((a) => names.add(a));
  }

  if (isCredit && hasBancolombia) {
    [
      'tarjeta de credito bancolombia',
      'tarjeta credito bancolombia',
      'la tarjeta de credito bancolombia',
      'mi tarjeta de credito bancolombia',
      'la de credito de bancolombia',
      'la de credito bancolombia',
      'tarjeta de bancolombia',
      'la tarjeta bancolombia',
      'mi tarjeta bancolombia',
      'tarjeta bancolombia',
      'tc bancolombia',
      'credito de bancolombia',
      'credito bancolombia',
    ].forEach((a) => names.add(a));
  }

  if (!isCredit && (hasBancolombia || (id === 'banco' && normName === 'banco'))) {
    [
      'tarjeta de debito de bancolombia',
      'tarjeta de debito bancolombia',
      'tarjeta debito de bancolombia',
      'tarjeta debito bancolombia',
      'cuenta de ahorros bancolombia',
      'ahorros bancolombia',
      'bancolombia ahorros',
      'bancolombia cuenta',
      'cuenta bancolombia',
      'debito bancolombia',
      'bancolombia',
      'cuenta de ahorros',
      'ahorros',
      'debito',
      'pse',
      'banco',
    ].forEach((a) => names.add(a));
  }

  if (isCredit && hasNu) {
    [
      'tarjeta de credito nu',
      'tarjeta credito nu',
      'tarjeta de credito nubank',
      'la tarjeta de nu',
      'la tarjeta nu',
      'mi tarjeta nu',
      'tarjeta de nu',
      'tarjeta nu',
      'tarjeta nubank',
      'la de credito nu',
      'credito nu',
      'tc nu',
      'la nu',
      'la morada',
    ].forEach((a) => names.add(a));
  }

  if (!isCredit && hasNu) {
    [
      'cuenta de ahorros nu',
      'cuenta de nu',
      'cuenta nu',
      'nu cuenta',
      'cuenta nubank',
      'ahorros nu',
      'nu ahorros',
      'nubank ahorros',
      'cajita nu',
      'cajitas nu',
    ].forEach((a) => names.add(a));
  }

  return [...names].filter(Boolean);
}

function buildAccountAliasEntries(accounts = DEFAULT_ACCOUNTS) {
  const entries = [];
  for (const acc of accounts) {
    if (!acc || !acc.id) continue;
    for (const alias of buildAliasesForAccount(acc)) {
      entries.push({
        account: acc,
        id: acc.id,
        name: acc.name,
        kind: acc.kind === 'credit' ? 'credit' : 'asset',
        hidden: Boolean(acc.hidden),
        alias,
        len: alias.length,
      });
    }
  }
  entries.sort((a, b) => b.len - a.len);
  return entries;
}

function normalizeForSpanMatch(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[áàäâ]/g, 'a')
    .replace(/[éèëê]/g, 'e')
    .replace(/[íìïî]/g, 'i')
    .replace(/[óòöô]/g, 'o')
    .replace(/[úùüû]/g, 'u')
    .replace(/ñ/g, 'n');
}

function detectPrepositionRole(normText, startIndex) {
  const prefix = normText.slice(Math.max(0, startIndex - 24), startIndex).trimEnd();
  if (/(?:^|\s)(?:desde(?:\s+(?:mi|la|el))?|del|de(?:\s+(?:mi|la|el))?)$/.test(prefix)) {
    return 'from';
  }
  if (/(?:^|\s)(?:hacia(?:\s+(?:mi|la|el))?|para(?:\s+(?:mi|la|el))?|al|a(?:\s+(?:mi|la|el))?)$/.test(prefix)) {
    return 'to';
  }
  if (/(?:^|\s)(?:con(?:\s+(?:mi|la|el))?|usando(?:\s+(?:mi|la|el))?|por(?:\s+(?:mi|la|el))?|en(?:\s+(?:mi|la|el))?)$/.test(prefix)) {
    return 'by';
  }
  return 'none';
}

function detectAccountMentions(text, accounts = DEFAULT_ACCOUNTS) {
  const normText = normalizeForSpanMatch(text);
  const occupied = [];
  const isOverlapping = (start, end) => occupied.some(([s, e]) => start < e && end > s);

  const visibleAccounts = accounts.filter((a) => !a.hidden);
  const hiddenAccounts = accounts.filter((a) => a.hidden);
  const visibleCreditCards = visibleAccounts.filter((a) => a.kind === 'credit');
  const visibleNuAccounts = visibleAccounts.filter((a) => /\b(?:nu|nubank)\b/.test(normalizeText(a.name)));
  const visibleAssetAccounts = visibleAccounts.filter((a) => a.kind !== 'credit');

  const hits = [];
  const ambiguousHits = [];
  const unknownHits = [];

  const scanEntries = (entries, visibility) => {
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
          visibility, // 'visible' | 'hidden'
          id: entry.id,
          name: entry.name,
          kind: entry.kind,
          role: detectPrepositionRole(normText, start),
          index: start,
          end,
          text: String(text).slice(start, end),
        });
      }
    }
  };

  scanEntries(buildAccountAliasEntries(visibleAccounts), 'visible');
  scanEntries(buildAccountAliasEntries(hiddenAccounts), 'hidden');

  // Guard generic debit card mentions so they don't trigger credit card ambiguity
  for (const phrase of GENERIC_DEBIT_PHRASES) {
    const re = buildPhraseRegex(phrase);
    if (!re) continue;
    let m;
    while ((m = re.exec(normText)) !== null) {
      const leadingOffset = m[0].indexOf(m[1]);
      const start = m.index + leadingOffset;
      const end = start + m[1].length;
      if (isOverlapping(start, end)) continue;
      occupied.push([start, end]);
      if (visibleAssetAccounts.some((a) => a.id === 'banco')) {
        const bancoAcc = visibleAssetAccounts.find((a) => a.id === 'banco');
        hits.push({
          visibility: 'visible',
          id: bancoAcc.id,
          name: bancoAcc.name,
          kind: 'asset',
          role: detectPrepositionRole(normText, start),
          index: start,
          end,
          text: String(text).slice(start, end),
        });
      }
    }
  }

  // Generic credit card ambiguity detection ("con tarjeta", "la tarjeta", "tarjeta de crédito", "a cuotas")
  for (const phrase of GENERIC_CREDIT_CARD_PHRASES) {
    const re = buildPhraseRegex(phrase);
    if (!re) continue;
    let m;
    while ((m = re.exec(normText)) !== null) {
      const leadingOffset = m[0].indexOf(m[1]);
      const start = m.index + leadingOffset;
      const end = start + m[1].length;
      if (isOverlapping(start, end)) continue;
      occupied.push([start, end]);
      const role = detectPrepositionRole(normText, start);
      const rawSlice = String(text).slice(start, end);
      if (visibleCreditCards.length === 1) {
        const sole = visibleCreditCards[0];
        hits.push({
          visibility: 'visible',
          id: sole.id,
          name: sole.name,
          kind: 'credit',
          role,
          index: start,
          end,
          text: rawSlice,
        });
      } else if (visibleCreditCards.length >= 2) {
        ambiguousHits.push({
          reason: 'ambiguous_card',
          label: 'tarjeta',
          role,
          index: start,
          end,
          text: rawSlice,
          candidates: visibleCreditCards.map(toCandidateChip),
        });
      } else {
        unknownHits.push({
          reason: 'missing',
          name: 'Tarjeta de crédito',
          index: start,
          end,
          stripPhrase: rawSlice,
        });
      }
    }
  }

  // Bare "Nu" / "Nubank" ambiguity when both Nu cuenta and Tarjeta Nu exist
  const bareNuRe = buildPhraseRegex('nu');
  const bareNubankRe = buildPhraseRegex('nubank');
  for (const re of [bareNubankRe, bareNuRe]) {
    if (!re) continue;
    let m;
    while ((m = re.exec(normText)) !== null) {
      const leadingOffset = m[0].indexOf(m[1]);
      const start = m.index + leadingOffset;
      const end = start + m[1].length;
      if (isOverlapping(start, end)) continue;
      occupied.push([start, end]);
      const role = detectPrepositionRole(normText, start);
      const rawSlice = String(text).slice(start, end);
      if (visibleNuAccounts.length === 1) {
        const sole = visibleNuAccounts[0];
        hits.push({
          visibility: 'visible',
          id: sole.id,
          name: sole.name,
          kind: sole.kind === 'credit' ? 'credit' : 'asset',
          role,
          index: start,
          end,
          text: rawSlice,
        });
      } else if (visibleNuAccounts.length >= 2) {
        ambiguousHits.push({
          reason: 'ambiguous_nu',
          label: 'Nu',
          role,
          index: start,
          end,
          text: rawSlice,
          candidates: visibleNuAccounts.map(toCandidateChip),
        });
      } else {
        unknownHits.push({
          reason: 'missing',
          name: 'Nu',
          index: start,
          end,
          stripPhrase: rawSlice,
        });
      }
    }
  }

  // Detect unknown known financial providers (PayPal, Davivienda, BBVA, etc.)
  const providerEntries = [];
  for (const prov of KNOWN_FINANCIAL_PROVIDERS) {
    for (const al of prov.aliases) {
      providerEntries.push({ label: prov.label, alias: normalizeText(al), len: al.length });
    }
  }
  providerEntries.sort((a, b) => b.len - a.len);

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

  // Detect explicit account/wallet/card phrase: "con cuenta Viajes", "desde billetera Crypto"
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
    if (start < 0 || isOverlapping(start, end) || /^\d+$/.test(phrase)) continue;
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
  ambiguousHits.sort((a, b) => a.index - b.index);
  unknownHits.sort((a, b) => a.index - b.index);

  const visibleHits = hits.filter((h) => h.visibility === 'visible');
  const hiddenHits = hits.filter((h) => h.visibility === 'hidden');

  return {
    visibleHits,
    hiddenHits,
    ambiguousHits,
    unknownHits,
    visibleCreditCards,
    visibleAssetAccounts,
  };
}

function stripAccountMentions(text, accounts = DEFAULT_ACCOUNTS, extraPhrasesToStrip = []) {
  let out = String(text || '');
  const phrases = new Set();

  for (const acc of accounts) {
    for (const al of buildAliasesForAccount(acc)) phrases.add(al);
  }
  for (const prov of KNOWN_FINANCIAL_PROVIDERS) {
    for (const al of prov.aliases) phrases.add(normalizeText(al));
  }
  for (const p of GENERIC_CREDIT_CARD_PHRASES) phrases.add(normalizeText(p));
  for (const p of GENERIC_DEBIT_PHRASES) phrases.add(normalizeText(p));
  phrases.add('nu');
  for (const extra of extraPhrasesToStrip) {
    if (extra) phrases.add(normalizeText(extra));
  }

  const sorted = [...phrases].filter(Boolean).sort((a, b) => b.length - a.length);
  if (sorted.length > 0) {
    const acctWords = sorted.map((p) => p.split(' ').map(escapeRegExp).join('\\s+')).join('|');
    const normStrip = (str) => {
      const n = normalizeForSpanMatch(str);
      const prepRe = new RegExp(
        `(?:^|[\\s,.;:!?])((?:con|desde|por|usando|pagando\\s+con|pagado\\s+con|en\\s+la\\s+cuenta\\s+de|de\\s+la\\s+cuenta\\s+de|de\\s+mi|del|de|a\\s+mi|al|a|en)\\s+(?:mi\\s+|la\\s+|el\\s+)?(?:cuenta\\s+(?:de\\s+)?|billetera\\s+(?:de\\s+)?|tarjeta\\s+(?:de\\s+credito\\s+|de\\s+debito\\s+|de\\s+)?)?(?:${acctWords}))(?=$|[\\s,.;:!?])`,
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

  out = out.replace(/(?:^|[\s,.;:!?])(?:con|desde|por|usando|en)\s+(?:mi\s+|la\s+|el\s+)?(?:cuenta|billetera|tarjeta)(?=$|[\s,.;:!?])/gi, ' ');
  return out.replace(/\s+/g, ' ').trim();
}

function detectCategory(text, type, learnedRules, categories = DEFAULT_CATEGORIES) {
  if (type === 'transfer') {
    return { categoryId: TRANSFER_CATEGORY_ID, learned: false, matchedKeyword: null };
  }

  const visibleOfType = categories.filter((c) => !c.hidden && (!c.type || c.type === type));
  const visibleIds = new Set(visibleOfType.map((c) => c.id));

  const learned = matchLearnedRule(text, type, learnedRules);
  if (learned && visibleIds.has(learned.categoryId)) {
    return { categoryId: learned.categoryId, learned: true, matchedKeyword: learned.keyword };
  }

  const norm = ` ${normalizeText(text)} `;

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

  const defaultFallback = type === 'income' ? 'otros_ingresos' : 'otros_gastos';
  return {
    categoryId: visibleIds.has(defaultFallback)
      ? defaultFallback
      : (visibleOfType[0]?.id || defaultFallback),
    learned: false,
    matchedKeyword: null,
  };
}

function cleanNoteText(text, type, accounts = DEFAULT_ACCOUNTS, extraPhrasesToStrip = [], { paymentCardName = null } = {}) {
  let out = String(text || '');
  out = stripAccountMentions(out, accounts, extraPhrasesToStrip);

  out = out.replace(
    /(^|[\s,.;:!?])(?:me\s+(?:entraron|entr[oó]|pagaron|pag[oó]|consignaron|transfirieron|lleg[oó]|llegaron|depositaron|cobraron|dieron|regalaron)|gast[eé]|gasto|pagu[eé]|pago|compr[eé]|compro|recib[ií]|cobr[eé]|gan[eé]|vend[ií]|transfer[ií]|pas[eé]|mov[ií]|consign[eé]|saqu[eé]|retir[eé]|met[ií]|envi[eé]|ped[ií]|abon[eé]|cancel[eé]|sald[eé]|liquid[eé]|todo|todos)(?=$|[\s,.;:!?])/gi,
    '$1 '
  );
  out = out.replace(/(^|[\s,.;:!?])(?:pesos?|barras?|lucas?|luquitas?|cop|plata|dinero|la\s+cuota|el\s+extracto|la\s+deuda|el\s+saldo)(?=$|[\s,.;:!?])/gi, '$1 ');
  out = out.replace(/[.,;:!?()[\]{}"']+/g, ' ');
  out = out.replace(/\s+/g, ' ').trim();
  for (let pass = 0; pass < 3; pass += 1) {
    out = out.replace(/^(?:de|del|en|por|para|con|un|una|unos|unas|el|la|los|las|al|a|y|o|mi|mis)\s+/i, '');
    out = out.replace(/\s+(?:de|del|en|por|para|con|un|una|el|la|al|a|y|o)$/i, '');
    out = out.replace(/^(?:de|del|en|por|para|con|un|una|unos|unas|el|la|los|las|al|a|y|o|mi|mis)$/i, '');
    out = out.trim();
  }

  if (type === 'transfer' && paymentCardName) {
    if (!out || normalizeText(out).length <= 2) {
      return `Pago ${paymentCardName}`;
    }
    return capitalizeFirst(out);
  }

  if (!out) {
    if (type === 'transfer') return 'Transferencia entre cuentas';
    if (type === 'income') return 'Ingreso';
    return 'Gasto rápido';
  }
  return capitalizeFirst(out);
}

function hasExpenseKeywordInText(normText) {
  const padded = ` ${normalizeText(normText)} `;
  return ALL_EXPENSE_WORDS_NORM.some((kw) => kw.length >= 3 && padded.includes(` ${kw} `));
}

function detectCreditCardPayment(normClause, mentions) {
  const isIncomingTransferVerb = /\bme\s+(?:consignaron|transfirieron)\b/i.test(normClause);
  if (isIncomingTransferVerb) return { isPayment: false, cardHit: null, ambiguousCardHit: null };

  const hasPayOrTransferVerb = /\b(?:pague|pago|abone|abono|cancele|salde|liquide|consigne|transferi|pase|movi|meti)\b/i.test(normClause);
  if (!hasPayOrTransferVerb) return { isPayment: false, cardHit: null, ambiguousCardHit: null };

  const cardHit = mentions.visibleHits.find((h) => h.kind === 'credit') || null;
  const ambiguousCardHit = mentions.ambiguousHits.find((h) => h.reason === 'ambiguous_card') || null;
  const targetCard = cardHit || ambiguousCardHit;

  // Direct object: "pagué la tarjeta Nu", "aboné a la tarjeta Bancolombia", "pagué la cuota de la tarjeta", "saldé la Nu"
  const directObjRe = /\b(?:pague|pago|abone|abono|cancele|salde|liquide)\s+(?:(?:la\s+cuota|el\s+extracto|la\s+deuda|el\s+saldo|un\s+abono)\s+(?:de|a)\s+)?(?:la\s+|mi\s+)?(?:tarjeta|tc|nu|morada)\b/i;
  if (directObjRe.test(normClause) && targetCard) {
    // Exclude "pagué la tarjeta con..." when no source asset? No, "pagué la tarjeta Nu con 200 mil desde Nequi" has "con 200 mil" and IS a payment!
    return { isPayment: true, cardHit, ambiguousCardHit };
  }

  // Destination or "de la tarjeta" pattern: "pagué 200 mil de la tarjeta Nu desde Nequi" / "pasé 150 mil a la tarjeta Bancolombia"
  if (targetCard && targetCard.role !== 'by') {
    if (targetCard.role === 'to') {
      return { isPayment: true, cardHit, ambiguousCardHit };
    }
    if (targetCard.role === 'from') {
      const hasOtherAsset = mentions.visibleHits.some((h) => h.kind !== 'credit');
      const hasExpenseKw = hasExpenseKeywordInText(normClause);
      if (hasOtherAsset || !hasExpenseKw) {
        return { isPayment: true, cardHit, ambiguousCardHit };
      }
    }
  }

  // Explicit "abono/pago tarjeta" phrase even without preposition before card
  if (/\b(?:abone|abono|pago\s+(?:de\s+)?(?:la\s+|mi\s+)?tarjeta|pague\s+(?:.*?\s+)?(?:a|para)\s+(?:la\s+|mi\s+)?(?:tarjeta|tc))\b/i.test(normClause) && targetCard) {
    return { isPayment: true, cardHit, ambiguousCardHit };
  }

  return { isPayment: false, cardHit: null, ambiguousCardHit: null };
}

/**
 * Parse a Colombian Spanish phrase into one or more editable draft transactions.
 * NEVER assumes Efectivo when the account is missing or ambiguous; emits clarification fields instead.
 */
export function parseUtterance(
  rawText,
  {
    now = new Date(),
    defaultAccountId = null,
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
  const visibleAssetAccounts = visibleAccounts.filter((a) => a.kind !== 'credit');
  const allVisibleChips = visibleAccounts.map(toCandidateChip);
  const assetVisibleChips = (visibleAssetAccounts.length > 0 ? visibleAssetAccounts : visibleAccounts).map(toCandidateChip);
  const accountsById = new Map(allAccounts.map((a) => [a.id, a]));
  const today = getTodayColombia(now);

  // Explicit global override only when user says "todo con <cuenta>"
  let globalAccountId = null;
  const todoAcctMatch = /\btodo\s+(?:con|por|en|desde)\s+(?:mi\s+|la\s+|el\s+)?([a-záéíóúñ0-9]+(?:\s+[a-záéíóúñ0-9]+){0,2})/i.exec(input);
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
    const mentions = detectAccountMentions(withoutDate, allAccounts);
    const { visibleHits, hiddenHits, ambiguousHits, unknownHits } = mentions;

    const isTransferVerb = TRANSFER_VERBS_RE.test(normClause);
    const isIncomingTransferVerb = /\bme\s+(?:consignaron|transfirieron)\b/i.test(normClause);
    const ccPayment = detectCreditCardPayment(normClause, mentions);
    const isCashOut = /\b(?:saque|retire)\b/i.test(normClause) && visibleHits.some((a) => a.id !== 'efectivo');
    const isCashIn = /\bmeti\b/i.test(normClause) && visibleHits.some((a) => a.id !== 'efectivo');

    const isExplicitTransfer = !isIncomingTransferVerb && (
      ccPayment.isPayment
      || (isTransferVerb && (visibleHits.length + hiddenHits.length + ambiguousHits.length + unknownHits.length) >= 1)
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

    // Parse monetary amount
    const money = parseMoneyAmount(withoutDate);

    // Resolve accounts WITHOUT assuming Efectivo
    let accountId = null;
    let toAccountId = null;
    let unknownAccountName = null;
    let unknownAccountReason = null;
    let unknownAccountId = null;
    let accountWarning = null;
    let accountPromptReason = null;
    let accountPromptTarget = null;
    let accountPromptMessage = null;
    let accountCandidates = [];
    let paymentCardName = null;
    const extraPhrasesToStrip = [];

    if (type === 'transfer') {
      if (ccPayment.isPayment) {
        const cardHit = ccPayment.cardHit;
        const ambCard = ccPayment.ambiguousCardHit;
        const assetHit = visibleHits.find((h) => h.kind !== 'credit')
          || visibleHits.find((h) => h.id !== cardHit?.id);

        if (cardHit) {
          toAccountId = cardHit.id;
          paymentCardName = cardHit.name;
        }
        if (assetHit) {
          accountId = assetHit.id;
        }

        if (!toAccountId && ambCard) {
          accountPromptReason = 'ambiguous_card';
          accountPromptTarget = 'toAccountId';
          accountPromptMessage = '¿Cuál tarjeta pagaste?';
          accountCandidates = ambCard.candidates;
          paymentCardName = 'tarjeta de crédito';
        } else if (!accountId) {
          accountPromptReason = 'missing_source_account';
          accountPromptTarget = 'accountId';
          accountPromptMessage = paymentCardName
            ? `¿Desde qué cuenta pagaste ${paymentCardName}?`
            : '¿Desde qué cuenta pagaste la tarjeta?';
          accountCandidates = assetVisibleChips.filter((c) => c.id !== toAccountId);
        }
      } else if (isCashOut && visibleHits.length >= 1) {
        accountId = visibleHits[0].id;
        toAccountId = visibleAccounts.some((a) => a.id === 'efectivo') ? 'efectivo' : null;
        if (!toAccountId) {
          accountPromptReason = 'missing_destination_account';
          accountPromptTarget = 'toAccountId';
          accountPromptMessage = '¿A qué cuenta retiraste el dinero?';
          accountCandidates = allVisibleChips.filter((c) => c.id !== accountId);
        }
      } else if (isCashIn && visibleHits.length >= 1) {
        toAccountId = visibleHits[0].id;
        accountId = visibleAccounts.some((a) => a.id === 'efectivo') ? 'efectivo' : null;
        if (!accountId) {
          accountPromptReason = 'missing_source_account';
          accountPromptTarget = 'accountId';
          accountPromptMessage = '¿Desde qué cuenta ingresaste el dinero?';
          accountCandidates = allVisibleChips.filter((c) => c.id !== toAccountId);
        }
      } else {
        // General transfer: respect preposition roles ("a Nequi desde Bancolombia")
        const fromHit = visibleHits.find((h) => h.role === 'from');
        const toHit = visibleHits.find((h) => h.role === 'to' && h.id !== fromHit?.id);

        if (fromHit && toHit) {
          accountId = fromHit.id;
          toAccountId = toHit.id;
        } else if (visibleHits.length >= 2) {
          if (visibleHits[0].role === 'to' && visibleHits[1].role === 'from') {
            toAccountId = visibleHits[0].id;
            accountId = visibleHits[1].id;
          } else {
            accountId = visibleHits[0].id;
            toAccountId = visibleHits[1].id;
          }
          if (accountId === toAccountId) toAccountId = null;
        } else if (visibleHits.length === 1) {
          const sole = visibleHits[0];
          if (sole.role === 'from') {
            accountId = sole.id;
            toAccountId = null;
          } else {
            toAccountId = sole.id;
            accountId = null;
          }
        }

        if (!toAccountId && ambiguousHits.length > 0) {
          const amb = ambiguousHits[0];
          accountPromptReason = amb.reason === 'ambiguous_card' ? 'ambiguous_card' : 'ambiguous_account';
          accountPromptTarget = 'toAccountId';
          accountPromptMessage = amb.reason === 'ambiguous_card' ? '¿Cuál tarjeta?' : `¿A cuál cuenta de ${amb.label}?`;
          accountCandidates = amb.candidates.filter((c) => c.id !== accountId);
        } else if (!accountId && ambiguousHits.length > 0) {
          const amb = ambiguousHits[0];
          accountPromptReason = amb.reason === 'ambiguous_card' ? 'ambiguous_card' : 'ambiguous_account';
          accountPromptTarget = 'accountId';
          accountPromptMessage = amb.reason === 'ambiguous_card' ? '¿Cuál tarjeta?' : `¿Desde cuál cuenta de ${amb.label}?`;
          accountCandidates = amb.candidates.filter((c) => c.id !== toAccountId);
        } else if (unknownHits.length > 0 && (!accountId || !toAccountId)) {
          const uh = unknownHits[0];
          unknownAccountName = uh.name;
          unknownAccountReason = 'missing';
          extraPhrasesToStrip.push(uh.stripPhrase);
          accountPromptReason = 'unknown_account';
          accountPromptTarget = !accountId ? 'accountId' : 'toAccountId';
          accountPromptMessage = `No existe la cuenta "${uh.name}". Créala o elige una cuenta.`;
          accountWarning = accountPromptMessage;
          accountCandidates = allVisibleChips.filter((c) => c.id !== (accountPromptTarget === 'accountId' ? toAccountId : accountId));
        } else if (hiddenHits.length > 0 && (!accountId || !toAccountId)) {
          const hh = hiddenHits[0];
          unknownAccountName = hh.name;
          unknownAccountReason = 'hidden';
          unknownAccountId = hh.id;
          extraPhrasesToStrip.push(hh.text);
          accountPromptReason = 'hidden_account';
          accountPromptTarget = !accountId ? 'accountId' : 'toAccountId';
          accountPromptMessage = `La cuenta "${hh.name}" está oculta. Muéstrala o elige otra.`;
          accountWarning = accountPromptMessage;
          accountCandidates = allVisibleChips.filter((c) => c.id !== (accountPromptTarget === 'accountId' ? toAccountId : accountId));
        } else if (!accountId) {
          accountPromptReason = 'missing_source_account';
          accountPromptTarget = 'accountId';
          accountPromptMessage = toAccountId
            ? `¿Desde qué cuenta transferiste a ${accountsById.get(toAccountId)?.name || 'esa cuenta'}?`
            : '¿Desde qué cuenta salió el dinero?';
          accountCandidates = allVisibleChips.filter((c) => c.id !== toAccountId);
        } else if (!toAccountId) {
          accountPromptReason = 'missing_destination_account';
          accountPromptTarget = 'toAccountId';
          accountPromptMessage = `¿A qué cuenta transferiste desde ${accountsById.get(accountId)?.name || 'esa cuenta'}?`;
          accountCandidates = allVisibleChips.filter((c) => c.id !== accountId);
        }
      }
    } else {
      // Expense or Income
      const allKnownMentions = [...visibleHits, ...hiddenHits].sort((a, b) => a.index - b.index);
      const firstUnknown = unknownHits[0] || null;
      const firstAmbiguous = ambiguousHits[0] || null;

      if (visibleHits.length >= 1) {
        accountId = visibleHits[0].id;
        if (i === 0 && rawClauses.length > 1 && !globalAccountId && visibleHits[0].index < Math.max(20, withoutDate.length * 0.45)) {
          inheritedAccountId = accountId;
        }
      } else if (firstAmbiguous) {
        // For pure income like "me transfirieron 200 mil a Nu", prefer the asset Nu account automatically
        if (type === 'income' && firstAmbiguous.reason === 'ambiguous_nu') {
          const nuAssets = firstAmbiguous.candidates.filter((c) => c.kind !== 'credit');
          if (nuAssets.length === 1) {
            accountId = nuAssets[0].id;
          }
        }
        if (!accountId) {
          accountPromptReason = firstAmbiguous.reason === 'ambiguous_card' ? 'ambiguous_card' : 'ambiguous_account';
          accountPromptTarget = 'accountId';
          accountPromptMessage = firstAmbiguous.reason === 'ambiguous_card'
            ? '¿Cuál tarjeta usaste?'
            : `¿Con cuál cuenta de ${firstAmbiguous.label}?`;
          accountCandidates = firstAmbiguous.candidates;
        }
      } else if (firstUnknown && (!allKnownMentions.length || allKnownMentions[0].index > firstUnknown.index)) {
        unknownAccountName = firstUnknown.name;
        unknownAccountReason = 'missing';
        extraPhrasesToStrip.push(firstUnknown.stripPhrase);
        accountPromptReason = 'unknown_account';
        accountPromptTarget = 'accountId';
        accountPromptMessage = `No existe la cuenta "${firstUnknown.name}". Créala o elige una cuenta existente.`;
        accountWarning = accountPromptMessage;
        accountCandidates = allVisibleChips;
      } else if (hiddenHits.length > 0) {
        const hh = hiddenHits[0];
        unknownAccountName = hh.name;
        unknownAccountReason = 'hidden';
        unknownAccountId = hh.id;
        extraPhrasesToStrip.push(hh.text);
        accountPromptReason = 'hidden_account';
        accountPromptTarget = 'accountId';
        accountPromptMessage = `La cuenta "${hh.name}" está oculta. Muéstrala o elige otra cuenta.`;
        accountWarning = accountPromptMessage;
        accountCandidates = allVisibleChips;
      } else if (globalAccountId || inheritedAccountId) {
        accountId = globalAccountId || inheritedAccountId;
      } else {
        // STRICT: never assume Efectivo when user omits the account
        accountId = null;
        accountPromptReason = 'missing_account';
        accountPromptTarget = 'accountId';
        accountPromptMessage = type === 'income'
          ? '¿En qué cuenta recibiste este ingreso?'
          : '¿Con qué cuenta o tarjeta pagaste?';
        accountCandidates = type === 'income' ? assetVisibleChips : allVisibleChips;
      }
    }

    // Also preserve explicit unknown warning if no higher-priority prompt exists and an unknown account preceded visible
    if (!accountWarning && unknownHits.length > 0 && type !== 'transfer' && visibleHits.length > 0 && unknownHits[0].index < visibleHits[0].index) {
      const uh = unknownHits[0];
      unknownAccountName = uh.name;
      unknownAccountReason = 'missing';
      extraPhrasesToStrip.push(uh.stripPhrase);
      accountWarning = `No existe la cuenta "${uh.name}". Revisa la cuenta seleccionada o créala.`;
    }

    // Unused parameter retained for caller compatibility
    void defaultAccountId;

    const textWithoutAmount = money.cleanedText;
    const catInfo = detectCategory(textWithoutAmount, type, learnedRules, categories);
    const note = cleanNoteText(textWithoutAmount, type, allAccounts, extraPhrasesToStrip, { paymentCardName });

    if (money.amount === null && rawClauses.length > 1 && note === 'Gasto rápido') {
      continue;
    }

    const needsAmount = money.amount === null;
    const needsAccount = !accountId;
    const needsToAccount = type === 'transfer' && !toAccountId;
    const confidence = !needsAmount && !needsAccount && !needsToAccount && !accountWarning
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
      needsAmount,
      needsAccount,
      needsToAccount,
      accountPromptReason,
      accountPromptTarget,
      accountPromptMessage,
      accountCandidates,
      unknownAccountName,
      unknownAccountReason,
      unknownAccountId,
      accountWarning,
    });
  }

  if (items.length === 0) {
    warnings.push('No se pudo identificar ningún movimiento. Intenta incluir el monto y el concepto.');
  } else {
    if (items.some((item) => item.needsAmount)) {
      warnings.push('Falta el monto en uno o más movimientos. Toca un botón o escríbelo.');
    }
    if (items.some((item) => item.accountPromptReason)) {
      warnings.push('Confirma la cuenta o tarjeta con los botones antes de guardar.');
    }
  }

  return { items, warnings };
}
