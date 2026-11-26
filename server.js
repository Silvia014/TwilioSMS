import express from 'express';
import { dialResult, voiceWebhook } from './voice.js';

const app = express();
const host = process.env.HOST ?? '127.0.0.1';
const port = Number(process.env.PORT ?? 3000);

app.disable('x-powered-by');

app.get('/', (_request, response) => {
  response.type('text/plain').send('Scheduled Call Bridge');
});

app.get('/health', (_request, response) => {
  response.json({ status: 'ok' });
});

const parseTwilioForm = express.urlencoded({ extended: false });
app.post('/twilio/voice', parseTwilioForm, voiceWebhook);
app.post('/twilio/voice/result', parseTwilioForm, dialResult);

const server = app.listen(port, host, () => {
  console.log(`Scheduled Call Bridge listening on http://${host}:${server.address().port}`);
});
