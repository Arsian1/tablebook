import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { openDb, seedDemoBookings } from './db.js';
import { systemClock } from './time.js';

const port = Number(process.env.PORT) || 3000;
const dbFile = process.env.TABLEBOOK_DB || fileURLToPath(new URL('../data/tablebook.db', import.meta.url));

const db = openDb(dbFile);
if (process.env.TABLEBOOK_DEMO !== '0') seedDemoBookings(db, systemClock());

createApp({ db, clock: systemClock }).listen(port, () => {
  console.log(`TableBook запущен: http://localhost:${port}`);
});
