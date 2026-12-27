import {
  calculateAccountBalances,
  calculateBudgetStatuses,
  calculateCategoryBreakdown,
  calculatePaymentMethodBreakdown,
  calculateSixMonthEvolution,
  compareWithPreviousMonth,
  getRecurringAlerts,
  shouldShowBackupReminder,
} from '../core/calculations.js';
import { addMonths, formatMonthLabel, getTodayColombia } from '../core/colombia-time.js';
import { formatCOP } from '../core/currency.js';
import {
  getMaps,
  markRecurringPaid,
  performBackupExport,
  setActiveTab,
  setBudgetSection,
  setSelectedMonth,
  snoozeBackupReminder,
  updateDashboardFilters,
  updateHistoryFilters,
} from '../services/state.js';
import {
  renderCategoryDonut,
  renderPaymentMethodBreakdown,
  renderSixMonthChart,
} from './charts.js';
import { downloadTextFile } from './file-utils.js';
import { escapeHtml, icon } from './icons.js';
import { openQuickAddSheet } from './quick-add.js';
import { showToast } from './toast.js';
import { openTransactionActions, renderTxRowHTML } from './tx-row.js';

function formatDeltaText(delta, percent, kind, masked) {
  if (masked) return 'Oculto';
  if (percent === null) {
    if (delta === 0) return 'Igual que el mes anterior';
    return `${formatCOP(Math.abs(delta))} vs mes anterior (sin base)`;
  }
  const arrow = delta > 0 ? '↑' : delta < 0 ? '↓' : '→';
  const sign = delta > 0 ? '+' : delta < 0 ? '-' : '';
  const verb = delta === 0 ? 'Sin cambio' : `${arrow} ${Math.abs(percent)}% (${sign}${formatCOP(Math.abs(delta))})`;
  return `${verb} vs mes ant.`;
}

function getDeltaClass(delta, kind) {
  if (delta === 0) return '';
  if (kind === 'expense') return delta < 0 ? 'is-good' : 'is-bad';
  return delta > 0 ? 'is-good' : 'is-bad';
}

export function renderDashboard(container, state) {
  const today = getTodayColombia();
  const masked = Boolean(state.settings.privacyMode);
  const monthKey = state.selectedMonth;
  const dashFilters = state.dashboardFilters || { accountId: 'all', categoryId: 'all' };
  const { accountsMap, categoriesMap } = getMaps();

  const balances = calculateAccountBalances(state.accounts, state.transactions);
  const comparison = compareWithPreviousMonth(state.transactions, monthKey);
  const breakdown = calculateCategoryBreakdown(state.transactions, state.categories, monthKey, 'expense', {
    accountId: dashFilters.accountId,
    categoryId: dashFilters.categoryId,
    accounts: state.accounts,
  });
  const pmBreakdown = calculatePaymentMethodBreakdown(state.transactions, state.accounts, monthKey, {
    accountId: dashFilters.accountId,
    categoryId: dashFilters.categoryId,
  });
  const evolution = calculateSixMonthEvolution(state.transactions, monthKey);
  const budgetStatus = calculateBudgetStatuses(state.budgets, state.transactions, state.categories, monthKey);
  const recurringAlerts = getRecurringAlerts(state.recurring, today);
  const backupReminder = shouldShowBackupReminder(state.settings, state.transactions.length, today);

  const visibleAccounts = state.accounts.filter((a) => !a.hidden);
  const visibleAssetAccounts = visibleAccounts.filter((a) => a.kind !== 'credit');
  const visibleCreditCards = visibleAccounts.filter((a) => a.kind === 'credit');
  const visibleExpenseCats = state.categories.filter((c) => c.type === 'expense' && !c.hidden);

  const recentTxs = [...state.transactions]
    .sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    })
    .slice(0, 5);

  // Build compact in-app alerts
  const alertCards = [];

  if (backupReminder.show) {
    const sub = backupReminder.daysSinceBackup !== null
      ? `Último respaldo hace ${backupReminder.daysSinceBackup} días.`
      : 'Tus datos viven solo en este dispositivo. Guarda una copia JSON.';
    alertCards.push(`
      <div class="alert-banner is-info" id="alert-backup-reminder">
        <div class="alert-content">
          <span class="alert-icon">${icon('shield', { size: 18 })}</span>
          <div>
            <p class="alert-title">Recordatorio de respaldo</p>
            <p class="alert-sub">${escapeHtml(sub)}</p>
          </div>
        </div>
        <div class="alert-actions">
          <button type="button" class="alert-btn" id="dash-backup-now">Respaldar</button>
          <button type="button" class="alert-link-subtle" id="dash-backup-snooze">Posponer</button>
        </div>
      </div>
    `);
  }

  for (const bAlert of budgetStatus.alerts.slice(0, 3)) {
    const isExceeded = bAlert.status === 'exceeded';
    alertCards.push(`
      <div class="alert-banner ${isExceeded ? 'is-danger' : 'is-warning'}" data-budget-alert="${escapeHtml(bAlert.categoryId)}">
        <div class="alert-content">
          <span class="alert-icon">${icon('alert', { size: 18 })}</span>
          <div>
            <p class="alert-title">${isExceeded ? 'Presupuesto superado' : 'Presupuesto al ' + bAlert.percent + '%'}: ${escapeHtml(bAlert.name)}</p>
            <p class="alert-sub">${escapeHtml(formatCOP(bAlert.spent, { masked }))} de ${escapeHtml(formatCOP(bAlert.monthlyLimit, { masked }))}</p>
          </div>
        </div>
        <div class="alert-actions">
          <button type="button" class="alert-btn" data-go-budgets>Ver</button>
        </div>
      </div>
    `);
  }

  for (const rAlert of recurringAlerts.slice(0, 3)) {
    const { item, dueInfo } = rAlert;
    const isOverdue = dueInfo.status === 'overdue';
    const isToday = dueInfo.status === 'due_today';
    const label = isOverdue
      ? `Venció hace ${Math.abs(dueInfo.daysUntil)} día(s)`
      : isToday
        ? 'Vence hoy'
        : `Vence en ${dueInfo.daysUntil} día(s)`;

    alertCards.push(`
      <div class="alert-banner ${isOverdue ? 'is-danger' : 'is-warning'}" data-recurring-alert="${escapeHtml(item.id)}">
        <div class="alert-content">
          <span class="alert-icon">${icon('bell', { size: 18 })}</span>
          <div>
            <p class="alert-title">Pago fijo: ${escapeHtml(item.name)}</p>
            <p class="alert-sub">${escapeHtml(label)} · ${escapeHtml(formatCOP(item.amount, { masked }))}</p>
          </div>
        </div>
        <div class="alert-actions">
          <button type="button" class="alert-btn" data-pay-recurring="${escapeHtml(item.id)}">Registrar pago</button>
        </div>
      </div>
    `);
  }

  const stripColsClass = visibleAssetAccounts.length === 1
    ? 'cols-1'
    : visibleAssetAccounts.length === 3
      ? 'cols-3'
      : '';

  const accountPills = visibleAssetAccounts.map((acc) => {
    const bal = balances.byAccount[acc.id] ?? 0;
    return `
      <button type="button" class="account-pill" data-filter-account="${escapeHtml(acc.id)}">
        <span class="account-pill-head">
          <span class="account-dot" style="background:${escapeHtml(acc.color)}"></span>
          <span>${escapeHtml(acc.name)}</span>
        </span>
        <span class="account-pill-val amount" style="display:block;">${escapeHtml(formatCOP(bal, { masked }))}</span>
      </button>
    `;
  }).join('');

  const defaultAssetId = visibleAssetAccounts.find((a) => a.id === state.settings.defaultAccountId)?.id
    || visibleAssetAccounts.find((a) => a.id === 'nequi')?.id
    || visibleAssetAccounts[0]?.id
    || state.accounts[0]?.id
    || 'efectivo';

  const creditCardsMarkup = (visibleCreditCards.length > 0 || balances.totalCreditDebt > 0) ? `
    <section class="card" id="dash-credit-cards" aria-label="Deuda en tarjetas de crédito">
      <div class="card-header">
        <h2 class="card-title">Deuda en tarjetas</h2>
        <span class="badge ${balances.totalCreditDebt > 0 ? 'badge-danger' : 'badge-ok'} amount" id="dash-total-credit-debt">
          ${escapeHtml(formatCOP(balances.totalCreditDebt, { masked }))}
        </span>
      </div>
      <div class="credit-card-list">
        ${visibleCreditCards.map((card) => {
          const debt = balances.creditDebtByAccount[card.id] ?? 0;
          const over = balances.creditOverpaymentByAccount[card.id] ?? 0;
          const debtLabel = debt > 0
            ? `Deuda: ${formatCOP(debt, { masked })}`
            : over > 0
              ? `Saldo a favor: ${formatCOP(over, { masked })}`
              : 'Al día ($0)';
          const debtClass = debt > 0 ? 'has-debt' : over > 0 ? 'has-credit' : '';
          return `
            <div class="credit-card-row" data-credit-card-row="${escapeHtml(card.id)}">
              <button type="button" class="credit-card-info-btn" data-filter-account="${escapeHtml(card.id)}">
                <span class="tx-icon" style="width:36px;height:36px;border-radius:11px;background:${escapeHtml(card.color)}1C;color:${escapeHtml(card.color)}">
                  ${icon(card.icon || 'credit-card', { size: 18 })}
                </span>
                <div class="credit-card-meta">
                  <div class="credit-card-name">${escapeHtml(card.name)}</div>
                  <div class="credit-card-debt amount ${debtClass}">${escapeHtml(debtLabel)}</div>
                </div>
              </button>
              <button type="button" class="btn btn-soft btn-sm credit-card-pay-btn" data-pay-card="${escapeHtml(card.id)}">Pagar</button>
            </div>
          `;
        }).join('')}
      </div>
    </section>
  ` : '';

  const hasDashFilters = dashFilters.accountId !== 'all' || dashFilters.categoryId !== 'all';
  const filterAccountOptions = [
    `<option value="all" ${dashFilters.accountId === 'all' ? 'selected' : ''}>Todos</option>`,
    `<option value="assets" ${dashFilters.accountId === 'assets' ? 'selected' : ''}>Solo cuentas</option>`,
    `<option value="credit" ${dashFilters.accountId === 'credit' ? 'selected' : ''}>Solo tarjetas</option>`,
    ...visibleAccounts.map((a) => `
      <option value="${escapeHtml(a.id)}" ${dashFilters.accountId === a.id ? 'selected' : ''}>${escapeHtml(a.name)}${a.kind === 'credit' ? ' (TC)' : ''}</option>
    `),
  ].join('');
  const filterCategoryOptions = [
    `<option value="all" ${dashFilters.categoryId === 'all' ? 'selected' : ''}>Todas</option>`,
    ...visibleExpenseCats.map((c) => `
      <option value="${escapeHtml(c.id)}" ${dashFilters.categoryId === c.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>
    `),
  ].join('');

  const netLabel = comparison.current.net >= 0 ? 'Balance del mes' : 'Déficit del mes';

  container.innerHTML = `
    <div class="month-bar">
      <div class="month-nav" role="group" aria-label="Seleccionar mes">
        <button type="button" class="month-nav-btn" id="dash-prev-month" aria-label="Mes anterior">
          ${icon('chevron-left', { size: 18 })}
        </button>
        <span class="month-label" id="dash-month-label">${escapeHtml(formatMonthLabel(monthKey))}</span>
        <button type="button" class="month-nav-btn" id="dash-next-month" aria-label="Mes siguiente">
          ${icon('chevron-right', { size: 18 })}
        </button>
      </div>
      <button type="button" class="voice-shortcut-btn" id="dash-voice-btn">
        ${icon('mic', { size: 16 })}
        <span>Dictar</span>
      </button>
    </div>

    ${alertCards.length > 0 ? `<div class="alerts-stack">${alertCards.join('')}</div>` : ''}

    <section class="hero-card" aria-label="Saldo total disponible">
      <div class="hero-top">
        <span class="hero-label">Saldo total disponible</span>
        <span class="hero-label">${escapeHtml(formatMonthLabel(monthKey, true))}</span>
      </div>
      <div class="hero-balance amount" id="dash-total-balance">${escapeHtml(formatCOP(balances.totalAvailable, { masked }))}</div>
      <div class="hero-debt-row">
        <p class="hero-net amount" style="margin-top:0;">${escapeHtml(netLabel)}: ${escapeHtml(formatCOP(Math.abs(comparison.current.net), { masked }))}</p>
        ${balances.totalCreditDebt > 0 ? `
          <span class="hero-debt-pill amount" id="hero-credit-debt-pill">
            ${icon('credit-card', { size: 12 })}
            <span>Deuda: ${escapeHtml(formatCOP(balances.totalCreditDebt, { masked }))}</span>
          </span>
        ` : ''}
      </div>
      <div class="accounts-strip ${stripColsClass}">
        ${accountPills}
      </div>
    </section>

    ${creditCardsMarkup}

    <section class="kpi-grid" aria-label="Resumen del mes">
      <div class="kpi-card">
        <div class="kpi-head">
          <span class="kpi-dot" style="background:var(--income)"></span>
          <span>Ingresos del mes</span>
        </div>
        <div class="kpi-value amount text-income" id="dash-month-income">${escapeHtml(formatCOP(comparison.current.income, { masked }))}</div>
        <div class="kpi-delta ${getDeltaClass(comparison.incomeDelta, 'income')}">
          ${escapeHtml(formatDeltaText(comparison.incomeDelta, comparison.incomePercent, 'income', masked))}
        </div>
      </div>
      <div class="kpi-card">
        <div class="kpi-head">
          <span class="kpi-dot" style="background:var(--expense)"></span>
          <span>Gastos del mes</span>
        </div>
        <div class="kpi-value amount text-expense" id="dash-month-expense">${escapeHtml(formatCOP(comparison.current.expense, { masked }))}</div>
        <div class="kpi-delta ${getDeltaClass(comparison.expenseDelta, 'expense')}">
          ${escapeHtml(formatDeltaText(comparison.expenseDelta, comparison.expensePercent, 'expense', masked))}
        </div>
      </div>
    </section>

    <section class="card dash-filter-card" id="dash-filters" aria-label="Filtros de gastos del Dashboard">
      <div class="dash-filter-head">
        <span class="section-label" style="margin:0;">Filtrar gráficas</span>
        ${hasDashFilters ? `<button type="button" class="card-link" id="dash-clear-filters" style="padding:2px 4px;">Limpiar filtros</button>` : ''}
      </div>
      <div class="chips-row" role="group" aria-label="Alcance de medio de pago">
        <button type="button" class="chip ${dashFilters.accountId === 'all' ? 'is-active' : ''}" data-dash-scope="all">Todos</button>
        <button type="button" class="chip ${dashFilters.accountId === 'assets' ? 'is-active' : ''}" data-dash-scope="assets">Cuentas</button>
        <button type="button" class="chip ${dashFilters.accountId === 'credit' ? 'is-active' : ''}" data-dash-scope="credit">Tarjetas</button>
      </div>
      <div class="field-row-2">
        <div class="field">
          <label class="field-label" for="dash-filter-account">Medio de pago</label>
          <select id="dash-filter-account" aria-label="Filtrar gráficas por medio de pago">
            ${filterAccountOptions}
          </select>
        </div>
        <div class="field">
          <label class="field-label" for="dash-filter-category">Categoría</label>
          <select id="dash-filter-category" aria-label="Filtrar gráficas por categoría">
            ${filterCategoryOptions}
          </select>
        </div>
      </div>
    </section>

    <section class="card" aria-label="Gastos por categoría">
      <div class="card-header">
        <h2 class="card-title">Gastos por categoría</h2>
        <span class="text-muted" style="font-size:12px;">${escapeHtml(formatMonthLabel(monthKey, true))}</span>
      </div>
      <div id="dash-donut-chart"></div>
    </section>

    <section class="card" aria-label="Gastos por medio de pago">
      <div class="card-header">
        <h2 class="card-title">Gastos por medio de pago</h2>
        <span class="text-muted amount" style="font-size:12px;">${escapeHtml(formatCOP(pmBreakdown.grandTotal, { masked }))}</span>
      </div>
      <div id="dash-payment-method-chart"></div>
    </section>

    <section class="card" aria-label="Evolución de 6 meses">
      <div class="card-header">
        <h2 class="card-title">Evolución de 6 meses</h2>
      </div>
      <div id="dash-evolution-chart"></div>
    </section>

    <section class="card" aria-label="Últimos movimientos">
      <div class="card-header">
        <h2 class="card-title">Últimos movimientos</h2>
        <button type="button" class="card-link" id="dash-see-all">Ver todo</button>
      </div>
      ${recentTxs.length > 0 ? `
        <div class="tx-list is-embedded" id="dash-recent-list">
          ${recentTxs.map((tx) => renderTxRowHTML(tx, { accountsMap, categoriesMap, masked })).join('')}
        </div>
      ` : `
        <div class="empty-state" style="padding:18px 8px;">
          <span class="empty-icon">${icon('wallet', { size: 22 })}</span>
          <p class="empty-title">Sin movimientos aún</p>
          <p class="empty-desc">Toca el botón verde + para registrar tu primer gasto en máximo 3 toques.</p>
          <button type="button" class="btn btn-primary btn-sm mt-2" id="dash-empty-add">Agregar movimiento</button>
        </div>
      `}
    </section>
  `;

  // Render charts
  renderCategoryDonut(container.querySelector('#dash-donut-chart'), breakdown, {
    masked,
    onSelectCategory: (catId) => {
      const accountFilter = dashFilters.accountId !== 'all' && dashFilters.accountId !== 'assets' && dashFilters.accountId !== 'credit'
        ? dashFilters.accountId
        : 'all';
      updateHistoryFilters({ categoryId: catId, accountId: accountFilter, type: 'expense' }, { replace: true });
      setActiveTab('historial');
    },
  });
  renderPaymentMethodBreakdown(container.querySelector('#dash-payment-method-chart'), pmBreakdown, {
    masked,
    onSelectAccount: (accId) => {
      updateHistoryFilters({ accountId: accId, type: 'expense' }, { replace: true });
      setActiveTab('historial');
    },
  });
  renderSixMonthChart(container.querySelector('#dash-evolution-chart'), evolution, { masked });

  // Event listeners
  container.querySelector('#dash-prev-month')?.addEventListener('click', () => {
    setSelectedMonth(addMonths(monthKey, -1));
  });
  container.querySelector('#dash-next-month')?.addEventListener('click', () => {
    setSelectedMonth(addMonths(monthKey, 1));
  });
  container.querySelector('#dash-voice-btn')?.addEventListener('click', () => {
    openQuickAddSheet({ mode: 'voice' });
  });
  container.querySelector('#dash-empty-add')?.addEventListener('click', () => {
    openQuickAddSheet({ mode: 'manual' });
  });
  container.querySelector('#dash-see-all')?.addEventListener('click', () => {
    setActiveTab('historial');
  });

  // Dashboard filters
  container.querySelectorAll('[data-dash-scope]').forEach((btn) => {
    btn.addEventListener('click', () => {
      updateDashboardFilters({ accountId: btn.getAttribute('data-dash-scope') });
    });
  });
  container.querySelector('#dash-filter-account')?.addEventListener('change', (e) => {
    updateDashboardFilters({ accountId: e.target.value });
  });
  container.querySelector('#dash-filter-category')?.addEventListener('change', (e) => {
    updateDashboardFilters({ categoryId: e.target.value });
  });
  container.querySelector('#dash-clear-filters')?.addEventListener('click', () => {
    updateDashboardFilters({}, { replace: true });
  });

  // Pay credit card button
  container.querySelectorAll('[data-pay-card]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cardId = btn.getAttribute('data-pay-card');
      const card = accountsMap[cardId];
      if (!card) return;
      const debt = balances.creditDebtByAccount[cardId] ?? 0;
      openQuickAddSheet({
        mode: 'manual',
        preset: {
          type: 'transfer',
          accountId: defaultAssetId !== cardId ? defaultAssetId : (visibleAccounts.find((a) => a.id !== cardId)?.id || defaultAssetId),
          toAccountId: cardId,
          amount: debt > 0 ? debt : '',
          note: `Pago ${card.name}`,
        },
      });
    });
  });

  container.querySelectorAll('[data-filter-account]').forEach((btn) => {
    btn.addEventListener('click', () => {
      updateHistoryFilters({ accountId: btn.getAttribute('data-filter-account') }, { replace: true });
      setActiveTab('historial');
    });
  });

  container.querySelectorAll('[data-go-budgets]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setBudgetSection('presupuestos');
      setActiveTab('presupuesto');
    });
  });

  container.querySelectorAll('[data-pay-recurring]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-pay-recurring');
      const res = await markRecurringPaid(id, { recordTransaction: true });
      if (res.status === 'paid') {
        showToast('Pago fijo registrado', { type: 'success' });
      }
    });
  });

  container.querySelector('#dash-backup-now')?.addEventListener('click', async () => {
    const payload = await performBackupExport();
    downloadTextFile(
      `mis-finanzas-respaldo-${today}.json`,
      JSON.stringify(payload, null, 2),
      'application/json;charset=utf-8'
    );
    showToast('Respaldo JSON descargado', { type: 'success' });
  });

  container.querySelector('#dash-backup-snooze')?.addEventListener('click', async () => {
    await snoozeBackupReminder(7);
    showToast('Recordatorio pospuesto 7 días');
  });

  container.querySelectorAll('#dash-recent-list [data-tx-id]').forEach((row) => {
    row.addEventListener('click', () => {
      const tx = state.transactions.find((t) => t.id === row.getAttribute('data-tx-id'));
      openTransactionActions(tx, {
        masked,
        onEdit: (item) => openQuickAddSheet({ editingTx: item }),
        onDuplicate: (item) => openQuickAddSheet({ duplicateFromTx: item }),
      });
    });
  });
}
