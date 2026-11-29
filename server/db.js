import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { RESTAURANT, RULES, UI_OPTIONS } from './config.js';
import { fromMin, toMin } from './time.js';

/**
 * Модель данных: ресторан → зона → столик → бронирование.
 * Доступность столика вычисляется из бронирований, отдельных «слотов» нет —
 * поэтому данные не дублируются.
 */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS restaurants (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  address TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS zones (
  id INTEGER PRIMARY KEY,
  restaurant_id INTEGER NOT NULL REFERENCES restaurants(id),
  name TEXT NOT NULL,
  sort INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS tables (
  id INTEGER PRIMARY KEY,
  zone_id INTEGER NOT NULL REFERENCES zones(id),
  number INTEGER NOT NULL,
  capacity INTEGER NOT NULL CHECK (capacity > 0),
  sort INTEGER NOT NULL,
  UNIQUE (zone_id, number)
);
CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  table_id INTEGER NOT NULL REFERENCES tables(id),
  date TEXT NOT NULL,
  time TEXT NOT NULL,
  start_min INTEGER NOT NULL,
  end_min INTEGER NOT NULL CHECK (end_min > start_min),
  guests INTEGER NOT NULL CHECK (guests > 0),
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled')),
  created_at INTEGER NOT NULL,
  cancelled_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_bookings_table_time ON bookings (table_id, start_min, end_min);
`;

const ZONES = [
  { name: 'У окна', tables: [[1, 2], [6, 4]] },
  { name: 'Основной зал', tables: [[3, 4], [10, 4]] },
  { name: 'Тихая зона', tables: [[2, 2], [8, 6]] },
];

export function openDb(file = ':memory:') {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);
  seedRestaurant(db);
  return db;
}

function seedRestaurant(db) {
  if (db.prepare('SELECT COUNT(*) AS n FROM restaurants').get().n > 0) return;
  db.prepare('INSERT INTO restaurants (id, name, address) VALUES (?, ?, ?)').run(
    RESTAURANT.id, RESTAURANT.name, RESTAURANT.address,
  );
  const insZone = db.prepare('INSERT INTO zones (restaurant_id, name, sort) VALUES (?, ?, ?)');
  const insTable = db.prepare('INSERT INTO tables (zone_id, number, capacity, sort) VALUES (?, ?, ?, ?)');
  ZONES.forEach((zone, zi) => {
    const { lastInsertRowid } = insZone.run(RESTAURANT.id, zone.name, zi);
    zone.tables.forEach(([number, capacity], ti) => insTable.run(lastInsertRowid, number, capacity, ti));
  });
}

/**
 * Демо-данные: уже существующие брони, чтобы при первом запуске можно было
 * увидеть и «свободно», и «занято», и «нет мест». Даты считаются от «сегодня».
 *   сегодня 19:00 — заняты столики 03 и 08 (для 4 гостей свободны 06 и 10)
 *   завтра  19:00 — заняты все столики на 4+ мест (для 4 гостей мест нет)
 */
export function seedDemoBookings(db, nowMin) {
  if (db.prepare('SELECT COUNT(*) AS n FROM bookings').get().n > 0) return;
  const today = fromMin(nowMin).date;
  const tomorrow = fromMin(toMin(today, '00:00') + 24 * 60).date;
  const tableId = (number) => db.prepare('SELECT id FROM tables WHERE number = ?').get(number).id;
  const ins = db.prepare(`INSERT INTO bookings
    (code, table_id, date, time, start_min, end_min, guests, name, phone, email, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '', 'active', ?)`);
  const plan = [
    [today, [3, 8]],
    [tomorrow, [3, 6, 10, 8]],
  ];
  let n = 1;
  for (const [date, numbers] of plan) {
    for (const number of numbers) {
      const start = toMin(date, UI_OPTIONS.times[0]);
      ins.run(`TB-DEMO${n++}`, tableId(number), date, UI_OPTIONS.times[0], start, start + RULES.durationMin,
        number === 8 ? 6 : 4, 'Демо-гость', '+7 (900) 000-00-00', nowMin);
    }
  }
}
