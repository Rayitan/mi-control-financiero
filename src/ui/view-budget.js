import {
  calculateBudgetStatuses,
  calculateGoalProgress,
  getRecurringDueInfo,
} from '../core/calculations.js';
import { formatFullDate, formatMonthLabel, getTodayColombia } from '../core/colombia-time.js';
import { formatCOP, formatInputDigitsCOP, parseCOPInput } from '../core/currency.js';
import {
  contributeToGoal,
  deleteBudget,
  deleteGoal,
  deleteRecurring,
  getMaps,
  markRecurringPaid,
  saveBudget,
  saveGoal,
  saveRecurring,
  setBudgetSection,
  toggleRecurringActive,
  undoMarkRecurringPaid,
} from '../services/state.js';
import { escapeHtml, icon } from './icons.js';
import { bindNumericInput } from './numeric-input.js';
import { confirmDialog, openSheet } from './sheet.js';
import { showToast } from './toast.js';

const MONTH_NAMES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];

const WEEKDAY_NAMES = [
  'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo',
];

export function openPayRecurringSheet(item, state) {
  const isIncome = item.kind === 'income';
  const today = getTodayColombia();
  const visibleAccounts = state.accounts.filter((a) => !a.hidden || a.id === item.accountId);
  const sheet = openSheet({
    title: isIncome ? `Registrar ingreso: ${item.name}` : `Registrar pago: ${item.name}`,
    subtitle: 'Ajusta el monto real de este periodo si varió',
    content: `
      <form id="pay-rec-form" class="form-stack" novalidate>
        <div class="field">
          <label class="field-label" for="pr-amount">Monto real (COP)</label>
          <input id="pr-amount" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" value="${escapeHtml(formatInputDigitsCOP(String(item.amount)))}" />
        </div>
        <div class="field-row-2">
          <div class="field">
            <label class="field-label" for="pr-date">Fecha</label>
            <input id="pr-date" type="date" value="${escapeHtml(today)}" />
          </div>
          <div class="field">
            <label class="field-label" for="pr-account">Cuenta</label>
            <select id="pr-account">
              ${visibleAccounts.map((a) => `<option value="${escapeHtml(a.id)}" ${item.accountId === a.id ? 'selected' : ''}>${escapeHtml(a.name)}</option>`).join('')}
            </select>
          </div>
        </div>
        <p class="field-error" id="pr-error" hidden></p>
        <button type="submit" class="btn btn-primary btn-block mt-2" id="pr-confirm-btn">
          ${isIncome ? 'Confirmar ingreso' : 'Confirmar pago'}
        </button>
      </form>
    `,
  });

  const amtEl = sheet.bodyEl.querySelector('#pr-amount');
  bindNumericInput(amtEl, { mode: 'cop', maxDigits: 12 });

  sheet.bodyEl.querySelector('#pay-rec-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = sheet.bodyEl.querySelector('#pr-error');
    const amount = parseCOPInput(amtEl.value);
    if (Number.isNaN(amount) || amount <= 0) {
      errEl.textContent = 'Ingresa un monto entero mayor a $0.';
      errEl.hidden = false;
      return;
    }
    const res = await markRecurringPaid(item.id, {
      recordTransaction: true,
      amount,
      date: sheet.bodyEl.querySelector('#pr-date').value || today,
      accountId: sheet.bodyEl.querySelector('#pr-account').value || item.accountId,
    });
    if (res.status === 'paid') {
      sheet.close({ silent: true });
      showToast(isIncome ? 'Ingreso fijo registrado' : 'Pago fijo registrado', {
        type: 'success',
        duration: 6000,
        actionLabel: 'Deshacer',
        onAction: async () => {
          const ok = await undoMarkRecurringPaid(item.id);
          if (ok) showToast('Registro deshecho');
        },
      });
    } else if (res.status === 'already_paid') {
      sheet.close({ silent: true });
      showToast('Este periodo ya estaba registrado');
    } else {
      errEl.textContent = res.errors?.[0] || 'No se pudo registrar.';
      errEl.hidden = false;
    }
  });
}

function openBudgetSheet(state, existing = null) {
  const expenseCats = state.categories.filter(
    (c) => c.type === 'expense' && (!c.hidden || c.id === existing?.categoryId)
  );
  const existingCatIds = new Set(state.budgets.map((b) => b.categoryId));
  const defaultCat = existing?.categoryId
    || expenseCats.find((c) => !existingCatIds.has(c.id))?.id
    || expenseCats[0]?.id;

  const sheet = openSheet({
    title: existing ? 'Editar presupuesto' : 'Nuevo presupuesto mensual',
    subtitle: 'Aplica cada mes y alerta al 80 % y al 100 %',
    content: `
      <form id="budget-form" class="form-stack" novalidate>
        <div class="field">
          <label class="field-label" for="bf-cat">Categoría de gasto</label>
          <select id="bf-cat" ${existing ? 'disabled' : ''}>
            ${expenseCats.map((c) => `
              <option value="${escapeHtml(c.id)}" ${defaultCat === c.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>
            `).join('')}
          </select>
        </div>
        <div class="field">
          <label class="field-label" for="bf-limit">Límite mensual (COP)</label>
          <input id="bf-limit" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="Ej: 400.000" value="${escapeHtml(existing ? formatInputDigitsCOP(String(existing.monthlyLimit)) : '')}" />
        </div>
        <p class="field-error" id="bf-error" hidden></p>
        <button type="submit" class="btn btn-primary btn-block mt-2">Guardar presupuesto</button>
      </form>
    `,
  });

  const limitInput = sheet.bodyEl.querySelector('#bf-limit');
  bindNumericInput(limitInput, { mode: 'cop', maxDigits: 12 });

  sheet.bodyEl.querySelector('#budget-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = sheet.bodyEl.querySelector('#bf-error');
    const categoryId = existing ? existing.categoryId : sheet.bodyEl.querySelector('#bf-cat').value;
    const limit = parseCOPInput(limitInput.value);
    if (Number.isNaN(limit) || limit <= 0) {
      errEl.textContent = 'Ingresa un límite mensual válido mayor a $0.';
      errEl.hidden = false;
      return;
    }
    const res = await saveBudget(categoryId, limit);
    if (res.status === 'saved') {
      sheet.close({ silent: true });
      showToast('Presupuesto guardado', { type: 'success' });
    } else {
      errEl.textContent = res.errors?.[0] || 'Error al guardar.';
      errEl.hidden = false;
    }
  });
}

function openGoalSheet(existing = null) {
  const sheet = openSheet({
    title: existing ? 'Editar meta de ahorro' : 'Nueva meta de ahorro',
    subtitle: 'Define tu objetivo y haz abonos cuando quieras',
    content: `
      <form id="goal-form" class="form-stack" novalidate>
        <div class="field">
          <label class="field-label" for="gf-name">Nombre de la meta</label>
          <input id="gf-name" type="text" maxlength="60" placeholder="Ej: Fondo de emergencia" value="${escapeHtml(existing?.name || '')}" />
        </div>
        <div class="field-row-2">
          <div class="field">
            <label class="field-label" for="gf-target">Objetivo (COP)</label>
            <input id="gf-target" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="2.000.000" value="${escapeHtml(existing ? formatInputDigitsCOP(String(existing.targetAmount)) : '')}" />
          </div>
          <div class="field">
            <label class="field-label" for="gf-saved">Ahorrado hoy</label>
            <input id="gf-saved" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="0" value="${escapeHtml(existing ? formatInputDigitsCOP(String(existing.savedAmount)) : '0')}" />
          </div>
        </div>
        <div class="field">
          <label class="field-label" for="gf-date">Fecha objetivo (opcional)</label>
          <input id="gf-date" type="date" value="${escapeHtml(existing?.targetDate || '')}" />
        </div>
        <p class="field-error" id="gf-error" hidden></p>
        <button type="submit" class="btn btn-primary btn-block mt-2">Guardar meta</button>
      </form>
    `,
  });

  ['#gf-target', '#gf-saved'].forEach((sel) => {
    bindNumericInput(sheet.bodyEl.querySelector(sel), { mode: 'cop', maxDigits: 12 });
  });

  sheet.bodyEl.querySelector('#goal-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = sheet.bodyEl.querySelector('#gf-error');
    const targetAmt = parseCOPInput(sheet.bodyEl.querySelector('#gf-target').value);
    const savedRaw = sheet.bodyEl.querySelector('#gf-saved').value.trim();
    const savedAmt = savedRaw ? parseCOPInput(savedRaw) : 0;
    const res = await saveGoal(
      {
        name: sheet.bodyEl.querySelector('#gf-name').value,
        targetAmount: targetAmt,
        savedAmount: Number.isNaN(savedAmt) ? -1 : savedAmt,
        targetDate: sheet.bodyEl.querySelector('#gf-date').value,
      },
      existing?.id || null
    );
    if (res.status === 'saved') {
      sheet.close({ silent: true });
      showToast('Meta guardada', { type: 'success' });
    } else {
      errEl.textContent = res.errors?.[0] || 'Revisa los datos de la meta.';
      errEl.hidden = false;
    }
  });
}

function openContributeGoalSheet(goal, state) {
  const assetAccounts = state.accounts.filter((a) => !a.hidden && a.kind !== 'credit');
  const expenseCats = state.categories.filter((c) => !c.hidden && c.type === 'expense');
  const defaultSrc = assetAccounts[0]?.id || '';
  const defaultDst = assetAccounts.find((a) => a.id === 'nu_cuenta' && a.id !== defaultSrc)?.id
    || assetAccounts.find((a) => a.id !== defaultSrc)?.id
    || '';
  let recordMode = assetAccounts.length >= 2 ? 'transfer' : 'none';
  let amtDraft = '';
  let srcDraft = defaultSrc;
  let dstDraft = defaultDst;
  let catDraft = expenseCats.find((c) => c.id === 'otros_gastos')?.id || expenseCats[0]?.id || 'otros_gastos';

  const sheet = openSheet({
    title: `Abonar a ${goal.name}`,
    subtitle: 'Aumenta tu progreso sin inflar tus gastos si transfieres entre cuentas',
    content: '',
  });

  const renderForm = () => {
    const assetOptions = (selected) => assetAccounts.map(
      (a) => `<option value="${escapeHtml(a.id)}" ${selected === a.id ? 'selected' : ''}>${escapeHtml(a.name)}</option>`
    ).join('');
    const catOptions = expenseCats.map(
      (c) => `<option value="${escapeHtml(c.id)}" ${catDraft === c.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>`
    ).join('');

    sheet.bodyEl.innerHTML = `
      <form id="contrib-form" class="form-stack" novalidate>
        <div class="field">
          <label class="field-label" for="cf-amount">Monto a abonar (COP)</label>
          <input id="cf-amount" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="50.000" value="${escapeHtml(amtDraft)}" />
        </div>
        <div class="field">
          <span class="field-label">Registro en historial</span>
          <div class="segmented cols-3">
            <button type="button" class="seg-btn ${recordMode === 'none' ? 'is-active' : ''}" data-cf-mode="none">Solo meta</button>
            <button type="button" class="seg-btn ${recordMode === 'transfer' ? 'is-active' : ''}" data-cf-mode="transfer">Transferir</button>
            <button type="button" class="seg-btn ${recordMode === 'expense' ? 'is-active' : ''}" data-cf-mode="expense">Como gasto</button>
          </div>
        </div>
        ${recordMode === 'transfer' ? `
          <div class="field-row-2">
            <div class="field">
              <label class="field-label" for="cf-account">Desde</label>
              <select id="cf-account">${assetOptions(srcDraft)}</select>
            </div>
            <div class="field">
              <label class="field-label" for="cf-to-account">Hacia</label>
              <select id="cf-to-account">${assetOptions(dstDraft)}</select>
            </div>
          </div>
        ` : recordMode === 'expense' ? `
          <div class="field-row-2">
            <div class="field">
              <label class="field-label" for="cf-account">Cuenta</label>
              <select id="cf-account">${assetOptions(srcDraft)}</select>
            </div>
            <div class="field">
              <label class="field-label" for="cf-category">Categoría</label>
              <select id="cf-category">${catOptions}</select>
            </div>
          </div>
        ` : ''}
        <p class="field-error" id="cf-error" hidden></p>
        <button type="submit" class="btn btn-primary btn-block">Registrar abono</button>
      </form>
    `;

    const amtEl = sheet.bodyEl.querySelector('#cf-amount');
    bindNumericInput(amtEl, {
      mode: 'cop',
      maxDigits: 12,
      onChange: (_digits, formatted) => { amtDraft = formatted; },
    });

    sheet.bodyEl.querySelectorAll('[data-cf-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        recordMode = btn.getAttribute('data-cf-mode');
        renderForm();
      });
    });
    sheet.bodyEl.querySelector('#cf-account')?.addEventListener('change', (e) => { srcDraft = e.target.value; });
    sheet.bodyEl.querySelector('#cf-to-account')?.addEventListener('change', (e) => { dstDraft = e.target.value; });
    sheet.bodyEl.querySelector('#cf-category')?.addEventListener('change', (e) => { catDraft = e.target.value; });

    sheet.bodyEl.querySelector('#contrib-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = sheet.bodyEl.querySelector('#cf-error');
      const amt = parseCOPInput(amtEl.value);
      if (Number.isNaN(amt) || amt <= 0) {
        errEl.textContent = 'Ingresa un monto entero mayor a $0.';
        errEl.hidden = false;
        return;
      }
      const res = await contributeToGoal(goal.id, amt, {
        recordMode,
        accountId: recordMode === 'none' ? null : srcDraft,
        toAccountId: recordMode === 'transfer' ? dstDraft : null,
        categoryId: recordMode === 'expense' ? catDraft : null,
      });
      if (res.status === 'saved') {
        sheet.close({ silent: true });
        showToast('Abono registrado', { type: 'success' });
      } else {
        errEl.textContent = res.errors?.[0] || 'Error al abonar.';
        errEl.hidden = false;
      }
    });
  };

  renderForm();
}

function openRecurringSheet(state, existing = null) {
  let recKind = existing?.kind === 'income' ? 'income' : 'expense';
  const visibleAccounts = state.accounts.filter(
    (a) => !a.hidden || a.id === existing?.accountId
  );
  let freq = existing?.frequency || 'mensual';
  let nameDraft = existing?.name || '';
  let amountDraft = existing ? formatInputDigitsCOP(String(existing.amount)) : '';
  let dayDraft = String(existing?.dueDay || 1);
  let monthDraft = String(existing?.dueMonth || 1);
  let notifyDraft = String(existing?.notifyDaysBefore ?? (freq === 'anual' ? 7 : 3));
  let catDraft = existing?.categoryId || (recKind === 'income' ? 'salario' : 'servicios');
  let accountDraft = existing?.accountId || state.settings.defaultAccountId;

  const sheet = openSheet({
    title: existing ? 'Editar movimiento fijo' : 'Nuevo pago o ingreso fijo',
    subtitle: 'Recibe avisos dentro de la app antes del vencimiento',
    content: '',
  });

  const renderForm = () => {
    const cats = state.categories.filter(
      (c) => c.type === recKind && (!c.hidden || c.id === existing?.categoryId)
    );
    if (!cats.some((c) => c.id === catDraft)) {
      catDraft = cats[0]?.id || (recKind === 'income' ? 'salario' : 'servicios');
    }
    const dayLabel = freq === 'semanal'
      ? 'Día de la semana'
      : freq === 'quincenal'
        ? 'Día base (1-15)'
        : 'Día del mes (1-31)';

    const dayField = freq === 'semanal'
      ? `<select id="rf-day">
          ${WEEKDAY_NAMES.map((name, i) => `<option value="${i + 1}" ${Number(dayDraft) === i + 1 ? 'selected' : ''}>${name}</option>`).join('')}
        </select>`
      : `<input id="rf-day" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="2" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" value="${escapeHtml(dayDraft)}" />`;

    sheet.bodyEl.innerHTML = `
      <form id="recurring-form" class="form-stack" novalidate>
        <div class="field">
          <span class="field-label">Tipo</span>
          <div class="segmented cols-2">
            <button type="button" class="seg-btn ${recKind === 'expense' ? 'is-active' : ''}" data-rec-kind="expense">Pago fijo</button>
            <button type="button" class="seg-btn ${recKind === 'income' ? 'is-active' : ''}" data-rec-kind="income">Ingreso fijo</button>
          </div>
        </div>
        <div class="field">
          <label class="field-label" for="rf-name">Concepto</label>
          <input id="rf-name" type="text" maxlength="60" placeholder="${recKind === 'income' ? 'Ej: Salario, Quincena' : 'Ej: Arriendo, Internet, Celular'}" value="${escapeHtml(nameDraft)}" />
        </div>
        <div class="field-row-2">
          <div class="field">
            <label class="field-label" for="rf-amount">Monto estimado (COP)</label>
            <input id="rf-amount" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="85.000" value="${escapeHtml(amountDraft)}" />
          </div>
          <div class="field">
            <label class="field-label" for="rf-freq">Frecuencia</label>
            <select id="rf-freq">
              <option value="mensual" ${freq === 'mensual' ? 'selected' : ''}>Mensual</option>
              <option value="quincenal" ${freq === 'quincenal' ? 'selected' : ''}>Quincenal</option>
              <option value="semanal" ${freq === 'semanal' ? 'selected' : ''}>Semanal</option>
              <option value="anual" ${freq === 'anual' ? 'selected' : ''}>Anual</option>
            </select>
          </div>
        </div>
        <div class="field-row-2">
          <div class="field">
            <label class="field-label" for="rf-day">${dayLabel}</label>
            ${dayField}
          </div>
          ${freq === 'anual' ? `
            <div class="field">
              <label class="field-label" for="rf-month">Mes</label>
              <select id="rf-month">
                ${MONTH_NAMES.map((mn, i) => `<option value="${i + 1}" ${Number(monthDraft) === i + 1 ? 'selected' : ''}>${mn}</option>`).join('')}
              </select>
            </div>
          ` : `
            <div class="field">
              <label class="field-label" for="rf-notify">Avisar días antes</label>
              <input id="rf-notify" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="2" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" value="${escapeHtml(notifyDraft)}" />
            </div>
          `}
        </div>
        ${freq === 'anual' ? `
          <div class="field">
            <label class="field-label" for="rf-notify">Avisar días antes</label>
            <input id="rf-notify" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="2" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" value="${escapeHtml(notifyDraft)}" />
          </div>
        ` : ''}
        <div class="field-row-2">
          <div class="field">
            <label class="field-label" for="rf-cat">Categoría</label>
            <select id="rf-cat">
              ${cats.map((c) => `<option value="${escapeHtml(c.id)}" ${catDraft === c.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label class="field-label" for="rf-account">Cuenta</label>
            <select id="rf-account">
              ${visibleAccounts.map((a) => `<option value="${escapeHtml(a.id)}" ${accountDraft === a.id ? 'selected' : ''}>${escapeHtml(a.name)}${a.hidden ? ' (oculta)' : ''}</option>`).join('')}
            </select>
          </div>
        </div>
        <p class="field-error" id="rf-error" hidden></p>
        <button type="submit" class="btn btn-primary btn-block mt-2">Guardar</button>
      </form>
    `;

    const nameEl = sheet.bodyEl.querySelector('#rf-name');
    const amtEl = sheet.bodyEl.querySelector('#rf-amount');
    const dayEl = sheet.bodyEl.querySelector('#rf-day');
    const monthEl = sheet.bodyEl.querySelector('#rf-month');
    const notifyEl = sheet.bodyEl.querySelector('#rf-notify');
    const catEl = sheet.bodyEl.querySelector('#rf-cat');
    const accountEl = sheet.bodyEl.querySelector('#rf-account');

    sheet.bodyEl.querySelectorAll('[data-rec-kind]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextKind = btn.getAttribute('data-rec-kind');
        if (nextKind === recKind) return;
        recKind = nextKind;
        renderForm();
      });
    });
    nameEl?.addEventListener('input', () => { nameDraft = nameEl.value; });
    bindNumericInput(amtEl, {
      mode: 'cop',
      maxDigits: 12,
      onChange: (_digits, formatted) => { amountDraft = formatted; },
    });
    if (freq === 'semanal') {
      dayEl?.addEventListener('change', () => { dayDraft = dayEl.value; });
    } else {
      bindNumericInput(dayEl, {
        mode: 'int',
        maxDigits: 2,
        onChange: (digits) => { dayDraft = digits; },
      });
    }
    monthEl?.addEventListener('change', () => { monthDraft = monthEl.value; });
    bindNumericInput(notifyEl, {
      mode: 'int',
      maxDigits: 2,
      onChange: (digits) => { notifyDraft = digits; },
    });
    catEl?.addEventListener('change', () => { catDraft = catEl.value; });
    accountEl?.addEventListener('change', () => { accountDraft = accountEl.value; });

    sheet.bodyEl.querySelector('#rf-freq')?.addEventListener('change', (e) => {
      freq = e.target.value;
      renderForm();
    });

    sheet.bodyEl.querySelector('#recurring-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = sheet.bodyEl.querySelector('#rf-error');
      errEl.hidden = true;
      const amt = parseCOPInput(amtEl.value);
      const dayRaw = String(dayEl?.value ?? '').trim();
      const notifyRaw = String(notifyEl?.value ?? '').trim();
      const maxDay = freq === 'semanal' ? 7 : (freq === 'quincenal' ? 15 : 31);
      if (!/^\d+$/.test(dayRaw)) {
        errEl.textContent = `Ingresa un día válido entre 1 y ${maxDay}.`;
        errEl.hidden = false;
        dayEl?.focus();
        return;
      }
      const dueDay = Number(dayRaw);
      if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > maxDay) {
        errEl.textContent = `El día debe estar entre 1 y ${maxDay}.`;
        errEl.hidden = false;
        dayEl?.focus();
        return;
      }
      if (!/^\d+$/.test(notifyRaw)) {
        errEl.textContent = 'Ingresa los días de aviso (entre 0 y 30).';
        errEl.hidden = false;
        notifyEl?.focus();
        return;
      }
      const notifyDaysBefore = Number(notifyRaw);
      if (!Number.isInteger(notifyDaysBefore) || notifyDaysBefore < 0 || notifyDaysBefore > 30) {
        errEl.textContent = 'Los días de aviso deben estar entre 0 y 30.';
        errEl.hidden = false;
        notifyEl?.focus();
        return;
      }

      const res = await saveRecurring(
        {
          name: nameEl.value,
          kind: recKind,
          amount: amt,
          frequency: freq,
          dueDay,
          dueMonth: freq === 'anual' ? Number(monthEl.value) : null,
          notifyDaysBefore,
          categoryId: catEl.value,
          accountId: accountEl.value,
          active: existing?.active !== false,
        },
        existing?.id || null
      );
      if (res.status === 'saved') {
        sheet.close({ silent: true });
        showToast(recKind === 'income' ? 'Ingreso fijo guardado' : 'Pago fijo guardado', { type: 'success' });
      } else {
        errEl.textContent = res.errors?.[0] || 'Revisa los datos.';
        errEl.hidden = false;
      }
    });
  };

  renderForm();
}

export function renderBudget(container, state) {
  const masked = Boolean(state.settings.privacyMode);
  const section = state.budgetSection;
  const today = getTodayColombia();
  const monthKey = state.selectedMonth;
  const { accountsMap, categoriesMap } = getMaps();

  let bodyMarkup = '';

  if (section === 'presupuestos') {
    const status = calculateBudgetStatuses(state.budgets, state.transactions, state.categories, monthKey);
    const itemsMarkup = status.items.map((item) => {
      const badgeHtml = item.status === 'exceeded'
        ? `<span class="badge badge-danger">100%+ superado</span>`
        : item.status === 'warning'
          ? `<span class="badge badge-warning">Alerta ${item.percent}%</span>`
          : `<span class="badge badge-ok">${item.percent}%</span>`;
      const fillClass = item.status === 'exceeded' ? 'is-exceeded' : item.status === 'warning' ? 'is-warning' : '';
      return `
        <div class="item-card" data-budget-cat="${escapeHtml(item.categoryId)}">
          <div class="item-card-head">
            <div class="item-card-title-row">
              <span class="tx-icon" style="width:34px;height:34px;border-radius:11px;background:${escapeHtml(item.color)}1C;color:${escapeHtml(item.color)}">
                ${icon(item.icon, { size: 17 })}
              </span>
              <div style="min-width:0;">
                <p class="item-card-title">${escapeHtml(item.name)}</p>
                <p class="item-card-sub amount">${escapeHtml(formatCOP(item.spent, { masked }))} de ${escapeHtml(formatCOP(item.monthlyLimit, { masked }))}</p>
              </div>
            </div>
            ${badgeHtml}
          </div>
          <div class="progress-track">
            <div class="progress-fill ${fillClass}" style="width:${Math.min(100, Math.max(0, item.percent))}%"></div>
          </div>
          <div class="item-card-head">
            <span class="item-card-sub amount">
              ${item.remaining >= 0
                ? `Disponible: ${escapeHtml(formatCOP(item.remaining, { masked }))}`
                : `Excedido por: ${escapeHtml(formatCOP(Math.abs(item.remaining), { masked }))}`}
            </span>
            <div class="item-card-actions">
              <button type="button" class="card-link" data-edit-budget="${escapeHtml(item.categoryId)}">Editar</button>
              <button type="button" class="card-link text-expense" data-del-budget="${escapeHtml(item.categoryId)}">Quitar</button>
            </div>
          </div>
        </div>
      `;
    }).join('');

    bodyMarkup = `
      <div class="card">
        <div class="card-header" style="margin-bottom:8px;">
          <div>
            <p class="item-card-sub">Presupuesto total (${escapeHtml(formatMonthLabel(monthKey, true))})</p>
            <p class="fw-700 amount" style="font-size:1.3rem;">${escapeHtml(formatCOP(status.totalSpent, { masked }))} <span class="text-muted" style="font-size:14px;font-weight:500;">/ ${escapeHtml(formatCOP(status.totalLimit, { masked }))}</span></p>
          </div>
          <button type="button" class="btn btn-primary btn-sm" id="btn-add-budget">${icon('plus', { size: 16 })}<span>Agregar</span></button>
        </div>
        <div class="progress-track">
          <div class="progress-fill ${status.totalPercent >= 100 ? 'is-exceeded' : status.totalPercent >= 80 ? 'is-warning' : ''}" style="width:${Math.min(100, status.totalPercent)}%"></div>
        </div>
      </div>

      ${status.items.length > 0 ? `<div class="form-stack">${itemsMarkup}</div>` : `
        <div class="card">
          <div class="empty-state">
            <span class="empty-icon">${icon('pie-chart', { size: 22 })}</span>
            <p class="empty-title">Sin presupuestos configurados</p>
            <p class="empty-desc">Define un tope mensual por categoría y te avisaremos al llegar al 80 % y al 100 %.</p>
          </div>
        </div>
      `}
    `;
  } else if (section === 'metas') {
    const goalsMarkup = state.goals.map((g) => {
      const p = calculateGoalProgress(g, today);
      const paceText = p.isCompleted
        ? '¡Meta alcanzada!'
        : p.monthlyNeeded !== null
          ? `Sugerido: ${formatCOP(p.monthlyNeeded, { masked })}/mes (${p.monthsRemaining || 1} mes(es))`
          : `Faltan ${formatCOP(p.remaining, { masked })}`;

      return `
        <div class="item-card" data-goal-id="${escapeHtml(g.id)}">
          <div class="item-card-head">
            <div class="item-card-title-row">
              <span class="tx-icon" style="width:34px;height:34px;border-radius:11px;background:var(--brand-soft);color:var(--brand);">
                ${icon('target', { size: 17 })}
              </span>
              <div style="min-width:0;">
                <p class="item-card-title">${escapeHtml(g.name)}</p>
                <p class="item-card-sub amount">${escapeHtml(formatCOP(p.savedAmount, { masked }))} de ${escapeHtml(formatCOP(p.targetAmount, { masked }))}</p>
              </div>
            </div>
            <span class="badge ${p.isCompleted ? 'badge-ok' : 'badge-brand'} num">${p.percent}%</span>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width:${p.percent}%"></div>
          </div>
          <div class="item-card-sub">${escapeHtml(paceText)}${g.targetDate ? ` · Fecha: ${escapeHtml(formatFullDate(g.targetDate))}` : ''}</div>
          <div class="item-card-actions">
            ${!p.isCompleted ? `<button type="button" class="btn btn-soft btn-sm" data-contrib-goal="${escapeHtml(g.id)}">+ Abonar</button>` : ''}
            <button type="button" class="card-link" data-edit-goal="${escapeHtml(g.id)}">Editar</button>
            <button type="button" class="card-link text-expense" data-del-goal="${escapeHtml(g.id)}">Borrar</button>
          </div>
        </div>
      `;
    }).join('');

    bodyMarkup = `
      <div style="display:flex;align-items:center;justify-content:space-between;">
        <span class="section-label" style="margin:0;">Tus metas de ahorro</span>
        <button type="button" class="btn btn-primary btn-sm" id="btn-add-goal">${icon('plus', { size: 16 })}<span>Nueva meta</span></button>
      </div>
      ${state.goals.length > 0 ? `<div class="form-stack">${goalsMarkup}</div>` : `
        <div class="card">
          <div class="empty-state">
            <span class="empty-icon">${icon('target', { size: 22 })}</span>
            <p class="empty-title">Sin metas de ahorro</p>
            <p class="empty-desc">Crea una meta para fondo de emergencia, viaje o compra importante.</p>
          </div>
        </div>
      `}
    `;
  } else {
    const recMarkup = state.recurring.map((item) => {
      const isIncome = item.kind === 'income';
      const due = getRecurringDueInfo(item, today);
      const cat = categoriesMap[item.categoryId] || { name: item.categoryId, color: '#64748B', icon: 'repeat' };
      const accName = accountsMap[item.accountId]?.name || item.accountId;

      let statusBadge = `<span class="badge badge-muted">Programado</span>`;
      if (item.active === false) statusBadge = `<span class="badge badge-muted">Pausado</span>`;
      else if (due.status === 'paid') statusBadge = `<span class="badge badge-ok">${isIncome ? 'Registrado' : 'Pagado'}</span>`;
      else if (due.status === 'overdue') statusBadge = `<span class="badge badge-danger">Vencido</span>`;
      else if (due.status === 'due_today') statusBadge = `<span class="badge badge-warning">Vence hoy</span>`;
      else if (due.status === 'upcoming') statusBadge = `<span class="badge badge-warning">En ${due.daysUntil} d</span>`;

      return `
        <div class="item-card" data-rec-id="${escapeHtml(item.id)}" style="${item.active === false ? 'opacity:0.65;' : ''}">
          <div class="item-card-head">
            <div class="item-card-title-row">
              <span class="tx-icon" style="width:34px;height:34px;border-radius:11px;background:${escapeHtml(cat.color)}1C;color:${escapeHtml(cat.color)}">
                ${icon(cat.icon, { size: 17 })}
              </span>
              <div style="min-width:0;">
                <p class="item-card-title">${escapeHtml(item.name)} ${isIncome ? '<span class="badge badge-info">Ingreso fijo</span>' : ''}</p>
                <p class="item-card-sub">${escapeHtml(item.frequency)} · ${escapeHtml(accName)} · ${escapeHtml(formatFullDate(due.dueDate))}</p>
              </div>
            </div>
            ${statusBadge}
          </div>
          <div class="item-card-head">
            <span class="amount fw-700 ${isIncome ? 'text-income' : ''}" style="font-size:17px;">${isIncome ? '+' : ''}${escapeHtml(formatCOP(item.amount, { masked }))}</span>
            ${item.active !== false && !due.isPaid ? `<button type="button" class="btn btn-soft btn-sm" data-pay-rec="${escapeHtml(item.id)}">${isIncome ? 'Registrar ingreso' : 'Registrar pago'}</button>` : ''}
          </div>
          <div style="display:flex;align-items:center;justify-content:flex-end;gap:12px;padding-top:8px;border-top:1px solid var(--border);">
            <button type="button" class="card-link" data-toggle-rec="${escapeHtml(item.id)}">${item.active === false ? 'Activar' : 'Pausar'}</button>
            <button type="button" class="card-link" data-edit-rec="${escapeHtml(item.id)}">Editar</button>
            <button type="button" class="card-link text-expense" data-del-rec="${escapeHtml(item.id)}">Borrar</button>
          </div>
        </div>
      `;
    }).join('');

    bodyMarkup = `
      <div style="display:flex;align-items:center;justify-content:space-between;">
        <span class="section-label" style="margin:0;">Pagos e ingresos fijos</span>
        <button type="button" class="btn btn-primary btn-sm" id="btn-add-rec">${icon('plus', { size: 16 })}<span>Nuevo</span></button>
      </div>
      ${state.recurring.length > 0 ? `<div class="form-stack">${recMarkup}</div>` : `
        <div class="card">
          <div class="empty-state">
            <span class="empty-icon">${icon('repeat', { size: 22 })}</span>
            <p class="empty-title">Sin pagos ni ingresos fijos</p>
            <p class="empty-desc">Agrega arriendo, servicios, suscripciones o sueldo para ver avisos dentro de la app.</p>
          </div>
        </div>
      `}
    `;
  }

  container.innerHTML = `
    <div class="segmented cols-3" role="tablist" aria-label="Secciones de planificación">
      <button type="button" class="seg-btn ${section === 'presupuestos' ? 'is-active' : ''}" data-budget-sec="presupuestos" role="tab">Presupuesto</button>
      <button type="button" class="seg-btn ${section === 'metas' ? 'is-active' : ''}" data-budget-sec="metas" role="tab">Metas</button>
      <button type="button" class="seg-btn ${section === 'pagos' ? 'is-active' : ''}" data-budget-sec="pagos" role="tab">Pagos fijos</button>
    </div>
    ${bodyMarkup}
  `;

  container.querySelectorAll('[data-budget-sec]').forEach((btn) => {
    btn.addEventListener('click', () => setBudgetSection(btn.getAttribute('data-budget-sec')));
  });

  // Budgets handlers
  container.querySelector('#btn-add-budget')?.addEventListener('click', () => openBudgetSheet(state));
  container.querySelectorAll('[data-edit-budget]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const catId = btn.getAttribute('data-edit-budget');
      const existing = state.budgets.find((b) => b.categoryId === catId);
      openBudgetSheet(state, existing);
    });
  });
  container.querySelectorAll('[data-del-budget]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const catId = btn.getAttribute('data-del-budget');
      const ok = await confirmDialog({
        title: '¿Quitar presupuesto?',
        message: `Se quitará el límite mensual para ${categoriesMap[catId]?.name || catId}.`,
        confirmLabel: 'Quitar',
        danger: true,
      });
      if (ok) {
        await deleteBudget(catId);
        showToast('Presupuesto eliminado');
      }
    });
  });

  // Goals handlers
  container.querySelector('#btn-add-goal')?.addEventListener('click', () => openGoalSheet());
  container.querySelectorAll('[data-edit-goal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const g = state.goals.find((x) => x.id === btn.getAttribute('data-edit-goal'));
      openGoalSheet(g);
    });
  });
  container.querySelectorAll('[data-contrib-goal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const g = state.goals.find((x) => x.id === btn.getAttribute('data-contrib-goal'));
      if (g) openContributeGoalSheet(g, state);
    });
  });
  container.querySelectorAll('[data-del-goal]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const g = state.goals.find((x) => x.id === btn.getAttribute('data-del-goal'));
      const ok = await confirmDialog({
        title: '¿Borrar meta?',
        message: `Se eliminará la meta "${g?.name || ''}".`,
        confirmLabel: 'Borrar',
        danger: true,
      });
      if (ok) {
        await deleteGoal(g.id);
        showToast('Meta eliminada');
      }
    });
  });

  // Recurring handlers
  container.querySelector('#btn-add-rec')?.addEventListener('click', () => openRecurringSheet(state));
  container.querySelectorAll('[data-edit-rec]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = state.recurring.find((x) => x.id === btn.getAttribute('data-edit-rec'));
      openRecurringSheet(state, item);
    });
  });
  container.querySelectorAll('[data-toggle-rec]').forEach((btn) => {
    btn.addEventListener('click', () => toggleRecurringActive(btn.getAttribute('data-toggle-rec')));
  });
  container.querySelectorAll('[data-pay-rec]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = state.recurring.find((x) => x.id === btn.getAttribute('data-pay-rec'));
      if (item) openPayRecurringSheet(item, state);
    });
  });
  container.querySelectorAll('[data-del-rec]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const item = state.recurring.find((x) => x.id === btn.getAttribute('data-del-rec'));
      const isIncome = item?.kind === 'income';
      const ok = await confirmDialog({
        title: isIncome ? '¿Borrar ingreso fijo?' : '¿Borrar pago fijo?',
        message: `Se eliminará "${item?.name || ''}". Los registros previos seguirán en tu historial.`,
        confirmLabel: 'Borrar',
        danger: true,
      });
      if (ok) {
        await deleteRecurring(item.id);
        showToast(isIncome ? 'Ingreso fijo eliminado' : 'Pago fijo eliminado');
      }
    });
  });
}
