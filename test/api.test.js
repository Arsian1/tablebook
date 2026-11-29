import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import { openDb, seedDemoBookings } from '../server/db.js';
import { toMin } from '../server/time.js';

// «Сейчас» зафиксировано: 29 ноября 2026, 12:00. Демо-данные:
//   29.11 19:00 заняты № 03 и № 08;  30.11 19:00 заняты № 03, 06, 10, 08.
let now = toMin('2026-11-29', '12:00');
let server;
let base;

before(async () => {
  const db = openDb(':memory:');
  seedDemoBookings(db, now);
  server = createApp({ db, clock: () => now });
  await new Promise((r) => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
});
after(() => server.close());

const get = async (path) => {
  const res = await fetch(base + path);
  return { status: res.status, body: await res.json() };
};
const post = async (path, payload) => {
  const res = await fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return { status: res.status, body: await res.json() };
};
const byNumber = (tables) => Object.fromEntries(tables.map((t) => [t.number, t.status]));
const contact = { name: 'Анна Смирнова', phone: '+7 (999) 123-45-67', email: 'anna@example.com' };
const slot = (date, time, guests, tableId) => ({ date, time, guests, tableId, ...contact });

test('поиск свободных столиков: статусы free / busy / small', async () => {
  const { status, body } = await get('/api/availability?date=2026-11-29&time=19:00&guests=4');
  assert.equal(status, 200);
  assert.deepEqual(byNumber(body.tables), { 1: 'small', 6: 'free', 3: 'busy', 10: 'free', 2: 'small', 8: 'busy' });
  assert.equal(body.freeCount, 2);
  assert.equal(body.nearest, null);
});

test('фильтрация по вместимости: 6 гостей → подходит только № 08, он занят', async () => {
  const { body } = await get('/api/availability?date=2026-11-29&time=19:00&guests=6');
  assert.equal(body.freeCount, 0);
  assert.equal(byNumber(body.tables)[8], 'busy');
  assert.equal(byNumber(body.tables)[3], 'small', 'столик на 4 места не подходит для 6 гостей');
  // стол на 6 мест занят и 29.11, и 30.11 → ближайшего варианта для 6 гостей нет
  assert.equal(body.nearest, null);
});

test('пересечение интервалов: бронь на 19:00 блокирует и 20:00 (бронь длится 2 часа)', async () => {
  const { body } = await get('/api/availability?date=2026-11-29&time=20:00&guests=4');
  assert.equal(byNumber(body.tables)[3], 'busy');
  const free = await get('/api/availability?date=2026-11-29&time=21:00&guests=4');
  assert.equal(byNumber(free.body.tables)[3], 'free', 'в 21:00 прежняя бронь уже закончилась');
});

test('нет мест: на 30.11 19:00 для 4 гостей предлагается ближайший вариант', async () => {
  const { body } = await get('/api/availability?date=2026-11-30&time=19:00&guests=4');
  assert.equal(body.freeCount, 0);
  assert.deepEqual(body.nearest, { date: '2026-11-29', time: '19:00', guests: 4, freeCount: 2 });
});

test('прошедшее время и даты недоступны', async () => {
  const past = await get('/api/availability?date=2026-11-27&time=19:00&guests=4');
  assert.equal(past.status, 422);
  assert.equal(past.body.error.code, 'past_time');
  const earlier = await get('/api/availability?date=2026-11-29&time=12:00&guests=4');
  assert.equal(earlier.status, 422, 'ровно «сейчас» уже прошло');
});

test('валидация параметров поиска (граничные значения)', async () => {
  const cases = [
    ['date=2026-13-01&time=19:00&guests=4', 'date'],
    ['date=2026-11-30&time=25:00&guests=4', 'time'],
    ['date=2026-11-30&time=11:30&guests=4', 'time'],   // до открытия
    ['date=2026-11-30&time=21:30&guests=4', 'time'],   // бронь не уложится до закрытия
    ['date=2026-11-30&time=19:10&guests=4', 'time'],   // не кратно 30 мин
    ['date=2026-11-30&time=19:00&guests=0', 'guests'],
    ['date=2026-11-30&time=19:00&guests=9', 'guests'],
    ['date=2026-11-30&time=19:00&guests=abc', 'guests'],
  ];
  for (const [qs, field] of cases) {
    const { status, body } = await get(`/api/availability?${qs}`);
    assert.equal(status, 400, qs);
    assert.ok(body.error.details[field], `${qs}: ожидалась ошибка поля ${field}`);
  }
  for (const time of ['12:00', '21:00']) {
    const ok = await get(`/api/availability?date=2026-11-30&time=${time}&guests=1`);
    assert.equal(ok.status, 200, `граница ${time} допустима`);
  }
});

test('валидация контактных данных', async () => {
  const base = slot('2026-11-30', '20:00', 2, 1);
  const bad = [
    [{ name: '' }, 'name'],
    [{ name: 'А' }, 'name'],
    [{ name: 'Анна123' }, 'name'],
    [{ name: 'А'.repeat(61) }, 'name'],
    [{ phone: '' }, 'phone'],
    [{ phone: '+7 (999) 12' }, 'phone'],
    [{ phone: '+7 (999) 123-45-6' }, 'phone'],
    [{ phone: '+1 (999) 123-45-67' }, 'phone'],
    [{ email: 'anna@' }, 'email'],
    [{ email: 'anna.example.com' }, 'email'],
  ];
  for (const [patch, field] of bad) {
    const { status, body } = await post('/api/bookings', { ...base, ...patch });
    assert.equal(status, 422, JSON.stringify(patch));
    assert.equal(body.error.code, 'validation_failed');
    assert.ok(body.error.details[field], `${JSON.stringify(patch)} → ошибка ${field}`);
  }
});

test('создание брони: номер, нормализация телефона, email необязателен', async () => {
  const { status, body } = await post('/api/bookings', {
    ...slot('2026-11-29', '20:00', 2, 1), name: '  Иван   Петров ', phone: '89991234567', email: '',
  });
  assert.equal(status, 201);
  assert.equal(body.code, 'TB-2901');
  assert.equal(body.status, 'active');
  assert.equal(body.contact.phone, '+7 (999) 123-45-67');
  assert.equal(body.contact.name, 'Иван Петров');
  assert.equal(body.table.number, 1);
  assert.equal(body.canCancel, true);
});

test('вместимость: гостей больше мест → отказ', async () => {
  const { status, body } = await post('/api/bookings', slot('2026-11-29', '20:00', 4, 5)); // № 02 на 2 места
  assert.equal(status, 422);
  assert.equal(body.error.code, 'capacity_exceeded');
});

test('занятый столик и пересечение со смещённым началом → 409', async () => {
  const taken = await post('/api/bookings', slot('2026-11-29', '19:00', 4, 3));
  assert.equal(taken.status, 409);
  assert.equal(taken.body.error.code, 'table_taken');
  const overlap = await post('/api/bookings', slot('2026-11-29', '20:00', 4, 3));
  assert.equal(overlap.status, 409, '20:00 пересекается с бронью 19:00–21:00');
});

test('нельзя забронировать прошедшее время и несуществующий столик', async () => {
  const past = await post('/api/bookings', slot('2026-11-27', '19:00', 4, 2));
  assert.equal(past.status, 422);
  assert.equal(past.body.error.code, 'past_time');
  const none = await post('/api/bookings', slot('2026-11-30', '20:00', 4, 999));
  assert.equal(none.status, 404);
});

test('одновременная попытка забронировать один столик: успешна ровно одна', async () => {
  const requests = Array.from({ length: 8 }, (_, i) =>
    post('/api/bookings', { ...slot('2026-11-30', '20:00', 2, 5), name: `Гость ${'абвгдежз'[i]}` }));
  const results = await Promise.all(requests);
  const codes = results.map((r) => r.status).sort();
  assert.deepEqual(codes, [201, 409, 409, 409, 409, 409, 409, 409]);
});

test('отмена брони освобождает столик; повторная отмена не ломает', async () => {
  const created = await post('/api/bookings', slot('2026-11-30', '19:00', 2, 1)); // № 01
  assert.equal(created.status, 201);
  const code = created.body.code;
  const before = await get('/api/availability?date=2026-11-30&time=19:00&guests=2');
  assert.equal(byNumber(before.body.tables)[1], 'busy');

  const cancel = await post(`/api/bookings/${code}/cancel`, {});
  assert.equal(cancel.status, 200);
  assert.equal(cancel.body.status, 'cancelled');
  const after = await get('/api/availability?date=2026-11-30&time=19:00&guests=2');
  assert.equal(byNumber(after.body.tables)[1], 'free');

  const again = await post(`/api/bookings/${code}/cancel`, {});
  assert.equal(again.status, 200);
  const rebook = await post('/api/bookings', slot('2026-11-30', '19:00', 2, 1));
  assert.equal(rebook.status, 201, 'после отмены столик можно забронировать снова');
  assert.notEqual(rebook.body.code, code, 'код брони уникален');
});

test('отмена возможна только до установленного времени', async () => {
  const created = await post('/api/bookings', slot('2026-11-29', '21:00', 2, 5)); // № 02, 21:00
  assert.equal(created.status, 201);
  const prev = now;
  now = toMin('2026-11-29', '20:00'); // ровно за 60 минут — ещё можно
  assert.equal((await get(`/api/bookings/${created.body.code}`)).body.canCancel, true);
  now = toMin('2026-11-29', '20:01'); // осталось 59 минут — уже нельзя
  assert.equal((await get(`/api/bookings/${created.body.code}`)).body.canCancel, false);
  const late = await post(`/api/bookings/${created.body.code}/cancel`, {});
  assert.equal(late.status, 409);
  assert.equal(late.body.error.code, 'cancel_window_closed');
  now = prev;
});

test('служебные случаи: 404, некорректный JSON, статика', async () => {
  assert.equal((await get('/api/bookings/NOPE')).status, 404);
  assert.equal((await get('/api/unknown')).status, 404);
  const bad = await fetch(`${base}/api/bookings`, { method: 'POST', body: '{oops' });
  assert.equal(bad.status, 400);
  const page = await fetch(`${base}/`);
  assert.equal(page.status, 200);
  const traversal = await fetch(`${base}/..%2Fpackage.json`);
  assert.notEqual(traversal.status, 200);
});
