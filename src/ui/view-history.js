import { filterTransactions } from '../core/calculations.js';
import {
  addDays,
  addMonths,
  formatRelativeDateLabel,
  getCurrentMonthColombia,
  getMonthBounds,
  getTodayColombia,
} from '../core/colombia-time.js';
import { formatCOP } from '../core/currency.js';
import { getMaps, updateHistoryFilters } from '../services/state.js';
import { escapeHtml, icon } from './icons.js';
import { openQuickAddSheet } from './quick-add.js';
import { openTransactionActions, renderTxRowHTML } from './tx-row.js';

function getPresetBounds(preset) {
  const today = getTodayColombia();
  if (preset === 'today') return { dateFrom: today, dateTo: today };
  if (preset === '7d') return { dateFrom: addDays(today, -6), dateTo: today };
  if (preset === 'month') {
    const b = getMonthBounds(getCurrentMonthColombia());
    return { dateFrom: b.start, dateTo: b.end };
  }
  if (preset === 'prev_month') {
    const b = getMonthBounds(addMonths(getCurrentMonthColombia(), -1));
    return { dateFrom: b.start, dateTo: b.end };
  }
  return { dateFrom: '', dateTo: '' };
}

function groupByDate(transactions) {
  const map = new Map();
  for (const tx of transactions) {
    if (!map.has(tx.date)) map.set(tx.date, []);
    map.get(tx.date).push(tx);
  }
  return [...map.entries()];
}

export function renderHistory(container, state) {
  const masked = Boolean(state.settings.privacyMode);
  const filters = state.historyFilters;
  const { accountsMap, categoriesMap } = getMaps();

  const hasActiveFilters = Boolean(
    filters.query
    || filters.type !== 'all'
    || filters.accountId !== 'all'
    || filters.categoryId !== 'all'
    || filters.datePreset !== 'all'
    || filters.dateFrom
    || filters.dateTo
  );

  const filtered = filterTransactions(state.transactions, filters, { accountsMap, categoriesMap });

  let sumIncome = 0;
  let sumExpense = 0;
  for (const tx of filtered) {
    if (tx.type === 'income') sumIncome += Math.round(Number(tx.amount) || 0);
    else if (tx.type === 'expense') sumExpense += Math.round(Number(tx.amount) || 0);
  }
  const net = sumIncome - sumExpense;
  const grouped = groupByDate(filtered);

  const orderedCategories = [
    ...state.categories.filter((c) => !c.hidden),
    ...state.categories.filter((c) => c.hidden),
  ];
  const categoryOptions = orderedCategories.map((c) => `
    <option value="${escapeHtml(c.id)}" ${filters.categoryId === c.id ? 'selected' : ''}>
      ${escapeHtml(c.name)} (${c.type === 'income' ? 'Ingreso' : 'Gasto'}${c.hidden ? ' · oculta' : ''})
    </option>
  `).join('');

  const orderedAccounts = [
    ...state.accounts.filter((a) => !a.hidden),
    ...state.accounts.filter((a) => a.hidden),
  ];
  const accountOptions = orderedAccounts.map((a) => `
    <option value="${escapeHtml(a.id)}" ${filters.accountId === a.id ? 'selected' : ''}>${escapeHtml(a.name)}${a.hidden ? ' (oculta)' : ''}</option>
  `).join('');

  const groupsMarkup = grouped.map(([date, list]) => {
    let dayNet = 0;
    for (const tx of list) {
      if (tx.type === 'income') dayNet += Math.round(tx.amount || 0);
      if (tx.type === 'expense') dayNet -= Math.round(tx.amount || 0);
    }
    const dayNetText = masked
      ? formatCOP(0, { masked })
      : `${dayNet >= 0 ? '+' : '-'}${formatCOP(Math.abs(dayNet))}`;

    return `
      <div class="tx-group">
        <div class="tx-group-header">
          <span>${escapeHtml(formatRelativeDateLabel(date))}</span>
          <span class="amount ${dayNet > 0 ? 'text-income' : dayNet < 0 ? 'text-expense' : ''}">${escapeHtml(dayNet === 0 && !masked ? '$0' : dayNetText)}</span>
        </div>
        <div class="tx-list">
          ${list.map((tx) => renderTxRowHTML(tx, { accountsMap, categoriesMap, masked })).join('')}
        </div>
      </div>
    `;
  }).join('');

  container.innerHTML = `
    <div class="search-box">
      ${icon('search', { size: 18 })}
      <input
        id="hist-search"
        class="search-input"
        type="search"
        placeholder="Buscar nota, categoría o monto"
        value="${escapeHtml(filters.query)}"
        aria-label="Buscar movimientos"
      />
      ${filters.query ? `<button type="button" class="search-clear-btn" id="hist-clear-search" aria-label="Limpiar búsqueda">${icon('x', { size: 16 })}</button>` : ''}
    </div>

    <div class="chips-row" role="group" aria-label="Filtrar por tipo">
      <button type="button" class="chip ${filters.type === 'all' ? 'is-active' : ''}" data-hist-type="all">Todos</button>
      <button type="button" class="chip ${filters.type === 'expense' ? 'is-active' : ''}" data-hist-type="expense">Gastos</button>
      <button type="button" class="chip ${filters.type === 'income' ? 'is-active' : ''}" data-hist-type="income">Ingresos</button>
      <button type="button" class="chip ${filters.type === 'transfer' ? 'is-active' : ''}" data-hist-type="transfer">Transferencias</button>
    </div>

    <div class="chips-row" role="group" aria-label="Filtrar por fecha">
      <button type="button" class="chip ${filters.datePreset === 'all' ? 'is-active' : ''}" data-hist-date="all">Todo</button>
      <button type="button" class="chip ${filters.datePreset === 'today' ? 'is-active' : ''}" data-hist-date="today">Hoy</button>
      <button type="button" class="chip ${filters.datePreset === '7d' ? 'is-active' : ''}" data-hist-date="7d">7 días</button>
      <button type="button" class="chip ${filters.datePreset === 'month' ? 'is-active' : ''}" data-hist-date="month">Este mes</button>
      <button type="button" class="chip ${filters.datePreset === 'prev_month' ? 'is-active' : ''}" data-hist-date="prev_month">Mes ant.</button>
      <button type="button" class="chip ${filters.datePreset === 'custom' ? 'is-active' : ''}" data-hist-date="custom">Rango</button>
    </div>

    <div class="field-row-2">
      <div class="field">
        <label class="field-label" for="hist-account">Cuenta</label>
        <select id="hist-account" aria-label="Filtrar por cuenta">
          <option value="all" ${filters.accountId === 'all' ? 'selected' : ''}>Todas</option>
          ${accountOptions}
        </select>
      </div>
      <div class="field">
        <label class="field-label" for="hist-category">Categoría</label>
        <select id="hist-category" aria-label="Filtrar por categoría">
          <option value="all" ${filters.categoryId === 'all' ? 'selected' : ''}>Todas</option>
          ${categoryOptions}
          <option value="transferencia" ${filters.categoryId === 'transferencia' ? 'selected' : ''}>Transferencia</option>
        </select>
      </div>
    </div>

    ${filters.datePreset === 'custom' ? `
      <div class="field-row-2">
        <div class="field">
          <label class="field-label" for="hist-date-from">Desde</label>
          <input id="hist-date-from" type="date" value="${escapeHtml(filters.dateFrom)}" />
        </div>
        <div class="field">
          <label class="field-label" for="hist-date-to">Hasta</label>
          <input id="hist-date-to" type="date" value="${escapeHtml(filters.dateTo)}" />
        </div>
      </div>
    ` : ''}

    <div class="summary-strip" aria-label="Resumen filtrado">
      <div>
        <div class="summary-strip-label">Ingresos</div>
        <div class="summary-strip-val amount text-income">${escapeHtml(formatCOP(sumIncome, { masked }))}</div>
      </div>
      <div>
        <div class="summary-strip-label">Gastos</div>
        <div class="summary-strip-val amount text-expense">${escapeHtml(formatCOP(sumExpense, { masked }))}</div>
      </div>
      <div>
        <div class="summary-strip-label">Neto (${filtered.length})</div>
        <div class="summary-strip-val amount ${net >= 0 ? 'text-income' : 'text-expense'}">${escapeHtml(formatCOP(net, { masked }))}</div>
      </div>
    </div>

    ${hasActiveFilters ? `
      <div style="display:flex;justify-content:flex-end;margin-top:-6px;">
        <button type="button" class="card-link" id="hist-reset-filters">Limpiar filtros</button>
      </div>
    ` : ''}

    <div id="hist-results">
      ${filtered.length > 0 ? groupsMarkup : `
        <div class="card">
          <div class="empty-state">
            <span class="empty-icon">${icon('search', { size: 22 })}</span>
            <p class="empty-title">${hasActiveFilters ? 'Sin resultados' : 'Tu historial está vacío'}</p>
            <p class="empty-desc">${hasActiveFilters ? 'Prueba cambiando la búsqueda o quitando algunos filtros.' : 'Aquí aparecerán todos tus ingresos, gastos y transferencias.'}</p>
            ${hasActiveFilters ? `<button type="button" class="btn btn-soft btn-sm mt-2" id="hist-empty-clear">Quitar filtros</button>` : ''}
          </div>
        </div>
      `}
    </div>
  `;

  // Bind live search (keep focus smoothly without full re-render on each keystroke)
  const searchInput = container.querySelector('#hist-search');
  searchInput?.addEventListener('input', () => {
    const val = searchInput.value;
    const pos = searchInput.selectionStart;
    updateHistoryFilters({ query: val });
    const nextInput = document.getElementById('hist-search');
    if (nextInput) {
      nextInput.focus();
      try {
        nextInput.setSelectionRange(pos, pos);
      } catch {
        // Ignore on unsupported input types
      }
    }
  });

  container.querySelector('#hist-clear-search')?.addEventListener('click', () => {
    updateHistoryFilters({ query: '' });
  });

  container.querySelectorAll('[data-hist-type]').forEach((btn) => {
    btn.addEventListener('click', () => {
      updateHistoryFilters({ type: btn.getAttribute('data-hist-type') });
    });
  });

  container.querySelectorAll('[data-hist-date]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const preset = btn.getAttribute('data-hist-date');
      if (preset === 'custom') {
        updateHistoryFilters({ datePreset: 'custom' });
      } else {
        const bounds = getPresetBounds(preset);
        updateHistoryFilters({ datePreset: preset, ...bounds });
      }
    });
  });

  container.querySelector('#hist-account')?.addEventListener('change', (e) => {
    updateHistoryFilters({ accountId: e.target.value });
  });
  container.querySelector('#hist-category')?.addEventListener('change', (e) => {
    updateHistoryFilters({ categoryId: e.target.value });
  });
  container.querySelector('#hist-date-from')?.addEventListener('change', (e) => {
    updateHistoryFilters({ dateFrom: e.target.value });
  });
  container.querySelector('#hist-date-to')?.addEventListener('change', (e) => {
    updateHistoryFilters({ dateTo: e.target.value });
  });

  const resetFn = () => updateHistoryFilters({}, { replace: true });
  container.querySelector('#hist-reset-filters')?.addEventListener('click', resetFn);
  container.querySelector('#hist-empty-clear')?.addEventListener('click', resetFn);

  container.querySelectorAll('#hist-results [data-tx-id]').forEach((row) => {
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
