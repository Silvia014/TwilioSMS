# Scheduled Call Bridge

Schedule a phone call from a dedicated Twilio number. The app calls the recipient first, then rings your mobile and connects you when you answer. The recipient just picks up. Their caller ID is the Twilio number, and your mobile number stays private.

This README describes the proposed first version of the app.

## How it works

1. Enter the recipient’s number and choose a date, time, and time zone. The app stores the scheduled instant in UTC.
2. At the scheduled time, a background worker asks Twilio to call the recipient from the app’s voice-enabled number.
3. Twilio checks whether a person or voicemail answered. If it detects a person, it plays “Please hold while I connect your call” and dials the mobile number configured for the app.
4. When you answer, Twilio bridges the two calls. If the recipient is busy or doesn’t answer, or if detection reports voicemail or an unknown result, the app skips the call to your mobile.
5. If your mobile times out, the recipient hears a short message before the call ends. Twilio’s call status callbacks update the schedule entry.

Voicemail detection adds a few seconds and can misclassify an answer. If your own voicemail picks up, Twilio can treat it as an answer too. Test the mobile ring timeout against your voicemail pickup time. [Twilio answering machine detection](https://www.twilio.com/docs/voice/answering-machine-detection) · [Twilio call bridging](https://www.twilio.com/docs/voice/twiml/dial)

## Tools

| Tool | What it does |
| --- | --- |
| Node.js and Express | Serve the scheduling form and handle Twilio webhooks. |
| HTML, CSS, and JavaScript | Show the form, upcoming calls, and call outcomes. |
| SQLite | Store schedules, call statuses, and Twilio call IDs on a persistent disk. |
| Background worker | Check for due calls and atomically claim each job so overlapping checks don’t dial twice. |
| Twilio Programmable Voice and Node SDK | Place the first call, detect voicemail, then use TwiML to dial your mobile and bridge the calls. |
| Dedicated Twilio voice number | Provide the caller ID for both calls. |
| HTTPS tunnel and an always-on host | Receive Twilio webhooks during local development and keep the scheduler running in production. |

## Setup for the first build

1. In Twilio Console, rent a number with **Voice** capability in the country you want to use. Confirm the monthly rental price and any verification requirements before buying. Budget for call usage on both legs. [Twilio phone numbers](https://www.twilio.com/docs/numbers-and-senders/phone-number-senders)
2. Configure the server with the Twilio account SID, API credentials, webhook signing credential, Twilio number, your mobile number, and the public HTTPS base URL. Store credentials in the server environment.
3. Require sign-in for the scheduling page and validate Twilio’s signatures on webhook requests. Store phone numbers in international format, including the country code. [Twilio webhook validation](https://www.twilio.com/docs/usage/webhooks/webhooks-security)
4. Use an HTTPS tunnel to test with two phones. Verify the scheduled time, caller ID, live conversation, voicemail, no-answer outcomes, and status updates.
5. Deploy the server and worker to an always-on host with persistent storage. If a call request times out after it may have reached Twilio, reconcile it before retrying to avoid a duplicate call.

The first version assumes one user, one configured mobile number, and one-time schedules.

## Run the starter locally

Install Node.js 24 or later, then run:

```sh
npm ci
npm start
```

Open http://127.0.0.1:3000/ for the starter page or
http://127.0.0.1:3000/health for a JSON health check. Use `npm run dev`
to restart automatically when source files change.

The starter serves both routes without Twilio credentials.

## Test the call bridge

The local starter now supports an immediate test call. Use two phones you can
answer or have permission to call.

1. Copy `.env.example` to `.env`. Fill in the account SID, auth token, dedicated
   Twilio Voice number, and the mobile number that should ring second. Use
   international format for both numbers. Keep `.env` private.
2. Start the server with `npm start` and expose port 3000 through an HTTPS tunnel.
   Set `PUBLIC_BASE_URL` to the tunnel’s HTTPS origin and restart the server.
3. Run `npm run call:test -- +12025550103` with the actual recipient number in
   place of the example. This places a real outbound call.
4. Answer the recipient phone, wait for the hold message, then answer your
   mobile. Verify two-way audio and that the dedicated number appears on the
   recipient’s caller ID. Repeat with the recipient going to voicemail and
   confirm that the callback phone stays quiet.

The test command uses the account auth token for both API authentication and
webhook signature validation. Keep the server and tunnel running throughout
the test. Scheduled calls and the scheduling form are still planned.
