import { DEFAULT_ACCOUNTS, DEFAULT_CATEGORIES } from './constants.js';
import { getTodayColombia } from './colombia-time.js';
import { formatCOP } from './currency.js';
import {
  parseMoneyAmount,
  protectCompoundY,
  restoreCompoundY,
  stripAccents,
} from './voice-amounts.js';
import { extractDateFromText } from './voice-dates.js';
import { detectAccountMentions, toCandidateChip } from './voice-accounts.js';
import {
  cleanNoteText,
  detectCategory,
  hasExpenseKeywordInText,
} from './voice-categories.js';

const INCOME_TRIGGERS_RE = /\b(?:me\s+(?:entraron|entro|pagaron|pago|consignaron|transfirieron|llego|llegaron|depositaron|dieron|regalaron)|recibi|cobre|gane|vendi|ingreso|ingresaron|devolucion|reembolso|nomina|quincena|salario|sueldo|prima|freelance)\b/i;

const TRANSFER_VERBS_RE = /\b(?:transferi|transfiero|pase|movi|consigne|deposite|saque|retire|meti|envie)\b/i;

const EXPENSE_VERBS_RE = /\b(?:gaste|gasto|pague|pago|compre|compro|pedi|tome|abone|di|mande|inverti|me\s+cobraron)\b/i;

function hasExplicitAmount(segment) {
  const withoutDate = extractDateFromText(segment).cleanedText;
  const money = parseMoneyAmount(withoutDate);
  return money.amount !== null || Boolean(money.ambiguousAmount);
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

    if (money.amount === null && !money.ambiguousAmount && rawClauses.length > 1 && note === 'Gasto rápido') {
      continue;
    }

    const ambiguousAmount = money.ambiguousAmount || null;
    const amountPromptReason = ambiguousAmount
      ? 'ambiguous_amount'
      : (money.amount === null ? 'missing_amount' : null);
    const amountCandidates = ambiguousAmount ? ambiguousAmount.options : [];
    const amountPromptMessage = ambiguousAmount
      ? `¿Quisiste decir ${formatCOP(amountCandidates[0])} o ${formatCOP(amountCandidates[1])}? Elige una opción antes de guardar:`
      : null;
    const needsAmount = money.amount === null || amountPromptReason === 'ambiguous_amount';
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
      amountPromptReason,
      amountPromptMessage,
      amountCandidates,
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
    if (items.some((item) => item.amountPromptReason === 'ambiguous_amount')) {
      warnings.push('Confirma si el monto es en pesos o en miles con los botones antes de guardar.');
    } else if (items.some((item) => item.needsAmount)) {
      warnings.push('Falta el monto en uno o más movimientos. Toca un botón o escríbelo.');
    }
    if (items.some((item) => item.accountPromptReason)) {
      warnings.push('Confirma la cuenta o tarjeta con los botones antes de guardar.');
    }
  }

  return { items, warnings };
}

export { extractDateFromText, parseMoneyAmount };
