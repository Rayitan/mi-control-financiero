export const COLOMBIA_TZ = 'America/Bogota';
export const COLOMBIA_OFFSET = '-05:00';

const MONTH_NAMES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

const MONTH_NAMES_SHORT = [
  'ene', 'feb', 'mar', 'abr', 'may', 'jun',
  'jul', 'ago', 'sep', 'oct', 'nov', 'dic',
];

const WEEKDAY_NAMES_SHORT = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

const colombiaFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: COLOMBIA_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

function pad2(num) {
  return String(num).padStart(2, '0');
}

function pad4(num) {
  return String(num).padStart(4, '0');
}

/**
 * Extract date/time parts strictly in America/Bogota (UTC-5).
 */
export function getColombiaDateParts(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const parts = colombiaFormatter.formatToParts(d);
  const map = {};
  for (const part of parts) {
    if (part.type !== 'literal') map[part.type] = part.value;
  }
  const hour = map.hour === '24' ? '00' : map.hour;
  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  const utcMid = new Date(Date.UTC(year, month - 1, day));
  return {
    year,
    month,
    day,
    hour: Number(hour),
    minute: Number(map.minute),
    second: Number(map.second),
    weekday: utcMid.getUTCDay(), // 0 = Sun .. 6 = Sat
    isoDate: `${pad4(year)}-${pad2(month)}-${pad2(day)}`,
    monthKey: `${pad4(year)}-${pad2(month)}`,
    isoTime: `${hour}:${map.minute}:${map.second}`,
  };
}

export function getTodayColombia(now = new Date()) {
  return getColombiaDateParts(now).isoDate;
}

export function getCurrentMonthColombia(now = new Date()) {
  return getColombiaDateParts(now).monthKey;
}

export function getColombiaISO(now = new Date()) {
  const p = getColombiaDateParts(now);
  return `${p.isoDate}T${p.isoTime}${COLOMBIA_OFFSET}`;
}

export function isLeapYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year, month) {
  if (month < 1 || month > 12) return 30;
  return [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
}

export function clampDayToMonth(year, month, day) {
  const maxDay = daysInMonth(year, month);
  return Math.max(1, Math.min(Math.floor(day), maxDay));
}

export function isValidISODate(str) {
  if (typeof str !== 'string') return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1900 || year > 2199) return false;
  if (month < 1 || month > 12) return false;
  return day >= 1 && day <= daysInMonth(year, month);
}

export function parseISODateUTC(isoDate) {
  if (!isValidISODate(isoDate)) return null;
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function toISODateFromUTC(dateUTC) {
  return `${pad4(dateUTC.getUTCFullYear())}-${pad2(dateUTC.getUTCMonth() + 1)}-${pad2(dateUTC.getUTCDate())}`;
}

export function addDays(isoDate, deltaDays) {
  const d = parseISODateUTC(isoDate);
  if (!d) return getTodayColombia();
  d.setUTCDate(d.getUTCDate() + Math.trunc(deltaDays));
  return toISODateFromUTC(d);
}

/**
 * Difference in whole calendar days: (toIsoDate - fromIsoDate).
 */
export function diffDays(fromIsoDate, toIsoDate) {
  const a = parseISODateUTC(fromIsoDate);
  const b = parseISODateUTC(toIsoDate);
  if (!a || !b) return 0;
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

export function isValidMonthKey(ym) {
  return typeof ym === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(ym.trim());
}

export function addMonths(ym, deltaMonths) {
  if (!isValidMonthKey(ym)) return getCurrentMonthColombia();
  const [y, m] = ym.split('-').map(Number);
  const total = y * 12 + (m - 1) + Math.trunc(deltaMonths);
  const newYear = Math.floor(total / 12);
  const newMonth = ((total % 12) + 12) % 12 + 1;
  return `${pad4(newYear)}-${pad2(newMonth)}`;
}

export function getMonthKeyFromDate(isoDate) {
  if (typeof isoDate !== 'string' || isoDate.length < 7) return '';
  return isoDate.slice(0, 7);
}

export function getMonthBounds(ym) {
  if (!isValidMonthKey(ym)) {
    const today = getTodayColombia();
    return getMonthBounds(today.slice(0, 7));
  }
  const [y, m] = ym.split('-').map(Number);
  return {
    start: `${pad4(y)}-${pad2(m)}-01`,
    end: `${pad4(y)}-${pad2(m)}-${pad2(daysInMonth(y, m))}`,
  };
}

/**
 * Returns the most recent past occurrence (or today if matches? Actually strictly previous when today matches)
 * of a weekday (0 = Sunday, 1 = Monday, ..., 6 = Saturday) in Colombia time.
 */
export function getLastWeekdayDate(targetWeekday, now = new Date()) {
  const parts = getColombiaDateParts(now);
  let delta = (parts.weekday - targetWeekday + 7) % 7;
  if (delta === 0) delta = 7;
  return addDays(parts.isoDate, -delta);
}

export function getISOWeekKey(isoDate) {
  const d = parseISODateUTC(isoDate);
  if (!d) return '';
  // Shift to nearest Thursday
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((d - yearStart) / 86_400_000) + 1) / 7);
  return `${d.getUTCFullYear()}-W${pad2(weekNo)}`;
}

function capitalize(str) {
  return str ? str.charAt(0).toUpperCase() + str.slice(1) : '';
}

export function formatMonthLabel(ym, short = false) {
  if (!isValidMonthKey(ym)) return ym || '';
  const [y, m] = ym.split('-').map(Number);
  if (short) {
    return `${capitalize(MONTH_NAMES_SHORT[m - 1])} ${String(y).slice(-2)}`;
  }
  return `${capitalize(MONTH_NAMES[m - 1])} ${y}`;
}

export function formatShortDate(isoDate) {
  const d = parseISODateUTC(isoDate);
  if (!d) return isoDate || '';
  const wd = WEEKDAY_NAMES_SHORT[d.getUTCDay()];
  const day = d.getUTCDate();
  const mon = MONTH_NAMES_SHORT[d.getUTCMonth()];
  return `${wd} ${day} ${mon}`;
}

export function formatFullDate(isoDate) {
  const d = parseISODateUTC(isoDate);
  if (!d) return isoDate || '';
  const day = d.getUTCDate();
  const mon = MONTH_NAMES[d.getUTCMonth()];
  const year = d.getUTCFullYear();
  return `${day} de ${mon} de ${year}`;
}

export function formatRelativeDateLabel(isoDate, now = new Date()) {
  const today = typeof now === 'string' && isValidISODate(now) ? now : getTodayColombia(now);
  const delta = diffDays(isoDate, today);
  const short = formatShortDate(isoDate);
  if (delta === 0) return `Hoy · ${short}`;
  if (delta === 1) return `Ayer · ${short}`;
  if (delta === 2) return `Antier · ${short}`;
  const d = parseISODateUTC(isoDate);
  if (d && String(d.getUTCFullYear()) !== today.slice(0, 4)) {
    return `${short} ${d.getUTCFullYear()}`;
  }
  return short;
}

export function formatDateTimeColombia(isoString) {
  if (!isoString) return 'Nunca';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return 'Nunca';
  const p = getColombiaDateParts(d);
  const hour12 = p.hour % 12 || 12;
  const suffix = p.hour >= 12 ? 'p. m.' : 'a. m.';
  return `${p.day} ${MONTH_NAMES_SHORT[p.month - 1]} ${p.year}, ${hour12}:${pad2(p.minute)} ${suffix}`;
}

export const SPANISH_MONTH_INDEX = Object.freeze({
  enero: 1, ene: 1,
  febrero: 2, feb: 2,
  marzo: 3, mar: 3,
  abril: 4, abr: 4,
  mayo: 5, may: 5,
  junio: 6, jun: 6,
  julio: 7, jul: 7,
  agosto: 8, ago: 8,
  septiembre: 9, setiembre: 9, sep: 9, sept: 9,
  octubre: 10, oct: 10,
  noviembre: 11, nov: 11,
  diciembre: 12, dic: 12,
});
