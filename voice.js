import { validateRequest } from 'twilio/lib/webhooks/webhooks.js';
import { voiceInstructions } from './voice-instructions.js';

export function voiceWebhook(request, response) {
  const { PUBLIC_BASE_URL = process.env.RENDER_EXTERNAL_URL, TWILIO_AUTH_TOKEN, TWILIO_PHONE_NUMBER, CALLBACK_PHONE_NUMBER } = process.env;
  if (!PUBLIC_BASE_URL || !TWILIO_AUTH_TOKEN || !TWILIO_PHONE_NUMBER || !CALLBACK_PHONE_NUMBER) {
    return response.sendStatus(503);
  }

  const url = new URL(request.originalUrl, PUBLIC_BASE_URL).href;
  const signature = request.get('X-Twilio-Signature');
  if (!signature || !validateRequest(TWILIO_AUTH_TOKEN, signature, url, request.body)) {
    return response.sendStatus(403);
  }

  return response.type('application/xml').send(voiceInstructions(request.path, request.body, process.env));
}
