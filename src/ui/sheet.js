import { escapeHtml, icon } from './icons.js';

const sheetStack = [];

export function closeSheet() {
  const top = sheetStack[sheetStack.length - 1];
  if (top && typeof top.close === 'function') {
    top.close();
  }
}

/**
 * Open a mobile bottom sheet with smooth slide-up animation.
 * Returns { close, bodyEl, backdrop }.
 */
export function openSheet({
  title = '',
  subtitle = '',
  content = '',
  onClose = null,
  id = '',
  stack = false,
} = {}) {
  if (!stack) {
    while (sheetStack.length > 0) {
      const prev = sheetStack[sheetStack.length - 1];
      prev.close({ silent: true });
    }
  }

  const backdrop = document.createElement('div');
  backdrop.className = 'sheet-backdrop';
  if (id) backdrop.id = id;
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', title || 'Panel');
  backdrop.style.zIndex = String(60 + sheetStack.length * 5);

  backdrop.innerHTML = `
    <div class="sheet">
      <div class="sheet-handle" aria-hidden="true"></div>
      <div class="sheet-header">
        <div class="sheet-title-wrap">
          <h2 class="sheet-title">${escapeHtml(title)}</h2>
          ${subtitle ? `<p class="sheet-subtitle">${escapeHtml(subtitle)}</p>` : ''}
        </div>
        <button type="button" class="icon-btn sheet-close-btn" aria-label="Cerrar">
          ${icon('x', { size: 18 })}
        </button>
      </div>
      <div class="sheet-body"></div>
    </div>
  `;

  const bodyEl = backdrop.querySelector('.sheet-body');
  if (typeof content === 'string') {
    bodyEl.innerHTML = content;
  } else if (content instanceof Node) {
    bodyEl.appendChild(content);
  }

  let closed = false;
  const entry = { close: null };
  const doClose = ({ silent = false } = {}) => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKeyDown);
    const idx = sheetStack.indexOf(entry);
    if (idx !== -1) sheetStack.splice(idx, 1);
    backdrop.classList.remove('is-open');
    if (sheetStack.length === 0) {
      document.body.style.overflow = '';
    }
    if (silent) {
      if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
    } else {
      setTimeout(() => {
        if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
      }, 220);
      if (typeof onClose === 'function') onClose();
    }
  };
  entry.close = doClose;

  const onKeyDown = (e) => {
    if (e.key === 'Escape' && sheetStack[sheetStack.length - 1] === entry) {
      doClose();
    }
  };

  backdrop.querySelector('.sheet-close-btn')?.addEventListener('click', () => doClose());
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) doClose();
  });
  document.addEventListener('keydown', onKeyDown);

  document.body.appendChild(backdrop);
  document.body.style.overflow = 'hidden';
  sheetStack.push(entry);

  requestAnimationFrame(() => {
    backdrop.classList.add('is-open');
  });

  return { close: doClose, bodyEl, backdrop };
}

/**
 * Custom confirmation modal (replaces native window.confirm for iOS standalone PWA compatibility).
 */
export function confirmDialog({
  title = '¿Confirmar acción?',
  message = '',
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  danger = false,
} = {}) {
  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.className = 'sheet-backdrop dialog-backdrop';
    backdrop.setAttribute('role', 'alertdialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-label', title);

    backdrop.innerHTML = `
      <div class="dialog-card">
        <h2 class="dialog-title">${escapeHtml(title)}</h2>
        <p class="dialog-message">${escapeHtml(message)}</p>
        <div class="dialog-actions">
          <button type="button" class="btn btn-secondary dialog-cancel">${escapeHtml(cancelLabel)}</button>
          <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'} dialog-confirm">${escapeHtml(confirmLabel)}</button>
        </div>
      </div>
    `;

    let done = false;
    const finish = (result) => {
      if (done) return;
      done = true;
      backdrop.classList.remove('is-open');
      setTimeout(() => {
        if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
      }, 150);
      resolve(result);
    };

    backdrop.querySelector('.dialog-cancel')?.addEventListener('click', () => finish(false));
    backdrop.querySelector('.dialog-confirm')?.addEventListener('click', () => finish(true));
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) finish(false);
    });

    document.body.appendChild(backdrop);
    requestAnimationFrame(() => backdrop.classList.add('is-open'));
  });
}
