import { QUICK_AMOUNTS } from '../core/constants.js';
import { formatCOP, formatInputDigitsCOP } from '../core/currency.js';
import { escapeHtml, icon } from './icons.js';

export function renderManualModeMarkup({
  modeSwitchMarkup,
  isEditing,
  txType,
  accounts,
  selectableAccounts,
  filteredCategories,
  selectedAccountId,
  selectedToAccountId,
  selectedCategoryId,
  amountValue,
  txDate,
  noteValue,
}) {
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

  return `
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
}
