// Работа со временем. Все даты и время — «стенное» время ресторана (Москва, UTC+3).
// Момент времени хранится как число минут от эпохи в этой «локальной» шкале,
// поэтому сравнения интервалов не зависят от часового пояса сервера.

export const MSK_OFFSET_MIN = 180;

const pad = (n) => String(n).padStart(2, '0');

export function toMin(date, time) {
  const [y, m, d] = date.split('-').map(Number);
  const [h, min] = time.split(':').map(Number);
  return Date.UTC(y, m - 1, d, h, min) / 60000;
}

export function fromMin(minutes) {
  const dt = new Date(minutes * 60000);
  return {
    date: `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`,
    time: `${pad(dt.getUTCHours())}:${pad(dt.getUTCMinutes())}`,
  };
}

export function isValidDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return fromMin(toMin(value, '00:00')).date === value;
}

export function isValidTime(value) {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function timeToMinutes(time) {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

/**
 * Текущее время ресторана в минутах.
 * Для демо и тестов можно зафиксировать: TABLEBOOK_NOW=2026-11-29T12:00
 */
export function systemClock() {
  const fixed = process.env.TABLEBOOK_NOW;
  if (fixed) {
    const [d, t] = fixed.split('T');
    return toMin(d, t);
  }
  return Math.floor(Date.now() / 60000) + MSK_OFFSET_MIN;
}
