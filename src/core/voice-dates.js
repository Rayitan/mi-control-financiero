import {
  SPANISH_MONTH_INDEX,
  addDays,
  daysInMonth,
  getColombiaDateParts,
  getLastWeekdayDate,
  isValidISODate,
} from './colombia-time.js';
import {
  SPANISH_NUM_PHRASE,
  UNITS,
  parseSpanishUnder1000,
  stripAccents,
} from './voice-amounts.js';

const WEEKDAY_MAP = {
  domingo: 0,
  lunes: 1,
  martes: 2,
  miercoles: 3,
  jueves: 4,
  viernes: 5,
  sabado: 6,
};

export function extractDateFromText(text, now = new Date()) {
  const parts = getColombiaDateParts(now);
  const today = parts.isoDate;
  let cleaned = String(text || '');
  let foundDate = null;
  let explicit = false;

  const consume = (re, resolveFn) => {
    if (foundDate) return;
    const match = re.exec(cleaned);
    if (match) {
      const candidate = resolveFn(match);
      if (candidate && isValidISODate(candidate)) {
        foundDate = candidate;
        explicit = true;
        cleaned = (cleaned.slice(0, match.index) + ' ' + cleaned.slice(match.index + match[0].length))
          .replace(/\s+/g, ' ')
          .trim();
      }
    }
  };

  consume(/\b(\d{4})-(\d{2})-(\d{2})\b/, (m) => `${m[1]}-${m[2]}-${m[3]}`);

  consume(/\b(?:el\s+)?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/i, (m) => {
    const day = Number(m[1]);
    const month = Number(m[2]);
    let year = m[3] ? Number(m[3]) : parts.year;
    if (year < 100) year += 2000;
    const iso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (!m[3] && isValidISODate(iso) && iso > today) {
      return `${String(year - 1).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
    return iso;
  });

  const monthNames = Object.keys(SPANISH_MONTH_INDEX).join('|');
  consume(
    new RegExp(`\\b(?:el\\s+)?(\\d{1,2})\\s+de\\s+(${monthNames})(?:\\s+(?:de|del)\\s+(\\d{4}))?\\b`, 'i'),
    (m) => {
      const day = Number(m[1]);
      const month = SPANISH_MONTH_INDEX[stripAccents(m[2]).toLowerCase()];
      const year = m[3] ? Number(m[3]) : parts.year;
      if (!month || day < 1 || day > daysInMonth(year, month)) return null;
      const iso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      if (!m[3] && iso > today) {
        return `${String(year - 1).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      }
      return iso;
    }
  );

  consume(/\bhace\s+(\d+|un|uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)\s+semanas?\b/i, (m) => {
    const raw = stripAccents(m[1]).toLowerCase();
    const num = /^\d+$/.test(raw) ? Number(raw) : (UNITS[raw] ?? 0);
    return num > 0 && num <= 52 ? addDays(today, -num * 7) : null;
  });

  consume(
    new RegExp(`\\bhace\\s+(\\d+|${SPANISH_NUM_PHRASE})\\s+d[ií]as?\\b`, 'i'),
    (m) => {
      const raw = stripAccents(m[1]).toLowerCase();
      const num = /^\d+$/.test(raw) ? Number(raw) : (parseSpanishUnder1000(raw) ?? 0);
      return num > 0 && num <= 365 ? addDays(today, -num) : null;
    }
  );

  consume(/\b(?:antier|anteayer)\b/i, () => addDays(today, -2));
  consume(/\b(?:ayer|anoche)\b/i, () => addDays(today, -1));
  consume(/\b(?:hoy|ahorita)\b/i, () => today);

  consume(
    /\b(?:el\s+(?:pasado\s+)?)?(lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo)\b/i,
    (m) => {
      const wd = WEEKDAY_MAP[stripAccents(m[1]).toLowerCase()];
      return wd !== undefined ? getLastWeekdayDate(wd, now) : null;
    }
  );

  if (!foundDate) {
    const billDayRe = /\b(?:recibos?|facturas?|cuotas?)(?:\s+[^\s,.;:!?]+){0,6}\s+((?:del|el)\s+(\d{1,2}))\b(?!\s*(?:\/|mil(?:es)?|lu(?:ca|quita)s?|barras?|pesos?|cop|k|m|mill[oó]n(?:es)?|palos?)\b)/i;
    const m = billDayRe.exec(cleaned);
    if (m) {
      const day = Number(m[2]);
      const candidate = resolveDayOfMonthDate(day, parts, today);
      if (candidate) {
        foundDate = candidate;
        explicit = true;
        const innerStart = m.index + m[0].lastIndexOf(m[1]);
        const innerEnd = innerStart + m[1].length;
        cleaned = (cleaned.slice(0, innerStart) + ' ' + cleaned.slice(innerEnd))
          .replace(/\s+/g, ' ')
          .trim();
      }
    }
  }

  return {
    date: foundDate || today,
    explicit,
    cleanedText: cleaned,
  };
}

function resolveDayOfMonthDate(day, parts, today) {
  if (!Number.isInteger(day) || day < 1 || day > 31) return null;
  let y = parts.year;
  let m = parts.month;
  for (let offset = 0; offset <= 3; offset += 1) {
    if (day <= daysInMonth(y, m)) {
      const iso = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      if (iso <= today) return iso;
    }
    m -= 1;
    if (m < 1) {
      m = 12;
      y -= 1;
    }
  }
  return null;
}

