// TableBook — клиентская часть (без фреймворков).
// Экраны соответствуют макету: 01 параметры → 02 схема → 04 контакты → 07 бронь подтверждена,
// плюс сценарии: 05 ошибки формы, 08/09 отмена, 10 нет мест, 11 столик занят, 12 время прошло.

const $app = document.getElementById('app');
const $steps = document.getElementById('steps');

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const MONTHS_SHORT = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const STEPS = ['Параметры', 'Выбор столика', 'Контактные данные', 'Готово'];
const MSG = {
  name: 'Укажите имя',
  phone: 'Введите телефон полностью: 11 цифр',
  email: 'Проверьте адрес, например anna@example.com',
};

let cfg;
let state = loadState();

/* ---------------- состояние ---------------- */
function loadState() {
  try {
    return JSON.parse(sessionStorage.getItem('tablebook') || '{}');
  } catch {
    return {};
  }
}
function saveState() {
  try {
    sessionStorage.setItem('tablebook', JSON.stringify(state));
  } catch { /* приватный режим — состояние живёт только в памяти */ }
}
function resetState() {
  state = {};
  saveState();
}

/* ---------------- утилиты ---------------- */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function plural(n, one, few, many) {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  return b === 1 ? one : many;
}
const guestsLabel = (n) => `${n} ${plural(n, 'гость', 'гостя', 'гостей')}`;
const seatsLabel = (n) => `${n} ${plural(n, 'место', 'места', 'мест')}`;
const seatingLabel = (n) => `${n} ${plural(n, 'посадочное место', 'посадочных места', 'посадочных мест')}`;
const pad2 = (n) => String(n).padStart(2, '0');
const parseDate = (iso) => iso.split('-').map(Number);
function fullDate(iso) {
  const [y, m, d] = parseDate(iso);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}
function shortDate(iso) {
  const [, m, d] = parseDate(iso);
  return `${d} ${MONTHS_SHORT[m - 1]}`;
}
const isPast = (date, time) => `${date}T${time}` <= cfg.now;
const isPastDate = (date) => !cfg.times.some((t) => !isPast(date, t));
const tableNo = (n) => pad2(n);

async function api(path, options) {
  let res;
  try {
    res = await fetch(path, options);
  } catch {
    throw { status: 0, code: 'network', message: 'Не удалось связаться с сервером. Проверьте соединение и повторите попытку.' };
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = data.error || {};
    throw { status: res.status, code: e.code || 'error', message: e.message || 'Ошибка запроса', details: e.details };
  }
  return data;
}
const postJson = (path, body) => api(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });

function go(hash) {
  if (location.hash === hash) render();
  else location.hash = hash;
}

/* ---------------- каркас ---------------- */
function renderSteps(current) {
  $steps.innerHTML = STEPS.map((label, i) => {
    const n = i + 1;
    const cls = n < current ? 'done' : n === current ? 'current' : '';
    const dot = n < current ? '✓' : n;
    return `${i ? '<span class="step-line"></span>' : ''}
      <div class="step ${cls}"${n === current ? ' aria-current="step"' : ''}><span class="dot">${dot}</span><span>${label}</span></div>`;
  }).join('');
}

function setScreen(step, html, title) {
  renderSteps(step);
  $app.innerHTML = html;
  document.title = `${title} — TableBook`;
  window.scrollTo(0, 0);
}

const toast = (msg) => `<div class="toast" role="alert">${esc(msg)}</div>`;

/* ---------------- 01 · параметры ---------------- */
function ensureDefaults() {
  if (!state.date || !cfg.dates.includes(state.date) || isPastDate(state.date)) {
    state.date = [...cfg.dates].sort().find((d) => !isPastDate(d)) ?? cfg.dates[0];
  }
  if (!state.time || isPast(state.date, state.time)) {
    state.time = cfg.times.find((t) => !isPast(state.date, t)) ?? cfg.times[0];
  }
  if (!cfg.guests.includes(state.guests)) state.guests = cfg.guests[0];
}

function screenParams(notice = '') {
  ensureDefaults();
  const r = cfg.restaurant;
  const chip = (action, value, label, pressed, disabled) =>
    `<button type="button" class="chip" data-action="${action}" data-value="${value}" aria-pressed="${pressed}"${disabled ? ' disabled' : ''}>${label}${disabled ? ' ×' : ''}</button>`;
  const dates = [...cfg.dates].sort().map((d) => chip('set-date', d, shortDate(d), d === state.date, isPastDate(d))).join('');
  const times = cfg.times.map((t) => chip('set-time', t, t, t === state.time, isPast(state.date, t))).join('');
  const guests = cfg.guests.map((g) => chip('set-guests', g, guestsLabel(g), g === state.guests, false)).join('');

  setScreen(1, `
    ${notice}
    <section class="hero">
      <div>
        <p class="eyebrow">Место для ваших планов</p>
        <h1>Ваш вечер.<br />Ваш столик.</h1>
        <p>Ужин вдвоём или встреча с друзьями — выберите время, а затем любимое место в зале.</p>
      </div>
      <aside class="venue-card">
        <p class="eyebrow">${esc(r.name.toUpperCase())}</p>
        <h2>Ближе к природе.<br />Ближе друг к другу.</h2>
        <p class="cuisine">${esc(r.cuisine)}</p>
        <div class="meta"><span>${esc(r.address)}</span><span>${esc(r.hours)}</span></div>
      </aside>
    </section>

    <section class="card search" aria-labelledby="search-title">
      <h2 id="search-title">Когда вас ждать?</h2>
      <p class="sub">Выберите параметры — покажем подходящие свободные столики.</p>
      <div class="search-grid">
        <div class="field"><span class="label">Дата посещения</span><div class="value" id="v-date">${fullDate(state.date)}</div><div class="chips">${dates}</div></div>
        <div class="field"><span class="label">Время</span><div class="value" id="v-time">${state.time}</div><div class="chips">${times}</div></div>
        <div class="field"><span class="label">Количество гостей</span><div class="value" id="v-guests">${guestsLabel(state.guests)}</div><div class="chips">${guests}</div></div>
        <div class="search-go"><button class="btn btn-primary" data-action="search" id="search-btn">Найти столик <span aria-hidden="true">→</span></button><span class="hint">Без предоплаты</span></div>
      </div>
      <p class="note">Прошедшие даты и время недоступны. Доступность проверим перед подтверждением.</p>
    </section>

    <div class="how"><strong>Как это работает</strong><span>01 Выберите время</span><span>/</span><span>02 Найдите место на схеме</span><span>/</span><span>03 Подтвердите бронь</span></div>
  `, 'Параметры брони');
}

async function doSearch(params = state) {
  const btn = document.getElementById('search-btn');
  if (btn) btn.disabled = true;
  try {
    const q = new URLSearchParams({ date: params.date, time: params.time, guests: params.guests });
    state.avail = await api(`/api/availability?${q}`);
    state.date = params.date;
    state.time = params.time;
    state.guests = params.guests;
    state.tableId = null;
    saveState();
    go(state.avail.freeCount === 0 ? '#/empty' : '#/map');
  } catch (err) {
    if (err.code === 'past_time') {
      state.pastFrom = 'search';
      saveState();
      return go('#/past');
    }
    screenParams(toast(err.message));
  }
}

/* ---------------- 10 · нет свободных столиков ---------------- */
function screenEmpty() {
  const a = state.avail;
  if (!a) return go('#/');
  const n = a.nearest;
  setScreen(1, `
    <h1 class="page-title">На это время всё занято</h1>
    <p class="lead">Давайте найдём другой вариант для вашей встречи.</p>
    <div class="status-layout" style="margin-top:28px">
      <section class="card status-main">
        <div class="icon-circle zero" aria-hidden="true">0</div>
        <h2>Свободных столиков нет</h2>
        <p class="lead">Все подходящие столики на выбранные дату и время уже забронированы. Измените параметры поиска.</p>
        <div class="recap"><b>${fullDate(a.date)} · ${a.time} · ${guestsLabel(a.guests)}</b><small>Подходящих свободных столиков: 0</small></div>
        <button class="btn btn-primary" data-action="go" data-to="#/">Изменить параметры <span aria-hidden="true">→</span></button>
        <p class="foot hint" style="margin-top:14px">Попробуйте другую дату или время.</p>
      </section>
      <aside class="card mint status-aside">
        <h2>Планы можно<br />чуть сдвинуть.</h2>
        ${n ? `
          <h3>Попробуйте ближайший вариант</h3>
          <div class="offer"><b>${fullDate(n.date).replace(/ \d{4}$/, '')} · ${n.time}</b><span>${guestsLabel(n.guests)} · есть свободные столики</span></div>
          <button class="btn btn-primary" data-action="nearest" style="justify-content:flex-start">Посмотреть столики <span aria-hidden="true">→</span></button>
          <p class="hint" style="margin-top:18px">Доступность проверяется при подтверждении.</p>`
        : `<h3>Ближайших вариантов нет</h3><p>На выбранное число гостей свободных столиков в ближайшие дни нет. Попробуйте изменить количество гостей.</p>`}
      </aside>
    </div>`, 'Нет свободных столиков');
}

/* ---------------- 02/03 · схема зала ---------------- */
async function screenMap() {
  if (!state.date) return go('#/');
  setScreen(2, '<p class="loading">Загружаем схему зала…</p>', 'Выбор столика');
  try {
    const q = new URLSearchParams({ date: state.date, time: state.time, guests: state.guests });
    state.avail = await api(`/api/availability?${q}`);
  } catch (err) {
    if (err.code === 'past_time') {
      state.pastFrom = 'search';
      saveState();
      return go('#/past');
    }
    return screenParams(toast(err.message));
  }
  const a = state.avail;
  if (!a.tables.some((t) => t.id === state.tableId && t.status === 'free')) state.tableId = null;
  saveState();
  if (a.freeCount === 0) return go('#/empty');
  drawMap();
}

function drawMap() {
  const a = state.avail;
  const zones = [...new Set(a.tables.map((t) => t.zone))];
  const selected = a.tables.find((t) => t.id === state.tableId);
  const tableBtn = (t) => {
    const label = { free: '', busy: ' · занят', small: ' · мало мест' }[t.status];
    const cls = t.id === state.tableId ? 'selected' : t.status;
    const aria = `Столик ${tableNo(t.number)}, ${seatsLabel(t.capacity)}, ${{ free: 'свободен', busy: 'занят', small: 'не подходит по вместимости' }[t.status]}`;
    return `<button type="button" class="table ${cls}" data-action="pick-table" data-id="${t.id}" aria-label="${aria}" aria-pressed="${t.id === state.tableId}"${t.status === 'free' ? '' : ' disabled'}>
      <span class="num">№ ${tableNo(t.number)}</span><span class="cap">${seatsLabel(t.capacity)}${label}</span></button>`;
  };
  const free = a.freeCount;
  const countText = `${free} ${plural(free, 'подходящий столик свободен', 'подходящих столика свободны', 'подходящих столиков свободно')}`;

  const panel = selected
    ? `<p class="eyebrow">Ваш выбор</p><h2>Столик № ${tableNo(selected.number)}</h2>
       <p class="count">${esc(selected.zone)} · ${seatingLabel(selected.capacity)}</p>
       <dl><div><dt>Дата</dt><dd>${fullDate(a.date)}</dd></div><div><dt>Время</dt><dd>${a.time}</dd></div><div><dt>Гости</dt><dd>${guestsLabel(a.guests)}</dd></div></dl>
       <button class="btn btn-primary btn-block" data-action="to-contacts">Продолжить <span aria-hidden="true">→</span></button>
       <p class="hint">Столик закрепится только после подтверждения брони.</p>`
    : `<p class="eyebrow">Ваш выбор</p><h2>Найдите любимое место</h2>
       <p class="count">${countText}</p>
       <p class="big">Свободные столики отмечены светло-зелёным цветом.</p>
       <p class="small-text">Вместимость должна быть не меньше количества гостей. Занятые столики выбрать нельзя.</p>
       <button class="btn btn-primary btn-block" disabled>Продолжить <span aria-hidden="true">→</span></button>
       <p class="hint">Сначала выберите столик на схеме</p>`;

  setScreen(2, `
    <div class="title-row">
      <div><h1 class="page-title">Выберите своё место</h1>
        <p class="lead"><span>${fullDate(a.date)}</span><span>${a.time}</span><span>${guestsLabel(a.guests)}</span></p></div>
      <button class="btn btn-soft" data-action="go" data-to="#/"><span aria-hidden="true">←</span> Изменить параметры</button>
    </div>
    <div class="select-layout">
      <section class="card plan" aria-label="План ресторана">
        <div class="plan-head"><span>Сад / План ресторана</span><span class="tap">Нажмите на свободный столик</span></div>
        <div class="zones">
          ${zones.map((z) => `<div class="zone" data-zone="${esc(z)}"><h3>${esc(z)}</h3><div class="zone-tables">${a.tables.filter((t) => t.zone === z).map(tableBtn).join('')}</div></div>`).join('')}
          <div class="entrance"><span>↑ Вход</span></div>
        </div>
        <p class="plan-note">Схема условная. Номер и вместимость указаны на каждом столике.</p>
      </section>
      <aside class="card choice" aria-live="polite">${panel}</aside>
    </div>
    <div class="legend"><span><i class="l-free"></i>Свободен</span><span><i class="l-busy"></i>Занят</span><span><i class="l-small"></i>Не по вместимости</span><span><i class="l-sel"></i>Выбран</span></div>`,
  'Выбор столика');
}

/* ---------------- 04/05/06 · контактные данные ---------------- */
function maskPhone(value) {
  let d = value.replace(/\D/g, '');
  if (/^[78]/.test(d)) d = d.slice(1);
  d = d.slice(0, 10);
  if (!d) return '';
  let out = `+7 (${d.slice(0, 3)}`;
  if (d.length > 3) out += `) ${d.slice(3, 6)}`;
  if (d.length > 6) out += `-${d.slice(6, 8)}`;
  if (d.length > 8) out += `-${d.slice(8, 10)}`;
  return out;
}

function validateForm(f) {
  const errors = {};
  const name = (f.name || '').trim();
  if (name.length < 2 || name.length > 60 || !/^\p{L}[\p{L}\s'’.-]*$/u.test(name)) errors.name = MSG.name;
  const digits = (f.phone || '').replace(/\D/g, '');
  if (digits.length !== 11 || !/^[78]/.test(digits)) errors.phone = MSG.phone;
  const email = (f.email || '').trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) errors.email = MSG.email;
  return errors;
}

function selectedTable() {
  return state.avail?.tables.find((t) => t.id === state.tableId);
}

function screenContacts(errors = {}) {
  const t = selectedTable();
  if (!state.avail || !t) return go('#/');
  const a = state.avail;
  const f = state.form || {};
  const has = Object.keys(errors).length > 0;
  const field = (id, label, ph, type, extra, hintText) => `
    <div class="input-group">
      <label for="${id}">${label}</label>
      <input class="input${errors[id] ? ' invalid' : ''}" id="${id}" name="${id}" type="${type}" placeholder="${ph}" value="${esc(f[id])}" autocomplete="${extra}" ${errors[id] ? `aria-invalid="true" aria-describedby="${id}-msg"` : ''} />
      ${errors[id] ? `<p class="msg-err" id="${id}-msg">${errors[id]}</p>` : `<p class="msg-hint">${hintText}</p>`}
    </div>`;

  setScreen(3, `
    <div class="title-row">
      <div><h1 class="page-title">Осталось познакомиться</h1><p class="lead">Оставьте контакты, чтобы ресторан мог связаться с вами.</p></div>
      <button class="btn btn-soft" data-action="go" data-to="#/map"><span aria-hidden="true">←</span> К выбору столика</button>
    </div>
    <div class="contact-layout">
      <form class="card form-card" id="contact-form" novalidate>
        <div class="form-head"><h2>Контактные данные</h2><button type="button" class="demo-fill" data-action="fill-demo">Макет · заполнить примером</button></div>
        ${field('name', 'Ваше имя *', 'Как к вам обращаться?', 'text', 'name', '&nbsp;')}
        ${field('phone', 'Телефон *', '+7 (___) ___-__-__', 'tel', 'tel', 'Нужен для подтверждения и связи с рестораном')}
        ${field('email', 'Email', 'name@example.com', 'email', 'email', 'Необязательно. Отправим детали бронирования на почту.')}
        ${has ? '<p class="banner-err" role="alert">Проверьте выделенные поля — бронь пока не создана.</p>' : ''}
        <p class="req-note">* Обязательные поля</p>
        <p class="consent">Нажимая «Подтвердить бронь», вы соглашаетесь с обработкой контактных данных для оформления и сопровождения бронирования.</p>
      </form>
      <aside class="card summary">
        <span class="badge">Ваше бронирование</span>
        <h2>${esc(cfg.restaurant.name)}</h2>
        <p class="addr">${esc(cfg.restaurant.address)}</p>
        <dl class="kv">
          <div><dt>Дата</dt><dd>${fullDate(a.date)}</dd></div>
          <div><dt>Время</dt><dd>${a.time}</dd></div>
          <div><dt>Гости</dt><dd>${guestsLabel(a.guests)}</dd></div>
          <div><dt>Столик</dt><dd>№ ${tableNo(t.number)} · ${esc(t.zone)}</dd></div>
          <div><dt>Вместимость</dt><dd>${seatingLabel(t.capacity)}</dd></div>
        </dl>
        <button class="btn btn-primary btn-block" type="submit" form="contact-form" id="submit-btn">Подтвердить бронь <span aria-hidden="true">→</span></button>
        <p class="hint">Без предоплаты. Перед созданием брони ещё раз проверим доступность столика.</p>
      </aside>
    </div>`, 'Контактные данные');
  if (has) document.querySelector('.input.invalid')?.focus();
}

async function submitBooking() {
  const f = state.form || {};
  const errors = validateForm(f);
  if (Object.keys(errors).length) return screenContacts(errors);
  const btn = document.getElementById('submit-btn');
  if (btn) btn.disabled = true; // защита от двойного клика
  try {
    const booking = await postJson('/api/bookings', {
      date: state.avail.date, time: state.avail.time, guests: state.avail.guests,
      tableId: state.tableId, name: f.name, phone: f.phone, email: f.email,
    });
    state.tableId = null;
    state.avail = null;
    saveState();
    go(`#/booking/${encodeURIComponent(booking.code)}`);
  } catch (err) {
    if (err.code === 'validation_failed') return screenContacts(err.details || {});
    if (err.code === 'table_taken') {
      state.taken = err.details;
      saveState();
      return go('#/taken');
    }
    if (err.code === 'past_time') {
      state.pastFrom = 'submit';
      saveState();
      return go('#/past');
    }
    screenContacts({});
    $app.insertAdjacentHTML('afterbegin', toast(err.message));
  }
}

/* ---------------- 11 · столик уже занят, 12 · время прошло ---------------- */
function screenTaken() {
  const a = state.avail;
  const t = state.taken;
  if (!a || !t) return go('#/');
  setScreen(3, `
    <h1 class="page-title">Этот столик только что заняли</h1>
    <p class="lead">Другой гость успел подтвердить бронь раньше вас.</p>
    <div class="status-layout" style="margin-top:28px">
      <section class="card status-main">
        <div class="icon-circle err" aria-hidden="true">!</div>
        <h2>Бронь не создана</h2>
        <p class="lead">Столик № ${tableNo(t.number)} больше недоступен.<br />Ваши контактные данные сохранены в этом сценарии.<br />Выберите другой свободный столик на обновлённой схеме.</p>
        <div class="recap"><b>${fullDate(a.date)} · ${a.time} · ${guestsLabel(a.guests)}</b><small>Столик № ${tableNo(t.number)} · ${esc(t.zone)} · ${seatsLabel(t.capacity)}</small></div>
        <button class="btn btn-primary" data-action="pick-another">Выбрать другой столик <span aria-hidden="true">→</span></button>
        <p class="hint" style="margin-top:14px">Защита от двойной брони: один столик — одна бронь.</p>
      </section>
      <aside class="card mint status-aside">
        <h2>Хорошее место<br />ещё найдётся.</h2>
        <h3>Что произошло?</h3>
        <p>Выбор на схеме не резервирует столик. Бронирование создаётся только после финального подтверждения.</p>
        <p class="bottom">Деньги не списывались.</p>
      </aside>
    </div>`, 'Столик занят');
}

function screenPast() {
  const a = state.avail || state;
  if (!a.date) return go('#/');
  const [, now] = cfg.now.split('T');
  setScreen(state.pastFrom === 'search' ? 1 : 3, `
    <h1 class="page-title">Выбранное время уже прошло</h1>
    <p class="lead">Мы не можем оформить бронь на прошедшее время.</p>
    <div class="status-layout" style="margin-top:28px">
      <section class="card status-main">
        <div class="icon-circle err" aria-hidden="true">!</div>
        <h2>Выберите новое время</h2>
        <p class="lead">К моменту подтверждения выбранные ${esc(a.time)} уже прошли.<br />Прошедшие даты и интервалы нельзя выбрать повторно.<br />Выберите будущую дату и повторите поиск.</p>
        <div class="recap"><b>${fullDate(a.date)} · ${a.time} · ${guestsLabel(a.guests)}</b><small>Сейчас в ресторане: ${now}</small></div>
        <button class="btn btn-primary" data-action="go" data-to="#/">Изменить дату и время <span aria-hidden="true">→</span></button>
        <p class="hint" style="margin-top:14px">Новая попытка снова проверит доступность столиков.</p>
      </section>
      <aside class="card mint status-aside">
        <h2>Новая встреча —<br />впереди.</h2>
        <h3>Почему время недоступно?</h3>
        <p>Доступность обновляется на каждом шаге. Это защищает от бронирования задним числом и пересекающихся визитов.</p>
        <p class="bottom">Все доступные интервалы — в будущем.</p>
      </aside>
    </div>`, 'Время прошло');
}

/* ---------------- 07 · бронь подтверждена ---------------- */
async function loadBooking(code) {
  try {
    return await api(`/api/bookings/${encodeURIComponent(code)}`);
  } catch (err) {
    setScreen(4, `<h1 class="page-title">Бронь не найдена</h1><p class="lead">${esc(err.message)}</p>
      <p style="margin-top:24px"><button class="btn btn-primary" data-action="home">На главную</button></p>`, 'Бронь не найдена');
    return null;
  }
}

async function screenBooking(code) {
  const b = await loadBooking(code);
  if (!b) return;
  if (b.status === 'cancelled') return go(`#/cancelled/${encodeURIComponent(code)}`);
  setScreen(4, `
    <h1 class="page-title">Всё готово. До встречи!</h1>
    <p class="lead">Бронь создана. Сохраните её номер — он пригодится при визите.</p>
    <div class="done-layout" style="margin-top:28px">
      <section class="card ticket">
        <span class="badge" style="font-size:11px;text-transform:none">✓ Подтверждено</span>
        <h2>Бронь № ${esc(b.code.replace(/^TB/, 'ТВ'))}</h2>
        <p class="addr">${esc(b.restaurant.name)} · ${esc(b.restaurant.address)}</p>
        <div class="grid2">
          <div><span>Дата</span><b>${fullDate(b.date)}</b></div><div><span>Время</span><b>${b.time}</b></div>
          <div><span>Столик</span><b>№ ${tableNo(b.table.number)} · ${esc(b.table.zone)}</b></div>
          <div><span>Гости</span><b>${guestsLabel(b.guests)} · ${seatsLabel(b.table.capacity)}</b></div>
        </div>
        <div class="who">${esc(b.contact.name)} · ${esc(b.contact.phone)}${b.contact.email ? `<small>${esc(b.contact.email)}</small>` : ''}</div>
        <div class="actions">
          ${b.canCancel ? `<button class="btn btn-danger" data-action="go" data-to="#/cancel/${encodeURIComponent(b.code)}">Отменить бронь</button>` : '<span class="hint">Отмена уже недоступна</span>'}
          <button class="btn btn-soft" data-action="home">На главную</button>
        </div>
      </section>
      <aside class="card dark side-dark">
        <div class="ok" aria-hidden="true">✓</div>
        <h2>Вечер уже<br />в ваших планах.</h2>
        <p>Мы ждём вас в «Саду». Назовите администратору имя или номер бронирования.</p>
        <div class="regret"><b>Передумали?</b>
          <p>${b.canCancel ? 'Отмена сейчас доступна. Если планы изменятся, освободите столик для других.' : `Отмена доступна не позднее чем за ${cfg.cancelBeforeMin} мин до начала. Позвоните в ресторан: ${esc(cfg.restaurant.phone)}.`}</p></div>
      </aside>
    </div>`, `Бронь ${b.code}`);
}

/* ---------------- 08/09 · отмена ---------------- */
function recapBlock(b) {
  return `<div class="recap"><b>№ ${esc(b.code.replace(/^TB/, 'ТВ'))} · ${esc(b.restaurant.name)}</b>
    <p>${fullDate(b.date)} · ${b.time} · ${guestsLabel(b.guests)}</p><small>Столик № ${tableNo(b.table.number)} · ${esc(b.table.zone)}</small></div>`;
}

async function screenCancel(code) {
  const b = await loadBooking(code);
  if (!b) return;
  if (b.status === 'cancelled') return go(`#/cancelled/${encodeURIComponent(code)}`);
  setScreen(4, `
    <section class="card center-card" aria-labelledby="cancel-title">
      <div class="icon-circle err" aria-hidden="true">?</div>
      <h2 id="cancel-title">Отменить бронирование?</h2>
      <p class="lead">Столик станет доступен другим гостям.<br />Вернуть эту бронь после отмены не получится.</p>
      ${recapBlock(b)}
      <p class="hint">${b.canCancel ? 'Отмена сейчас доступна' : `Отмена возможна не позднее чем за ${cfg.cancelBeforeMin} мин до начала`}</p>
      <div class="pair">
        <button class="btn btn-primary" data-action="go" data-to="#/booking/${encodeURIComponent(code)}">Сохранить бронь</button>
        <button class="btn btn-danger" data-action="cancel-yes" data-code="${esc(code)}"${b.canCancel ? '' : ' disabled'}>Да, отменить</button>
      </div>
      <p class="foot">Бронь сохранится, пока вы не подтвердите отмену.</p>
    </section>`, 'Отмена брони');
}

async function doCancel(code) {
  try {
    await postJson(`/api/bookings/${encodeURIComponent(code)}/cancel`);
    go(`#/cancelled/${encodeURIComponent(code)}`);
  } catch (err) {
    await screenCancel(code);
    $app.insertAdjacentHTML('afterbegin', toast(err.message));
  }
}

async function screenCancelled(code) {
  const b = await loadBooking(code);
  if (!b) return;
  if (b.status !== 'cancelled') return go(`#/booking/${encodeURIComponent(code)}`);
  setScreen(4, `
    <section class="card center-card">
      <div class="icon-circle" aria-hidden="true">✓</div>
      <h2>Бронирование отменено</h2>
      <p class="lead">Столик снова доступен другим гостям.<br />Будем рады увидеть вас в другой день.</p>
      ${recapBlock(b)}
      <span class="pill">Отменено</span>
      <button class="btn btn-primary btn-block" data-action="home">Забронировать снова <span aria-hidden="true">→</span></button>
      <p class="foot">Номер отменённой брони: ${esc(b.code.replace(/^TB/, 'ТВ'))}</p>
    </section>`, 'Бронь отменена');
}

/* ---------------- маршрутизация ---------------- */
async function render() {
  const hash = location.hash || '#/';
  const [, route = '', arg] = hash.split('/');
  const code = arg ? decodeURIComponent(arg) : '';
  switch (route) {
    case '': return screenParams();
    case 'empty': return screenEmpty();
    case 'map': return screenMap();
    case 'contacts': return screenContacts();
    case 'taken': return screenTaken();
    case 'past': return screenPast();
    case 'booking': return screenBooking(code);
    case 'cancel': return screenCancel(code);
    case 'cancelled': return screenCancelled(code);
    default: return screenParams();
  }
}

/* ---------------- события ---------------- */
$app.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled) return;
  const { action, value, id, to, code } = el.dataset;
  switch (action) {
    case 'set-date': state.date = value; saveState(); return screenParams();
    case 'set-time': state.time = value; saveState(); return screenParams();
    case 'set-guests': state.guests = Number(value); saveState(); return screenParams();
    case 'search': return doSearch();
    case 'nearest': return doSearch({ ...state.avail.nearest });
    case 'pick-table': state.tableId = Number(id); saveState(); return drawMap();
    case 'to-contacts': return go('#/contacts');
    case 'pick-another': state.tableId = null; state.taken = null; saveState(); return go('#/map');
    case 'fill-demo':
      state.form = { name: 'Анна Смирнова', phone: '+7 (999) 123-45-67', email: 'anna.smirnova@example.com' };
      saveState();
      return screenContacts();
    case 'go': return go(to);
    case 'home': resetState(); return go('#/');
    case 'cancel-yes': el.disabled = true; return doCancel(code);
    default:
  }
});

$app.addEventListener('input', (e) => {
  const input = e.target;
  if (!input.matches('#contact-form .input')) return;
  if (input.id === 'phone') input.value = maskPhone(input.value);
  state.form = { ...(state.form || {}), [input.id]: input.value };
  saveState();
  if (input.classList.contains('invalid')) { // ошибка поля снимается, когда пользователь начал исправлять
    input.classList.remove('invalid');
    input.removeAttribute('aria-invalid');
    const msg = input.parentElement.querySelector('.msg-err');
    if (msg) msg.remove();
    if (!document.querySelector('.input.invalid')) document.querySelector('.banner-err')?.remove();
  }
});

$app.addEventListener('submit', (e) => {
  e.preventDefault();
  if (e.target.id === 'contact-form') submitBooking();
});

window.addEventListener('hashchange', render);

/* ---------------- старт ---------------- */
(async function init() {
  try {
    cfg = await api('/api/config');
  } catch (err) {
    $app.innerHTML = toast(err.message);
    return;
  }
  document.getElementById('venue').textContent = `${cfg.restaurant.name} / ${cfg.restaurant.city}`;
  document.getElementById('help').textContent = `Нужна помощь?  ${cfg.restaurant.phone}`;
  render();
})();
