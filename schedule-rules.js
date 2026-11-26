import { Temporal } from '@js-temporal/polyfill';

export const phone = /^\+[1-9]\d{7,14}$/;
const repeatUnits = ['days', 'weeks', 'months'];
const dateTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

export function nextOccurrence(job, now) {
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

export function validateSchedule(body, { CALLBACK_PHONE_NUMBER, TWILIO_PHONE_NUMBER }, now = Date.now()) {
  const { recipient, localTime, zone, name = '', purpose = '', repeatUnit = '', repeatEvery } = body ?? {};
  if (typeof recipient !== 'string' || !phone.test(recipient)) {
    return { error: 'Enter the recipient’s number starting with + and the country code, followed by digits only.' };
  }
  if (recipient === CALLBACK_PHONE_NUMBER) {
    return { error: 'This is your callback phone. Enter the number you want to ring first.' };
  }
  if (recipient === TWILIO_PHONE_NUMBER) {
    return { error: 'This is the Twilio number the app calls from. Enter the number you want to ring first.' };
  }
  if (typeof name !== 'string' || name.length > 100 || typeof purpose !== 'string' || purpose.length > 300) {
    return { error: 'Use up to 100 characters for the name and 300 for the purpose.' };
  }
  const interval = Number(repeatEvery);
  if (repeatUnit !== '' && (!repeatUnits.includes(repeatUnit)
    || !['string', 'number'].includes(typeof repeatEvery)
    || !Number.isInteger(interval) || interval < 1 || interval > 999)) {
    return { error: 'Choose a repeat interval from 1 to 999 days, weeks, or months.' };
  }
  let due;
  try {
    if (typeof localTime !== 'string' || !dateTime.test(localTime) || typeof zone !== 'string') throw new RangeError();
    new Intl.DateTimeFormat('en', { timeZone: zone });
    due = Temporal.PlainDateTime.from(localTime).toZonedDateTime(zone, { disambiguation: 'reject' }).epochMilliseconds;
  } catch {
    return { error: 'Choose a valid date, time and time zone. Times repeated or skipped at daylight saving changes are unavailable.' };
  }
  if (due <= now) return { error: 'Choose a time in the future.' };
  return { values: [
    recipient, due, zone, name.trim(), purpose.trim(),
    repeatUnit || null, repeatUnit ? interval : null, repeatUnit ? localTime : null, 0,
  ] };
}
