import { DEFAULT_ACCOUNTS, DEFAULT_CATEGORIES, TRANSFER_CATEGORY_ID } from './constants.js';
import { matchLearnedRule, normalizeText } from './learning.js';
import { capitalizeFirst } from './voice-amounts.js';
import { stripAccountMentions } from './voice-accounts.js';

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


export {
  detectCategory,
  cleanNoteText,
  hasExpenseKeywordInText,
};
