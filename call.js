import { createOutboundCaller } from './outbound.js';

try {
  const placeCall = createOutboundCaller();
  if (!placeCall) throw new Error('Configure Twilio, both phone numbers and the public HTTPS URL.');
  const call = await placeCall(process.argv[2]);
  console.log(`Twilio accepted the call request (${call.sid}).`);
} catch (error) {
  console.error(error.code ? `Twilio call error (${error.code}).` : error.message);
  process.exitCode = 1;
}
