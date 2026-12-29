const STOPWORDS = new Set([
  'de', 'del', 'la', 'las', 'el', 'los', 'un', 'una', 'unos', 'unas', 'en', 'con', 'por', 'para',
  'al', 'a', 'y', 'o', 'u', 'e', 'mi', 'mis', 'tu', 'su', 'me', 'te', 'se', 'le', 'nos', 'que',
  'como', 'mas', 'menos', 'muy', 'sin', 'sobre', 'entre', 'desde', 'hasta', 'donde', 'cuando',
  'fue', 'era', 'son', 'hoy', 'ayer', 'antier', 'anteayer', 'anoche', 'ahorita', 'ahora',
  'gaste', 'gasto', 'pague', 'pago', 'compre', 'compra', 'compro', 'meti', 'saque', 'retire',
  'transferi', 'pase', 'movi', 'consigne', 'entraron', 'entro', 'recibi', 'pagaron', 'cobre',
  'gane', 'vendi', 'ingreso', 'llego', 'consignaron', 'transfirieron', 'luego', 'despues',
  'tambien', 'ademas', 'todo', 'todos', 'toda', 'todas', 'esto', 'eso',
  'mil', 'miles', 'luca', 'lucas', 'luquita', 'luquitas', 'lk', 'lks', 'palo', 'palos', 'millon', 'millones', 'milloncito',
  'peso', 'pesos', 'barra', 'barras', 'cop', 'medio', 'media',
  'recibo', 'factura', 'cuota', 'cuotas',
  'nequi', 'neki', 'daviplata', 'efectivo', 'cash', 'mano', 'banco', 'bancolombia', 'davivienda', 'bbva',
  'bogota', 'nubank', 'lulo', 'tarjeta', 'debito', 'credito', 'pse', 'cuenta',
  'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo', 'hace', 'dias', 'dia',
  'semana', 'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto',
  'septiembre', 'setiembre', 'octubre', 'noviembre', 'diciembre', 'dona',
]);

const SINGLE_TOKEN_SKIP = new Set(['don', 'senor', 'senora', 'san', 'santa']);

export function normalizeText(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extract salient keywords and cleaned phrase for category learning.
 */
export function extractKeywords(text) {
  const norm = normalizeText(text);
  if (!norm) return [];
  const rawTokens = norm.split(' ');
  const meaningful = rawTokens.filter((token) => {
    if (!token || token.length < 3) return false;
    if (/^\d+$/.test(token)) return false;
    if (STOPWORDS.has(token)) return false;
    return true;
  });

  const unique = [...new Set(meaningful)];
  const keywords = [];
  if (unique.length >= 2) {
    keywords.push(unique.slice(0, 3).join(' '));
  }
  for (const token of unique) {
    if (!keywords.includes(token)) keywords.push(token);
  }
  return keywords;
}

/**
 * Upsert learned keyword -> category rules when the user corrects a parsed category.
 */
export function buildLearnedRules(noteOrClause, categoryId, type, existingRules = [], nowISO = new Date().toISOString()) {
  if (!categoryId || !type || type === 'transfer') return Array.isArray(existingRules) ? [...existingRules] : [];
  const keywords = extractKeywords(noteOrClause);
  if (keywords.length === 0) return Array.isArray(existingRules) ? [...existingRules] : [];

  const next = Array.isArray(existingRules) ? existingRules.map((r) => ({ ...r })) : [];

  // Store the phrase (if multi-word) plus up to 2 salient single words
  const phrase = keywords.find((k) => k.includes(' '));
  const singles = keywords.filter((k) => !k.includes(' ') && !SINGLE_TOKEN_SKIP.has(k)).slice(0, 2);
  const targets = phrase ? [phrase, ...singles] : singles;

  for (const keyword of targets) {
    const idx = next.findIndex((r) => r.keyword === keyword && r.type === type);
    if (idx >= 0) {
      const existing = next[idx];
      next[idx] = {
        ...existing,
        categoryId,
        hits: existing.categoryId === categoryId ? (existing.hits || 1) + 1 : 1,
        updatedAt: nowISO,
      };
    } else {
      next.push({
        id: `${type}:${keyword}`,
        keyword,
        categoryId,
        type,
        hits: 1,
        updatedAt: nowISO,
      });
    }
  }

  return next;
}

/**
 * Match a clause or note against learned rules.
 * Longest keyword match wins; ties break by higher hit count then recency.
 */
export function matchLearnedRule(text, type, learnedRules = []) {
  if (!Array.isArray(learnedRules) || learnedRules.length === 0) return null;
  const norm = normalizeText(text);
  if (!norm) return null;
  const padded = ` ${norm} `;

  const candidates = learnedRules.filter((rule) => {
    if (!rule || !rule.keyword || !rule.categoryId) return false;
    if (rule.type && type && rule.type !== type) return false;
    const kw = normalizeText(rule.keyword);
    if (!kw) return false;
    return padded.includes(` ${kw} `);
  });

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    const lenDiff = normalizeText(b.keyword).length - normalizeText(a.keyword).length;
    if (lenDiff !== 0) return lenDiff;
    const hitDiff = (b.hits || 0) - (a.hits || 0);
    if (hitDiff !== 0) return hitDiff;
    return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
  });

  return candidates[0];
}
