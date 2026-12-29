/**
 * Local-only salted SHA-256 PIN lock helper (Web Crypto API, zero server).
 * Blocks accidental casual viewing via a full-screen overlay and sets .app-shell inert.
 */

import { bindNumericInput } from '../ui/numeric-input.js';

function bytesToHex(bytes) {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex) {
  const clean = String(hex || '').replace(/[^0-9a-f]/gi, '');
  const out = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function isPinSupported() {
  return typeof crypto !== 'undefined' && Boolean(crypto.subtle) && typeof crypto.getRandomValues === 'function';
}

export function isValidPinFormat(pin) {
  return /^\d{4,6}$/.test(String(pin || '').trim());
}

async function derivePinHash(pin, saltHex) {
  const enc = new TextEncoder();
  const saltBytes = hexToBytes(saltHex);
  const pinBytes = enc.encode(`mis-finanzas-pin:${String(pin).trim()}`);
  const combined = new Uint8Array(saltBytes.length + pinBytes.length);
  combined.set(saltBytes, 0);
  combined.set(pinBytes, saltBytes.length);
  const digest = await crypto.subtle.digest('SHA-256', combined);
  return bytesToHex(new Uint8Array(digest));
}

export async function createPinCredentials(pin) {
  const clean = String(pin || '').trim();
  if (!isValidPinFormat(clean)) {
    throw new Error('El PIN debe tener entre 4 y 6 dígitos.');
  }
  if (!isPinSupported()) {
    throw new Error('Este navegador no soporta cifrado local para PIN.');
  }
  const saltBytes = new Uint8Array(16);
  crypto.getRandomValues(saltBytes);
  const pinSalt = bytesToHex(saltBytes);
  const pinHash = await derivePinHash(clean, pinSalt);
  return { pinSalt, pinHash };
}

export async function verifyPin(pin, pinSalt, expectedHash) {
  const clean = String(pin || '').trim();
  if (!clean || !pinSalt || !expectedHash || !isPinSupported()) return false;
  const actual = await derivePinHash(clean, pinSalt);
  if (actual.length !== expectedHash.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i += 1) {
    diff |= actual.charCodeAt(i) ^ expectedHash.charCodeAt(i);
  }
  return diff === 0;
}

let activeOverlay = null;

export function openPinLockOverlay({ expectedSalt, expectedHash, onUnlock } = {}) {
  if (activeOverlay) return activeOverlay;

  const appShell = document.querySelector('.app-shell');
  if (appShell) appShell.inert = true;

  const overlay = document.createElement('div');
  overlay.id = 'pin-lock-overlay';
  overlay.className = 'pin-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'Desbloquear Mis Finanzas');
  overlay.innerHTML = `
    <div class="pin-card">
      <h2 class="pin-title">Mis Finanzas bloqueado</h2>
      <p class="pin-sub">Ingresa tu PIN local para continuar.</p>
      <form id="pin-unlock-form" class="form-stack" novalidate>
        <div class="field">
          <label class="field-label" for="pin-unlock-input">PIN (4 a 6 dígitos)</label>
          <input
            id="pin-unlock-input"
            type="text"
            inputmode="numeric"
            pattern="[0-9]*"
            maxlength="6"
            autocomplete="off"
            autocorrect="off"
            autocapitalize="off"
            spellcheck="false"
            class="pin-input"
            placeholder="••••"
          />
        </div>
        <p class="field-error" id="pin-unlock-error" hidden></p>
        <button type="submit" class="btn btn-primary btn-block" id="pin-unlock-btn">Desbloquear</button>
      </form>
    </div>
  `;

  const input = overlay.querySelector('#pin-unlock-input');
  const errEl = overlay.querySelector('#pin-unlock-error');
  const submitBtn = overlay.querySelector('#pin-unlock-btn');
  let attempts = 0;
  let lockedUntil = 0;

  bindNumericInput(input, { mode: 'int', maxDigits: 6 });

  const close = () => {
    if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
    if (appShell) appShell.inert = false;
    activeOverlay = null;
  };

  overlay.querySelector('#pin-unlock-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const now = Date.now();
    if (now < lockedUntil) {
      const secs = Math.ceil((lockedUntil - now) / 1000);
      errEl.textContent = `Espera ${secs}s antes de intentar de nuevo.`;
      errEl.hidden = false;
      return;
    }
    const ok = await verifyPin(input.value, expectedSalt, expectedHash);
    if (ok) {
      close();
      onUnlock?.();
      return;
    }
    attempts += 1;
    input.value = '';
    if (attempts >= 5) {
      lockedUntil = Date.now() + 15_000;
      attempts = 0;
      errEl.textContent = 'Demasiados intentos. Espera 15 segundos.';
    } else {
      errEl.textContent = 'PIN incorrecto. Intenta de nuevo.';
    }
    errEl.hidden = false;
    submitBtn?.blur();
    input?.focus();
  });

  document.body.appendChild(overlay);
  requestAnimationFrame(() => input?.focus());
  activeOverlay = { close };
  return activeOverlay;
}
