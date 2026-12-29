import { escapeHtml, icon } from './icons.js';

const sheetStack = [];
let dialogCount = 0;

function syncBackgroundInert() {
  const appShell = document.querySelector('.app-shell');
  if (appShell) {
    appShell.inert = (sheetStack.length + dialogCount) > 0;
  }
}

function getFocusableElements(root) {
  if (!root) return [];
  const selector = [
    'button:not([disabled])',
    'a[href]',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
  ].join(',');
  return [...root.querySelectorAll(selector)].filter((el) => {
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  });
}

function trapTabKey(e, container) {
  if (e.key !== 'Tab') return;
  const focusables = getFocusableElements(container);
  if (focusables.length === 0) {
    e.preventDefault();
    container.focus();
    return;
  }
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  const active = document.activeElement;
  if (e.shiftKey) {
    if (active === first || active === container || !container.contains(active)) {
      e.preventDefault();
      last.focus();
    }
  } else if (active === last || !container.contains(active)) {
    e.preventDefault();
    first.focus();
  }
}

export function closeSheet() {
  const top = sheetStack[sheetStack.length - 1];
  if (top && typeof top.close === 'function') {
    top.close();
  }
}

/**
 * Open a mobile bottom sheet with slide-up animation, focus trap, inert background,
 * Escape close, swipe-down handle dismiss, and focus restoration.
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
  const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  if (!stack) {
    while (sheetStack.length > 0) {
      const prev = sheetStack[sheetStack.length - 1];
      prev.close({ silent: true, skipRestore: true });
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
    <div class="sheet" tabindex="-1">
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

  const sheetEl = backdrop.querySelector('.sheet');
  const bodyEl = backdrop.querySelector('.sheet-body');
  if (typeof content === 'string') {
    bodyEl.innerHTML = content;
  } else if (content instanceof Node) {
    bodyEl.appendChild(content);
  }

  let closed = false;
  const entry = { close: null, sheetEl, previousFocus };
  const doClose = ({ silent = false, skipRestore = false } = {}) => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKeyDown);
    const idx = sheetStack.indexOf(entry);
    if (idx !== -1) sheetStack.splice(idx, 1);
    backdrop.classList.remove('is-open');
    syncBackgroundInert();
    if (sheetStack.length === 0) {
      document.body.style.overflow = '';
    }
    const restoreFocus = () => {
      if (skipRestore || dialogCount > 0) return;
      if (sheetStack.length > 0) {
        const topSheet = sheetStack[sheetStack.length - 1];
        if (topSheet.sheetEl?.isConnected && !topSheet.sheetEl.contains(document.activeElement)) {
          topSheet.sheetEl.focus({ preventScroll: true });
        }
        return;
      }
      if (entry.previousFocus && entry.previousFocus.isConnected) {
        entry.previousFocus.focus({ preventScroll: true });
      }
    };

    if (silent) {
      if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
      restoreFocus();
    } else {
      setTimeout(() => {
        if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
      }, 220);
      if (typeof onClose === 'function') onClose();
      restoreFocus();
    }
  };
  entry.close = doClose;

  const onKeyDown = (e) => {
    if (dialogCount > 0) return;
    if (sheetStack[sheetStack.length - 1] !== entry) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      doClose();
    } else if (e.key === 'Tab') {
      trapTabKey(e, sheetEl);
    }
  };

  // Swipe-down-to-close on handle and header (ignores buttons)
  const dragHandle = backdrop.querySelector('.sheet-handle');
  const dragHeader = backdrop.querySelector('.sheet-header');
  let startY = null;
  let currentDy = 0;
  const onTouchStart = (e) => {
    if (e.target.closest('button, input, select, textarea, a')) return;
    startY = e.touches?.[0]?.clientY ?? null;
    currentDy = 0;
    if (startY !== null) sheetEl.style.transition = 'none';
  };
  const onTouchMove = (e) => {
    if (startY === null) return;
    const y = e.touches?.[0]?.clientY ?? startY;
    currentDy = Math.max(0, y - startY);
    sheetEl.style.transform = `translateY(${currentDy}px)`;
  };
  const onTouchEnd = () => {
    if (startY === null) return;
    sheetEl.style.transition = '';
    if (currentDy > 80) {
      sheetEl.style.transform = '';
      startY = null;
      currentDy = 0;
      doClose();
      return;
    }
    sheetEl.style.transform = '';
    startY = null;
    currentDy = 0;
  };
  [dragHandle, dragHeader].forEach((zone) => {
    zone?.addEventListener('touchstart', onTouchStart, { passive: true });
    zone?.addEventListener('touchmove', onTouchMove, { passive: true });
    zone?.addEventListener('touchend', onTouchEnd, { passive: true });
    zone?.addEventListener('touchcancel', onTouchEnd, { passive: true });
  });

  backdrop.querySelector('.sheet-close-btn')?.addEventListener('click', () => doClose());
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) doClose();
  });
  document.addEventListener('keydown', onKeyDown);

  document.body.appendChild(backdrop);
  document.body.style.overflow = 'hidden';
  sheetStack.push(entry);
  syncBackgroundInert();

  requestAnimationFrame(() => {
    backdrop.classList.add('is-open');
    // Keep focus inside sheet without forcibly opening iOS soft keyboard on touch devices
    if (!sheetEl.contains(document.activeElement)) {
      sheetEl.focus({ preventScroll: true });
    }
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
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogCount += 1;
    syncBackgroundInert();

    const backdrop = document.createElement('div');
    backdrop.className = 'sheet-backdrop dialog-backdrop';
    backdrop.setAttribute('role', 'alertdialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-label', title);

    backdrop.innerHTML = `
      <div class="dialog-card" tabindex="-1">
        <h2 class="dialog-title">${escapeHtml(title)}</h2>
        <p class="dialog-message">${escapeHtml(message)}</p>
        <div class="dialog-actions">
          <button type="button" class="btn btn-secondary dialog-cancel">${escapeHtml(cancelLabel)}</button>
          <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'} dialog-confirm">${escapeHtml(confirmLabel)}</button>
        </div>
      </div>
    `;

    const cardEl = backdrop.querySelector('.dialog-card');
    const cancelBtn = backdrop.querySelector('.dialog-cancel');
    let done = false;

    const finish = (result) => {
      if (done) return;
      done = true;
      document.removeEventListener('keydown', onKeyDown, true);
      dialogCount = Math.max(0, dialogCount - 1);
      syncBackgroundInert();
      backdrop.classList.remove('is-open');
      setTimeout(() => {
        if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
      }, 150);
      if (previousFocus && previousFocus.isConnected) {
        previousFocus.focus({ preventScroll: true });
      }
      resolve(result);
    };

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        finish(false);
      } else if (e.key === 'Tab') {
        trapTabKey(e, cardEl);
      }
    };

    cancelBtn?.addEventListener('click', () => finish(false));
    backdrop.querySelector('.dialog-confirm')?.addEventListener('click', () => finish(true));
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) finish(false);
    });
    document.addEventListener('keydown', onKeyDown, true);

    document.body.appendChild(backdrop);
    requestAnimationFrame(() => {
      backdrop.classList.add('is-open');
      cancelBtn?.focus({ preventScroll: true });
    });
  });
}
