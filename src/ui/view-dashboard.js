import {
  calculateAccountBalances,
  calculateBudgetStatuses,
  calculateCategoryBreakdown,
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
  updateHistoryFilters,
} from '../services/state.js';
import { renderCategoryDonut, renderSixMonthChart } from './charts.js';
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
  const { accountsMap, categoriesMap } = getMaps();

  const balances = calculateAccountBalances(state.accounts, state.transactions);
  const comparison = compareWithPreviousMonth(state.transactions, monthKey);
  const breakdown = calculateCategoryBreakdown(state.transactions, state.categories, monthKey, 'expense');
  const evolution = calculateSixMonthEvolution(state.transactions, monthKey);
  const budgetStatus = calculateBudgetStatuses(state.budgets, state.transactions, state.categories, monthKey);
  const recurringAlerts = getRecurringAlerts(state.recurring, today);
  const backupReminder = shouldShowBackupReminder(state.settings, state.transactions.length, today);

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

  const visibleAccounts = state.accounts.filter((a) => !a.hidden);
  const stripColsClass = visibleAccounts.length === 1
    ? 'cols-1'
    : visibleAccounts.length === 3
      ? 'cols-3'
      : '';

  const accountPills = visibleAccounts.map((acc) => {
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

    <section class="hero-card" aria-label="Saldo total">
      <div class="hero-top">
        <span class="hero-label">Saldo total disponible</span>
        <span class="hero-label">${escapeHtml(formatMonthLabel(monthKey, true))}</span>
      </div>
      <div class="hero-balance amount" id="dash-total-balance">${escapeHtml(formatCOP(balances.totalBalance, { masked }))}</div>
      <p class="hero-net amount">${escapeHtml(netLabel)}: ${escapeHtml(formatCOP(Math.abs(comparison.current.net), { masked }))}</p>
      <div class="accounts-strip ${stripColsClass}">
        ${accountPills}
      </div>
    </section>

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

    <section class="card" aria-label="Gastos por categoría">
      <div class="card-header">
        <h2 class="card-title">Gastos por categoría</h2>
        <span class="text-muted" style="font-size:12px;">${escapeHtml(formatMonthLabel(monthKey, true))}</span>
      </div>
      <div id="dash-donut-chart"></div>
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

  // Render SVG charts
  renderCategoryDonut(container.querySelector('#dash-donut-chart'), breakdown, {
    masked,
    onSelectCategory: (catId) => {
      updateHistoryFilters({ categoryId: catId, type: 'expense' }, { replace: true });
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
