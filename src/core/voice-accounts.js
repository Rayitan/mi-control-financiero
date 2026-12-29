import { DEFAULT_ACCOUNTS } from './constants.js';
import { normalizeText } from './learning.js';
import { capitalizeFirst } from './voice-amounts.js';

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

function toCandidateChip(acc) {
  return {
    id: acc.id,
    name: acc.name,
    kind: acc.kind === 'credit' ? 'credit' : 'asset',
    color: acc.color || '#64748B',
  };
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


export {
  toCandidateChip,
  detectAccountMentions,
  stripAccountMentions,
};
