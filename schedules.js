import { timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import express from 'express';
import { Temporal } from '@js-temporal/polyfill';

const phone = /^\+[1-9]\d{7,14}$/;
const repeatUnits = ['days', 'weeks', 'months'];
const dateTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

function nextOccurrence(job, now) {
  const start = Temporal.PlainDateTime.from(job.repeat_start);
  let occurrence = job.occurrence;
  let due;
  do {
    occurrence += 1;
    const local = start.add({ [job.repeat_unit]: job.repeat_every * occurrence });
    due = local.toZonedDateTime(job.zone, { disambiguation: 'compatible' }).epochMilliseconds;
  } while (due <= now);
  return { due, occurrence };
}

export function mountSchedules(app, placeCall, config = process.env, { demo = false } = {}) {
  const { APP_PASSWORD, CALLBACK_PHONE_NUMBER, TWILIO_PHONE_NUMBER, DATABASE_PATH = 'calls.sqlite' } = config;
  if (!APP_PASSWORD) {
    app.get('/', (_request, response) => response.status(503).send('Set APP_PASSWORD to open the scheduler.'));
    return;
  }

  const db = new DatabaseSync(demo ? ':memory:' : DATABASE_PATH);
  db.exec(`
    CREATE TABLE IF NOT EXISTS calls (
      id INTEGER PRIMARY KEY,
      recipient TEXT NOT NULL,
      due INTEGER NOT NULL,
      zone TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'scheduled',
      sid TEXT
    )
  `);
  db.exec('PRAGMA busy_timeout = 5000');
  db.exec('BEGIN IMMEDIATE');
  try {
    const columns = new Set(db.prepare('PRAGMA table_info(calls)').all().map(column => column.name));
    for (const [name, declaration] of Object.entries({
      name: "TEXT NOT NULL DEFAULT ''",
      purpose: "TEXT NOT NULL DEFAULT ''",
      repeat_unit: 'TEXT',
      repeat_every: 'INTEGER',
      repeat_start: 'TEXT',
      occurrence: 'INTEGER NOT NULL DEFAULT 0',
    })) {
      if (!columns.has(name)) db.exec(`ALTER TABLE calls ADD COLUMN ${name} ${declaration}`);
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }

  const router = express.Router();
  const expected = Buffer.from('Basic ' + Buffer.from('scheduler:' + APP_PASSWORD).toString('base64'));
  router.use((request, response, next) => {
    response.set('Cache-Control', 'no-store');
    const actual = Buffer.from(request.get('Authorization') ?? '');
    if (actual.length === expected.length && timingSafeEqual(actual, expected)) return next();
    response.set('WWW-Authenticate', 'Basic realm="Call scheduler"').sendStatus(401);
  });

  const list = db.prepare(`
    SELECT id, recipient, due, zone, status, name, purpose, repeat_unit, repeat_every
    FROM calls
    ORDER BY status = 'scheduled' DESC,
      CASE WHEN status = 'scheduled' THEN due ELSE -due END, id DESC
    LIMIT 100
  `);
  const insert = db.prepare(`
    INSERT INTO calls (recipient, due, zone, name, purpose, repeat_unit, repeat_every, repeat_start, occurrence)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const cancel = db.prepare("UPDATE calls SET status = 'cancelled' WHERE id = ? AND status = 'scheduled'");
  router.get('/api/mode', (_request, response) => response.json({ demo }));
  router.get('/api/calls', (_request, response) => response.json(list.all()));
  router.post('/api/calls', express.json({ limit: '8kb' }), (request, response) => {
    const { recipient, localTime, zone, name = '', purpose = '', repeatUnit = '', repeatEvery } = request.body ?? {};
    if (typeof recipient !== 'string' || !phone.test(recipient)) {
      return response.status(400).json({ error: 'Enter the recipient’s number starting with + and the country code, followed by digits only.' });
    }
    if (recipient === CALLBACK_PHONE_NUMBER) {
      return response.status(400).json({ error: 'This is your callback phone. Enter the number you want to ring first.' });
    }
    if (recipient === TWILIO_PHONE_NUMBER) {
      return response.status(400).json({ error: 'This is the Twilio number the app calls from. Enter the number you want to ring first.' });
    }
    if (typeof name !== 'string' || name.length > 100 || typeof purpose !== 'string' || purpose.length > 300) {
      return response.status(400).json({ error: 'Use up to 100 characters for the name and 300 for the purpose.' });
    }
    const interval = Number(repeatEvery);
    if (repeatUnit !== '' && (!repeatUnits.includes(repeatUnit)
      || !['string', 'number'].includes(typeof repeatEvery)
      || !Number.isInteger(interval) || interval < 1 || interval > 999)) {
      return response.status(400).json({ error: 'Choose a repeat interval from 1 to 999 days, weeks, or months.' });
    }
    let due;
    try {
      if (typeof localTime !== 'string' || !dateTime.test(localTime) || typeof zone !== 'string') throw new RangeError();
      new Intl.DateTimeFormat('en', { timeZone: zone });
      due = Temporal.PlainDateTime.from(localTime).toZonedDateTime(zone, { disambiguation: 'reject' }).epochMilliseconds;
    } catch {
      return response.status(400).json({ error: 'Choose a valid date, time and time zone. Times repeated or skipped at daylight saving changes are unavailable.' });
    }
    if (due <= Date.now()) return response.status(400).json({ error: 'Choose a time in the future.' });
    if (!placeCall) return response.status(503).json({ error: 'Configure Twilio and the public HTTPS URL before scheduling a call.' });
    const { lastInsertRowid } = insert.run(
      recipient, due, zone, name.trim(), purpose.trim(),
      repeatUnit || null, repeatUnit ? interval : null, repeatUnit ? localTime : null, 0,
    );
    return response.status(201).json({ id: lastInsertRowid });
  });
  router.delete('/api/calls/:id', (request, response) => {
    if (request.get('X-Scheduler') !== '1') return response.sendStatus(403);
    if (!/^\d{1,15}$/.test(request.params.id)) return response.sendStatus(400);
    return response.sendStatus(cancel.run(Number(request.params.id)).changes ? 204 : 409);
  });
  router.use(express.static(new URL('./public/', import.meta.url).pathname));
  app.use(router);

  if (!placeCall) return;
  const claim = db.prepare(`
    UPDATE calls SET status = CASE WHEN due < ? THEN 'expired' ELSE 'sending' END WHERE id = (
      SELECT id FROM calls WHERE status = 'scheduled' AND due <= ? ORDER BY due, id LIMIT 1
    ) RETURNING *
  `);
  const finish = db.prepare('UPDATE calls SET status = ?, sid = ? WHERE id = ?');
  function claimAndAdvance(now) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const job = claim.get(now - 5 * 60_000, now);
      if (job?.repeat_unit) {
        const { due, occurrence } = nextOccurrence(job, now);
        insert.run(job.recipient, due, job.zone, job.name, job.purpose,
          job.repeat_unit, job.repeat_every, job.repeat_start, occurrence);
      }
      db.exec('COMMIT');
      return job;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  let busy = false;
  const timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      const job = claimAndAdvance(Date.now());
      if (job?.status !== 'sending') return;
      try {
        const call = await placeCall(job.recipient);
        finish.run(demo ? 'simulated' : 'sent', call.sid, job.id);
      } catch (error) {
        finish.run(error.status >= 400 && error.status < 500 ? 'rejected' : 'unconfirmed', null, job.id);
      }
    } catch (error) {
      console.error('Scheduler error', error.code ?? error.name);
    } finally {
      busy = false;
    }
  }, 1000);
  timer.unref();
}
