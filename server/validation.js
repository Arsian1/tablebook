import { RESTAURANT, RULES } from './config.js';
import { isValidDate, isValidTime, timeToMinutes } from './time.js';
import { ApiError } from './errors.js';

export const MESSAGES = {
  name: 'Укажите имя',
  phone: 'Введите телефон полностью: 11 цифр',
  email: 'Проверьте адрес, например anna@example.com',
};

const NAME_RE = /^\p{L}[\p{L}\s'’.-]*$/u;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function formatPhone(digits) {
  return `+7 (${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7, 9)}-${digits.slice(9, 11)}`;
}

/** Проверка контактных данных. Возвращает { errors, value }. */
export function validateContact(input = {}) {
  const errors = {};
  const name = String(input.name ?? '').trim().replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > 60 || !NAME_RE.test(name)) errors.name = MESSAGES.name;

  let digits = String(input.phone ?? '').replace(/\D/g, '');
  if (digits.length === 11 && digits[0] === '8') digits = `7${digits.slice(1)}`;
  if (digits.length !== 11 || digits[0] !== '7') errors.phone = MESSAGES.phone;

  const email = String(input.email ?? '').trim();
  if (email && (email.length > 100 || !EMAIL_RE.test(email))) errors.email = MESSAGES.email;

  return {
    errors,
    value: { name, phone: errors.phone ? '' : formatPhone(digits), email },
  };
}

/** Проверка параметров поиска: дата, время, количество гостей. */
export function validateSearch({ date, time, guests }) {
  const errors = {};
  if (!isValidDate(date)) errors.date = 'Дата должна быть в формате ГГГГ-ММ-ДД';
  if (!isValidTime(time)) {
    errors.time = 'Время должно быть в формате ЧЧ:ММ';
  } else {
    const m = timeToMinutes(time);
    const lastStart = timeToMinutes(RESTAURANT.close) - RULES.durationMin;
    if (m < timeToMinutes(RESTAURANT.open) || m > lastStart || m % RULES.stepMin !== 0) {
      errors.time = `Время начала — с ${RESTAURANT.open} до ${String(Math.floor(lastStart / 60)).padStart(2, '0')}:${String(lastStart % 60).padStart(2, '0')} с шагом ${RULES.stepMin} мин`;
    }
  }
  const g = Number(guests);
  if (!Number.isInteger(g) || g < 1 || g > RULES.maxGuests) {
    errors.guests = `Количество гостей — от 1 до ${RULES.maxGuests}`;
  }
  if (Object.keys(errors).length) {
    throw new ApiError(400, 'invalid_params', 'Некорректные параметры', errors);
  }
  return { date, time, guests: g };
}
