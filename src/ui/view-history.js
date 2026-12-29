import { filterTransactions } from '../core/calculations.js';
import {
  addDays,
  addMonths,
  formatRelativeDateLabel,
  getCurrentMonthColombia,
  getMonthBounds,
  getTodayColombia,
} from '../core/colombia-time.js';
import { exportTransactionsToCSV } from '../core/csv.js';
import { formatCOP } from '../core/currency.js';
import { getMaps, updateHistoryFilters } from '../services/state.js';
import { saveOrShareTextFile } from './file-utils.js';
import { escapeHtml, icon } from './icons.js';
import { openQuickAddSheet } from './quick-add.js';
import { showToast } from './toast.js';
import { openTransactionActions, renderTxRowHTML } from './tx-row.js';

const PAGE_SIZE = 50;
let visibleLimit = PAGE_SIZE;
let lastFilterSignature = '';
let searchDebounceTimer = null;
let lastFilteredForExport = [];

function getFilterSignature(filters) {
  return JSON.stringify([
    filters.query || '',
    filters.type || 'all',
    filters.accountId || 'all',
    filters.categoryId || 'all',
    filters.datePreset || 'all',
    filters.dateFrom || '',
    filters.dateTo || '',
    filters.sortBy || 'date_desc',
  ]);
}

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

function hasActiveHistoryFilters(filters) {
  return Boolean(
    filters.query
    || filters.type !== 'all'
    || filters.accountId !== 'all'
    || filters.categoryId !== 'all'
    || filters.datePreset !== 'all'
    || filters.dateFrom
    || filters.dateTo
    || (filters.sortBy && filters.sortBy !== 'date_desc')
  );
}

function bindResultRows(resultsEl, state, masked) {
  resultsEl.querySelectorAll('[data-tx-id]').forEach((row) => {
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

/**
 * Update only the summary strip, results list, and filter state controls
 * without destroying #hist-search (preserves IME/dictation/focus cleanly).
 */
export function updateHistoryResults(container, state) {
  const shellRoot = container.querySelector('#hist-shell-root');
  if (!shellRoot) return false;

  const masked = Boolean(state.settings.privacyMode);
  const filters = state.historyFilters;
  const { accountsMap, categoriesMap } = getMaps();
  const hasActiveFilters = hasActiveHistoryFilters(filters);

  const sig = getFilterSignature(filters);
  if (sig !== lastFilterSignature) {
    visibleLimit = PAGE_SIZE;
    lastFilterSignature = sig;
  }

  // Sync control states without recreating #hist-search
  const searchInput = shellRoot.querySelector('#hist-search');
  if (searchInput && document.activeElement !== searchInput && searchInput.value !== filters.query) {
    searchInput.value = filters.query;
  }
  const clearBtn = shellRoot.querySelector('#hist-clear-search');
  if (clearBtn) {
    clearBtn.hidden = !filters.query;
  }
  shellRoot.querySelectorAll('[data-hist-type]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.getAttribute('data-hist-type') === filters.type);
  });
  shellRoot.querySelectorAll('[data-hist-date]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.getAttribute('data-hist-date') === filters.datePreset);
  });
  const accSel = shellRoot.querySelector('#hist-account');
  if (accSel && accSel.value !== filters.accountId) accSel.value = filters.accountId;
  const catSel = shellRoot.querySelector('#hist-category');
  if (catSel && catSel.value !== filters.categoryId) catSel.value = filters.categoryId;
  const sortSel = shellRoot.querySelector('#hist-sort');
  const sortVal = filters.sortBy || 'date_desc';
  if (sortSel && sortSel.value !== sortVal) sortSel.value = sortVal;

  const customRow = shellRoot.querySelector('#hist-custom-dates');
  if (customRow) {
    customRow.hidden = filters.datePreset !== 'custom';
    const fromEl = shellRoot.querySelector('#hist-date-from');
    const toEl = shellRoot.querySelector('#hist-date-to');
    if (fromEl && fromEl.value !== filters.dateFrom) fromEl.value = filters.dateFrom;
    if (toEl && toEl.value !== filters.dateTo) toEl.value = filters.dateTo;
  }

  const resetBtn = shellRoot.querySelector('#hist-reset-filters');
  if (resetBtn) resetBtn.hidden = !hasActiveFilters;

  const filtered = filterTransactions(state.transactions, filters, { accountsMap, categoriesMap });
  lastFilteredForExport = filtered;

  const exportBtn = shellRoot.querySelector('#hist-export-csv');
  if (exportBtn) exportBtn.disabled = filtered.length === 0;

  let sumIncome = 0;
  let sumExpense = 0;
  let transferCount = 0;
  for (const tx of filtered) {
    if (tx.type === 'income') sumIncome += Math.round(Number(tx.amount) || 0);
    else if (tx.type === 'expense') sumExpense += Math.round(Number(tx.amount) || 0);
    else if (tx.type === 'transfer') transferCount += 1;
  }
  const net = sumIncome - sumExpense;
  const countLabel = transferCount > 0 ? `${filtered.length} · ${transferCount} tr.` : String(filtered.length);

  const sumStrip = shellRoot.querySelector('#hist-summary-strip');
  if (sumStrip) {
    sumStrip.innerHTML = `
      <div>
        <div class="summary-strip-label">Ingresos</div>
        <div class="summary-strip-val amount text-income">${escapeHtml(formatCOP(sumIncome, { masked }))}</div>
      </div>
      <div>
        <div class="summary-strip-label">Gastos</div>
        <div class="summary-strip-val amount text-expense">${escapeHtml(formatCOP(sumExpense, { masked }))}</div>
      </div>
      <div>
        <div class="summary-strip-label">Neto (${escapeHtml(countLabel)})</div>
        <div class="summary-strip-val amount ${net >= 0 ? 'text-income' : 'text-expense'}">${escapeHtml(formatCOP(net, { masked }))}</div>
      </div>
    `;
  }

  const resultsEl = shellRoot.querySelector('#hist-results');
  if (!resultsEl) return false;

  if (filtered.length === 0) {
    resultsEl.innerHTML = `
      <div class="card">
        <div class="empty-state">
          <span class="empty-icon">${icon('search', { size: 22 })}</span>
          <p class="empty-title">${hasActiveFilters ? 'Sin resultados' : 'Tu historial está vacío'}</p>
          <p class="empty-desc">${hasActiveFilters ? 'Prueba cambiando la búsqueda o quitando algunos filtros.' : 'Aquí aparecerán todos tus ingresos, gastos y transferencias.'}</p>
          ${hasActiveFilters ? `<button type="button" class="btn btn-soft btn-sm mt-2" id="hist-empty-clear">Quitar filtros</button>` : ''}
        </div>
      </div>
    `;
    resultsEl.querySelector('#hist-empty-clear')?.addEventListener('click', () => {
      updateHistoryFilters({}, { replace: true });
    });
    return true;
  }

  const visibleSlice = filtered.slice(0, visibleLimit);
  let groupsMarkup = '';

  if (sortVal === 'date_desc') {
    const grouped = groupByDate(visibleSlice);
    groupsMarkup = grouped.map(([date, list]) => {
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
  } else {
    groupsMarkup = `
      <div class="tx-group">
        <div class="tx-group-header">
          <span>${sortVal === 'amount_desc' ? 'Ordenado por mayor monto' : 'Ordenado por menor monto'}</span>
          <span class="num">${visibleSlice.length} de ${filtered.length}</span>
        </div>
        <div class="tx-list">
          ${visibleSlice.map((tx) => renderTxRowHTML(tx, { accountsMap, categoriesMap, masked })).join('')}
        </div>
      </div>
    `;
  }

  const remaining = filtered.length - visibleSlice.length;
  const loadMoreMarkup = remaining > 0 ? `
    <div class="hist-load-more-wrap">
      <button type="button" class="btn btn-secondary btn-sm" id="hist-load-more">
        Mostrar ${Math.min(PAGE_SIZE, remaining)} más (${visibleSlice.length} de ${filtered.length})
      </button>
    </div>
  ` : '';

  resultsEl.innerHTML = groupsMarkup + loadMoreMarkup;
  bindResultRows(resultsEl, state, masked);
  resultsEl.querySelector('#hist-load-more')?.addEventListener('click', () => {
    visibleLimit += PAGE_SIZE;
    updateHistoryResults(container, state);
  });
  return true;
}

export function renderHistory(container, state) {
  const filters = state.historyFilters;
  const existingShell = container.querySelector('#hist-shell-root');
  const accSig = state.accounts.map((a) => `${a.id}:${a.name}:${a.hidden ? 1 : 0}`).join('|');
  const catSig = state.categories.map((c) => `${c.id}:${c.name}:${c.hidden ? 1 : 0}`).join('|');
  if (
    existingShell
    && existingShell.dataset.accSig === accSig
    && existingShell.dataset.catSig === catSig
  ) {
    updateHistoryResults(container, state);
    return;
  }

  lastFilterSignature = getFilterSignature(filters);
  visibleLimit = PAGE_SIZE;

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

  container.innerHTML = `
    <div id="hist-shell-root" class="form-stack" style="gap:var(--sp-3);" data-acc-sig="${escapeHtml(accSig)}" data-cat-sig="${escapeHtml(catSig)}">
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
        <button type="button" class="search-clear-btn" id="hist-clear-search" aria-label="Limpiar búsqueda" ${filters.query ? '' : 'hidden'}>${icon('x', { size: 16 })}</button>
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

      <div class="field-row-2" id="hist-custom-dates" ${filters.datePreset === 'custom' ? '' : 'hidden'}>
        <div class="field">
          <label class="field-label" for="hist-date-from">Desde</label>
          <input id="hist-date-from" type="date" value="${escapeHtml(filters.dateFrom)}" />
        </div>
        <div class="field">
          <label class="field-label" for="hist-date-to">Hasta</label>
          <input id="hist-date-to" type="date" value="${escapeHtml(filters.dateTo)}" />
        </div>
      </div>

      <div class="hist-actions-row" id="hist-actions-row">
        <div class="field" style="flex:1;min-width:0;">
          <label class="field-label" for="hist-sort">Ordenar</label>
          <select id="hist-sort" aria-label="Ordenar movimientos">
            <option value="date_desc" ${(filters.sortBy || 'date_desc') === 'date_desc' ? 'selected' : ''}>Más recientes</option>
            <option value="amount_desc" ${filters.sortBy === 'amount_desc' ? 'selected' : ''}>Mayor monto</option>
            <option value="amount_asc" ${filters.sortBy === 'amount_asc' ? 'selected' : ''}>Menor monto</option>
          </select>
        </div>
        <button type="button" class="btn btn-soft btn-sm hist-export-btn" id="hist-export-csv">
          ${icon('download', { size: 15 })}
          <span>CSV filtrado</span>
        </button>
      </div>

      <div class="summary-strip" id="hist-summary-strip" aria-label="Resumen filtrado"></div>

      <div style="display:flex;justify-content:flex-end;margin-top:-6px;">
        <button type="button" class="card-link" id="hist-reset-filters" ${hasActiveHistoryFilters(filters) ? '' : 'hidden'}>Limpiar filtros</button>
      </div>

      <div id="hist-results"></div>
    </div>
  `;

  const searchInput = container.querySelector('#hist-search');
  searchInput?.addEventListener('input', () => {
    const val = searchInput.value;
    const clearBtn = container.querySelector('#hist-clear-search');
    if (clearBtn) clearBtn.hidden = !val;
    if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(() => {
      updateHistoryFilters({ query: val });
    }, 90);
  });

  container.querySelector('#hist-clear-search')?.addEventListener('click', () => {
    if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
    if (searchInput) {
      searchInput.value = '';
      searchInput.focus();
    }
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
  container.querySelector('#hist-sort')?.addEventListener('change', (e) => {
    updateHistoryFilters({ sortBy: e.target.value });
  });
  container.querySelector('#hist-date-from')?.addEventListener('change', (e) => {
    updateHistoryFilters({ dateFrom: e.target.value });
  });
  container.querySelector('#hist-date-to')?.addEventListener('change', (e) => {
    updateHistoryFilters({ dateTo: e.target.value });
  });
  container.querySelector('#hist-reset-filters')?.addEventListener('click', () => {
    if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
    updateHistoryFilters({}, { replace: true });
  });
  container.querySelector('#hist-export-csv')?.addEventListener('click', async () => {
    if (lastFilteredForExport.length === 0) return;
    const { accountsMap, categoriesMap: cMap } = getMaps();
    const csv = exportTransactionsToCSV(lastFilteredForExport, { categoriesMap: cMap, accountsMap });
    const res = await saveOrShareTextFile(
      `mis-finanzas-filtrado-${getTodayColombia()}.csv`,
      csv,
      'text/csv;charset=utf-8',
      { title: 'Exportación filtrada Mis Finanzas' }
    );
    if (res.cancelled) return;
    showToast(
      res.shared ? 'CSV compartido' : `${lastFilteredForExport.length} mov(s). exportados a CSV`,
      { type: 'success' }
    );
  });

  updateHistoryResults(container, state);
}
