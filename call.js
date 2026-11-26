import twilio from 'twilio';

const to = process.argv[2];
const {
  PUBLIC_BASE_URL,
  TWILIO_ACCOUNT_SID,
  TWILIO_AUTH_TOKEN,
  TWILIO_PHONE_NUMBER,
  CALLBACK_PHONE_NUMBER,
} = process.env;

const phoneNumber = /^\+[1-9]\d{7,14}$/;
if (![to, TWILIO_PHONE_NUMBER, CALLBACK_PHONE_NUMBER].every(number => phoneNumber.test(number))
    || to === CALLBACK_PHONE_NUMBER) {
  console.error('Provide distinct recipient and callback numbers and a Twilio number in international format.');
  process.exit(1);
}

if (!TWILIO_ACCOUNT_SID || !TWILIO_AUTH_TOKEN || !PUBLIC_BASE_URL
    || URL.parse(PUBLIC_BASE_URL)?.protocol !== 'https:') {
  console.error('Configure the Twilio account SID, auth token, and public HTTPS base URL.');
  process.exit(1);
}

try {
  const client = twilio(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN);
  const call = await client.calls.create({
    to,
    from: TWILIO_PHONE_NUMBER,
    url: new URL('/twilio/voice', PUBLIC_BASE_URL).href,
    machineDetection: 'Enable',
  });
  console.log(`Twilio accepted the call request (${call.sid}).`);
} catch (error) {
  console.error('Twilio rejected the call or the request did not complete.', error.code ?? error.name);
  process.exitCode = 1;
}
