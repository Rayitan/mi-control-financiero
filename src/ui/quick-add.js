import { QUICK_AMOUNTS, TRANSFER_CATEGORY_ID } from '../core/constants.js';
import { getTodayColombia } from '../core/colombia-time.js';
import { formatCOP, formatInputDigitsCOP, parseCOPInput } from '../core/currency.js';
import { parseUtterance } from '../core/voice-parser.js';
import { createSpeechController, isSpeechSupported } from '../services/speech.js';
import {
  createAccount,
  createSubmissionToken,
  getState,
  saveTransaction,
  saveTransactionsBatch,
  toggleAccountHidden,
} from '../services/state.js';
import { escapeHtml, icon } from './icons.js';
import { bindNumericInput } from './numeric-input.js';
import { confirmDialog, openSheet } from './sheet.js';
import { showToast } from './toast.js';
import { openCategorySheet } from './view-settings.js';

const VOICE_QUICK_AMOUNTS = [2000, 5000, 10000, 15000, 20000, 50000, 100000];

function getCategoriesForType(categories, type, includeId = null) {
  return categories.filter((c) => c.type === type && (!c.hidden || c.id === includeId));
}

function getSelectableAccounts(accounts, includeIds = []) {
  const keep = new Set(includeIds.filter(Boolean));
  return accounts.filter((a) => !a.hidden || keep.has(a.id));
}

function toCandidateChip(acc) {
  return {
    id: acc.id,
    name: acc.name,
    kind: acc.kind === 'credit' ? 'credit' : 'asset',
    color: acc.color || '#64748B',
  };
}

function refreshDraftTransferPrompts(draft, accounts) {
  const visible = accounts.filter((a) => !a.hidden);
  const visibleAssets = visible.filter((a) => a.kind !== 'credit');
  const accountsById = new Map(accounts.map((a) => [a.id, a]));

  draft.needsAmount = !draft.amount;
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

/**
 * Open the Quick Add / Edit / Duplicate / Voice Smart-Text sheet.
 */
export function openQuickAddSheet({
  mode = 'manual', // 'manual' | 'voice'
  editingTx = null,
  duplicateFromTx = null,
  preset = null, // { type, amount, accountId, toAccountId, categoryId, note }
} = {}) {
  const st = getState();
  const isEditing = Boolean(editingTx);
  const baseTx = editingTx || duplicateFromTx || preset || null;
  const submissionToken = createSubmissionToken();
  const visibleAccountsInit = st.accounts.filter((a) => !a.hidden);
  const visibleAssetsInit = visibleAccountsInit.filter((a) => a.kind !== 'credit');
  const fallbackAccId = visibleAssetsInit[0]?.id || visibleAccountsInit[0]?.id || st.accounts[0]?.id || 'efectivo';

  let activeMode = isEditing ? 'manual' : mode;
  let txType = baseTx?.type || 'expense';
  let selectedAccountId = baseTx?.accountId
    || (visibleAccountsInit.some((a) => a.id === st.settings.lastUsedAccountId) ? st.settings.lastUsedAccountId : null)
    || (visibleAccountsInit.some((a) => a.id === st.settings.defaultAccountId) ? st.settings.defaultAccountId : null)
    || fallbackAccId;
  let selectedToAccountId = baseTx?.toAccountId
    || visibleAccountsInit.find((a) => a.id !== selectedAccountId)?.id
    || fallbackAccId;
  let selectedCategoryId = baseTx?.categoryId
    || (txType === 'income' ? st.settings.lastUsedIncomeCategoryId : st.settings.lastUsedExpenseCategoryId)
    || (txType === 'income' ? 'salario' : 'alimentacion');
  let amountValue = baseTx?.amount ? String(Math.round(Number(baseTx.amount))) : '';
  let txDate = editingTx?.date || getTodayColombia();
  let noteValue = baseTx?.note || '';
  let isSaving = false;

  // Voice mode state
  let voiceText = '';
  let voiceStatus = isSpeechSupported()
    ? 'Toca el micrófono para dictar o escribe abajo.'
    : 'El micrófono del navegador no está disponible aquí. Toca el campo de texto y usa el dictado del teclado del iPhone.';
  let voiceFallbackBanner = !isSpeechSupported();
  let parsedDrafts = [];
  let speechCtrl = null;

  const title = isEditing
    ? 'Editar movimiento'
    : duplicateFromTx
      ? 'Duplicar movimiento'
      : preset?.type === 'transfer' && st.accounts.find((a) => a.id === preset.toAccountId)?.kind === 'credit'
        ? 'Pagar tarjeta'
        : 'Agregar movimiento';

  const sheet = openSheet({
    id: 'quick-add-sheet',
    title,
    subtitle: isEditing ? 'Actualiza los datos y guarda los cambios' : 'Máximo 3 toques o dicta varios gastos a la vez',
    onClose: () => {
      speechCtrl?.stop();
    },
  });

  function render() {
    const currentState = getState();
    const accounts = currentState.accounts;
    const selectableAccounts = getSelectableAccounts(accounts, [
      baseTx?.accountId,
      baseTx?.toAccountId,
      selectedAccountId,
      selectedToAccountId,
    ]);
    const allCategories = currentState.categories;
    const filteredCategories = getCategoriesForType(
      allCategories,
      txType === 'transfer' ? 'expense' : txType,
      baseTx?.categoryId || null
    );

    if (txType !== 'transfer' && !filteredCategories.some((c) => c.id === selectedCategoryId)) {
      selectedCategoryId = filteredCategories[0]?.id || (txType === 'income' ? 'otros_ingresos' : 'otros_gastos');
    }

    const modeSwitchMarkup = isEditing ? '' : `
      <div class="segmented cols-2 mb-3">
        <button type="button" class="seg-btn ${activeMode === 'manual' ? 'is-active' : ''}" id="qa-mode-manual">
          ${icon('plus', { size: 16 })}
          <span>Manual</span>
        </button>
        <button type="button" class="seg-btn ${activeMode === 'voice' ? 'is-active' : ''}" id="qa-mode-voice">
          ${icon('mic', { size: 16 })}
          <span>Voz o frase</span>
        </button>
      </div>
    `;

    if (activeMode === 'manual') {
      const quickChips = QUICK_AMOUNTS.map((amt) => `
        <button type="button" class="amount-chip" data-quick-amt="${amt}">
          ${escapeHtml(formatCOP(amt))}
        </button>
      `).join('');

      const accountOptions = selectableAccounts.map((a) => `
        <option value="${escapeHtml(a.id)}" ${selectedAccountId === a.id ? 'selected' : ''}>${escapeHtml(a.name)}${a.kind === 'credit' ? ' (TC)' : ''}${a.hidden ? ' (oculta)' : ''}</option>
      `).join('');

      const toAccountOptions = selectableAccounts.map((a) => `
        <option value="${escapeHtml(a.id)}" ${selectedToAccountId === a.id ? 'selected' : ''}>${escapeHtml(a.name)}${a.kind === 'credit' ? ' (TC)' : ''}${a.hidden ? ' (oculta)' : ''}</option>
      `).join('');

      const srcAcc = accounts.find((a) => a.id === selectedAccountId);
      const dstAcc = accounts.find((a) => a.id === selectedToAccountId);
      const creditHintText = txType === 'expense' && srcAcc?.kind === 'credit'
        ? 'Compra con tarjeta: cuenta como gasto y sube la deuda.'
        : txType === 'transfer' && dstAcc?.kind === 'credit'
          ? 'Pago de tarjeta: baja la deuda sin duplicar gastos.'
          : '';

      const categoryMarkup = txType === 'transfer' ? '' : `
        <div class="field">
          <div class="field-header-row">
            <span class="field-label">Categoría</span>
            <button type="button" class="btn btn-soft btn-xs qa-new-cat-btn" id="qa-add-category">+ Nueva categoría</button>
          </div>
          <div class="category-grid" id="qa-cat-grid">
            ${filteredCategories.map((c) => `
              <button type="button" class="cat-tile ${selectedCategoryId === c.id ? 'is-selected' : ''}" data-cat-pick="${escapeHtml(c.id)}">
                <span class="cat-tile-icon" style="background:${escapeHtml(c.color)}1C;color:${escapeHtml(c.color)}">
                  ${icon(c.icon, { size: 16 })}
                </span>
                <span class="cat-tile-name">${escapeHtml(c.name)}${c.hidden ? ' (oculta)' : ''}</span>
              </button>
            `).join('')}
          </div>
        </div>
      `;

      sheet.bodyEl.innerHTML = `
        ${modeSwitchMarkup}
        <form id="qa-manual-form" class="form-stack" novalidate>
          <div class="segmented cols-3">
            <button type="button" class="seg-btn ${txType === 'expense' ? 'is-active' : ''}" data-type-pick="expense">Gasto</button>
            <button type="button" class="seg-btn ${txType === 'income' ? 'is-active' : ''}" data-type-pick="income">Ingreso</button>
            <button type="button" class="seg-btn ${txType === 'transfer' ? 'is-active' : ''}" data-type-pick="transfer">Transferir</button>
          </div>

          <div class="field">
            <label class="field-label" for="qa-amount">Monto (COP sin decimales)</label>
            <div class="amount-input-box">
              <span class="amount-currency-prefix">$</span>
              <input
                id="qa-amount"
                class="amount-input-big"
                type="text"
                inputmode="numeric"
                pattern="[0-9]*"
                autocomplete="off"
                autocorrect="off"
                autocapitalize="off"
                spellcheck="false"
                placeholder="0"
                value="${escapeHtml(formatInputDigitsCOP(amountValue))}"
                aria-describedby="qa-amount-error"
              />
            </div>
            <div class="quick-amounts-row">${quickChips}</div>
            <p class="field-error" id="qa-amount-error" hidden></p>
          </div>

          ${categoryMarkup}

          <div class="field-row-2">
            <div class="field">
              <label class="field-label" for="qa-account">${txType === 'transfer' ? 'Desde cuenta' : 'Cuenta / medio'}</label>
              <select id="qa-account">${accountOptions}</select>
            </div>
            ${txType === 'transfer' ? `
              <div class="field">
                <label class="field-label" for="qa-to-account">Hacia cuenta / tarjeta</label>
                <select id="qa-to-account">${toAccountOptions}</select>
              </div>
            ` : `
              <div class="field">
                <label class="field-label" for="qa-date">Fecha</label>
                <input id="qa-date" type="date" value="${escapeHtml(txDate)}" />
              </div>
            `}
          </div>

          ${creditHintText ? `
            <div class="inline-hint-pill" id="qa-credit-hint">
              ${icon('credit-card', { size: 15 })}
              <span>${escapeHtml(creditHintText)}</span>
            </div>
          ` : ''}

          ${txType === 'transfer' ? `
            <div class="field">
              <label class="field-label" for="qa-date">Fecha</label>
              <input id="qa-date" type="date" value="${escapeHtml(txDate)}" />
            </div>
          ` : ''}

          <div class="field">
            <label class="field-label" for="qa-note">Nota (opcional)</label>
            <input id="qa-note" type="text" maxlength="200" placeholder="Ej: Almuerzo ejecutivo" value="${escapeHtml(noteValue)}" />
          </div>

          <p class="field-error" id="qa-form-error" hidden></p>

          <button type="submit" class="btn btn-primary btn-block mt-2" id="qa-save-btn">
            ${icon('check', { size: 19 })}
            <span>${isEditing ? 'Guardar cambios' : 'Guardar movimiento'}</span>
          </button>
        </form>
      `;

      bindManualEvents();
    } else {
      const listening = Boolean(speechCtrl?.isActive());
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

      sheet.bodyEl.innerHTML = `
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

      bindVoiceEvents();
      if (voiceFallbackBanner && parsedDrafts.length === 0) {
        const ta = sheet.bodyEl.querySelector('#voice-text-input');
        ta?.focus();
      }
    }
  }

  function renderDraftCard(item, idx, accounts, allCategories) {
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
    const amountBadge = !item.amount
      ? `<span class="badge badge-danger">Falta monto</span>`
      : '';
    const accountBadge = item.accountPromptReason
      ? `<span class="badge badge-warning">${item.accountPromptReason === 'ambiguous_card' || item.accountPromptReason === 'ambiguous_account' ? 'Confirmar cuenta' : 'Falta cuenta'}</span>`
      : '';

    const amountPromptMarkup = !item.amount ? `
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
            <label class="field-label">Tipo</label>
            <select data-draft-field="type" data-idx="${idx}">
              <option value="expense" ${item.type === 'expense' ? 'selected' : ''}>Gasto</option>
              <option value="income" ${item.type === 'income' ? 'selected' : ''}>Ingreso</option>
              <option value="transfer" ${item.type === 'transfer' ? 'selected' : ''}>Transferencia</option>
            </select>
          </div>
          <div class="field">
            <label class="field-label">Monto COP</label>
            <input type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" data-draft-field="amount" data-idx="${idx}" placeholder="0" value="${escapeHtml(item.amount ? formatInputDigitsCOP(String(item.amount)) : '')}" />
          </div>
        </div>
        <div class="field-row-2">
          ${item.type === 'transfer' ? `
            <div class="field">
              <label class="field-label">Desde</label>
              <select data-draft-field="accountId" data-idx="${idx}">${acctOptions}</select>
            </div>
            <div class="field">
              <label class="field-label">Hacia</label>
              <select data-draft-field="toAccountId" data-idx="${idx}">${toAcctOptions}</select>
            </div>
          ` : `
            <div class="field">
              <div class="field-header-row">
                <label class="field-label">Categoría</label>
                <button type="button" class="card-link qa-draft-new-cat-btn" data-draft-add-category="${idx}" aria-label="Nueva categoría">+ Nueva</button>
              </div>
              <select data-draft-field="categoryId" data-idx="${idx}">${catOptions}</select>
            </div>
            <div class="field">
              <label class="field-label">Cuenta / medio</label>
              <select data-draft-field="accountId" data-idx="${idx}">${acctOptions}</select>
            </div>
          `}
        </div>
        <div class="field-row-2">
          <div class="field">
            <label class="field-label">Fecha</label>
            <input type="date" data-draft-field="date" data-idx="${idx}" value="${escapeHtml(item.date)}" />
          </div>
          <div class="field">
            <label class="field-label">Nota</label>
            <input type="text" maxlength="200" data-draft-field="note" data-idx="${idx}" value="${escapeHtml(item.note)}" />
          </div>
        </div>
      </div>
    `;
  }

  function bindModeSwitch() {
    sheet.bodyEl.querySelector('#qa-mode-manual')?.addEventListener('click', () => {
      speechCtrl?.stop();
      activeMode = 'manual';
      render();
    });
    sheet.bodyEl.querySelector('#qa-mode-voice')?.addEventListener('click', () => {
      activeMode = 'voice';
      render();
    });
  }

  function bindManualEvents() {
    bindModeSwitch();

    const amtInput = sheet.bodyEl.querySelector('#qa-amount');
    const noteInput = sheet.bodyEl.querySelector('#qa-note');
    const dateInput = sheet.bodyEl.querySelector('#qa-date');
    const accountSelect = sheet.bodyEl.querySelector('#qa-account');
    const toAccountSelect = sheet.bodyEl.querySelector('#qa-to-account');
    const formError = sheet.bodyEl.querySelector('#qa-form-error');
    const amountError = sheet.bodyEl.querySelector('#qa-amount-error');
    const saveBtn = sheet.bodyEl.querySelector('#qa-save-btn');

    bindNumericInput(amtInput, {
      mode: 'cop',
      maxDigits: 12,
      onChange: (digits) => {
        amountValue = digits;
        if (amountError) amountError.hidden = true;
      },
    });

    sheet.bodyEl.querySelector('#qa-add-category')?.addEventListener('click', () => {
      openCategorySheet(txType, null, {
        stack: true,
        onSaved: (cat) => {
          if (cat?.id) selectedCategoryId = cat.id;
          render();
        },
      });
    });

    noteInput?.addEventListener('input', () => { noteValue = noteInput.value; });
    dateInput?.addEventListener('change', () => { txDate = dateInput.value; });
    accountSelect?.addEventListener('change', () => {
      selectedAccountId = accountSelect.value;
      render();
    });
    toAccountSelect?.addEventListener('change', () => {
      selectedToAccountId = toAccountSelect.value;
      render();
    });

    sheet.bodyEl.querySelectorAll('[data-type-pick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        txType = btn.getAttribute('data-type-pick');
        if (txType === 'transfer' && selectedToAccountId === selectedAccountId) {
          const vis = getState().accounts.filter((a) => !a.hidden);
          selectedToAccountId = vis.find((a) => a.id !== selectedAccountId)?.id || selectedAccountId;
        }
        render();
      });
    });

    sheet.bodyEl.querySelectorAll('[data-quick-amt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        amountValue = btn.getAttribute('data-quick-amt');
        if (amtInput) {
          amtInput.value = formatInputDigitsCOP(amountValue);
          amountError.hidden = true;
        }
      });
    });

    sheet.bodyEl.querySelectorAll('[data-cat-pick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedCategoryId = btn.getAttribute('data-cat-pick');
        sheet.bodyEl.querySelectorAll('[data-cat-pick]').forEach((el) => {
          el.classList.toggle('is-selected', el === btn);
        });
      });
    });

    const submitHandler = async (allowDuplicate = false) => {
      if (isSaving) return;
      isSaving = true;
      if (saveBtn) saveBtn.disabled = true;
      formError.hidden = true;
      amountError.hidden = true;

      const parsedAmt = parseCOPInput(amountValue || amtInput?.value || '');
      if (Number.isNaN(parsedAmt) || parsedAmt <= 0) {
        amountError.textContent = 'Ingresa un monto entero mayor a $0.';
        amountError.hidden = false;
        isSaving = false;
        if (saveBtn) saveBtn.disabled = false;
        amtInput?.focus();
        return;
      }

      const result = await saveTransaction(
        {
          type: txType,
          amount: parsedAmt,
          categoryId: txType === 'transfer' ? TRANSFER_CATEGORY_ID : selectedCategoryId,
          accountId: selectedAccountId,
          toAccountId: txType === 'transfer' ? selectedToAccountId : null,
          date: txDate || getTodayColombia(),
          note: noteValue,
        },
        {
          editingId: editingTx?.id || null,
          submissionToken: allowDuplicate ? createSubmissionToken() : submissionToken,
          allowDuplicate,
        }
      );

      if (result.status === 'saved') {
        sheet.close({ silent: true });
        showToast(isEditing ? 'Movimiento actualizado' : 'Movimiento guardado', { type: 'success' });
        return;
      }

      if (result.status === 'ignored_double_submit') {
        isSaving = false;
        return;
      }

      if (result.status === 'duplicate_warning') {
        isSaving = false;
        if (saveBtn) saveBtn.disabled = false;
        const proceed = await confirmDialog({
          title: '¿Movimiento repetido?',
          message: `Acabas de guardar un movimiento igual por ${formatCOP(parsedAmt)}. ¿Quieres guardarlo de nuevo?`,
          confirmLabel: 'Sí, guardar',
          cancelLabel: 'Cancelar',
        });
        if (proceed) submitHandler(true);
        return;
      }

      formError.textContent = result.errors?.[0] || 'Revisa los datos del movimiento.';
      formError.hidden = false;
      isSaving = false;
      if (saveBtn) saveBtn.disabled = false;
    };

    sheet.bodyEl.querySelector('#qa-manual-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      submitHandler(false);
    });
  }

  function runParse() {
    const currentState = getState();
    const res = parseUtterance(voiceText, {
      learnedRules: currentState.learnedRules,
      categories: currentState.categories,
      accounts: currentState.accounts,
    });
    parsedDrafts = res.items;
    if (res.warnings.length > 0) {
      voiceStatus = res.warnings[0];
    } else {
      voiceStatus = `Se detectaron ${parsedDrafts.length} movimiento(s). Revisa y confirma.`;
    }
    render();
  }

  function bindVoiceEvents() {
    bindModeSwitch();
    const textInput = sheet.bodyEl.querySelector('#voice-text-input');
    const micBtn = sheet.bodyEl.querySelector('#voice-mic-btn');
    const statusEl = sheet.bodyEl.querySelector('#voice-status');
    const parseBtn = sheet.bodyEl.querySelector('#voice-parse-btn');
    const saveBatchBtn = sheet.bodyEl.querySelector('#voice-confirm-save-btn');
    const saveErrorEl = sheet.bodyEl.querySelector('#voice-save-error');

    textInput?.addEventListener('input', () => {
      voiceText = textInput.value;
    });

    if (!speechCtrl) {
      speechCtrl = createSpeechController({
        onStart: () => {
          voiceStatus = 'Escuchando en español de Colombia...';
          voiceFallbackBanner = false;
          micBtn?.classList.add('is-listening');
          if (statusEl) statusEl.textContent = voiceStatus;
        },
        onInterim: (text) => {
          voiceText = text;
          if (textInput) textInput.value = text;
        },
        onFinal: (text) => {
          voiceText = text;
          if (textInput) textInput.value = text;
        },
        onError: (err) => {
          voiceStatus = err.message;
          if (err.shouldFallbackToKeyboard) voiceFallbackBanner = true;
          render();
        },
        onEnd: (finalText) => {
          micBtn?.classList.remove('is-listening');
          if (finalText) {
            voiceText = finalText;
            runParse();
          } else {
            if (statusEl) statusEl.textContent = voiceStatus;
          }
        },
      });
    }

    micBtn?.addEventListener('click', () => {
      if (speechCtrl.isActive()) {
        speechCtrl.stop();
        return;
      }
      const started = speechCtrl.start();
      if (!started) {
        voiceFallbackBanner = true;
        render();
      }
    });

    parseBtn?.addEventListener('click', () => {
      voiceText = textInput?.value || voiceText;
      runParse();
    });

    // Quick amount buttons for missing amount clarification
    sheet.bodyEl.querySelectorAll('[data-pick-draft-amount]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-idx'));
        const amt = Number(btn.getAttribute('data-pick-draft-amount'));
        const draft = parsedDrafts[idx];
        if (!draft || !amt) return;
        draft.amount = amt;
        draft.needsAmount = false;
        render();
      });
    });

    sheet.bodyEl.querySelectorAll('[data-focus-draft-amount]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-focus-draft-amount'));
        sheet.bodyEl.querySelector(`[data-draft-field="amount"][data-idx="${idx}"]`)?.focus();
      });
    });

    // 1-tap account/card clarification buttons
    sheet.bodyEl.querySelectorAll('[data-pick-draft-account]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-idx'));
        const target = btn.getAttribute('data-target') || 'accountId';
        const accId = btn.getAttribute('data-pick-draft-account');
        const draft = parsedDrafts[idx];
        if (!draft || !accId) return;
        draft[target] = accId;
        refreshDraftTransferPrompts(draft, getState().accounts);
        render();
      });
    });

    sheet.bodyEl.querySelectorAll('[data-create-unknown-account]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.getAttribute('data-create-unknown-account'));
        const draft = parsedDrafts[idx];
        if (!draft || !draft.unknownAccountName) return;
        const targetName = draft.unknownAccountName;
        const isCreditName = /\btarjeta\b|\bcr[eé]dito\b/i.test(targetName);
        const res = await createAccount({
          name: targetName,
          kind: isCreditName ? 'credit' : 'asset',
          color: isCreditName ? '#D97706' : '#0891B2',
          icon: isCreditName ? 'credit-card' : 'wallet',
          initialBalance: 0,
        });
        if (res.status === 'saved') {
          const allAccs = getState().accounts;
          for (const d of parsedDrafts) {
            if (d.unknownAccountReason === 'missing' && d.unknownAccountName?.toLowerCase() === targetName.toLowerCase()) {
              const target = d.accountPromptTarget || 'accountId';
              d[target] = res.account.id;
              refreshDraftTransferPrompts(d, allAccs);
            }
          }
          showToast(`Cuenta "${res.account.name}" creada`, { type: 'success' });
          render();
        } else {
          showToast(res.errors?.[0] || 'No se pudo crear la cuenta', { type: 'error' });
        }
      });
    });

    sheet.bodyEl.querySelectorAll('[data-show-hidden-account]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.getAttribute('data-show-hidden-account'));
        const draft = parsedDrafts[idx];
        if (!draft || !draft.unknownAccountId) return;
        const targetId = draft.unknownAccountId;
        const res = await toggleAccountHidden(targetId);
        if (res.status === 'saved') {
          const allAccs = getState().accounts;
          for (const d of parsedDrafts) {
            if (d.unknownAccountReason === 'hidden' && d.unknownAccountId === targetId) {
              const target = d.accountPromptTarget || 'accountId';
              d[target] = targetId;
              refreshDraftTransferPrompts(d, allAccs);
            }
          }
          showToast(`Cuenta "${res.account.name}" visible otra vez`, { type: 'success' });
          render();
        }
      });
    });

    sheet.bodyEl.querySelectorAll('[data-remove-draft]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-remove-draft'));
        parsedDrafts = parsedDrafts.filter((_, i) => i !== idx);
        render();
      });
    });

    sheet.bodyEl.querySelectorAll('[data-draft-add-category]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-draft-add-category'));
        const draft = parsedDrafts[idx];
        if (!draft || draft.type === 'transfer') return;
        openCategorySheet(draft.type, null, {
          stack: true,
          onSaved: (cat) => {
            if (cat?.id) draft.categoryId = cat.id;
            render();
          },
        });
      });
    });

    sheet.bodyEl.querySelectorAll('[data-draft-field]').forEach((field) => {
      const idx = Number(field.getAttribute('data-idx'));
      const key = field.getAttribute('data-draft-field');
      if (key === 'amount') {
        bindNumericInput(field, {
          mode: 'cop',
          maxDigits: 12,
          onChange: (digits) => {
            const draft = parsedDrafts[idx];
            if (!draft) return;
            draft.amount = digits ? Number(digits) : null;
            draft.needsAmount = !draft.amount;
            const promptEl = sheet.bodyEl.querySelector(`[data-amount-prompt="${idx}"]`);
            if (promptEl) promptEl.hidden = Boolean(draft.amount);
            const cardEl = sheet.bodyEl.querySelector(`[data-draft-idx="${idx}"]`);
            cardEl?.querySelectorAll('.preview-card-head .badge-danger').forEach((badge) => {
              if (badge.textContent.trim() === 'Falta monto') {
                badge.hidden = Boolean(draft.amount);
              }
            });
          },
        });
        return;
      }

      const eventName = field.tagName === 'SELECT' || field.type === 'date' ? 'change' : 'input';
      field.addEventListener(eventName, () => {
        const draft = parsedDrafts[idx];
        if (!draft) return;
        if (key === 'type') {
          draft.type = field.value;
          if (draft.type === 'transfer') {
            draft.categoryId = TRANSFER_CATEGORY_ID;
            if (draft.toAccountId === draft.accountId) draft.toAccountId = null;
          } else {
            const cats = getCategoriesForType(getState().categories, draft.type);
            draft.categoryId = cats[0]?.id || (draft.type === 'income' ? 'otros_ingresos' : 'otros_gastos');
            draft.toAccountId = null;
          }
          refreshDraftTransferPrompts(draft, getState().accounts);
          render();
        } else if (key === 'accountId' || key === 'toAccountId') {
          draft[key] = field.value || null;
          refreshDraftTransferPrompts(draft, getState().accounts);
          render();
        } else {
          draft[key] = field.value;
        }
      });
    });

    saveBatchBtn?.addEventListener('click', async () => {
      if (isSaving) return;
      if (saveErrorEl) saveErrorEl.hidden = true;

      const hasIncomplete = parsedDrafts.some(
        (d) => !d.amount || !d.accountId || (d.type === 'transfer' && (!d.toAccountId || d.toAccountId === d.accountId))
      );
      if (hasIncomplete) {
        if (saveErrorEl) {
          saveErrorEl.textContent = 'Responde las preguntas pendientes (monto, cuenta o tarjeta) antes de guardar.';
          saveErrorEl.hidden = false;
        }
        return;
      }

      isSaving = true;
      saveBatchBtn.disabled = true;

      const learnedCorrections = parsedDrafts
        .filter((d) => d.type !== 'transfer' && d.categoryId && d.categoryId !== d.originalCategoryId)
        .map((d) => ({
          text: `${d.note || ''} ${d.sourceClause || ''}`,
          categoryId: d.categoryId,
          type: d.type,
        }));

      const result = await saveTransactionsBatch(parsedDrafts, {
        submissionToken,
        learnedCorrections,
      });

      if (result.status === 'saved') {
        sheet.close({ silent: true });
        const count = result.transactions.length;
        const suffix = result.learnedCount > 0 ? ' · Categoría aprendida' : '';
        showToast(
          count === 1 ? `1 movimiento guardado${suffix}` : `${count} movimientos guardados${suffix}`,
          { type: 'success' }
        );
        return;
      }

      if (result.status === 'ignored_double_submit') {
        isSaving = false;
        return;
      }

      if (saveErrorEl) {
        saveErrorEl.textContent = result.errors?.[0] || 'Revisa los datos antes de guardar.';
        saveErrorEl.hidden = false;
      }
      isSaving = false;
      saveBatchBtn.disabled = false;
    });
  }

  render();
  return sheet;
}
