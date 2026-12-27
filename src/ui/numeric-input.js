import { formatInputDigitsCOP, sanitizeDigitsOnly } from '../core/currency.js';

function countDigitsBefore(str, index) {
  if (typeof index !== 'number' || index <= 0) return 0;
  let count = 0;
  const limit = Math.min(index, str.length);
  for (let i = 0; i < limit; i += 1) {
    const code = str.charCodeAt(i);
    if (code >= 48 && code <= 57) count += 1;
  }
  return count;
}

function caretPositionAfterDigits(formatted, targetDigitCount) {
  if (targetDigitCount <= 0) return 0;
  let seen = 0;
  for (let i = 0; i < formatted.length; i += 1) {
    const code = formatted.charCodeAt(i);
    if (code >= 48 && code <= 57) {
      seen += 1;
      if (seen >= targetDigitCount) return i + 1;
    }
  }
  return formatted.length;
}

/**
 * Enforce strict digits-only numeric input across keyboard typing, paste, drop, and dictation.
 * mode: 'cop' formats thousands with dots; 'int' keeps raw digits only.
 */
export function bindNumericInput(input, { mode = 'cop', maxDigits = 12, onChange = null } = {}) {
  if (!input) return null;

  input.setAttribute('type', 'text');
  input.setAttribute('inputmode', 'numeric');
  input.setAttribute('pattern', '[0-9]*');
  input.setAttribute('autocomplete', 'off');
  input.setAttribute('autocorrect', 'off');
  input.setAttribute('autocapitalize', 'off');
  input.setAttribute('spellcheck', 'false');

  const formatValue = (digits) => (
    mode === 'cop' ? formatInputDigitsCOP(digits, { maxDigits }) : digits
  );

  const applyValue = (rawValue, { preserveCaret = false, prevCaret = null, prevText = '' } = {}) => {
    const digitsBefore = preserveCaret && typeof prevCaret === 'number'
      ? countDigitsBefore(prevText, prevCaret)
      : null;

    const digits = sanitizeDigitsOnly(rawValue, { maxDigits, stripLeadingZeros: true });
    const formatted = formatValue(digits);

    if (input.value !== formatted) {
      input.value = formatted;
    }

    if (preserveCaret && document.activeElement === input && digitsBefore !== null) {
      const nextCaret = caretPositionAfterDigits(formatted, digitsBefore);
      try {
        input.setSelectionRange(nextCaret, nextCaret);
      } catch {
        // Ignore on unsupported input types
      }
    }

    onChange?.(digits, formatted);
    return { digits, formatted };
  };

  const spliceDigits = (rawIncoming) => {
    const incomingDigits = String(rawIncoming ?? '').replace(/\D+/g, '');
    if (!incomingDigits) return;
    const current = input.value || '';
    const start = typeof input.selectionStart === 'number' ? input.selectionStart : current.length;
    const end = typeof input.selectionEnd === 'number' ? input.selectionEnd : current.length;
    const prefix = current.slice(0, start);
    const suffix = current.slice(end);
    const combined = `${prefix}${incomingDigits}${suffix}`;
    const targetDigits = countDigitsBefore(prefix, prefix.length) + incomingDigits.length;
    const digits = sanitizeDigitsOnly(combined, { maxDigits, stripLeadingZeros: true });
    const formatted = formatValue(digits);
    input.value = formatted;
    if (document.activeElement === input) {
      const nextCaret = caretPositionAfterDigits(formatted, targetDigits);
      try {
        input.setSelectionRange(nextCaret, nextCaret);
      } catch {
        // Ignore on unsupported input types
      }
    }
    onChange?.(digits, formatted);
  };

  const onKeyDown = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (typeof e.key === 'string' && e.key.length === 1 && !/^[0-9]$/.test(e.key)) {
      e.preventDefault();
    }
  };

  const onBeforeInput = (e) => {
    const type = e.inputType || '';
    if (type.startsWith('delete') || type.startsWith('history')) return;
    if (
      typeof e.data === 'string'
      && e.data.length > 0
      && (
        type === 'insertText'
        || type === 'insertReplacementText'
        || type === 'insertFromPaste'
        || type === 'insertFromDrop'
      )
    ) {
      if (!/[0-9]/.test(e.data)) {
        e.preventDefault();
        return;
      }
      if (/[^0-9]/.test(e.data)) {
        e.preventDefault();
        spliceDigits(e.data);
      }
    }
  };

  const onPaste = (e) => {
    e.preventDefault();
    const pasted = e.clipboardData?.getData('text') || '';
    spliceDigits(pasted);
  };

  const onDrop = (e) => {
    e.preventDefault();
    const dropped = e.dataTransfer?.getData('text/plain') || '';
    spliceDigits(dropped);
  };

  const onSanitizeEvent = () => {
    const prevText = input.value;
    applyValue(prevText, {
      preserveCaret: true,
      prevCaret: input.selectionStart,
      prevText,
    });
  };

  input.addEventListener('keydown', onKeyDown);
  input.addEventListener('beforeinput', onBeforeInput);
  input.addEventListener('paste', onPaste);
  input.addEventListener('drop', onDrop);
  input.addEventListener('input', onSanitizeEvent);
  input.addEventListener('compositionend', onSanitizeEvent);
  input.addEventListener('change', onSanitizeEvent);

  // Normalize any initial value
  applyValue(input.value, { preserveCaret: false });

  return {
    setValue(raw) {
      return applyValue(raw, { preserveCaret: false });
    },
    destroy() {
      input.removeEventListener('keydown', onKeyDown);
      input.removeEventListener('beforeinput', onBeforeInput);
      input.removeEventListener('paste', onPaste);
      input.removeEventListener('drop', onDrop);
      input.removeEventListener('input', onSanitizeEvent);
      input.removeEventListener('compositionend', onSanitizeEvent);
      input.removeEventListener('change', onSanitizeEvent);
    },
  };
}
