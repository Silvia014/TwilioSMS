import twilio from 'twilio';

export function createOutboundCaller(config = process.env) {
  const { PUBLIC_BASE_URL = config.RENDER_EXTERNAL_URL, TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_PHONE_NUMBER, CALLBACK_PHONE_NUMBER } = config;
  const phone = /^\+[1-9]\d{7,14}$/;
  if (!TWILIO_ACCOUNT_SID || !TWILIO_AUTH_TOKEN || !PUBLIC_BASE_URL
    || URL.parse(PUBLIC_BASE_URL)?.protocol !== 'https:'
    || !phone.test(TWILIO_PHONE_NUMBER) || !phone.test(CALLBACK_PHONE_NUMBER)
    || TWILIO_PHONE_NUMBER === CALLBACK_PHONE_NUMBER) return;

  const client = twilio(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN);
  return (to) => {
    if (!phone.test(to) || [TWILIO_PHONE_NUMBER, CALLBACK_PHONE_NUMBER].includes(to)) {
      throw new TypeError('Invalid recipient number');
    }
    return client.calls.create({
      to,
      from: TWILIO_PHONE_NUMBER,
      url: new URL('/twilio/voice', PUBLIC_BASE_URL).href,
      machineDetection: 'Enable',
    });
  };
}
