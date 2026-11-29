import { RESTAURANT, RULES, UI_OPTIONS } from './config.js';
import { ApiError } from './errors.js';
import { validateContact, validateSearch } from './validation.js';
import { fromMin, toMin } from './time.js';

const startOf = ({ date, time }) => toMin(date, time);

function loadTables(db) {
  return db.prepare(`
    SELECT t.id, t.number, t.capacity, z.name AS zone, z.sort AS zone_sort, t.sort
    FROM tables t JOIN zones z ON z.id = t.zone_id
    ORDER BY z.sort, t.sort`).all();
}

/** id столиков, занятых активной бронью, пересекающейся с интервалом [start, end). */
function busyTableIds(db, start, end) {
  const rows = db.prepare(`
    SELECT DISTINCT table_id FROM bookings
    WHERE status = 'active' AND start_min < ? AND end_min > ?`).all(end, start);
  return new Set(rows.map((r) => r.table_id));
}

function assertFuture(params, now) {
  if (startOf(params) <= now) {
    throw new ApiError(422, 'past_time', 'Выбранное время уже прошло');
  }
}

export function getConfig(now) {
  const today = fromMin(now).date;
  const day = (offset) => fromMin(toMin(today, '00:00') + offset * 1440).date;
  const nowParts = fromMin(now);
  return {
    restaurant: RESTAURANT,
    now: `${nowParts.date}T${nowParts.time}`,
    dates: [day(0), day(1), day(-2)],
    times: UI_OPTIONS.times,
    guests: UI_OPTIONS.guests,
    durationMin: RULES.durationMin,
    cancelBeforeMin: RULES.cancelBeforeMin,
  };
}

/** Столики на схеме с их статусом для выбранных даты, времени и числа гостей. */
export function availability(db, query, now) {
  const params = validateSearch(query);
  assertFuture(params, now);
  const start = startOf(params);
  const busy = busyTableIds(db, start, start + RULES.durationMin);

  const tables = loadTables(db).map((t) => {
    let status = 'free';
    if (t.capacity < params.guests) status = 'small'; // не подходит по вместимости
    else if (busy.has(t.id)) status = 'busy';
    return { id: t.id, number: t.number, zone: t.zone, capacity: t.capacity, status };
  });
  const freeCount = tables.filter((t) => t.status === 'free').length;
  return {
    ...params,
    tables,
    freeCount,
    nearest: freeCount === 0 ? findNearest(db, params, now) : null,
  };
}

/** Ближайший будущий вариант (другой день/время) с подходящими свободными столиками. */
function findNearest(db, params, now) {
  const today = fromMin(now).date;
  const candidates = [];
  for (let d = 0; d < 2; d++) {
    const date = fromMin(toMin(today, '00:00') + d * 1440).date;
    for (const time of UI_OPTIONS.times) candidates.push({ date, time });
  }
  for (const c of candidates) {
    if (c.date === params.date && c.time === params.time) continue;
    const start = startOf(c);
    if (start <= now) continue;
    const busy = busyTableIds(db, start, start + RULES.durationMin);
    const free = loadTables(db).filter((t) => t.capacity >= params.guests && !busy.has(t.id));
    if (free.length) return { date: c.date, time: c.time, guests: params.guests, freeCount: free.length };
  }
  return null;
}

function bookingView(db, row, now) {
  const table = db.prepare(`
    SELECT t.id, t.number, t.capacity, z.name AS zone
    FROM tables t JOIN zones z ON z.id = t.zone_id WHERE t.id = ?`).get(row.table_id);
  const cancelDeadline = row.start_min - RULES.cancelBeforeMin;
  return {
    code: row.code,
    status: row.status,
    date: row.date,
    time: row.time,
    guests: row.guests,
    durationMin: row.end_min - row.start_min,
    table,
    restaurant: { name: RESTAURANT.name, address: RESTAURANT.address },
    contact: { name: row.name, phone: row.phone, email: row.email },
    canCancel: row.status === 'active' && now <= cancelDeadline,
  };
}

function nextCode(db, date, tableNumber) {
  const base = `TB-${date.slice(8, 10)}${String(tableNumber).padStart(2, '0')}`;
  let code = base;
  for (let i = 2; db.prepare('SELECT 1 FROM bookings WHERE code = ?').get(code); i++) code = `${base}-${i}`;
  return code;
}

/**
 * Создание брони. Проверка пересечений и вставка выполняются в одной
 * транзакции BEGIN IMMEDIATE: SQLite допускает одного пишущего за раз, поэтому
 * из двух одновременных запросов на один столик успешным будет только первый.
 */
export function createBooking(db, body = {}, now) {
  const params = validateSearch(body);
  const { errors, value } = validateContact(body);
  if (Object.keys(errors).length) {
    throw new ApiError(422, 'validation_failed', 'Проверьте выделенные поля', errors);
  }
  assertFuture(params, now);

  const tableId = Number(body.tableId);
  const table = loadTables(db).find((t) => t.id === tableId);
  if (!table) throw new ApiError(404, 'table_not_found', 'Столик не найден');
  if (table.capacity < params.guests) {
    throw new ApiError(422, 'capacity_exceeded',
      `Столик № ${String(table.number).padStart(2, '0')} рассчитан на ${table.capacity} мест, гостей — ${params.guests}`);
  }

  const start = startOf(params);
  const end = start + RULES.durationMin;
  db.exec('BEGIN IMMEDIATE');
  try {
    const clash = db.prepare(`
      SELECT 1 FROM bookings
      WHERE table_id = ? AND status = 'active' AND start_min < ? AND end_min > ?`).get(tableId, end, start);
    if (clash) {
      throw new ApiError(409, 'table_taken', `Столик № ${String(table.number).padStart(2, '0')} больше недоступен`, {
        tableId, number: table.number, zone: table.zone, capacity: table.capacity,
      });
    }
    const code = nextCode(db, params.date, table.number);
    db.prepare(`INSERT INTO bookings
      (code, table_id, date, time, start_min, end_min, guests, name, phone, email, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`)
      .run(code, tableId, params.date, params.time, start, end, params.guests,
        value.name, value.phone, value.email, now);
    db.exec('COMMIT');
    return getBooking(db, code, now);
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function getBooking(db, code, now) {
  const row = db.prepare('SELECT * FROM bookings WHERE code = ?').get(code);
  if (!row) throw new ApiError(404, 'booking_not_found', 'Бронь не найдена');
  return bookingView(db, row, now);
}

export function cancelBooking(db, code, now) {
  const row = db.prepare('SELECT * FROM bookings WHERE code = ?').get(code);
  if (!row) throw new ApiError(404, 'booking_not_found', 'Бронь не найдена');
  if (row.status === 'cancelled') return bookingView(db, row, now); // повторная отмена — без ошибки
  if (now > row.start_min - RULES.cancelBeforeMin) {
    throw new ApiError(409, 'cancel_window_closed',
      `Отмена возможна не позднее чем за ${RULES.cancelBeforeMin} мин до начала брони`);
  }
  db.prepare("UPDATE bookings SET status = 'cancelled', cancelled_at = ? WHERE id = ?").run(now, row.id);
  return getBooking(db, code, now);
}
