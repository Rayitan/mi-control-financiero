import { escapeHtml } from './icons.js';

let containerEl = null;

function ensureContainer() {
  if (!containerEl) {
    containerEl = document.getElementById('toast-container');
    if (!containerEl) {
      containerEl = document.createElement('div');
      containerEl.id = 'toast-container';
      containerEl.className = 'toast-container';
      containerEl.setAttribute('aria-live', 'polite');
      document.body.appendChild(containerEl);
    }
  }
  return containerEl;
}

/**
 * Show a temporary toast message or Undo snackbar safely above the bottom nav.
 */
export function showToast(
  message,
  {
    type = 'info',
    actionLabel = null,
    onAction = null,
    duration = 3200,
  } = {}
) {
  const root = ensureContainer();
  const el = document.createElement('div');
  el.className = `toast ${type === 'error' ? 'is-error' : type === 'success' ? 'is-success' : ''}`;
  el.setAttribute('role', 'status');
  el.innerHTML = `
    <span>${escapeHtml(message)}</span>
    ${actionLabel ? `<button type="button" class="toast-action">${escapeHtml(actionLabel)}</button>` : ''}
  `;

  let timer = null;
  const dismiss = () => {
    if (timer) clearTimeout(timer);
    if (el.parentNode) el.parentNode.removeChild(el);
  };

  if (actionLabel && typeof onAction === 'function') {
    const actionBtn = el.querySelector('.toast-action');
    actionBtn?.addEventListener('click', () => {
      dismiss();
      onAction();
    });
  }

  root.appendChild(el);
  // Keep at most 2 visible toasts
  while (root.children.length > 2) {
    root.removeChild(root.firstChild);
  }

  timer = setTimeout(dismiss, duration);
  return { dismiss };
}
