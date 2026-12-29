import { formatCOP, formatInputDigitsCOP } from '../core/currency.js';
import { escapeHtml, icon } from './icons.js';

export const VOICE_QUICK_AMOUNTS = [2000, 5000, 10000, 15000, 20000, 50000, 100000];

export function getCategoriesForType(categories, type, includeId = null) {
  return categories.filter((c) => c.type === type && (!c.hidden || c.id === includeId));
}

export function getSelectableAccounts(accounts, includeIds = []) {
  const keep = new Set(includeIds.filter(Boolean));
  return accounts.filter((a) => !a.hidden || keep.has(a.id));
}

export function toCandidateChip(acc) {
  return {
    id: acc.id,
    name: acc.name,
    kind: acc.kind === 'credit' ? 'credit' : 'asset',
    color: acc.color || '#64748B',
  };
}

export function refreshDraftTransferPrompts(draft, accounts) {
  const visible = accounts.filter((a) => !a.hidden);
  const visibleAssets = visible.filter((a) => a.kind !== 'credit');
  const accountsById = new Map(accounts.map((a) => [a.id, a]));

  draft.needsAmount = !draft.amount || draft.amountPromptReason === 'ambiguous_amount';
  draft.needsAccount = !draft.accountId;
  draft.needsToAccount = draft.type === 'transfer' && !draft.toAccountId;

  if (draft.type === 'transfer') {
    if (!draft.accountId) {
      const dstAcc = accountsById.get(draft.toAccountId);
      const isCardPay = dstAcc?.kind === 'credit';
      const pool = (isCardPay && visibleAssets.length > 0 ? visibleAssets : visible)
        .filter((a) => a.id !== draft.toAccountId);
      draft.accountPromptReason = 'missing_source_account';
      draft.accountPromptTarget = 'accountId';
      draft.accountPromptMessage = dstAcc
        ? `¿Desde qué cuenta ${isCardPay ? 'pagaste' : 'transferiste a'} ${dstAcc.name}?`
        : '¿Desde qué cuenta salió el dinero?';
      draft.accountCandidates = pool.map(toCandidateChip);
      return;
    }
    if (!draft.toAccountId) {
      const srcAcc = accountsById.get(draft.accountId);
      draft.accountPromptReason = 'missing_destination_account';
      draft.accountPromptTarget = 'toAccountId';
      draft.accountPromptMessage = srcAcc
        ? `¿A qué cuenta o tarjeta transferiste desde ${srcAcc.name}?`
        : '¿Hacia qué cuenta va la transferencia?';
      draft.accountCandidates = visible.filter((a) => a.id !== draft.accountId).map(toCandidateChip);
      return;
    }
  } else if (!draft.accountId) {
    const pool = draft.type === 'income' && visibleAssets.length > 0 ? visibleAssets : visible;
    draft.accountPromptReason = 'missing_account';
    draft.accountPromptTarget = 'accountId';
    draft.accountPromptMessage = draft.type === 'income'
      ? '¿En qué cuenta recibiste este ingreso?'
      : '¿Con qué cuenta o tarjeta pagaste?';
    draft.accountCandidates = pool.map(toCandidateChip);
    return;
  }

  draft.accountPromptReason = null;
  draft.accountPromptTarget = null;
  draft.accountPromptMessage = null;
  draft.accountCandidates = [];
  draft.accountWarning = null;
  draft.unknownAccountName = null;
  draft.unknownAccountReason = null;
  draft.unknownAccountId = null;
}

export function renderDraftCard(item, idx, accounts, allCategories) {
  const typeLabel = item.type === 'income' ? 'Ingreso' : item.type === 'transfer' ? 'Transferencia' : 'Gasto';
  const cats = getCategoriesForType(allCategories, item.type === 'transfer' ? 'expense' : item.type, item.categoryId);
  const selectableAccounts = getSelectableAccounts(accounts, [item.accountId, item.toAccountId]);
  const catOptions = cats.map((c) => `
    <option value="${escapeHtml(c.id)}" ${item.categoryId === c.id ? 'selected' : ''}>${escapeHtml(c.name)}${c.hidden ? ' (oculta)' : ''}</option>
  `).join('');

  const acctPlaceholder = !item.accountId
    ? `<option value="" selected disabled>Elegir...</option>`
    : '';
  const acctOptions = acctPlaceholder + selectableAccounts.map((a) => `
    <option value="${escapeHtml(a.id)}" ${item.accountId === a.id ? 'selected' : ''}>${escapeHtml(a.name)}${a.kind === 'credit' ? ' (TC)' : ''}${a.hidden ? ' (oculta)' : ''}</option>
  `).join('');

  const toAcctPlaceholder = !item.toAccountId
    ? `<option value="" selected disabled>Elegir...</option>`
    : '';
  const toAcctOptions = toAcctPlaceholder + selectableAccounts.map((a) => `
    <option value="${escapeHtml(a.id)}" ${item.toAccountId === a.id ? 'selected' : ''}>${escapeHtml(a.name)}${a.kind === 'credit' ? ' (TC)' : ''}${a.hidden ? ' (oculta)' : ''}</option>
  `).join('');

  const learnedBadge = item.learnedMatch
    ? `<span class="badge badge-brand">Aprendido</span>`
    : '';
  const isAmbiguousAmount = item.amountPromptReason === 'ambiguous_amount'
    && Array.isArray(item.amountCandidates)
    && item.amountCandidates.length >= 2;
  const amountBadge = isAmbiguousAmount
    ? `<span class="badge badge-warning" data-amount-badge="${idx}">Confirmar monto</span>`
    : !item.amount
      ? `<span class="badge badge-danger" data-amount-badge="${idx}">Falta monto</span>`
      : '';
  const accountBadge = item.accountPromptReason
    ? `<span class="badge badge-warning">${item.accountPromptReason === 'ambiguous_card' || item.accountPromptReason === 'ambiguous_account' ? 'Confirmar cuenta' : 'Falta cuenta'}</span>`
    : '';

  const amountPromptMarkup = isAmbiguousAmount ? `
    <div class="prompt-box" data-amount-prompt="${idx}" data-amount-prompt-reason="ambiguous_amount">
      <div class="prompt-title">
        ${icon('alert', { size: 15 })}
        <span>${escapeHtml(item.amountPromptMessage || 'Confirma si el monto es en pesos o en miles:')}</span>
      </div>
      <div class="prompt-chips-grid">
        ${item.amountCandidates.map((amt) => `
          <button type="button" class="prompt-choice-btn amount" data-pick-draft-amount="${amt}" data-idx="${idx}">
            ${escapeHtml(formatCOP(amt))}
          </button>
        `).join('')}
        <button type="button" class="prompt-choice-btn" data-focus-draft-amount="${idx}">Otro</button>
      </div>
    </div>
  ` : !item.amount ? `
    <div class="prompt-box is-danger" data-amount-prompt="${idx}">
      <div class="prompt-title">
        ${icon('alert', { size: 15 })}
        <span>Falta el monto. Toca un valor o escríbelo abajo:</span>
      </div>
      <div class="prompt-chips-grid">
        ${VOICE_QUICK_AMOUNTS.map((amt) => `
          <button type="button" class="prompt-choice-btn amount" data-pick-draft-amount="${amt}" data-idx="${idx}">
            ${escapeHtml(formatCOP(amt))}
          </button>
        `).join('')}
        <button type="button" class="prompt-choice-btn" data-focus-draft-amount="${idx}">Otro</button>
      </div>
    </div>
  ` : '';

  const isWarningReason = item.accountPromptReason === 'unknown_account' || item.accountPromptReason === 'hidden_account';
  const candidates = Array.isArray(item.accountCandidates) ? item.accountCandidates : [];
  const targetField = item.accountPromptTarget || 'accountId';
  const accountPromptMarkup = item.accountPromptReason ? `
    <div class="prompt-box" data-account-prompt="${idx}" ${isWarningReason ? `data-account-warning="${idx}"` : ''}>
      <div class="prompt-title">
        ${icon('alert', { size: 15 })}
        <span>${escapeHtml(item.accountPromptMessage || 'Selecciona la cuenta antes de guardar.')}</span>
      </div>
      <div class="prompt-chips-grid">
        ${item.unknownAccountReason === 'missing' && item.unknownAccountName ? `
          <button type="button" class="prompt-choice-btn is-primary-action" data-create-unknown-account="${idx}">Crear "${escapeHtml(item.unknownAccountName)}"</button>
        ` : item.unknownAccountReason === 'hidden' && item.unknownAccountId ? `
          <button type="button" class="prompt-choice-btn is-primary-action" data-show-hidden-account="${idx}">Mostrar "${escapeHtml(item.unknownAccountName)}"</button>
        ` : ''}
        ${candidates.map((cand) => `
          <button type="button" class="prompt-choice-btn" data-pick-draft-account="${escapeHtml(cand.id)}" data-target="${escapeHtml(targetField)}" data-idx="${idx}">
            <span class="prompt-dot" style="background:${escapeHtml(cand.color || '#64748B')}"></span>
            <span>${escapeHtml(cand.name)}</span>
            ${cand.kind === 'credit' ? '<span class="prompt-tc-tag">TC</span>' : ''}
          </button>
        `).join('')}
      </div>
    </div>
  ` : '';

  return `
    <div class="preview-card" data-draft-idx="${idx}">
      <div class="preview-card-head">
        <div style="display:flex;align-items:center;gap:6px;min-width:0;flex-wrap:wrap;">
          <span class="badge ${item.type === 'income' ? 'badge-ok' : item.type === 'transfer' ? 'badge-info' : 'badge-danger'}">${escapeHtml(typeLabel)}</span>
          ${learnedBadge}
          ${amountBadge}
          ${accountBadge}
        </div>
        <button type="button" class="card-link" data-remove-draft="${idx}" aria-label="Quitar movimiento">
          ${icon('trash', { size: 16 })}
        </button>
      </div>
      <p class="preview-source">"${escapeHtml(item.sourceClause)}"</p>
      ${amountPromptMarkup}
      ${accountPromptMarkup}
      <div class="field-row-2">
        <div class="field">
          <label class="field-label" for="vd-${idx}-type">Tipo</label>
          <select id="vd-${idx}-type" data-draft-field="type" data-idx="${idx}" aria-label="Tipo del movimiento ${idx + 1}">
            <option value="expense" ${item.type === 'expense' ? 'selected' : ''}>Gasto</option>
            <option value="income" ${item.type === 'income' ? 'selected' : ''}>Ingreso</option>
            <option value="transfer" ${item.type === 'transfer' ? 'selected' : ''}>Transferencia</option>
          </select>
        </div>
        <div class="field">
          <label class="field-label" for="vd-${idx}-amount">Monto COP</label>
          <input id="vd-${idx}-amount" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" data-draft-field="amount" data-idx="${idx}" aria-label="Monto en pesos del movimiento ${idx + 1}" placeholder="0" value="${escapeHtml(item.amount ? formatInputDigitsCOP(String(item.amount)) : '')}" />
        </div>
      </div>
      <div class="field-row-2">
        ${item.type === 'transfer' ? `
          <div class="field">
            <label class="field-label" for="vd-${idx}-account">Desde</label>
            <select id="vd-${idx}-account" data-draft-field="accountId" data-idx="${idx}" aria-label="Cuenta origen del movimiento ${idx + 1}">${acctOptions}</select>
          </div>
          <div class="field">
            <label class="field-label" for="vd-${idx}-to-account">Hacia</label>
            <select id="vd-${idx}-to-account" data-draft-field="toAccountId" data-idx="${idx}" aria-label="Cuenta destino del movimiento ${idx + 1}">${toAcctOptions}</select>
          </div>
        ` : `
          <div class="field">
            <div class="field-header-row">
              <label class="field-label" for="vd-${idx}-category">Categoría</label>
              <button type="button" class="card-link qa-draft-new-cat-btn" data-draft-add-category="${idx}" aria-label="Nueva categoría">+ Nueva</button>
            </div>
            <select id="vd-${idx}-category" data-draft-field="categoryId" data-idx="${idx}" aria-label="Categoría del movimiento ${idx + 1}">${catOptions}</select>
          </div>
          <div class="field">
            <label class="field-label" for="vd-${idx}-account">Cuenta / medio</label>
            <select id="vd-${idx}-account" data-draft-field="accountId" data-idx="${idx}" aria-label="Cuenta del movimiento ${idx + 1}">${acctOptions}</select>
          </div>
        `}
      </div>
      <div class="field-row-2">
        <div class="field">
          <label class="field-label" for="vd-${idx}-date">Fecha</label>
          <input id="vd-${idx}-date" type="date" data-draft-field="date" data-idx="${idx}" aria-label="Fecha del movimiento ${idx + 1}" value="${escapeHtml(item.date)}" />
        </div>
        <div class="field">
          <label class="field-label" for="vd-${idx}-note">Nota</label>
          <input id="vd-${idx}-note" type="text" maxlength="200" data-draft-field="note" data-idx="${idx}" aria-label="Nota del movimiento ${idx + 1}" value="${escapeHtml(item.note)}" />
        </div>
      </div>
    </div>
  `;
}

export function renderVoiceModeMarkup({
  modeSwitchMarkup,
  listening,
  voiceFallbackBanner,
  voiceStatus,
  voiceText,
  parsedDrafts,
  accounts,
  allCategories,
}) {
  const fallbackBanner = voiceFallbackBanner ? `
    <div class="alert-banner is-info mb-2" id="voice-fallback-banner">
      <div class="alert-content">
        <span class="alert-icon">${icon('mic-off', { size: 18 })}</span>
        <div>
          <p class="alert-title">Usa el dictado del teclado</p>
          <p class="alert-sub">Toca el cuadro de texto de abajo y presiona el micrófono del teclado de tu iPhone para dictar sin fallas.</p>
        </div>
      </div>
    </div>
  ` : '';

  const previewMarkup = parsedDrafts.length > 0 ? `
    <div class="mt-3">
      <div class="section-label">Revisa y confirma (${parsedDrafts.length})</div>
      <div class="form-stack" id="voice-preview-list">
        ${parsedDrafts.map((item, idx) => renderDraftCard(item, idx, accounts, allCategories)).join('')}
      </div>
      <p class="field-error mt-2" id="voice-save-error" hidden></p>
      <button type="button" class="btn btn-primary btn-block mt-3" id="voice-confirm-save-btn">
        ${icon('check', { size: 19 })}
        <span>Confirmar y guardar ${parsedDrafts.length === 1 ? '1 movimiento' : `${parsedDrafts.length} movimientos`}</span>
      </button>
    </div>
  ` : '';

  return `
    ${modeSwitchMarkup}
    ${fallbackBanner}
    <div class="voice-hero">
      <button type="button" class="mic-btn ${listening ? 'is-listening' : ''}" id="voice-mic-btn" aria-label="${listening ? 'Detener dictado' : 'Iniciar dictado por voz'}">
        ${icon(listening ? 'x' : 'mic', { size: 30 })}
      </button>
      <p class="voice-status-text" id="voice-status">${escapeHtml(voiceStatus)}</p>
      <p class="voice-examples">
        Ej: "pagué 30 mil con la Nu", "compré mercado por 120 mil con la tarjeta Bancolombia", "pagué la tarjeta Nu con 200 mil desde Nequi" o "me transfirieron 500 mil a Bancolombia".
      </p>
    </div>

    <div class="field mt-3">
      <label class="field-label" for="voice-text-input">Frase o dictado del teclado</label>
      <textarea id="voice-text-input" placeholder="Ej: compré mercado por 120 mil con la tarjeta Bancolombia">${escapeHtml(voiceText)}</textarea>
      <button type="button" class="btn btn-soft btn-block" id="voice-parse-btn">
        ${icon('sparkles', { size: 18 })}
        <span>Interpretar frase</span>
      </button>
    </div>

    ${previewMarkup}
  `;
}
