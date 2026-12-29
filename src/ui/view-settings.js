import {
  ACCOUNT_COLORS,
  ACCOUNT_ICONS,
  APP_VERSION,
  CATEGORY_COLORS,
  CATEGORY_ICONS,
} from '../core/constants.js';
import { formatDateTimeColombia, getTodayColombia } from '../core/colombia-time.js';
import { exportTransactionsToCSV, parseTransactionsFromCSV } from '../core/csv.js';
import { formatCOP, formatInputDigitsCOP, parseCOPInput } from '../core/currency.js';
import { validateBackupPayload } from '../core/validation.js';
import {
  checkAndRequestStoragePersistence,
  formatStorageStatus,
} from '../services/storage-persistence.js';
import {
  confirmBackupExported,
  createAccount,
  createCategory,
  deleteLearnedRule,
  getMaps,
  getState,
  performBackupExport,
  performBackupImport,
  performCSVImport,
  resetAllData,
  setStoragePersistence,
  toggleAccountHidden,
  toggleCategoryHidden,
  updateAccount,
  updateCategory,
  updateSettings,
} from '../services/state.js';
import {
  createPinCredentials,
  isPinSupported,
  isValidPinFormat,
  verifyPin,
} from '../services/pin-lock.js';
import { readFileAsText, saveOrShareTextFile } from './file-utils.js';
import { escapeHtml, icon } from './icons.js';
import { bindNumericInput } from './numeric-input.js';
import { confirmDialog, openSheet } from './sheet.js';
import { showToast } from './toast.js';

let categoryMgmtType = 'expense';

function openAccountSheet(existing = null) {
  const isEditing = Boolean(existing);
  let selectedKind = existing?.kind === 'credit' ? 'credit' : 'asset';
  let selectedColor = existing?.color || ACCOUNT_COLORS[0];
  let selectedIcon = existing?.icon || (selectedKind === 'credit' ? 'credit-card' : 'wallet');
  let nameDraft = existing?.name || '';
  const initialLedger = Math.round(Number(existing?.initialBalance) || 0);
  let balSign = initialLedger < 0 ? -1 : 1;
  let balDigits = String(Math.abs(initialLedger));
  let creditLimitDigits = existing?.creditLimit ? String(Math.round(existing.creditLimit)) : '';
  let cutoffDayDigits = existing?.cutoffDay ? String(existing.cutoffDay) : '';
  let dueDayDigits = existing?.paymentDueDay ? String(existing.paymentDueDay) : '';

  const sheet = openSheet({
    id: 'account-sheet',
    title: isEditing ? `Editar cuenta: ${existing.name}` : 'Nueva cuenta',
    subtitle: isEditing ? 'Renombra, cambia tipo, color, saldo u oculta la cuenta' : 'Crea una cuenta bancaria, billetera o tarjeta de crédito',
    content: '',
  });

  const renderForm = () => {
    const isCredit = selectedKind === 'credit';
    const balanceFieldHtml = isCredit
      ? `<input id="af-balance" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="0" value="${escapeHtml(formatInputDigitsCOP(balDigits))}" />`
      : `
        <div class="signed-input-wrap ${balSign < 0 ? 'is-negative' : ''}" id="af-balance-wrap">
          <button type="button" id="af-balance-sign" class="sign-toggle-btn ${balSign < 0 ? 'is-negative' : ''}" aria-pressed="${balSign < 0 ? 'true' : 'false'}" aria-label="Cambiar signo del saldo inicial">+/-</button>
          <span class="signed-input-prefix" id="af-balance-prefix">${balSign < 0 ? '-$' : '$'}</span>
          <input id="af-balance" class="signed-input-field" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="0" value="${escapeHtml(formatInputDigitsCOP(balDigits))}" />
        </div>
      `;

    sheet.bodyEl.innerHTML = `
      <form id="account-form" class="form-stack" novalidate>
        <div class="field">
          <span class="field-label">Tipo de cuenta</span>
          <div class="segmented cols-2">
            <button type="button" class="seg-btn ${!isCredit ? 'is-active' : ''}" data-acc-kind="asset">Cuenta / Efectivo</button>
            <button type="button" class="seg-btn ${isCredit ? 'is-active' : ''}" data-acc-kind="credit">Tarjeta de crédito</button>
          </div>
        </div>
        <div class="field">
          <label class="field-label" for="af-name">Nombre</label>
          <input id="af-name" type="text" maxlength="40" placeholder="${isCredit ? 'Ej: Tarjeta Visa, Tarjeta Rappi' : 'Ej: Daviplata, Lulo Bank, Ahorros'}" value="${escapeHtml(nameDraft)}" />
        </div>
        <div class="field">
          <label class="field-label" for="af-balance">${isCredit ? 'Deuda inicial (COP)' : 'Saldo inicial (COP)'}</label>
          ${balanceFieldHtml}
        </div>
        ${isCredit ? `
          <div class="field">
            <label class="field-label" for="af-credit-limit">Cupo total (COP, opcional)</label>
            <input id="af-credit-limit" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="Ej: 5.000.000" value="${escapeHtml(formatInputDigitsCOP(creditLimitDigits))}" />
          </div>
          <div class="field-row-2">
            <div class="field">
              <label class="field-label" for="af-cutoff-day">Día de corte (1-31)</label>
              <input id="af-cutoff-day" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="2" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="Ej: 15" value="${escapeHtml(cutoffDayDigits)}" />
            </div>
            <div class="field">
              <label class="field-label" for="af-due-day">Día de pago (1-31)</label>
              <input id="af-due-day" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="2" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="Ej: 5" value="${escapeHtml(dueDayDigits)}" />
            </div>
          </div>
        ` : ''}
        <div class="field">
          <span class="field-label">Color</span>
          <div class="swatch-row">
            ${ACCOUNT_COLORS.map((c) => `
              <button type="button" class="swatch-btn ${selectedColor === c ? 'is-selected' : ''}" style="background:${c}" data-acc-color="${c}" aria-label="Color ${c}"></button>
            `).join('')}
          </div>
        </div>
        <div class="field">
          <span class="field-label">Ícono</span>
          <div class="icon-picker-row">
            ${ACCOUNT_ICONS.map((ic) => `
              <button type="button" class="icon-pick-btn ${selectedIcon === ic.id ? 'is-selected' : ''}" data-acc-icon="${ic.id}">
                ${icon(ic.id, { size: 18 })}
                <span>${escapeHtml(ic.label)}</span>
              </button>
            `).join('')}
          </div>
        </div>
        <p class="field-error" id="af-error" hidden></p>
        <button type="submit" class="btn btn-primary btn-block mt-2" id="af-save-btn">
          ${isEditing ? 'Guardar cambios' : 'Crear cuenta'}
        </button>
        ${isEditing ? `
          <button type="button" class="btn ${existing.hidden ? 'btn-soft' : 'btn-secondary'} btn-block" id="af-toggle-hidden">
            ${icon(existing.hidden ? 'eye' : 'eye-off', { size: 17 })}
            <span>${existing.hidden ? 'Mostrar cuenta' : 'Ocultar cuenta'}</span>
          </button>
        ` : ''}
      </form>
    `;

    sheet.bodyEl.querySelector('#af-name')?.addEventListener('input', (e) => { nameDraft = e.target.value; });
    const balInput = sheet.bodyEl.querySelector('#af-balance');
    bindNumericInput(balInput, {
      mode: 'cop',
      maxDigits: 12,
      onChange: (digits) => { balDigits = digits; },
    });
    const limInput = sheet.bodyEl.querySelector('#af-credit-limit');
    if (limInput) {
      bindNumericInput(limInput, {
        mode: 'cop',
        maxDigits: 12,
        onChange: (digits) => { creditLimitDigits = digits; },
      });
    }
    const cutoffInput = sheet.bodyEl.querySelector('#af-cutoff-day');
    if (cutoffInput) {
      bindNumericInput(cutoffInput, {
        mode: 'int',
        maxDigits: 2,
        onChange: (digits) => { cutoffDayDigits = digits; },
      });
    }
    const dueInput = sheet.bodyEl.querySelector('#af-due-day');
    if (dueInput) {
      bindNumericInput(dueInput, {
        mode: 'int',
        maxDigits: 2,
        onChange: (digits) => { dueDayDigits = digits; },
      });
    }

    const signBtn = sheet.bodyEl.querySelector('#af-balance-sign');
    const balWrap = sheet.bodyEl.querySelector('#af-balance-wrap');
    const balPrefix = sheet.bodyEl.querySelector('#af-balance-prefix');
    signBtn?.addEventListener('click', () => {
      balSign = balSign < 0 ? 1 : -1;
      const isNeg = balSign < 0;
      balWrap?.classList.toggle('is-negative', isNeg);
      signBtn.classList.toggle('is-negative', isNeg);
      signBtn.setAttribute('aria-pressed', isNeg ? 'true' : 'false');
      if (balPrefix) balPrefix.textContent = isNeg ? '-$' : '$';
    });

    sheet.bodyEl.querySelectorAll('[data-acc-kind]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextKind = btn.getAttribute('data-acc-kind');
        if (nextKind === selectedKind) return;
        selectedKind = nextKind;
        if (selectedKind === 'credit' && selectedIcon === 'wallet') selectedIcon = 'credit-card';
        if (selectedKind === 'asset' && selectedIcon === 'credit-card') selectedIcon = 'wallet';
        renderForm();
      });
    });

    sheet.bodyEl.querySelectorAll('[data-acc-color]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedColor = btn.getAttribute('data-acc-color');
        sheet.bodyEl.querySelectorAll('[data-acc-color]').forEach((el) => {
          el.classList.toggle('is-selected', el === btn);
        });
      });
    });

    sheet.bodyEl.querySelectorAll('[data-acc-icon]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedIcon = btn.getAttribute('data-acc-icon');
        sheet.bodyEl.querySelectorAll('[data-acc-icon]').forEach((el) => {
          el.classList.toggle('is-selected', el === btn);
        });
      });
    });

    sheet.bodyEl.querySelector('#af-toggle-hidden')?.addEventListener('click', async () => {
      const errEl = sheet.bodyEl.querySelector('#af-error');
      const res = await toggleAccountHidden(existing.id);
      if (res.status === 'saved') {
        sheet.close({ silent: true });
        showToast(res.account.hidden ? 'Cuenta ocultada' : 'Cuenta visible otra vez', { type: 'success' });
      } else {
        errEl.textContent = res.errors?.[0] || 'No se pudo cambiar la visibilidad.';
        errEl.hidden = false;
      }
    });

    sheet.bodyEl.querySelector('#account-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = sheet.bodyEl.querySelector('#af-error');
      const nameVal = sheet.bodyEl.querySelector('#af-name').value.trim();
      const balRaw = sheet.bodyEl.querySelector('#af-balance').value.trim();
      const parsedMag = balRaw === '' ? 0 : parseCOPInput(balRaw);
      if (Number.isNaN(parsedMag)) {
        errEl.textContent = selectedKind === 'credit'
          ? 'Ingresa una deuda inicial entera válida (ej: 250.000).'
          : 'Ingresa un saldo inicial entero válido (ej: 250.000).';
        errEl.hidden = false;
        return;
      }

      let creditLimit = null;
      let cutoffDay = null;
      let paymentDueDay = null;
      if (selectedKind === 'credit') {
        if (creditLimitDigits) {
          const parsedLim = parseCOPInput(creditLimitDigits);
          if (Number.isNaN(parsedLim) || parsedLim <= 0) {
            errEl.textContent = 'Ingresa un cupo entero válido mayor a $0.';
            errEl.hidden = false;
            return;
          }
          creditLimit = parsedLim;
        }
        if (cutoffDayDigits) {
          const cd = Number(cutoffDayDigits);
          if (!Number.isInteger(cd) || cd < 1 || cd > 31) {
            errEl.textContent = 'El día de corte debe estar entre 1 y 31.';
            errEl.hidden = false;
            return;
          }
          cutoffDay = cd;
        }
        if (dueDayDigits) {
          const dd = Number(dueDayDigits);
          if (!Number.isInteger(dd) || dd < 1 || dd > 31) {
            errEl.textContent = 'El día de pago debe estar entre 1 y 31.';
            errEl.hidden = false;
            return;
          }
          paymentDueDay = dd;
        }
      }

      const ledgerInitial = selectedKind === 'credit'
        ? -Math.abs(parsedMag)
        : (balSign < 0 && parsedMag > 0 ? -parsedMag : parsedMag);

      const payload = {
        name: nameVal,
        kind: selectedKind,
        color: selectedColor,
        icon: selectedIcon,
        initialBalance: ledgerInitial,
        creditLimit,
        cutoffDay,
        paymentDueDay,
      };
      const res = isEditing
        ? await updateAccount(existing.id, payload)
        : await createAccount(payload);

      if (res.status === 'saved') {
        sheet.close({ silent: true });
        showToast(isEditing ? 'Cuenta actualizada' : 'Cuenta creada', { type: 'success' });
      } else {
        errEl.textContent = res.errors?.[0] || 'Revisa los datos de la cuenta.';
        errEl.hidden = false;
      }
    });
  };

  renderForm();
}


function openPinSetupSheet(state) {
  const hasPin = Boolean(state.settings.pinEnabled && state.settings.pinHash && state.settings.pinSalt);
  const supported = isPinSupported();
  const sheet = openSheet({
    id: 'pin-sheet',
    title: hasPin ? 'Gestionar PIN local' : 'Activar PIN local',
    subtitle: 'Bloqueo visual solo en este dispositivo (sin servidor)',
    content: !supported ? `
      <div class="card">
        <p class="item-card-sub">Este navegador no soporta cifrado local (Web Crypto API) para guardar el PIN de forma segura.</p>
      </div>
    ` : `
      <form id="pin-setup-form" class="form-stack" novalidate>
        ${hasPin ? `
          <div class="field">
            <label class="field-label" for="pin-current">PIN actual</label>
            <input id="pin-current" class="pin-input" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="••••" />
          </div>
        ` : ''}
        <div class="field">
          <label class="field-label" for="pin-new">${hasPin ? 'Nuevo PIN (4 a 6 dígitos)' : 'PIN (4 a 6 dígitos)'}</label>
          <input id="pin-new" class="pin-input" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="••••" />
        </div>
        <div class="field">
          <label class="field-label" for="pin-confirm">Confirmar PIN</label>
          <input id="pin-confirm" class="pin-input" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="••••" />
        </div>
        <p class="field-error" id="pin-setup-error" hidden></p>
        <button type="submit" class="btn btn-primary btn-block mt-2" id="pin-save-btn">
          ${hasPin ? 'Cambiar PIN' : 'Activar PIN'}
        </button>
        ${hasPin ? `
          <button type="button" class="btn btn-danger-soft btn-block" id="pin-disable-btn">
            Desactivar PIN
          </button>
        ` : ''}
      </form>
    `,
  });

  if (!supported) return;

  const curEl = sheet.bodyEl.querySelector('#pin-current');
  const newEl = sheet.bodyEl.querySelector('#pin-new');
  const confEl = sheet.bodyEl.querySelector('#pin-confirm');
  const errEl = sheet.bodyEl.querySelector('#pin-setup-error');

  if (curEl) bindNumericInput(curEl, { mode: 'int', maxDigits: 6 });
  bindNumericInput(newEl, { mode: 'int', maxDigits: 6 });
  bindNumericInput(confEl, { mode: 'int', maxDigits: 6 });

  sheet.bodyEl.querySelector('#pin-setup-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    errEl.hidden = true;
    if (hasPin) {
      const okCur = await verifyPin(curEl.value, state.settings.pinSalt, state.settings.pinHash);
      if (!okCur) {
        errEl.textContent = 'El PIN actual no coincide.';
        errEl.hidden = false;
        return;
      }
    }
    const nextPin = newEl.value.trim();
    if (!isValidPinFormat(nextPin)) {
      errEl.textContent = 'El PIN debe tener entre 4 y 6 dígitos.';
      errEl.hidden = false;
      return;
    }
    if (nextPin !== confEl.value.trim()) {
      errEl.textContent = 'Los PIN no coinciden.';
      errEl.hidden = false;
      return;
    }
    try {
      const creds = await createPinCredentials(nextPin);
      await updateSettings({ pinEnabled: true, pinHash: creds.pinHash, pinSalt: creds.pinSalt });
      sheet.close({ silent: true });
      showToast(hasPin ? 'PIN actualizado' : 'PIN local activado', { type: 'success' });
    } catch (err) {
      errEl.textContent = err?.message || 'No se pudo guardar el PIN.';
      errEl.hidden = false;
    }
  });

  sheet.bodyEl.querySelector('#pin-disable-btn')?.addEventListener('click', async () => {
    errEl.hidden = true;
    const okCur = await verifyPin(curEl.value, state.settings.pinSalt, state.settings.pinHash);
    if (!okCur) {
      errEl.textContent = 'Ingresa tu PIN actual para poder desactivarlo.';
      errEl.hidden = false;
      return;
    }
    await updateSettings({ pinEnabled: false, pinHash: null, pinSalt: null });
    sheet.close({ silent: true });
    showToast('PIN local desactivado');
  });
}

export function openCategorySheet(type, existing = null, { stack = false, onSaved = null } = {}) {
  const isEditing = Boolean(existing);
  const catType = existing?.type || type || 'expense';
  let selectedColor = existing?.color || CATEGORY_COLORS[0];
  let selectedIcon = existing?.icon || (catType === 'income' ? 'coins' : 'tag');

  const sheet = openSheet({
    id: 'category-sheet',
    title: isEditing ? `Editar categoría: ${existing.name}` : 'Nueva categoría',
    subtitle: catType === 'income' ? 'Categoría de ingreso' : 'Categoría de gasto',
    content: '',
    stack,
  });

  sheet.bodyEl.innerHTML = `
    <form id="category-form" class="form-stack">
      <div class="field">
        <label class="field-label" for="cf-name">Nombre</label>
        <input id="cf-name" type="text" maxlength="32" placeholder="Ej: Mascotas, Suscripciones" value="${escapeHtml(existing?.name || '')}" />
      </div>
      <div class="field">
        <span class="field-label">Color</span>
        <div class="swatch-row">
          ${CATEGORY_COLORS.map((c) => `
            <button type="button" class="swatch-btn ${selectedColor === c ? 'is-selected' : ''}" style="background:${c}" data-cat-color="${c}" aria-label="Color ${c}"></button>
          `).join('')}
        </div>
      </div>
      <div class="field">
        <span class="field-label">Ícono</span>
        <div class="icon-picker-row">
          ${CATEGORY_ICONS.map((ic) => `
            <button type="button" class="icon-pick-btn ${selectedIcon === ic.id ? 'is-selected' : ''}" data-cat-icon="${ic.id}">
              ${icon(ic.id, { size: 17 })}
              <span>${escapeHtml(ic.label)}</span>
            </button>
          `).join('')}
        </div>
      </div>
      <p class="field-error" id="cf-error" hidden></p>
      <button type="submit" class="btn btn-primary btn-block mt-2" id="cf-save-btn">
        ${isEditing ? 'Guardar cambios' : 'Crear categoría'}
      </button>
      ${isEditing ? `
        <button type="button" class="btn ${existing.hidden ? 'btn-soft' : 'btn-secondary'} btn-block" id="cf-toggle-hidden">
          ${icon(existing.hidden ? 'eye' : 'eye-off', { size: 17 })}
          <span>${existing.hidden ? 'Mostrar categoría' : 'Ocultar categoría'}</span>
        </button>
      ` : ''}
    </form>
  `;

  sheet.bodyEl.querySelectorAll('[data-cat-color]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedColor = btn.getAttribute('data-cat-color');
      sheet.bodyEl.querySelectorAll('[data-cat-color]').forEach((el) => {
        el.classList.toggle('is-selected', el === btn);
      });
    });
  });

  sheet.bodyEl.querySelectorAll('[data-cat-icon]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedIcon = btn.getAttribute('data-cat-icon');
      sheet.bodyEl.querySelectorAll('[data-cat-icon]').forEach((el) => {
        el.classList.toggle('is-selected', el === btn);
      });
    });
  });

  sheet.bodyEl.querySelector('#cf-toggle-hidden')?.addEventListener('click', async () => {
    const errEl = sheet.bodyEl.querySelector('#cf-error');
    const res = await toggleCategoryHidden(existing.id);
    if (res.status === 'saved') {
      sheet.close({ silent: true });
      showToast(res.category.hidden ? 'Categoría ocultada' : 'Categoría visible otra vez', { type: 'success' });
    } else {
      errEl.textContent = res.errors?.[0] || 'No se pudo cambiar la visibilidad.';
      errEl.hidden = false;
    }
  });

  sheet.bodyEl.querySelector('#category-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = sheet.bodyEl.querySelector('#cf-error');
    const nameVal = sheet.bodyEl.querySelector('#cf-name').value.trim();
    const res = isEditing
      ? await updateCategory(existing.id, { name: nameVal, color: selectedColor, icon: selectedIcon })
      : await createCategory({ name: nameVal, type: catType, color: selectedColor, icon: selectedIcon });

    if (res.status === 'saved') {
      sheet.close({ silent: true });
      showToast(isEditing ? 'Categoría actualizada' : 'Categoría creada', { type: 'success' });
      onSaved?.(res.category);
    } else {
      errEl.textContent = res.errors?.[0] || 'Revisa los datos de la categoría.';
      errEl.hidden = false;
    }
  });
}

function openBackupImportSheet(payload, summary) {
  const sheet = openSheet({
    title: 'Importar respaldo JSON',
    subtitle: summary.exportedAt ? `Generado: ${formatDateTimeColombia(summary.exportedAt)}` : 'Respaldo válido detectado',
    content: `
      <div class="card mb-3">
        <p class="fw-700 mb-2">Contenido del archivo:</p>
        <ul style="margin:0;padding-left:18px;font-size:14px;color:var(--text-secondary);display:flex;flex-direction:column;gap:4px;">
          <li>${summary.transactionsCount} movimiento(s)</li>
          <li>${summary.budgetsCount} presupuesto(s)</li>
          <li>${summary.goalsCount} meta(s) de ahorro</li>
          <li>${summary.recurringCount} pago(s) fijo(s)</li>
          <li>${summary.learnedRulesCount} regla(s) aprendida(s)</li>
        </ul>
      </div>
      <div class="form-stack">
        <button type="button" class="btn btn-primary btn-block" id="imp-merge">Combinar con mis datos actuales</button>
        <button type="button" class="btn btn-danger-soft btn-block" id="imp-replace">Reemplazar todos mis datos</button>
      </div>
    `,
  });

  sheet.bodyEl.querySelector('#imp-merge')?.addEventListener('click', async () => {
    await performBackupImport(payload, 'merge');
    sheet.close({ silent: true });
    showToast('Respaldo combinado correctamente', { type: 'success' });
  });

  sheet.bodyEl.querySelector('#imp-replace')?.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: '¿Reemplazar todos los datos?',
      message: 'Se sustituirán todos los registros actuales del dispositivo por el contenido del respaldo.',
      confirmLabel: 'Sí, reemplazar',
      danger: true,
    });
    if (!ok) return;
    await performBackupImport(payload, 'replace');
    sheet.close({ silent: true });
    showToast('Respaldo restaurado correctamente', { type: 'success' });
  });
}

export function renderSettings(container, state) {
  const masked = Boolean(state.settings.privacyMode);
  const { categoriesMap } = getMaps();
  const visibleAccounts = state.accounts.filter((a) => !a.hidden);
  const swReady = typeof navigator !== 'undefined' && 'serviceWorker' in navigator && Boolean(navigator.serviceWorker.controller);
  const online = typeof navigator !== 'undefined' ? navigator.onLine : true;
  const persistUi = formatStorageStatus(state.storagePersistence);

  const accountRows = state.accounts.map((acc) => {
    const isCredit = acc.kind === 'credit';
    const rawInit = Math.round(Number(acc.initialBalance) || 0);
    const metaParts = [];
    if (isCredit) {
      metaParts.push(`Deuda inicial: ${formatCOP(Math.max(0, -rawInit), { masked })}`);
      if (acc.creditLimit) metaParts.push(`Cupo: ${formatCOP(acc.creditLimit, { masked })}`);
      if (acc.cutoffDay) metaParts.push(`Corte día ${acc.cutoffDay}`);
      if (acc.paymentDueDay) metaParts.push(`Pago día ${acc.paymentDueDay}`);
    } else {
      metaParts.push(`Saldo inicial: ${formatCOP(rawInit, { masked })}`);
    }
    const subLabel = metaParts.join(' · ');
    return `
      <button type="button" class="settings-row settings-row-btn ${acc.hidden ? 'is-hidden-item' : ''}" data-edit-acc="${escapeHtml(acc.id)}">
        <span class="tx-icon" style="width:34px;height:34px;border-radius:11px;background:${escapeHtml(acc.color)}1C;color:${escapeHtml(acc.color)}">
          ${icon(acc.icon || (isCredit ? 'credit-card' : 'wallet'), { size: 17 })}
        </span>
        <div class="settings-row-info">
          <div class="settings-row-title">${escapeHtml(acc.name)} ${isCredit ? '<span class="badge badge-warning">Tarjeta</span>' : ''} ${acc.hidden ? '<span class="badge badge-muted">Oculta</span>' : ''}</div>
          <div class="settings-row-sub amount">${escapeHtml(subLabel)}</div>
        </div>
        ${icon('chevron-right', { size: 17 })}
      </button>
    `;
  }).join('');

  const filteredCats = state.categories.filter((c) => c.type === categoryMgmtType);
  const categoryRows = filteredCats.map((cat) => `
    <button type="button" class="settings-row settings-row-btn ${cat.hidden ? 'is-hidden-item' : ''}" data-edit-cat="${escapeHtml(cat.id)}">
      <span class="tx-icon" style="width:34px;height:34px;border-radius:11px;background:${escapeHtml(cat.color)}1C;color:${escapeHtml(cat.color)}">
        ${icon(cat.icon || 'tag', { size: 17 })}
      </span>
      <div class="settings-row-info">
        <div class="settings-row-title">${escapeHtml(cat.name)} ${cat.hidden ? '<span class="badge badge-muted">Oculta</span>' : ''}</div>
        <div class="settings-row-sub">${cat.type === 'income' ? 'Ingreso' : 'Gasto'}</div>
      </div>
      ${icon('chevron-right', { size: 17 })}
    </button>
  `).join('');

  const learnedRows = state.learnedRules.length > 0
    ? state.learnedRules.map((rule) => `
      <div class="settings-row">
        <div class="settings-row-info">
          <div class="settings-row-title">"${escapeHtml(rule.keyword)}"</div>
          <div class="settings-row-sub">→ ${escapeHtml(categoriesMap[rule.categoryId]?.name || rule.categoryId)} · ${rule.type === 'income' ? 'Ingreso' : 'Gasto'} (${rule.hits || 1}x)</div>
        </div>
        <button type="button" class="icon-btn" data-del-rule="${escapeHtml(rule.id)}" aria-label="Eliminar regla">
          ${icon('trash', { size: 16 })}
        </button>
      </div>
    `).join('')
    : `<div class="settings-row"><p class="settings-row-sub">Aún no hay reglas aprendidas. Cuando corrijas una categoría al dictar o escribir una frase, la app la recordará aquí.</p></div>`;

  container.innerHTML = `
    <div>
      <p class="section-label">Apariencia y uso</p>
      <div class="card form-stack">
        <div class="field">
          <span class="field-label">Tema visual</span>
          <div class="segmented cols-3">
            <button type="button" class="seg-btn ${state.settings.theme === 'system' ? 'is-active' : ''}" data-set-theme="system">Sistema</button>
            <button type="button" class="seg-btn ${state.settings.theme === 'light' ? 'is-active' : ''}" data-set-theme="light">Claro</button>
            <button type="button" class="seg-btn ${state.settings.theme === 'dark' ? 'is-active' : ''}" data-set-theme="dark">Oscuro</button>
          </div>
        </div>

        <div class="settings-row" style="padding:4px 0;min-height:44px;">
          <div class="settings-row-info">
            <div class="settings-row-title" style="font-size:15px;">Ocultar montos</div>
            <div class="settings-row-sub">También disponible con el ojo en la barra superior</div>
          </div>
          <label class="switch">
            <input type="checkbox" id="set-privacy" ${masked ? 'checked' : ''} />
            <span class="switch-slider"></span>
          </label>
        </div>

        <div class="settings-row" style="padding:4px 0;min-height:44px;border-top:1px solid var(--border);">
          <div class="settings-row-info">
            <div class="settings-row-title" style="font-size:15px;">Ocultar montos al salir</div>
            <div class="settings-row-sub">Activa privacidad al cambiar de app o bloquear</div>
          </div>
          <label class="switch">
            <input type="checkbox" id="set-auto-privacy" ${state.settings.autoPrivacyOnHide ? 'checked' : ''} />
            <span class="switch-slider"></span>
          </label>
        </div>

        <button type="button" class="settings-row settings-row-btn" id="btn-manage-pin" style="padding:8px 0;min-height:44px;border-top:1px solid var(--border);">
          <div class="settings-row-info">
            <div class="settings-row-title" style="font-size:15px;">Bloqueo con PIN local</div>
            <div class="settings-row-sub">Protección visual en este dispositivo · Sin servidor</div>
          </div>
          <span class="badge ${state.settings.pinEnabled && state.settings.pinHash ? 'badge-ok' : 'badge-muted'}">${state.settings.pinEnabled && state.settings.pinHash ? 'Activo' : 'Desactivado'}</span>
          ${icon('chevron-right', { size: 17 })}
        </button>

        <div class="field">
          <label class="field-label" for="set-default-acc">Cuenta predeterminada</label>
          <select id="set-default-acc">
            ${visibleAccounts.map((a) => `<option value="${escapeHtml(a.id)}" ${state.settings.defaultAccountId === a.id ? 'selected' : ''}>${escapeHtml(a.name)}</option>`).join('')}
          </select>
        </div>
      </div>
    </div>

    <div>
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
        <p class="section-label" style="margin:0;">Cuentas (${state.accounts.length})</p>
        <button type="button" class="btn btn-soft btn-sm" id="btn-add-account">${icon('plus', { size: 15 })}<span>Nueva</span></button>
      </div>
      <div class="settings-group" id="settings-accounts-list">${accountRows}</div>
    </div>

    <div>
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
        <p class="section-label" style="margin:0;">Categorías (${filteredCats.length})</p>
        <button type="button" class="btn btn-soft btn-sm" id="btn-add-category">${icon('plus', { size: 15 })}<span>Nueva</span></button>
      </div>
      <div class="segmented cols-2 mb-2">
        <button type="button" class="seg-btn ${categoryMgmtType === 'expense' ? 'is-active' : ''}" data-cat-mgmt-type="expense">Gastos</button>
        <button type="button" class="seg-btn ${categoryMgmtType === 'income' ? 'is-active' : ''}" data-cat-mgmt-type="income">Ingresos</button>
      </div>
      <div class="settings-group" id="settings-categories-list">${categoryRows}</div>
    </div>

    <div>
      <p class="section-label">Copias de seguridad y exportación</p>
      <div class="card form-stack">
        <div class="settings-row" style="padding:0;min-height:auto;">
          <div class="settings-row-info">
            <div class="settings-row-title" style="font-size:15px;">Último respaldo</div>
            <div class="settings-row-sub" id="set-last-backup">${escapeHtml(formatDateTimeColombia(state.settings.lastBackupAt))}</div>
          </div>
          <span class="badge ${state.settings.lastBackupAt ? 'badge-ok' : 'badge-warning'}">${state.settings.lastBackupAt ? 'Al día' : 'Pendiente'}</span>
        </div>

        <div class="field">
          <label class="field-label" for="set-reminder-days">Recordatorio de respaldo</label>
          <select id="set-reminder-days">
            <option value="7" ${Number(state.settings.backupReminderDays) === 7 ? 'selected' : ''}>Cada 7 días</option>
            <option value="14" ${Number(state.settings.backupReminderDays) === 14 ? 'selected' : ''}>Cada 14 días</option>
            <option value="30" ${Number(state.settings.backupReminderDays) === 30 ? 'selected' : ''}>Cada 30 días</option>
            <option value="0" ${Number(state.settings.backupReminderDays) === 0 ? 'selected' : ''}>Desactivado</option>
          </select>
        </div>

        <div class="field-row-2">
          <button type="button" class="btn btn-primary btn-sm" id="btn-export-json">
            ${icon('download', { size: 16 })}
            <span>Respaldo JSON</span>
          </button>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-import-json">
            ${icon('upload', { size: 16 })}
            <span>Importar JSON</span>
          </button>
        </div>
        <div class="field-row-2">
          <button type="button" class="btn btn-soft btn-sm" id="btn-export-csv">
            ${icon('download', { size: 16 })}
            <span>Exportar CSV</span>
          </button>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-import-csv">
            ${icon('upload', { size: 16 })}
            <span>Importar CSV</span>
          </button>
        </div>

        <input type="file" id="file-import-json" accept="application/json,.json" hidden />
        <input type="file" id="file-import-csv" accept="text/csv,.csv" hidden />
      </div>
    </div>

    <div>
      <p class="section-label">Categorías aprendidas (${state.learnedRules.length})</p>
      <div class="settings-group">${learnedRows}</div>
    </div>

    <div>
      <p class="section-label">Privacidad y modo sin internet</p>
      <div class="settings-group">
        <div class="settings-row">
          <div class="settings-row-info">
            <div class="settings-row-title">Almacenamiento local (IndexedDB)</div>
            <div class="settings-row-sub">${state.transactions.length} movimiento(s) · Ningún dato sale de tu iPhone</div>
          </div>
          <span class="badge badge-ok">Solo local</span>
        </div>
        <div class="settings-row" id="settings-storage-persistence" style="flex-wrap:wrap;">
          <div class="settings-row-info">
            <div class="settings-row-title">Persistencia del navegador</div>
            <div class="settings-row-sub">${escapeHtml(persistUi.detailText)}</div>
          </div>
          <span class="badge ${persistUi.badgeClass}" id="storage-persist-badge">${escapeHtml(persistUi.badgeText)}</span>
          ${state.storagePersistence.status === 'not_persisted' ? `
            <button type="button" class="btn btn-soft btn-sm btn-block" id="btn-request-persist">Solicitar protección</button>
          ` : ''}
        </div>
        <div class="settings-row">
          <div class="settings-row-info">
            <div class="settings-row-title">Modo sin internet (PWA)</div>
            <div class="settings-row-sub">v${escapeHtml(APP_VERSION)} · ${swReady ? 'Activa y lista sin conexión' : 'Registrando caché local'} · ${online ? 'En línea' : 'Sin conexión'}</div>
          </div>
          <span class="badge ${swReady ? 'badge-ok' : 'badge-muted'}">${swReady ? 'Lista' : 'Iniciando'}</span>
        </div>
        <div class="settings-row">
          <button type="button" class="btn btn-secondary btn-sm btn-block" id="btn-check-update">
            ${icon('repeat', { size: 16 })}
            <span>Buscar actualización</span>
          </button>
        </div>
        <div class="settings-row">
          <button type="button" class="btn btn-danger-soft btn-block" id="btn-reset-all">
            ${icon('trash', { size: 17 })}
            <span>Borrar todos mis datos</span>
          </button>
        </div>
      </div>
    </div>
  `;

  // Bindings
  container.querySelectorAll('[data-set-theme]').forEach((btn) => {
    btn.addEventListener('click', () => {
      updateSettings({ theme: btn.getAttribute('data-set-theme') });
    });
  });

  container.querySelector('#set-privacy')?.addEventListener('change', (e) => {
    updateSettings({ privacyMode: e.target.checked });
  });

  container.querySelector('#set-auto-privacy')?.addEventListener('change', (e) => {
    updateSettings({ autoPrivacyOnHide: e.target.checked });
  });

  container.querySelector('#btn-manage-pin')?.addEventListener('click', () => {
    openPinSetupSheet(getState());
  });

  container.querySelector('#set-default-acc')?.addEventListener('change', (e) => {
    updateSettings({ defaultAccountId: e.target.value, lastUsedAccountId: e.target.value });
    showToast('Cuenta predeterminada actualizada');
  });

  container.querySelector('#set-reminder-days')?.addEventListener('change', (e) => {
    updateSettings({ backupReminderDays: Number(e.target.value) });
    showToast('Recordatorio actualizado');
  });

  // Accounts management
  container.querySelector('#btn-add-account')?.addEventListener('click', () => openAccountSheet(null));
  container.querySelectorAll('[data-edit-acc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const acc = state.accounts.find((a) => a.id === btn.getAttribute('data-edit-acc'));
      if (acc) openAccountSheet(acc);
    });
  });

  // Categories management
  container.querySelectorAll('[data-cat-mgmt-type]').forEach((btn) => {
    btn.addEventListener('click', () => {
      categoryMgmtType = btn.getAttribute('data-cat-mgmt-type');
      renderSettings(container, getState());
    });
  });
  container.querySelector('#btn-add-category')?.addEventListener('click', () => openCategorySheet(categoryMgmtType, null));
  container.querySelectorAll('[data-edit-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cat = state.categories.find((c) => c.id === btn.getAttribute('data-edit-cat'));
      if (cat) openCategorySheet(cat.type, cat);
    });
  });

  // Persistence re-request
  container.querySelector('#btn-request-persist')?.addEventListener('click', async () => {
    const info = await checkAndRequestStoragePersistence();
    setStoragePersistence(info);
    showToast(
      info.persisted ? 'Almacenamiento protegido activado' : 'El navegador mantuvo modo estándar',
      { type: info.persisted ? 'success' : 'info' }
    );
  });

  // Manual SW update check
  container.querySelector('#btn-check-update')?.addEventListener('click', async () => {
    if (!('serviceWorker' in navigator)) {
      showToast('Este navegador no usa Service Worker');
      return;
    }
    try {
      const reg = await navigator.serviceWorker.getRegistration('./');
      if (!reg) {
        showToast('Caché sin conexión aún registrándose');
        return;
      }
      await reg.update();
      if (reg.waiting) {
        const banner = document.getElementById('sw-update-banner');
        if (banner) banner.hidden = false;
        showToast('Hay una actualización lista arriba: toca "Actualizar"', { type: 'success' });
      } else if (reg.installing) {
        showToast('Descargando nueva versión... aparecerá el aviso "Actualizar" arriba.');
      } else {
        showToast('Ya tienes la versión más reciente');
      }
    } catch {
      showToast('Sin conexión para comprobar actualizaciones', { type: 'error' });
    }
  });

  // JSON Export
  container.querySelector('#btn-export-json')?.addEventListener('click', async () => {
    const payload = await performBackupExport({ commitTimestamp: false });
    const today = getTodayColombia();
    const res = await saveOrShareTextFile(
      `mis-finanzas-respaldo-${today}.json`,
      JSON.stringify(payload, null, 2),
      'application/json;charset=utf-8',
      { title: `Respaldo Mis Finanzas (${today})` }
    );
    if (res.cancelled) {
      showToast('Exportación cancelada');
      return;
    }
    await confirmBackupExported(payload.exportedAt);
    showToast(res.shared ? 'Respaldo compartido correctamente' : 'Respaldo JSON exportado', { type: 'success' });
  });

  // JSON Import
  const jsonFileInput = container.querySelector('#file-import-json');
  container.querySelector('#btn-import-json')?.addEventListener('click', () => jsonFileInput?.click());
  jsonFileInput?.addEventListener('change', async () => {
    const file = jsonFileInput.files?.[0];
    if (!file) return;
    try {
      const text = await readFileAsText(file);
      const parsed = JSON.parse(text);
      const check = validateBackupPayload(parsed);
      if (!check.valid) {
        showToast(check.errors[0] || 'Archivo de respaldo inválido', { type: 'error', duration: 5000 });
        return;
      }
      openBackupImportSheet(parsed, check.summary);
    } catch {
      showToast('No se pudo leer el archivo JSON', { type: 'error' });
    } finally {
      jsonFileInput.value = '';
    }
  });

  // CSV Export
  container.querySelector('#btn-export-csv')?.addEventListener('click', async () => {
    const { accountsMap, categoriesMap: cMap } = getMaps();
    const csv = exportTransactionsToCSV(state.transactions, { categoriesMap: cMap, accountsMap });
    const today = getTodayColombia();
    const res = await saveOrShareTextFile(
      `mis-finanzas-movimientos-${today}.csv`,
      csv,
      'text/csv;charset=utf-8',
      { title: `Movimientos Mis Finanzas (${today})` }
    );
    if (res.cancelled) {
      showToast('Exportación cancelada');
      return;
    }
    showToast(res.shared ? 'Archivo CSV compartido' : 'Archivo CSV exportado', { type: 'success' });
  });

  // CSV Import
  const csvFileInput = container.querySelector('#file-import-csv');
  container.querySelector('#btn-import-csv')?.addEventListener('click', () => csvFileInput?.click());
  csvFileInput?.addEventListener('change', async () => {
    const file = csvFileInput.files?.[0];
    if (!file) return;
    try {
      const text = await readFileAsText(file);
      const res = parseTransactionsFromCSV(text, {
        categories: state.categories,
        accounts: state.accounts,
        existingTransactions: state.transactions,
      });
      if (res.transactions.length === 0) {
        const msg = res.skippedDuplicates > 0 && res.errors.length === 0
          ? `Todos los movimientos (${res.skippedDuplicates}) ya estaban registrados.`
          : (res.errors[0] || 'No se encontraron movimientos válidos en el CSV');
        showToast(msg, { type: res.errors.length > 0 ? 'error' : 'info', duration: 5000 });
        return;
      }
      const notes = [];
      if (res.errors.length > 0) notes.push(`${res.errors.length} fila(s) con error omitidas`);
      if (res.skippedDuplicates > 0) notes.push(`${res.skippedDuplicates} duplicado(s) omitidos`);
      if (res.warnings.length > 0) notes.push(`${res.warnings.length} aviso(s) de cuenta no reconocida`);
      const ok = await confirmDialog({
        title: `¿Importar ${res.transactions.length} movimiento(s)?`,
        message: notes.length > 0
          ? `${notes.join(' · ')}. ¿Deseas continuar?`
          : 'Los movimientos se agregarán a tu historial actual.',
        confirmLabel: 'Importar CSV',
      });
      if (!ok) return;
      await performCSVImport(res.transactions);
      showToast(`${res.transactions.length} movimiento(s) importados`, { type: 'success' });
    } catch {
      showToast('No se pudo leer el archivo CSV', { type: 'error' });
    } finally {
      csvFileInput.value = '';
    }
  });

  // Delete learned rule
  container.querySelectorAll('[data-del-rule]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await deleteLearnedRule(btn.getAttribute('data-del-rule'));
      showToast('Regla eliminada');
    });
  });

  // Reset all data (double confirm)
  container.querySelector('#btn-reset-all')?.addEventListener('click', async () => {
    const first = await confirmDialog({
      title: '¿Borrar todos tus datos?',
      message: 'Se eliminarán movimientos, presupuestos, metas, pagos fijos y reglas aprendidas de este dispositivo.',
      confirmLabel: 'Continuar',
      danger: true,
    });
    if (!first) return;
    const second = await confirmDialog({
      title: 'Última confirmación',
      message: 'Esta acción no se puede deshacer. Asegúrate de haber descargado un respaldo JSON antes.',
      confirmLabel: 'Borrar todo',
      danger: true,
    });
    if (!second) return;
    await resetAllData();
    showToast('Todos los datos fueron borrados');
  });
}
