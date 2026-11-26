import VoiceResponse from 'twilio/lib/twiml/VoiceResponse.js';

export function voiceInstructions(path, fields, config) {
  const result = new VoiceResponse();
  if (path === '/twilio/voice' && fields.AnsweredBy === 'human') {
    result.say('Please hold while I connect your call.');
    result.dial({
      callerId: config.TWILIO_PHONE_NUMBER,
      timeout: 12,
      action: '/twilio/voice/result',
    }, config.CALLBACK_PHONE_NUMBER);
  }
  if (path === '/twilio/voice/result' && ['busy', 'failed', 'no-answer', 'canceled'].includes(fields.DialCallStatus)) {
    result.say('The person you are being connected to is unavailable.');
  }
  result.hangup();
  return result.toString();
}
