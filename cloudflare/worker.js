import { timingSafeEqual } from 'node:crypto';
import { validateRequest } from 'twilio/lib/webhooks/webhooks.js';
import { nextOccurrence, phone, validateSchedule } from '../schedule-rules.js';
import { voiceInstructions } from '../voice-instructions.js';

const json = (body, status = 200) => Response.json(body, {
  status, headers: { 'Cache-Control': 'no-store' },
});
const insert = `
  INSERT INTO calls (recipient, due, zone, name, purpose, repeat_unit, repeat_every, repeat_start, occurrence, demo)
`;

function liveConfig(env) {
  return env.DEMO_MODE === '0' && /^AC[0-9a-f]{32}$/i.test(env.TWILIO_ACCOUNT_SID)
    && env.TWILIO_AUTH_TOKEN && URL.parse(env.PUBLIC_BASE_URL ?? '')?.protocol === 'https:'
    && phone.test(env.TWILIO_PHONE_NUMBER) && phone.test(env.CALLBACK_PHONE_NUMBER)
    && env.TWILIO_PHONE_NUMBER !== env.CALLBACK_PHONE_NUMBER;
}

async function webhook(request, url, env) {
  if (!liveConfig(env)) return new Response(null, { status: 503 });
  const signature = request.headers.get('X-Twilio-Signature');
  if (!signature) return new Response(null, { status: 403 });
  const fields = Object.fromEntries(new URLSearchParams(await request.text()));
  const signedUrl = new URL(url.pathname + url.search, env.PUBLIC_BASE_URL).href;
  if (!validateRequest(env.TWILIO_AUTH_TOKEN, signature, signedUrl, fields)) {
    return new Response(null, { status: 403 });
  }
  return new Response(voiceInstructions(url.pathname, fields, env), {
    headers: { 'Content-Type': 'application/xml' },
  });
}

async function handle(request, env) {
  const url = new URL(request.url);
  const insecure = url.protocol === 'http:' || request.headers.get('X-Forwarded-Proto') === 'http'
    || request.headers.get('CF-Visitor') === '{"scheme":"http"}';
  if (insecure && url.hostname.endsWith('.workers.dev')) {
    url.protocol = 'https:';
    return Response.redirect(url.href, 308);
  }
  const { pathname } = url;
  if (request.method === 'GET' && pathname === '/health') return json({ status: 'ok' });
  if (request.method === 'POST' && ['/twilio/voice', '/twilio/voice/result'].includes(pathname)) {
    return webhook(request, url, env);
  }
  if (!env.APP_PASSWORD) return new Response('Set APP_PASSWORD to open the scheduler.', { status: 503 });
  const expected = Buffer.from('Basic ' + Buffer.from('scheduler:' + env.APP_PASSWORD).toString('base64'));
  const actual = Buffer.from(request.headers.get('Authorization') ?? '');
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return new Response('Sign in to the scheduler.', {
      status: 401, headers: { 'WWW-Authenticate': 'Basic realm="Call scheduler"', 'Cache-Control': 'no-store' },
    });
  }

  const demo = Number(env.DEMO_MODE !== '0');
  if (request.method === 'GET' && pathname === '/api/mode') return json({ demo: Boolean(demo) });
  if (request.method === 'GET' && pathname === '/api/calls') {
    const { results } = await env.DB.prepare(`
      SELECT id, recipient, due, zone, status, name, purpose, repeat_unit, repeat_every
      FROM calls WHERE demo = ?
      ORDER BY status = 'scheduled' DESC,
        CASE WHEN status = 'scheduled' THEN due ELSE -due END, id DESC
      LIMIT 100
    `).bind(demo).all();
    return json(results);
  }
  if (request.method === 'POST' && pathname === '/api/calls') {
    if (!request.headers.get('Content-Type')?.startsWith('application/json')) {
      return json({ error: 'Expected a JSON schedule.' }, 415);
    }
    let body;
    try {
      const data = await request.text();
      if (data.length > 8192) return json({ error: 'Schedule is too large.' }, 413);
      body = JSON.parse(data);
    } catch {
      return json({ error: 'Could not read the schedule.' }, 400);
    }
    const { values, error } = validateSchedule(body, env);
    if (error) return json({ error }, 400);
    if (!demo && !liveConfig(env)) return json({ error: 'Configure Twilio and the public HTTPS URL before scheduling a call.' }, 503);
    const result = await env.DB.prepare(insert + 'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(...values, demo).run();
    return json({ id: result.meta.last_row_id }, 201);
  }
  const id = /^\/api\/calls\/(\d{1,15})$/.exec(pathname)?.[1];
  if (request.method === 'DELETE' && id) {
    if (request.headers.get('X-Scheduler') !== '1') return new Response(null, { status: 403 });
    const result = await env.DB.prepare(
      "UPDATE calls SET status = 'cancelled' WHERE id = ? AND demo = ? AND status = 'scheduled'",
    ).bind(Number(id), demo).run();
    return new Response(null, { status: result.meta.changes ? 204 : 409 });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405 });

  const asset = await env.ASSETS.fetch(request);
  const response = new Response(asset.body, asset);
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

async function dispatch(env, job) {
  const token = btoa(env.TWILIO_ACCOUNT_SID + ':' + env.TWILIO_AUTH_TOKEN);
  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Calls.json`, {
    method: 'POST',
    headers: { Authorization: 'Basic ' + token },
    body: new URLSearchParams({
      To: job.recipient,
      From: env.TWILIO_PHONE_NUMBER,
      Url: new URL('/twilio/voice', env.PUBLIC_BASE_URL).href,
      MachineDetection: 'Enable',
    }),
  });
  if (!response.ok) return { status: response.status < 500 ? 'rejected' : 'unconfirmed', sid: null };
  const { sid } = await response.json();
  return { status: sid ? 'sent' : 'unconfirmed', sid: sid ?? null };
}

async function runDueCalls(env) {
  const demo = Number(env.DEMO_MODE !== '0');
  if (!demo && !liveConfig(env)) return;
  const now = Date.now();
  const { results } = await env.DB.prepare(
    "SELECT * FROM calls WHERE demo = ? AND status = 'scheduled' AND due <= ? ORDER BY due, id LIMIT 5",
  ).bind(demo, now).all();

  for (const job of results) {
    const token = crypto.randomUUID();
    const status = job.due < now - 5 * 60_000 ? 'expired' : 'sending';
    const claim = env.DB.prepare(
      "UPDATE calls SET status = ?, claim_token = ? WHERE id = ? AND status = 'scheduled'",
    ).bind(status, token, job.id);
    const statements = [claim];
    if (job.repeat_unit) {
      const { due, occurrence } = nextOccurrence(job, now);
      statements.push(env.DB.prepare(insert + `
        SELECT recipient, ?, zone, name, purpose, repeat_unit, repeat_every, repeat_start, ?, demo
        FROM calls WHERE id = ? AND claim_token = ?
      `).bind(due, occurrence, job.id, token));
    }
    const [claimed] = await env.DB.batch(statements);
    if (!claimed.meta.changes || status === 'expired') continue;

    let result = { status: 'unconfirmed', sid: null };
    try {
      result = demo ? { status: 'simulated', sid: null } : await dispatch(env, job);
    } catch (error) {
      console.error('Dispatch not confirmed', error.name);
    }
    await env.DB.prepare('UPDATE calls SET status = ?, sid = ? WHERE id = ? AND claim_token = ?')
      .bind(result.status, result.sid, job.id, token).run();
  }
}

export default {
  fetch: handle,
  scheduled: (_controller, env, context) => context.waitUntil(runDueCalls(env)),
};
