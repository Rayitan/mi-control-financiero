import {
  getState,
  initializeAppState,
  setActiveTab,
  setStoragePersistence,
  setSwUpdateWaiting,
  subscribe,
  togglePrivacyMode,
} from './services/state.js';
import { checkAndRequestStoragePersistence } from './services/storage-persistence.js';
import { icon } from './ui/icons.js';
import { openQuickAddSheet } from './ui/quick-add.js';
import { renderBudget } from './ui/view-budget.js';
import { renderDashboard } from './ui/view-dashboard.js';
import { renderHistory } from './ui/view-history.js';
import { renderSettings } from './ui/view-settings.js';

const TAB_TITLES = {
  inicio: 'Mis Finanzas',
  historial: 'Historial',
  presupuesto: 'Presupuesto',
  ajustes: 'Ajustes',
};

let waitingWorker = null;
let reloadingForUpdate = false;
let updateDismissed = false;

function applyTheme(theme) {
  const safeTheme = theme === 'light' || theme === 'dark' ? theme : 'system';
  document.documentElement.setAttribute('data-theme', safeTheme);

  const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const isDark = safeTheme === 'dark' || (safeTheme === 'system' && prefersDark);
  const metaTheme = document.getElementById('meta-theme-color');
  if (metaTheme) {
    metaTheme.setAttribute('content', isDark ? '#0B0F14' : '#0D7C5F');
  }
}

function showUpdateBanner(worker) {
  waitingWorker = worker || waitingWorker;
  setSwUpdateWaiting(true);
  if (updateDismissed) return;
  const banner = document.getElementById('sw-update-banner');
  if (banner) banner.hidden = false;
}

function renderChrome(state) {
  const titleEl = document.getElementById('header-title');
  if (titleEl) {
    titleEl.textContent = TAB_TITLES[state.activeTab] || 'Mis Finanzas';
  }

  const offlineBadge = document.getElementById('header-offline-badge');
  if (offlineBadge) {
    offlineBadge.hidden = navigator.onLine;
  }

  const privacyBtn = document.getElementById('btn-privacy-toggle');
  if (privacyBtn) {
    const masked = Boolean(state.settings.privacyMode);
    privacyBtn.classList.toggle('is-active', masked);
    privacyBtn.setAttribute('aria-pressed', String(masked));
    privacyBtn.setAttribute('aria-label', masked ? 'Mostrar montos' : 'Ocultar montos');
    privacyBtn.innerHTML = icon(masked ? 'eye-off' : 'eye', { size: 20 });
  }

  document.querySelectorAll('[data-nav-tab]').forEach((btn) => {
    const isActive = btn.getAttribute('data-nav-tab') === state.activeTab;
    btn.classList.toggle('is-active', isActive);
    btn.setAttribute('aria-current', isActive ? 'page' : 'false');
  });
}

function renderActiveView(state) {
  const mainEl = document.getElementById('app-main');
  if (!mainEl) return;

  if (state.activeTab === 'inicio') renderDashboard(mainEl, state);
  else if (state.activeTab === 'historial') renderHistory(mainEl, state);
  else if (state.activeTab === 'presupuesto') renderBudget(mainEl, state);
  else if (state.activeTab === 'ajustes') renderSettings(mainEl, state);
}

function bindNavigation() {
  document.querySelectorAll('[data-nav-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.getAttribute('data-nav-tab');
      if (tab) {
        setActiveTab(tab);
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
    });
  });

  document.getElementById('nav-add')?.addEventListener('click', () => {
    openQuickAddSheet({ mode: 'manual' });
  });

  document.getElementById('btn-privacy-toggle')?.addEventListener('click', () => {
    togglePrivacyMode();
  });

  document.getElementById('btn-sw-update')?.addEventListener('click', () => {
    if (waitingWorker) {
      waitingWorker.postMessage({ type: 'SKIP_WAITING' });
    } else {
      window.location.reload();
    }
  });

  document.getElementById('btn-sw-dismiss')?.addEventListener('click', () => {
    updateDismissed = true;
    const banner = document.getElementById('sw-update-banner');
    if (banner) banner.hidden = true;
  });

  window.addEventListener('online', () => renderChrome(getState()));
  window.addEventListener('offline', () => renderChrome(getState()));

  if (window.matchMedia) {
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      applyTheme(getState().settings.theme);
    });
  }
}

function populateNavIcons() {
  const map = {
    'icon-nav-inicio': 'home',
    'icon-nav-historial': 'list',
    'icon-nav-add': 'plus',
    'icon-nav-presupuesto': 'pie-chart',
    'icon-nav-ajustes': 'settings',
  };
  for (const [id, name] of Object.entries(map)) {
    const el = document.getElementById(id);
    if (el) el.innerHTML = icon(name, { size: name === 'plus' ? 26 : 22 });
  }
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloadingForUpdate) return;
    if (waitingWorker) {
      reloadingForUpdate = true;
      window.location.reload();
    }
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' })
      .then((reg) => {
        if (reg.waiting && navigator.serviceWorker.controller) {
          showUpdateBanner(reg.waiting);
        }

        reg.addEventListener('updatefound', () => {
          const worker = reg.installing;
          if (!worker) return;
          worker.addEventListener('statechange', () => {
            if (worker.state === 'installed' && navigator.serviceWorker.controller) {
              updateDismissed = false;
              showUpdateBanner(worker);
            }
          });
        });

        // Promptly check for updates when user returns to the app or regains connectivity
        const checkUpdate = () => {
          if (navigator.onLine) reg.update().catch(() => {});
        };
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') checkUpdate();
        });
        window.addEventListener('online', checkUpdate);
      })
      .catch((err) => {
        console.warn('Service Worker no registrado:', err);
      });
  });
}

async function boot() {
  populateNavIcons();
  bindNavigation();
  registerServiceWorker();

  subscribe((state) => {
    applyTheme(state.settings.theme);
    renderChrome(state);
    renderActiveView(state);
  });

  try {
    await initializeAppState();
    const persistInfo = await checkAndRequestStoragePersistence();
    setStoragePersistence(persistInfo);
  } catch (err) {
    console.error('Error inicializando Mis Finanzas:', err);
    const mainEl = document.getElementById('app-main');
    if (mainEl) {
      mainEl.innerHTML = `
        <div class="card">
          <div class="empty-state">
            <p class="empty-title">No se pudo abrir el almacenamiento local</p>
            <p class="empty-desc">Verifica que el modo privado no bloquee IndexedDB e intenta recargar la página.</p>
          </div>
        </div>
      `;
    }
  }
}

boot();
