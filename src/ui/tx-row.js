import { formatCOP, formatSignedCOP } from '../core/currency.js';
import { formatFullDate } from '../core/colombia-time.js';
import { deleteTransaction, getMaps, undoDeleteTransaction } from '../services/state.js';
import { escapeHtml, icon } from './icons.js';
import { confirmDialog, openSheet } from './sheet.js';
import { showToast } from './toast.js';

export function renderTxRowHTML(tx, { accountsMap, categoriesMap, masked = false } = {}) {
  const isTransfer = tx.type === 'transfer';
  const isCardPayment = isTransfer && accountsMap[tx.toAccountId]?.kind === 'credit';
  const cat = isTransfer
    ? { name: isCardPayment ? 'Pago tarjeta' : 'Transferencia', color: isCardPayment ? '#7C3AED' : '#2563EB', icon: isCardPayment ? 'credit-card' : 'transfer' }
    : (categoriesMap[tx.categoryId] || { name: 'Sin categoría', color: '#64748B', icon: 'tag' });

  const srcName = accountsMap[tx.accountId]?.name || tx.accountId;
  const dstName = isTransfer ? (accountsMap[tx.toAccountId]?.name || tx.toAccountId) : '';
  const accountLabel = isTransfer ? `${srcName} → ${dstName}` : srcName;

  const title = tx.note?.trim() ? tx.note.trim() : cat.name;
  const metaParts = [tx.note?.trim() ? cat.name : null, accountLabel].filter(Boolean);
  const amountText = formatSignedCOP(tx.amount, tx.type, { masked });
  const amountClass = tx.type === 'income' ? 'text-income' : tx.type === 'expense' ? 'text-expense' : 'text-transfer';

  return `
    <button type="button" class="tx-row" data-tx-id="${escapeHtml(tx.id)}">
      <span class="tx-icon" style="background:${escapeHtml(cat.color)}1A;color:${escapeHtml(cat.color)}">
        ${icon(cat.icon, { size: 19 })}
      </span>
      <span class="tx-body">
        <span class="tx-title" style="display:block;">${escapeHtml(title)}</span>
        <span class="tx-meta">${escapeHtml(metaParts.join(' · '))}</span>
      </span>
      <span class="tx-amount amount ${amountClass}">${escapeHtml(amountText)}</span>
    </button>
  `;
}

export function openTransactionActions(tx, { onEdit, onDuplicate, masked = false } = {}) {
  if (!tx) return;
  const { accountsMap, categoriesMap } = getMaps();
  const isTransfer = tx.type === 'transfer';
  const isCardPayment = isTransfer && accountsMap[tx.toAccountId]?.kind === 'credit';
  const cat = isTransfer
    ? { name: isCardPayment ? 'Pago tarjeta' : 'Transferencia', color: isCardPayment ? '#7C3AED' : '#2563EB', icon: isCardPayment ? 'credit-card' : 'transfer' }
    : (categoriesMap[tx.categoryId] || { name: 'Sin categoría', color: '#64748B', icon: 'tag' });
  const srcName = accountsMap[tx.accountId]?.name || tx.accountId;
  const dstName = isTransfer ? (accountsMap[tx.toAccountId]?.name || tx.toAccountId) : '';
  const typeLabel = tx.type === 'income' ? 'Ingreso' : tx.type === 'expense' ? 'Gasto' : (isCardPayment ? 'Pago tarjeta' : 'Transferencia');
  const amountClass = tx.type === 'income' ? 'text-income' : tx.type === 'expense' ? 'text-expense' : 'text-transfer';

  const sheet = openSheet({
    title: tx.note?.trim() || cat.name,
    subtitle: `${typeLabel} · ${formatFullDate(tx.date)}`,
    content: `
      <div class="card mb-3" style="text-align:center;">
        <div class="amount fw-700 ${amountClass}" style="font-size:1.75rem;">
          ${escapeHtml(formatSignedCOP(tx.amount, tx.type, { masked }))}
        </div>
        <div class="text-muted mt-2" style="font-size:13px;">
          ${escapeHtml(cat.name)} · ${escapeHtml(isTransfer ? `${srcName} → ${dstName}` : srcName)}
        </div>
      </div>
      <div class="action-list">
        <button type="button" class="action-btn" id="tx-action-edit">
          ${icon('edit', { size: 19 })}
          <span>Editar movimiento</span>
        </button>
        <button type="button" class="action-btn" id="tx-action-duplicate">
          ${icon('copy', { size: 19 })}
          <span>Duplicar movimiento</span>
        </button>
        <button type="button" class="action-btn is-danger" id="tx-action-delete">
          ${icon('trash', { size: 19 })}
          <span>Borrar movimiento</span>
        </button>
      </div>
    `,
  });

  sheet.bodyEl.querySelector('#tx-action-edit')?.addEventListener('click', () => {
    sheet.close({ silent: true });
    onEdit?.(tx);
  });

  sheet.bodyEl.querySelector('#tx-action-duplicate')?.addEventListener('click', () => {
    sheet.close({ silent: true });
    onDuplicate?.(tx);
  });

  sheet.bodyEl.querySelector('#tx-action-delete')?.addEventListener('click', async () => {
    const confirmed = await confirmDialog({
      title: '¿Borrar este movimiento?',
      message: `Se eliminará "${tx.note?.trim() || cat.name}" por ${formatCOP(tx.amount, { masked })}. Podrás deshacerlo enseguida.`,
      confirmLabel: 'Borrar',
      cancelLabel: 'Cancelar',
      danger: true,
    });
    if (!confirmed) return;
    sheet.close({ silent: true });
    const removed = await deleteTransaction(tx.id);
    if (removed) {
      showToast('Movimiento eliminado', {
        duration: 6000,
        actionLabel: 'Deshacer',
        onAction: async () => {
          const restored = await undoDeleteTransaction(removed.id);
          if (restored) showToast('Movimiento restaurado', { type: 'success' });
        },
      });
    }
  });
}
