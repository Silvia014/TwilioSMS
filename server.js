import express from 'express';
import { createOutboundCaller } from './outbound.js';
import { mountSchedules } from './schedules.js';
import { dialResult, voiceWebhook } from './voice.js';

const app = express();
const host = process.env.HOST ?? '127.0.0.1';
const port = Number(process.env.PORT ?? 3000);

app.disable('x-powered-by');

app.get('/health', (_request, response) => {
  response.json({ status: 'ok' });
});

const parseTwilioForm = express.urlencoded({ extended: false });
app.post('/twilio/voice', parseTwilioForm, voiceWebhook);
app.post('/twilio/voice/result', parseTwilioForm, dialResult);

const demo = process.env.DEMO_MODE === '1';
const placeCall = demo ? async () => ({ sid: null }) : createOutboundCaller();
mountSchedules(app, placeCall, process.env, { demo });

const server = app.listen(port, host, () => {
  console.log(`Scheduled Call Bridge listening on http://${host}:${server.address().port}`);
});
