/**
 * Requests persistent browser storage (navigator.storage.persist()) so Safari/iOS
 * and Chromium reduce the risk of evicting IndexedDB data.
 */

export async function checkAndRequestStoragePersistence(
  nav = typeof navigator !== 'undefined' ? navigator : null
) {
  if (!nav || !nav.storage) {
    return {
      supported: false,
      persisted: false,
      status: 'unsupported',
      usageBytes: null,
      quotaBytes: null,
    };
  }

  let persisted = false;
  try {
    if (typeof nav.storage.persisted === 'function') {
      persisted = Boolean(await nav.storage.persisted());
    }
    if (!persisted && typeof nav.storage.persist === 'function') {
      persisted = Boolean(await nav.storage.persist());
    }
  } catch {
    persisted = false;
  }

  let usageBytes = null;
  let quotaBytes = null;
  try {
    if (typeof nav.storage.estimate === 'function') {
      const est = await nav.storage.estimate();
      if (Number.isFinite(est?.usage)) usageBytes = est.usage;
      if (Number.isFinite(est?.quota)) quotaBytes = est.quota;
    }
  } catch {
    // Optional estimate
  }

  return {
    supported: true,
    persisted,
    status: persisted ? 'persisted' : 'not_persisted',
    usageBytes,
    quotaBytes,
  };
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatStorageStatus(info = {}) {
  const usageSuffix = Number.isFinite(info.usageBytes)
    ? ` · Uso aprox.: ${formatBytes(info.usageBytes)}`
    : '';

  if (info.status === 'checking') {
    return {
      badgeText: 'Verificando',
      badgeClass: 'badge-muted',
      detailText: 'Comprobando protección del almacenamiento local...',
    };
  }

  if (info.status === 'persisted') {
    return {
      badgeText: 'Protegido',
      badgeClass: 'badge-ok',
      detailText: `Almacenamiento persistente activo en este navegador${usageSuffix}.`,
    };
  }

  if (info.status === 'not_persisted') {
    return {
      badgeText: 'Estándar',
      badgeClass: 'badge-warning',
      detailText: `El navegador aún puede liberar datos si falta espacio${usageSuffix}. Haz respaldos JSON y agrega la app a la pantalla de inicio.`,
    };
  }

  return {
    badgeText: 'No soportado',
    badgeClass: 'badge-muted',
    detailText: 'Este navegador no reporta persistencia automática; realiza respaldos JSON frecuentes.',
  };
}
