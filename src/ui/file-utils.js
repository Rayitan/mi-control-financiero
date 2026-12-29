export function downloadTextFile(filename, content, mimeType = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, 1500);
}

/**
 * Use iOS/mobile Web Share Sheet when supported for files (saves directly to Files / iCloud / AirDrop),
 * falling back cleanly to browser download. Returns { ok, shared, cancelled }.
 */
export async function saveOrShareTextFile(
  filename,
  content,
  mimeType = 'text/plain;charset=utf-8',
  { title = filename } = {}
) {
  try {
    if (typeof File !== 'undefined' && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      const file = new File([content], filename, { type: mimeType });
      if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title });
        return { ok: true, shared: true, cancelled: false };
      }
    }
  } catch (err) {
    if (err?.name === 'AbortError') {
      return { ok: false, shared: false, cancelled: true };
    }
    // Fall through to standard download on share failure
  }
  downloadTextFile(filename, content, mimeType);
  return { ok: true, shared: false, cancelled: false };
}

export function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('No se pudo leer el archivo seleccionado.'));
    reader.readAsText(file, 'utf-8');
  });
}
