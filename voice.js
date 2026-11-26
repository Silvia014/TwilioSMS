import twilio from 'twilio';

export function voiceWebhook(request, response) {
  const { PUBLIC_BASE_URL = process.env.RENDER_EXTERNAL_URL, TWILIO_AUTH_TOKEN, TWILIO_PHONE_NUMBER, CALLBACK_PHONE_NUMBER } = process.env;
  if (!PUBLIC_BASE_URL || !TWILIO_AUTH_TOKEN || !TWILIO_PHONE_NUMBER || !CALLBACK_PHONE_NUMBER) {
    return response.sendStatus(503);
  }

  const url = new URL(request.originalUrl, PUBLIC_BASE_URL).href;
  const signature = request.get('X-Twilio-Signature');
  if (!signature || !twilio.validateRequest(TWILIO_AUTH_TOKEN, signature, url, request.body)) {
    return response.sendStatus(403);
  }

  const result = new twilio.twiml.VoiceResponse();
  if (request.body.AnsweredBy === 'human') {
    result.say('Please hold while I connect your call.');
    result.dial({
      callerId: TWILIO_PHONE_NUMBER,
      timeout: 12,
      action: '/twilio/voice/result',
    }, CALLBACK_PHONE_NUMBER);
  }
  result.hangup();
  return response.type('application/xml').send(result.toString());
}

export function dialResult(request, response) {
  const { PUBLIC_BASE_URL = process.env.RENDER_EXTERNAL_URL, TWILIO_AUTH_TOKEN } = process.env;
  if (!PUBLIC_BASE_URL || !TWILIO_AUTH_TOKEN) {
    return response.sendStatus(503);
  }

  const url = new URL(request.originalUrl, PUBLIC_BASE_URL).href;
  const signature = request.get('X-Twilio-Signature');
  if (!signature || !twilio.validateRequest(TWILIO_AUTH_TOKEN, signature, url, request.body)) {
    return response.sendStatus(403);
  }

  const result = new twilio.twiml.VoiceResponse();
  if (['busy', 'failed', 'no-answer', 'canceled'].includes(request.body.DialCallStatus)) {
    result.say('The person you are being connected to is unavailable.');
  }
  result.hangup();
  return response.type('application/xml').send(result.toString());
}
