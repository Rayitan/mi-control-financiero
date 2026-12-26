/**
 * Thin Web Speech API wrapper tuned for es-CO with clear fallback signals
 * for iPhone Safari / standalone PWA environments where mic access may fail.
 */

function getSpeechConstructor() {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

export function isSpeechSupported() {
  return Boolean(getSpeechConstructor());
}

const ERROR_MESSAGES = {
  'not-allowed': 'El permiso de micrófono fue denegado. Usa el micrófono del teclado del iPhone en el campo de texto.',
  'service-not-allowed': 'El dictado del navegador no está disponible aquí. Toca el campo de texto y usa el micrófono del teclado del iPhone.',
  'audio-capture': 'No se detectó micrófono. Usa el campo de texto con el dictado del teclado.',
  network: 'El dictado por voz del navegador requiere conexión. Escribe o usa el dictado del teclado.',
  'no-speech': 'No escuché ningún movimiento. Intenta de nuevo o usa el campo de texto.',
  aborted: 'Dictado detenido.',
};

export function createSpeechController({ onStart, onInterim, onFinal, onError, onEnd } = {}) {
  const SpeechCtor = getSpeechConstructor();
  let recognition = null;
  let active = false;
  let finalTranscript = '';

  function stop() {
    if (recognition && active) {
      try {
        recognition.stop();
      } catch {
        // Ignore double-stop errors
      }
    }
    active = false;
  }

  function start() {
    if (!SpeechCtor) {
      onError?.({
        code: 'unsupported',
        message: 'Este navegador no soporta dictado directo. Usa el micrófono del teclado del iPhone en el campo de texto.',
        shouldFallbackToKeyboard: true,
      });
      return false;
    }

    stop();
    finalTranscript = '';

    try {
      recognition = new SpeechCtor();
      recognition.lang = 'es-CO';
      recognition.interimResults = true;
      recognition.continuous = false;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        active = true;
        onStart?.();
      };

      recognition.onresult = (event) => {
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const result = event.results[i];
          const text = result[0]?.transcript || '';
          if (result.isFinal) {
            finalTranscript += (finalTranscript ? ' ' : '') + text.trim();
          } else {
            interim += text;
          }
        }
        if (interim.trim()) {
          onInterim?.((finalTranscript ? `${finalTranscript} ` : '') + interim.trim());
        }
        if (finalTranscript.trim()) {
          onFinal?.(finalTranscript.trim());
        }
      };

      recognition.onerror = (event) => {
        const code = event?.error || 'unknown';
        const message = ERROR_MESSAGES[code]
          || 'No se pudo iniciar el micrófono. Escribe o usa el dictado del teclado del iPhone.';
        active = false;
        onError?.({
          code,
          message,
          shouldFallbackToKeyboard: code !== 'aborted' && code !== 'no-speech',
        });
      };

      recognition.onend = () => {
        active = false;
        onEnd?.(finalTranscript.trim());
      };

      recognition.start();
      return true;
    } catch {
      active = false;
      onError?.({
        code: 'init-error',
        message: 'No se pudo activar el micrófono. Usa el campo de texto con el dictado del teclado del iPhone.',
        shouldFallbackToKeyboard: true,
      });
      return false;
    }
  }

  return {
    start,
    stop,
    isActive: () => active,
    supported: Boolean(SpeechCtor),
  };
}
