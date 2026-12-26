import { formatDateTimeColombia, getTodayColombia } from '../core/colombia-time.js';
import { exportTransactionsToCSV, parseTransactionsFromCSV } from '../core/csv.js';
import { formatCOP, formatInputDigitsCOP, parseSignedCOPInput } from '../core/currency.js';
import { validateBackupPayload } from '../core/validation.js';
import {
  deleteLearnedRule,
  getMaps,
  performBackupExport,
  performBackupImport,
  performCSVImport,
  resetAllData,
  updateAccountInitialBalance,
  updateSettings,
} from '../services/state.js';
import { downloadTextFile, readFileAsText } from './file-utils.js';
import { escapeHtml, icon } from './icons.js';
import { confirmDialog, openSheet } from './sheet.js';
import { showToast } from './toast.js';

function openInitialBalanceSheet(account) {
  const initialVal = Math.round(Number(account.initialBalance) || 0);
  const sheet = openSheet({
    title: `Saldo inicial: ${account.name}`,
    subtitle: 'Usa este valor para cuadrar tu saldo real al empezar a usar la app',
    content: `
      <form id="init-bal-form" class="form-stack">
        <div class="field">
          <label class="field-label" for="ib-amount">Saldo inicial (COP, admite negativo)</label>
          <input id="ib-amount" type="text" inputmode="text" value="${escapeHtml(initialVal < 0 ? '-' + formatInputDigitsCOP(String(Math.abs(initialVal))) : formatInputDigitsCOP(String(initialVal)))}" placeholder="0" />
        </div>
        <p class="field-error" id="ib-error" hidden></p>
        <button type="submit" class="btn btn-primary btn-block">Guardar saldo inicial</button>
      </form>
    `,
  });

  sheet.bodyEl.querySelector('#init-bal-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = sheet.bodyEl.querySelector('#ib-error');
    const raw = sheet.bodyEl.querySelector('#ib-amount').value.trim();
    const parsed = raw === '' ? 0 : parseSignedCOPInput(raw);
    if (Number.isNaN(parsed)) {
      errEl.textContent = 'Ingresa un número entero válido (ej: 250.000 o -50.000).';
      errEl.hidden = false;
      return;
    }
    await updateAccountInitialBalance(account.id, parsed);
    sheet.close({ silent: true });
    showToast('Saldo inicial actualizado', { type: 'success' });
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
  const swReady = typeof navigator !== 'undefined' && 'serviceWorker' in navigator && Boolean(navigator.serviceWorker.controller);
  const online = typeof navigator !== 'undefined' ? navigator.onLine : true;

  const accountBalanceRows = state.accounts.map((acc) => `
    <button type="button" class="settings-row" style="width:100%;text-align:left;" data-init-acc="${escapeHtml(acc.id)}">
      <div class="settings-row-info">
        <div class="settings-row-title">${escapeHtml(acc.name)}</div>
        <div class="settings-row-sub">Saldo inicial configurado</div>
      </div>
      <span class="amount fw-700">${escapeHtml(formatCOP(acc.initialBalance || 0, { masked }))}</span>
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

        <div class="field">
          <label class="field-label" for="set-default-acc">Cuenta predeterminada</label>
          <select id="set-default-acc">
            ${state.accounts.map((a) => `<option value="${escapeHtml(a.id)}" ${state.settings.defaultAccountId === a.id ? 'selected' : ''}>${escapeHtml(a.name)}</option>`).join('')}
          </select>
        </div>
      </div>
    </div>

    <div>
      <p class="section-label">Saldos iniciales</p>
      <div class="settings-group">${accountBalanceRows}</div>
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
        <div class="settings-row">
          <div class="settings-row-info">
            <div class="settings-row-title">Modo sin internet (PWA)</div>
            <div class="settings-row-sub">${swReady ? 'Activa y lista sin conexión' : 'Registrando caché local'} · ${online ? 'En línea' : 'Sin conexión'}</div>
          </div>
          <span class="badge ${swReady ? 'badge-ok' : 'badge-muted'}">${swReady ? 'Lista' : 'Iniciando'}</span>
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

  container.querySelector('#set-default-acc')?.addEventListener('change', (e) => {
    updateSettings({ defaultAccountId: e.target.value, lastUsedAccountId: e.target.value });
    showToast('Cuenta predeterminada actualizada');
  });

  container.querySelector('#set-reminder-days')?.addEventListener('change', (e) => {
    updateSettings({ backupReminderDays: Number(e.target.value) });
    showToast('Recordatorio actualizado');
  });

  container.querySelectorAll('[data-init-acc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const acc = state.accounts.find((a) => a.id === btn.getAttribute('data-init-acc'));
      if (acc) openInitialBalanceSheet(acc);
    });
  });

  // JSON Export
  container.querySelector('#btn-export-json')?.addEventListener('click', async () => {
    const payload = await performBackupExport();
    const today = getTodayColombia();
    downloadTextFile(
      `mis-finanzas-respaldo-${today}.json`,
      JSON.stringify(payload, null, 2),
      'application/json;charset=utf-8'
    );
    showToast('Respaldo JSON exportado', { type: 'success' });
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
  container.querySelector('#btn-export-csv')?.addEventListener('click', () => {
    const { accountsMap, categoriesMap: cMap } = getMaps();
    const csv = exportTransactionsToCSV(state.transactions, { categoriesMap: cMap, accountsMap });
    const today = getTodayColombia();
    downloadTextFile(
      `mis-finanzas-movimientos-${today}.csv`,
      csv,
      'text/csv;charset=utf-8'
    );
    showToast('Archivo CSV exportado', { type: 'success' });
  });

  // CSV Import
  const csvFileInput = container.querySelector('#file-import-csv');
  container.querySelector('#btn-import-csv')?.addEventListener('click', () => csvFileInput?.click());
  csvFileInput?.addEventListener('change', async () => {
    const file = csvFileInput.files?.[0];
    if (!file) return;
    try {
      const text = await readFileAsText(file);
      const res = parseTransactionsFromCSV(text, { categories: state.categories, accounts: state.accounts });
      if (res.transactions.length === 0) {
        showToast(res.errors[0] || 'No se encontraron movimientos válidos en el CSV', { type: 'error', duration: 5000 });
        return;
      }
      const ok = await confirmDialog({
        title: `¿Importar ${res.transactions.length} movimiento(s)?`,
        message: res.errors.length > 0
          ? `Se detectaron ${res.errors.length} fila(s) con error que se omitirán.`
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
