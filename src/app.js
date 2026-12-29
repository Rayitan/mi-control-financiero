import {
  getState,
  initializeAppState,
  setActiveTab,
  setStoragePersistence,
  setSwUpdateWaiting,
  subscribe,
  togglePrivacyMode,
  updateSettings,
} from './services/state.js';
import { openPinLockOverlay } from './services/pin-lock.js';
import { checkAndRequestStoragePersistence } from './services/storage-persistence.js';
import { icon } from './ui/icons.js';
import { openQuickAddSheet } from './ui/quick-add.js';
import { renderBudget } from './ui/view-budget.js';
import { renderDashboard, updateDashboardFilteredCharts } from './ui/view-dashboard.js';
import { renderHistory, updateHistoryResults } from './ui/view-history.js';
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
let userClickedUpdate = false;
let lastUpdateCheckAt = 0;
let sessionLocked = false;

function applyTheme(theme) {
  const safeTheme = theme === 'light' || theme === 'dark' ? theme : 'system';
  document.documentElement.setAttribute('data-theme', safeTheme);

  const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const isDark = safeTheme === 'dark' || (safeTheme === 'system' && prefersDark);
  const metaTheme = document.getElementById('meta-theme-color');
  document.documentElement.setAttribute('data-resolved-theme', isDark ? 'dark' : 'light');
  if (metaTheme) {
    metaTheme.setAttribute('content', isDark ? '#0B0F14' : '#0B7055');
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

  document.getElementById('btn-sw-update')?.addEventListener('click', async () => {
    userClickedUpdate = true;
    const worker = waitingWorker
      || (await navigator.serviceWorker?.getRegistration?.('./'))?.waiting
      || null;
    if (worker) {
      waitingWorker = worker;
      worker.postMessage({ type: 'SKIP_WAITING' });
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
    if (userClickedUpdate || waitingWorker) {
      reloadingForUpdate = true;
      window.location.reload();
    }
  });

  const startRegistration = () => {
    navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' })
      .then((reg) => {
        if (reg.waiting && navigator.serviceWorker.controller) {
          showUpdateBanner(reg.waiting);
        }

        const watchInstalling = (worker) => {
          if (!worker) return;
          worker.addEventListener('statechange', () => {
            if (worker.state === 'installed' && navigator.serviceWorker.controller) {
              updateDismissed = false;
              showUpdateBanner(worker);
            }
          });
        };

        if (reg.installing) watchInstalling(reg.installing);
        reg.addEventListener('updatefound', () => watchInstalling(reg.installing));

        const checkUpdate = (force = false) => {
          if (!navigator.onLine) return;
          const now = Date.now();
          if (!force && now - lastUpdateCheckAt < 10_000) return;
          lastUpdateCheckAt = now;
          reg.update().catch(() => {});
        };

        // Check right after boot, then on every iOS PWA resume / visibility / focus / reconnect
        checkUpdate(true);
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') checkUpdate(false);
        });
        window.addEventListener('pageshow', () => checkUpdate(false));
        window.addEventListener('focus', () => checkUpdate(false));
        window.addEventListener('online', () => checkUpdate(true));
      })
      .catch((err) => {
        console.warn('Service Worker no registrado:', err);
      });
  };

  if (document.readyState === 'complete') {
    startRegistration();
  } else {
    window.addEventListener('load', startRegistration, { once: true });
  }
}

function handleLaunchShortcut() {
  try {
    const params = new URLSearchParams(window.location.search);
    const action = params.get('action');
    if (action !== 'add' && action !== 'voice') return;
    params.delete('action');
    const cleanSearch = params.toString();
    const cleanUrl = `${window.location.pathname}${cleanSearch ? `?${cleanSearch}` : ''}${window.location.hash}`;
    window.history.replaceState(null, '', cleanUrl);
    setTimeout(() => {
      openQuickAddSheet({ mode: action === 'voice' ? 'voice' : 'manual' });
    }, 60);
  } catch {
    // Ignore malformed query
  }
}

function maybeShowPinLock(state) {
  if (!state?.settings?.pinEnabled || !state?.settings?.pinHash || !state?.settings?.pinSalt) {
    sessionLocked = false;
    return;
  }
  if (!sessionLocked) return;
  openPinLockOverlay({
    expectedSalt: state.settings.pinSalt,
    expectedHash: state.settings.pinHash,
    onUnlock: () => { sessionLocked = false; },
  });
}

async function boot() {
  applyTheme(getState().settings.theme);
  populateNavIcons();
  bindNavigation();
  registerServiceWorker();

  subscribe((state, reason) => {
    if (reason === 'swUpdate') return;
    const mainEl = document.getElementById('app-main');
    if (reason === 'storagePersistence') {
      if (state.activeTab === 'ajustes') renderActiveView(state);
      return;
    }
    if (reason === 'dashboardFilters' && state.activeTab === 'inicio' && mainEl && updateDashboardFilteredCharts(mainEl, state)) {
      return;
    }
    if (reason === 'filters' && state.activeTab === 'historial' && mainEl && updateHistoryResults(mainEl, state)) {
      return;
    }
    applyTheme(state.settings.theme);
    renderChrome(state);
    renderActiveView(state);
  });

  document.addEventListener('visibilitychange', () => {
    const s = getState();
    if (!s.ready) return;
    if (document.visibilityState === 'hidden') {
      if (s.settings.autoPrivacyOnHide && !s.settings.privacyMode) {
        updateSettings({ privacyMode: true }).catch(() => {});
      }
      if (s.settings.pinEnabled && s.settings.pinHash) {
        sessionLocked = true;
      }
    } else if (document.visibilityState === 'visible') {
      maybeShowPinLock(getState());
    }
  });

  try {
    await initializeAppState();
    const initialState = getState();
    if (initialState.settings.pinEnabled && initialState.settings.pinHash) {
      sessionLocked = true;
      maybeShowPinLock(initialState);
    }
    handleLaunchShortcut();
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
